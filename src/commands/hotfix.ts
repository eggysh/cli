import { resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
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
import {
  detectInProgressGitOperation,
  detectLocalConflicts,
  loadRepoEggyPushConfig,
  parseGitHubRepoFromRemoteUrl
} from './push.js'
import {
  calculateReleaseVersionPlan,
  isSameRepoPullRequestHead,
  resolveRemoteHotfixBranchTarget
} from './release.js'

export interface NormalizedHotfixTarget {
  slug: string
  fixBranch: string
  issueTitle: string
}

export interface HotfixWorkflowOptions {
  target: string
  cwd?: string
  repo?: string
  mainBranch?: string
  hotfixBranch?: string
  createIssue?: boolean
  allowStacked?: boolean
  carry?: boolean
  description?: string
  dryRun?: boolean
  timeoutMs?: string | number
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface HotfixWorkflowResult {
  dryRun?: boolean
  repository: string
  mainBranch: string
  mainSha: string
  hotfixBranch: string
  hotfixSha: string
  hotfixBranchStatus: 'created' | 'fast-forwarded' | 'already-aligned' | 'stacked' | 'dry-run'
  fixBranch: string
  issueTitle: string
  issue: CreatedIssue | null
  issueAutoCreated: boolean
  stashed?: boolean
  stashCarried?: boolean
  warnings: string[]
  actor: AuthenticatedIdentity
}

function stripControlChars(raw: string): string {
  return raw.replace(/[\x00-\x1f\x7f]/g, '')
}

function buildLocalGitSubprocessEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { ...baseEnv, GIT_TERMINAL_PROMPT: '0' }
  for (const key of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'EGGY_TOKEN',
    'NPM_TOKEN',
    'VERCEL_TOKEN',
    'COOLIFY_API_TOKEN',
    'DIGITALOCEAN_ACCESS_TOKEN',
    'HCLOUD_TOKEN',
    'CLOUDFLARE_API_TOKEN'
  ]) {
    delete clean[key]
  }
  return clean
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
 * Normalize a hotfix name (`urgent-auth-bug`, `fix/urgent-auth-bug`, or `fix: urgent auth bug`)
 * into `{ slug, fixBranch: 'fix/<slug>', issueTitle: 'fix: <summary>' }`.
 */
export function normalizeHotfixTarget(rawInput: string): NormalizedHotfixTarget {
  const rawTrimmed = String(rawInput ?? '').trim()
  let s = 0
  let e = rawTrimmed.length
  while (s < e && rawTrimmed.charCodeAt(s) === 47) s += 1
  while (e > s && rawTrimmed.charCodeAt(e - 1) === 47) e -= 1
  const trimmed = rawTrimmed.slice(s, e)
  if (!trimmed) {
    throw new CliError(
      "Missing hotfix name. Usage: 'eggy hotfix <slug>' (e.g. 'eggy hotfix urgent-auth-bug')."
    )
  }

  let rawSummary = trimmed
  const colonMatch = trimmed.match(/^([a-z][a-z0-9-]*)(?:\([^)]+\))?!?:\s*(.+)$/i)
  if (colonMatch) {
    const commitType = colonMatch[1]!.toLowerCase()
    if (commitType !== 'fix') {
      throw new CliError(
        `Hotfix branches only accept 'fix' tasks (got '${commitType}: ...'). Use 'eggy hotfix <slug>' to create a 'fix/<slug>' branch.`
      )
    }
    rawSummary = colonMatch[2]!.trim()
  } else if (trimmed.includes('/')) {
    const slashIdx = trimmed.indexOf('/')
    const prefix = trimmed.slice(0, slashIdx).trim().toLowerCase()
    if (prefix !== 'fix') {
      throw new CliError(
        `Hotfix work branches must use the 'fix/' prefix (got '${trimmed}'). Example: 'eggy hotfix ${trimmed.slice(slashIdx + 1) || 'urgent-bug'}'.`
      )
    }
    rawSummary = trimmed.slice(slashIdx + 1).trim()
  }

  const slug = rawSummary
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '')

  if (!slug) {
    throw new CliError(
      `Could not derive a valid 'fix/<slug>' branch name from '${rawInput}'. Use alphanumeric words such as 'eggy hotfix urgent-auth-bug'.`
    )
  }

  const fixBranch = validateBranchNameInput(`fix/${slug}`, 'hotfix work branch')
  const summaryWords = slug.replace(/-/g, ' ').replace(/\s+/g, ' ').trim()
  const issueTitle = `fix: ${summaryWords}`

  return {
    slug,
    fixBranch,
    issueTitle
  }
}

export async function runHotfixWorkflow(
  options: HotfixWorkflowOptions
): Promise<HotfixWorkflowResult> {
  const env = options.env ?? process.env
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const createIssue = options.createIssue ?? true
  const allowStacked = options.allowStacked ?? false
  const carry = options.carry ?? false
  const warnings: string[] = []

  const normalized = normalizeHotfixTarget(options.target)
  const customDescription =
    typeof options.description === 'string' && options.description.trim()
      ? options.description
          .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
          .trim()
          .slice(0, 32_768)
      : ''

  checkRequiredCommands({ exec, env: localGitEnv })

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env: localGitEnv }).trim()
    )
  } catch {
    throw new CliError(
      `Current directory '${baseCwd}' is not inside a Git repository. Run 'eggy hotfix' inside a cloned repository.`
    )
  }

  const conflicts = detectLocalConflicts({ repoRoot, exec, env: localGitEnv })
  if (conflicts.length > 0) {
    throw new CliError(
      `Cannot start hotfix while unresolved Git conflicts exist: ${conflicts.join(', ')}. Resolve or abort them first.`
    )
  }
  const activeOp = detectInProgressGitOperation({ repoRoot, exec, env: localGitEnv })
  if (activeOp) {
    throw new CliError(
      `Cannot start hotfix while a Git ${activeOp} operation is in progress. Conclude or abort it first.`
    )
  }

  const dirtyStatus = exec('git', ['status', '--porcelain'], {
    cwd: repoRoot,
    env: localGitEnv
  }).trim()
  if (dirtyStatus.length > 0 && !carry && !options.dryRun) {
    throw new CliError(
      "Working tree has uncommitted local changes. Commit, push, or clean your current work before starting an isolated production hotfix (or pass '--carry' to stash & carry your changes onto the hotfix branch)."
    )
  }

  const repoCfg = loadRepoEggyPushConfig(repoRoot)
  const mainBranch = options.mainBranch
    ? validateBranchNameInput(options.mainBranch, 'main-branch')
    : repoCfg.mainBranch
  const hotfixStem = options.hotfixBranch
    ? extractVersionedBranchStemInput(options.hotfixBranch, 'hotfix-branch')
    : repoCfg.hotfixBranch

  if (!hotfixStem) {
    throw new CliError(
      "Hotfix branch is disabled ('hotfixBranch: null' in .github/eggy.json). Configure 'hotfixBranch' or pass '--hotfix-branch hotfix/v*'."
    )
  }
  if (hotfixStem === mainBranch || hotfixStem === repoCfg.devBranch) {
    throw new CliError(
      `Hotfix branch prefix '${hotfixStem}' must be distinct from '${mainBranch}' and '${repoCfg.devBranch}'.`
    )
  }

  let rawOriginUrl = ''
  try {
    rawOriginUrl = exec('git', ['remote', 'get-url', 'origin'], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
  } catch {
    if (!options.repo) {
      throw new CliError("Git remote 'origin' is not configured in this repository.")
    }
  }
  const safeOriginUrl = rawOriginUrl ? validateGitRemoteUrl(rawOriginUrl) : ''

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
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`

  if (options.dryRun) {
    let previewMainSha = '0000000'
    const dryTags: string[] = []
    try {
      previewMainSha = exec('git', ['rev-parse', `refs/remotes/origin/${mainBranch}`], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim()
    } catch {
      previewMainSha = '0000000'
    }
    try {
      const localTagLines = exec('git', ['tag', '-l', 'v*'], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim()
      for (const l of localTagLines.split(/\r?\n/)) {
        if (l.trim()) dryTags.push(l.trim())
      }
    } catch {
      // Non-fatal
    }
    const dryNextTag = calculateReleaseVersionPlan({
      existingTagNames: dryTags,
      commits: [{ message: 'fix: hotfix' }]
    }).nextTag
    const dryHotfixBranch = `${hotfixStem}/${dryNextTag}`
    return {
      dryRun: true,
      repository: fullRepo,
      mainBranch,
      mainSha: previewMainSha,
      hotfixBranch: dryHotfixBranch,
      hotfixSha: previewMainSha,
      hotfixBranchStatus: 'dry-run',
      fixBranch: normalized.fixBranch,
      issueTitle: normalized.issueTitle,
      issue: null,
      issueAutoCreated: false,
      stashed: dirtyStatus.length > 0 && carry,
      stashCarried: dirtyStatus.length > 0 && carry,
      warnings,
      actor: {
        login: 'dry-run',
        id: 0,
        nodeId: '',
        name: 'Dry Run',
        email: '',
        accountType: 'personal',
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

  log(`Resolving latest signed commit on '${mainBranch}'...`)
  const mainSha = await client.getBranchSha!(owner, repo, mainBranch)

  const resolvedHotfixTarget = await resolveRemoteHotfixBranchTarget({
    client,
    owner,
    repo,
    mainBranch,
    mainSha,
    hotfixConfigValue: hotfixStem,
    repoRoot,
    exec,
    localGitEnv
  })
  const hotfixBranch = resolvedHotfixTarget.branchName

  // Verify no competing same-repo PR is currently open and locking `<hotfixBranch>` (reject fork PR DoS!)
  const openHotfixPrsRes = await client.request<
    Array<{
      number?: unknown
      title?: unknown
      head?: {
        ref?: unknown
        label?: unknown
        repo?: { full_name?: unknown; fork?: unknown } | null
      } | null
    }>
  >(`${repoPath}/pulls?state=open&base=${encodeURIComponent(hotfixBranch)}&per_page=30`)
  if (!openHotfixPrsRes.ok || !Array.isArray(openHotfixPrsRes.data)) {
    throw new CliError(
      `Failed to inspect open Pull Requests on '${hotfixBranch}' (${openHotfixPrsRes.errorMessage}).`
    )
  }
  const existingBlockingPr = openHotfixPrsRes.data.find(
    (p) =>
      typeof p?.number === 'number' &&
      isSameRepoPullRequestHead(p.head, fullRepo, owner) &&
      p.head?.ref !== normalized.fixBranch
  )
  if (existingBlockingPr && typeof existingBlockingPr.number === 'number') {
    const safePrTitle =
      typeof existingBlockingPr.title === 'string' && existingBlockingPr.title
        ? ` ('${stripControlChars(existingBlockingPr.title)}')`
        : ''
    throw new CliError(
      `Remote hotfix branch '${hotfixBranch}' is currently locked by open Pull Request #${existingBlockingPr.number}${safePrTitle}. Finish or close PR #${existingBlockingPr.number} first.`
    )
  }

  // Bidirectional Git ref D/F collision check (`fix`, `fix/<slug>`, `fix/<slug>/*`)
  const parentFixRefRes = await client.request(`${repoPath}/git/ref/heads/fix`)
  if (parentFixRefRes.ok) {
    throw new CliError(
      `Cannot create hotfix branch '${normalized.fixBranch}' because a top-level branch named 'fix' exists on '${fullRepo}' (Git ref D/F collision). Delete or rename remote branch 'fix' first.`
    )
  }
  const existingFixRefRes = await client.request(
    `${repoPath}/git/ref/heads/${encodeRefPath(normalized.fixBranch)}`
  )
  if (existingFixRefRes.ok) {
    throw new CliError(
      `Remote branch '${normalized.fixBranch}' already exists on '${fullRepo}'. Choose a distinct hotfix slug or finish the existing branch.`
    )
  }
  const childFixRefsRes = await client.request<Array<{ ref?: unknown }>>(
    `${repoPath}/git/matching-refs/heads/${encodeRefPath(normalized.fixBranch)}/`
  )
  if (childFixRefsRes.ok && Array.isArray(childFixRefsRes.data) && childFixRefsRes.data.length > 0) {
    throw new CliError(
      `Cannot create hotfix branch '${normalized.fixBranch}' because child ref(s) under '${normalized.fixBranch}/*' already exist on '${fullRepo}' (Git ref D/F collision).`
    )
  }

  for (const staleRef of resolvedHotfixTarget.staleBranchesToPrune) {
    if (staleRef !== hotfixBranch) {
      await client
        .request(`${repoPath}/git/refs/heads/${encodeRefPath(staleRef)}`, { method: 'DELETE' })
        .catch(() => undefined)
    }
  }

  let hotfixSha = mainSha
  let hotfixBranchStatus: HotfixWorkflowResult['hotfixBranchStatus'] = 'created'

  const hotfixRefRes = await client.request<{ object?: { sha?: unknown } }>(
    `${repoPath}/git/ref/heads/${encodeRefPath(hotfixBranch)}`
  )

  if (hotfixRefRes.status === 404) {
    log(`Creating remote '${hotfixBranch}' branch from '${mainBranch}' (${mainSha.slice(0, 7)})...`)
    await client.createRemoteBranch!(owner, repo, hotfixBranch, mainSha)
    hotfixBranchStatus = 'created'
    hotfixSha = mainSha
  } else if (hotfixRefRes.ok && typeof hotfixRefRes.data?.object?.sha === 'string') {
    const existingHotfixSha = hotfixRefRes.data.object.sha
    if (existingHotfixSha === mainSha) {
      hotfixBranchStatus = 'already-aligned'
      hotfixSha = mainSha
    } else {
      const cmpRes = await client.request<{ behind_by?: unknown; ahead_by?: unknown }>(
        `${repoPath}/compare/${encodeURIComponent(hotfixBranch)}...${encodeURIComponent(mainSha)}`
      )
      if (!cmpRes.ok) {
        throw new CliError(
          `Failed to compare '${hotfixBranch}' against '${mainBranch}' (${cmpRes.errorMessage}).`
        )
      }
      const hotfixAheadOfMain = Number(cmpRes.data?.behind_by ?? 0)
      const mainAheadOfHotfix = Number(cmpRes.data?.ahead_by ?? 0)

      if (hotfixAheadOfMain > 0 && mainAheadOfHotfix > 0) {
        throw new CliError(
          `Remote '${hotfixBranch}' diverged from '${mainBranch}' (${hotfixAheadOfMain} ahead, ${mainAheadOfHotfix} behind). Hotfix branches MUST strictly originate from '${mainBranch}' (never '${repoCfg.devBranch}'). Delete or reconcile remote '${hotfixBranch}' first.`
        )
      }

      if (hotfixAheadOfMain > 0) {
        if (!allowStacked) {
          throw new CliError(
            `Remote '${hotfixBranch}' already has ${hotfixAheadOfMain} unreleased hotfix commit(s) ahead of '${mainBranch}'. Release '${hotfixBranch} -> ${mainBranch}' first (or pass '--allow-stacked' to stack another 'fix/*' PR onto '${hotfixBranch}').`
          )
        }
        hotfixBranchStatus = 'stacked'
        hotfixSha = existingHotfixSha
      } else if (mainAheadOfHotfix > 0) {
        log(`Fast-forwarding remote '${hotfixBranch}' to latest '${mainBranch}' (${mainSha.slice(0, 7)})...`)
        await client.updateRemoteBranch!(owner, repo, hotfixBranch, mainSha, false)
        hotfixBranchStatus = 'fast-forwarded'
        hotfixSha = mainSha
      } else {
        hotfixBranchStatus = 'already-aligned'
        hotfixSha = existingHotfixSha
      }
    }
  } else {
    throw new CliError(
      `Failed to inspect remote branch '${hotfixBranch}' (${hotfixRefRes.errorMessage}).`
    )
  }

  // Find or auto-create matching `fix: <summary>` Issue across paginated open issues
  let matchedIssue: CreatedIssue | null = null
  let issueAutoCreated = false

  const openIssues = await listOpenRepositoryIssues(client, repoPath)
  if (openIssues.ok) {
    const exact = openIssues.items.find(
      (it) =>
        typeof it.number === 'number' &&
        typeof it.title === 'string' &&
        it.title.trim().toLowerCase() === normalized.issueTitle.toLowerCase()
    )
    if (exact && typeof exact.number === 'number') {
      matchedIssue = {
        number: exact.number,
        nodeId: typeof exact.node_id === 'string' ? exact.node_id : '',
        title:
          typeof exact.title === 'string'
            ? stripControlChars(exact.title.trim())
            : normalized.issueTitle,
        htmlUrl: typeof exact.html_url === 'string' ? exact.html_url : ''
      }
    }
  }

  if (!matchedIssue && createIssue) {
    log(`Creating hotfix GitHub Issue '${normalized.issueTitle}'...`)
    matchedIssue = await client.createIssue!(
      owner,
      repo,
      normalized.issueTitle,
      [
        '## Summary',
        '',
        customDescription ||
          `Urgent production hotfix on \`${normalized.fixBranch}\` targeting \`${hotfixBranch}\` (branched from \`${mainBranch}\` @ \`${mainSha.slice(0, 7)}\`).`,
        '',
        '## Delivery Flow',
        '',
        `1. Implement & verify fix on \`${normalized.fixBranch}\` (local commits may be unsigned).`,
        `2. Run \`eggy push\` to Squash & Merge \`${normalized.fixBranch} -> ${hotfixBranch}\` (creates a GitHub-signed \`Verified\` commit on \`${hotfixBranch}\`).`,
        `3. Run \`eggy production --hotfix\` to merge \`${hotfixBranch} -> ${mainBranch}\` via Signed Merge Commit (\`release: v<patch>\`), automatically delete ephemeral \`${hotfixBranch}\`, deploy Production, and sync 100% of \`${mainBranch}\` commit hashes back into \`${repoCfg.devBranch}\`.`
      ].join('\n')
    )
    issueAutoCreated = true
  }

  if (matchedIssue) {
    await client
      .request(`${repoPath}/issues/${matchedIssue.number}/assignees`, {
        method: 'POST',
        body: { assignees: [identity.login] }
      })
      .catch(() => undefined)
  }

  log(
    `Creating linked hotfix work branch '${normalized.fixBranch}' from '${hotfixBranch}' (${hotfixSha.slice(0, 7)})...`
  )
  await client.createLinkedBranch!({
    owner,
    repo,
    issueNodeId: matchedIssue?.nodeId || undefined,
    issueNumber: matchedIssue?.number,
    baseSha: hotfixSha,
    branchName: normalized.fixBranch
  })

  let stashed = false
  let stashCarried = false
  if (dirtyStatus.length > 0 && carry) {
    log('Stashing uncommitted local changes before switching to hotfix branch...')
    exec(
      'git',
      [
        'stash',
        'push',
        '--include-untracked',
        '-m',
        `eggy: hotfix auto-stash for ${normalized.fixBranch}`
      ],
      { cwd: repoRoot, env: localGitEnv }
    )
    stashed = true
  }

  const gitNetEnv: NodeJS.ProcessEnv = {
    ...localGitEnv,
    GH_TOKEN: auth.token,
    GH_HOST: auth.hostname || 'github.com',
    GIT_TERMINAL_PROMPT: '0'
  }
  const credArgs = gitCredentialArgs(safeOriginUrl)

  log(`Fetching remote branches and checking out '${normalized.fixBranch}' locally...`)
  try {
    try {
      exec('git', [...credArgs, 'fetch', '--all', '--prune'], { cwd: repoRoot, env: gitNetEnv })
    } catch {
      warnings.push(
        "Secondary remote fetch failed; fetched hotfix refs strictly from primary 'origin' remote."
      )
      exec('git', [...credArgs, 'fetch', 'origin', '--prune'], { cwd: repoRoot, env: gitNetEnv })
    }
    exec(
      'git',
      ['checkout', '-B', normalized.fixBranch, '--track', `origin/${normalized.fixBranch}`],
      {
        cwd: repoRoot,
        env: localGitEnv
      }
    )

    // Keep local repository clean: never leave an ephemeral local `hotfix/v*` branch behind
    try {
      exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${hotfixBranch}`], {
        cwd: repoRoot,
        env: localGitEnv
      })
      try {
        exec('git', ['merge-base', '--is-ancestor', hotfixBranch, `origin/${hotfixBranch}`], {
          cwd: repoRoot,
          env: localGitEnv
        })
        exec('git', ['branch', '-D', '--', hotfixBranch], { cwd: repoRoot, env: localGitEnv })
      } catch {
        // Preserve local hotfix branch if it unexpectedly has unpushed local commits
      }
    } catch {
      // No local hotfix branch exists (desired clean state)
    }

    reinforceLocalBranchLocksAndTrustedHooks({
      repoRoot,
      repoOwner: owner,
      actorLogin: identity.login,
      devBranch: repoCfg.devBranch,
      hotfixBranch,
      exec,
      env: localGitEnv
    })
    // Pin `eggyBase`, `eggyIssue`, and `eggyTitle` locally so `eggy push` and `eggy status` track full provenance!
    exec('git', ['config', '--local', `branch.${normalized.fixBranch}.eggyBase`, hotfixBranch], {
      cwd: repoRoot,
      env: localGitEnv
    })
    if (matchedIssue) {
      exec(
        'git',
        [
          'config',
          '--local',
          `branch.${normalized.fixBranch}.eggyIssue`,
          String(matchedIssue.number)
        ],
        { cwd: repoRoot, env: localGitEnv }
      )
    }
    exec(
      'git',
      [
        'config',
        '--local',
        `branch.${normalized.fixBranch}.eggyTitle`,
        matchedIssue ? matchedIssue.title : normalized.issueTitle
      ],
      { cwd: repoRoot, env: localGitEnv }
    )
  } catch (err) {
    if (stashed) {
      try {
        exec('git', ['stash', 'pop'], { cwd: repoRoot, env: localGitEnv })
      } catch {
        // Leave stash safely stored in git stash list
      }
    }
    throw new CliError(
      `Failed to fetch and check out '${normalized.fixBranch}' locally: ${formatGitExecError(err)}`
    )
  }

  if (stashed) {
    try {
      exec('git', ['stash', 'pop'], { cwd: repoRoot, env: localGitEnv })
      stashCarried = true
    } catch {
      stashCarried = false
      warnings.push(
        `Stashed changes conflicted onto '${normalized.fixBranch}'; your work remains safely preserved in 'git stash list'.`
      )
    }
  }

  return {
    repository: fullRepo,
    mainBranch,
    mainSha,
    hotfixBranch,
    hotfixSha,
    hotfixBranchStatus,
    fixBranch: normalized.fixBranch,
    issueTitle: matchedIssue ? matchedIssue.title : normalized.issueTitle,
    issue: matchedIssue,
    issueAutoCreated,
    stashed,
    stashCarried,
    warnings,
    actor: identity
  }
}
