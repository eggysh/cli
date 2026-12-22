import { resolve } from 'node:path'
import type { ExecRunner } from './git.js'
import {
  encodeRefPath,
  listOpenRepositoryIssues,
  type createGitHubClient
} from './github.js'
import {
  deriveCommitTitleFromBranch,
  detectInProgressGitOperation
} from './commands/commit.js'
import {
  compareReleaseSemver,
  findLatestReleaseTag,
  parseReleaseSemver
} from './commands/release.js'

const HEX_OID_RE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i

export interface PruneWorktreesOptions {
  repoRoot: string
  targetBranches: readonly string[]
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}

/**
 * Prunes stale worktree registrations (`git worktree prune`) and safely detaches `HEAD`
 * in any *other* clean, idle secondary worktree that holds one of `targetBranches`
 * (e.g. `dev`, `main`, or a merged work branch being deleted) so the active repository
 * never fails with `fatal: '<branch>' is already used by worktree`.
 */
export function pruneWorktreesAndReleaseCleanLocks(options: PruneWorktreesOptions): string[] {
  const { repoRoot, exec, env } = options
  const targetSet = new Set(options.targetBranches.map((b) => b.trim()).filter(Boolean))
  if (targetSet.size === 0) return []

  try {
    exec('git', ['worktree', 'prune'], { cwd: repoRoot, env })
  } catch {
    // Best-effort (mock exec runners or older Git environments)
  }

  let porcelain = ''
  try {
    porcelain = exec('git', ['worktree', 'list', '--porcelain'], { cwd: repoRoot, env })
  } catch {
    return []
  }

  const resolvedRepoRoot = resolve(repoRoot)
  const detachedWorktrees: string[] = []
  let currentWtPath = ''
  let currentBranch = ''

  const flushEntry = (): void => {
    if (!currentWtPath || !currentBranch) return
    const resolvedWt = resolve(currentWtPath)
    if (resolvedWt === resolvedRepoRoot || !targetSet.has(currentBranch)) return
    try {
      const activeOp = detectInProgressGitOperation({ repoRoot: resolvedWt, exec, env })
      if (activeOp) return
      const dirty = exec('git', ['-C', resolvedWt, 'status', '--porcelain'], {
        cwd: repoRoot,
        env
      }).trim()
      if (dirty.length > 0) return
      exec('git', ['-C', resolvedWt, 'checkout', '--detach'], { cwd: repoRoot, env })
      detachedWorktrees.push(resolvedWt)
    } catch {
      // Never fail main workflow if a secondary worktree cannot be detached
    }
  }

  for (const rawLine of porcelain.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) {
      flushEntry()
      currentWtPath = ''
      currentBranch = ''
      continue
    }
    if (line.startsWith('worktree ')) {
      flushEntry()
      currentWtPath = line.slice('worktree '.length).trim()
      currentBranch = ''
    } else if (line.startsWith('branch refs/heads/')) {
      currentBranch = line.slice('branch refs/heads/'.length).trim()
    }
  }
  flushEntry()

  return detachedWorktrees
}

export interface LocalBranchMergedCheckOptions {
  repoRoot: string
  branch: string
  branchSha?: string
  comparisonBases: readonly string[]
  mergedRemoteShas?: ReadonlySet<string>
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}

/**
 * Verifies with zero data loss whether a local branch's entire content is already
 * applied to at least one standing remote base (`origin/<dev>`, `origin/<main>`, etc.).
 *
 * Handles:
 *  1. Verified GitHub `MERGED` PR matching exact `branchSha`
 *  2. Fast-forward / true merge ancestry (`git merge-base --is-ancestor`)
 *  3. Exact tree snapshot equality (`branch^{tree} === base^{tree}`)
 *  4. Single-commit / linear patch-ID equivalence (`git cherry` when no local merges)
 *  5. Multi-commit Squash Merge & intermediate `Merge origin/dev` equivalence via
 *     read-only in-memory `git merge-tree --write-tree <base> <branch>` === `<base>^{tree}`
 */
export function isLocalBranchSafelyMerged(options: LocalBranchMergedCheckOptions): boolean {
  const { repoRoot, branch, branchSha, comparisonBases, mergedRemoteShas, exec, env } = options
  if (branchSha && mergedRemoteShas?.has(branchSha)) {
    return true
  }

  let branchTreeOid = ''
  try {
    const raw = exec('git', ['rev-parse', '--verify', '--quiet', `${branch}^{tree}`], {
      cwd: repoRoot,
      env
    }).trim()
    if (HEX_OID_RE.test(raw)) branchTreeOid = raw
  } catch {
    branchTreeOid = ''
  }

  for (const cmpBase of comparisonBases) {
    if (!cmpBase) continue

    // 1. Direct commit ancestry
    try {
      exec('git', ['merge-base', '--is-ancestor', branch, cmpBase], { cwd: repoRoot, env })
      return true
    } catch {
      // Continue to deeper equivalence checks
    }

    // Resolve comparison base tree OID once for checks #2 and #4
    let baseTreeOid = ''
    try {
      const raw = exec('git', ['rev-parse', '--verify', '--quiet', `${cmpBase}^{tree}`], {
        cwd: repoRoot,
        env
      }).trim()
      if (HEX_OID_RE.test(raw)) baseTreeOid = raw
    } catch {
      baseTreeOid = ''
    }

    // 2. Exact tree equality
    if (branchTreeOid && baseTreeOid && branchTreeOid === baseTreeOid) {
      return true
    }

    // 3. Linear `git cherry` patch-ID check (when branch has no local merges)
    try {
      const localMerges = exec('git', ['rev-list', '--merges', `${cmpBase}..${branch}`], {
        cwd: repoRoot,
        env
      }).trim()
      if (localMerges.length === 0) {
        const cherryOut = exec('git', ['cherry', cmpBase, branch], {
          cwd: repoRoot,
          env
        }).trim()
        const hasUnappliedCommit = cherryOut
          .split(/\r?\n/)
          .some((line) => line.trim().startsWith('+ '))
        if (!hasUnappliedCommit) {
          return true
        }
      }
    } catch {
      // Fall through to 3-way squash-merge check
    }

    // 4. Read-only 3-way `git merge-tree --write-tree` squash-merge equivalence
    if (baseTreeOid) {
      try {
        const mergeTreeOut = exec(
          'git',
          ['merge-tree', '--write-tree', cmpBase, branch],
          { cwd: repoRoot, env }
        ).trim()
        const mergedTreeOid = mergeTreeOut.split(/\r?\n/)[0]?.trim() ?? ''
        if (HEX_OID_RE.test(mergedTreeOid) && mergedTreeOid === baseTreeOid) {
          return true
        }
      } catch {
        // Conflicts or Git < 2.38 or mock exec -> fail closed (preserve branch)
      }
    }
  }

  return false
}

export interface PruneRemoteGarbageBranchesOptions {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  repoRoot: string
  mainBranch: string
  devBranch: string
  hotfixBranch: string | null
  releaseStem?: string
  dependabotPoolBranch?: string | null
  activeLocalBranch?: string
  exec: ExecRunner
  env: NodeJS.ProcessEnv
  log?: (line: string) => void
}

export interface PruneRemoteGarbageBranchesResult {
  deletedRemoteBranches: string[]
  mergedPrHeadShaByRef: Map<string, Set<string>>
}

function normalizeTitleKey(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function deriveExpectedBranchesFromIssueTitle(
  rawTitle: string,
  issueNumber?: number
): string[] {
  const title = String(rawTitle ?? '').trim()
  const out: string[] = []
  const m = title.match(/^([a-z][a-z0-9-]*)(?:\(([a-z0-9._-]{1,32})\))?(!)?:\s+(.+)$/i)
  if (!m) return out
  const type = (m[1] ?? '').toLowerCase()
  const scope = (m[2] ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  const breaking = Boolean(m[3])
  const description = (m[4] ?? '').trim()
  const slug = description
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56)
    .replace(/-+$/g, '')
  if (!type || !slug) return out

  const prefix = breaking ? `${type}-breaking` : type
  const candidates = [
    `${prefix}/${slug}`,
    ...(scope ? [`${prefix}/${scope}/${slug}`] : []),
    `${type}/${slug}`
  ]
  for (const base of candidates) {
    out.push(base)
    if (typeof issueNumber === 'number' && Number.isSafeInteger(issueNumber) && issueNumber >= 1) {
      out.push(`${base}-${issueNumber}`)
    }
  }
  return out
}

/**
 * Safely identifies and deletes remote garbage branches on `origin` while strictly protecting:
 * - Standing governance branches (`main`, `dev`, `chore/dependabot`)
 * - Any branch with an OPEN Pull Request (including active `release/v*` staging PRs & Dependabot PRs)
 * - Any branch matching an OPEN GitHub Issue title
 * - Any branch with unmerged commits that has not been merged via PR
 *
 * Deletes remote branches that have 0 open PRs & 0 open matching Issues when:
 * 1. A closed `MERGED` PR exists whose `head.sha` matches the remote branch tip SHA.
 * 2. It is a `release/v<ver>` or `hotfix/v<ver>` branch whose SemVer tag `v<ver>` is already released (`<= latestTag`).
 * 3. It is already an ancestor of `origin/<devBranch>` or `origin/<mainBranch>` (`0` unique commits ahead).
 */
export async function pruneRemoteGarbageBranches(
  options: PruneRemoteGarbageBranchesOptions
): Promise<PruneRemoteGarbageBranchesResult> {
  const {
    client,
    repoPath,
    repoRoot,
    mainBranch,
    devBranch,
    hotfixBranch,
    dependabotPoolBranch,
    activeLocalBranch,
    exec,
    env
  } = options
  const log = options.log ?? (() => {})
  const releaseStem = (options.releaseStem || 'release').replace(/\/+$/, '')
  const deletedRemoteBranches: string[] = []
  const mergedPrHeadShaByRef = new Map<string, Set<string>>()

  const standingRemoteSet = new Set(
    [mainBranch, devBranch, dependabotPoolBranch ?? ''].filter(Boolean)
  )

  const openPrHeadRefs = new Set<string>()
  const openPrsRes = await client.request<
    Array<{ head?: { ref?: unknown } | null }>
  >(`${repoPath}/pulls?state=open&per_page=100`)
  if (!openPrsRes.ok || !Array.isArray(openPrsRes.data)) {
    // Fail closed if open PRs cannot be inspected
    return { deletedRemoteBranches, mergedPrHeadShaByRef }
  }
  for (const pr of openPrsRes.data) {
    const ref = typeof pr?.head?.ref === 'string' ? pr.head.ref.trim() : ''
    if (ref) openPrHeadRefs.add(ref)
  }

  const openIssueTitles = new Set<string>()
  const openIssueProtectedBranches = new Set<string>()
  const openIssuesRes = await listOpenRepositoryIssues(client, repoPath, 3)
  if (!openIssuesRes.ok) {
    // Fail closed if open Issues cannot be inspected
    return { deletedRemoteBranches, mergedPrHeadShaByRef }
  }
  for (const issue of openIssuesRes.items) {
    const rawTitle = typeof issue?.title === 'string' ? issue.title : ''
    const t = normalizeTitleKey(rawTitle)
    if (t) openIssueTitles.add(t)
    const issueNum = typeof issue?.number === 'number' ? issue.number : undefined
    for (const candidateBranch of deriveExpectedBranchesFromIssueTitle(rawTitle, issueNum)) {
      openIssueProtectedBranches.add(candidateBranch)
    }
  }

  const closedPrsRes = await client.request<
    Array<{ merged_at?: unknown; head?: { ref?: unknown; sha?: unknown } | null }>
  >(`${repoPath}/pulls?state=closed&per_page=100`)
  if (closedPrsRes.ok && Array.isArray(closedPrsRes.data)) {
    for (const pr of closedPrsRes.data) {
      if (!pr?.merged_at) continue
      const ref = typeof pr?.head?.ref === 'string' ? pr.head.ref.trim() : ''
      const sha = typeof pr?.head?.sha === 'string' ? pr.head.sha.trim() : ''
      if (ref && HEX_OID_RE.test(sha)) {
        const set = mergedPrHeadShaByRef.get(ref) ?? new Set<string>()
        set.add(sha)
        mergedPrHeadShaByRef.set(ref, set)
      }
    }
  }

  let localTags: string[] = []
  try {
    localTags = exec('git', ['tag', '--list', 'v*'], { cwd: repoRoot, env })
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean)
  } catch {
    localTags = []
  }
  const tagSet = new Set(localTags)
  const latestTag = findLatestReleaseTag(localTags)

  let remoteLines = ''
  try {
    remoteLines = exec(
      'git',
      ['for-each-ref', '--format=%(refname:short)|%(objectname)', 'refs/remotes/origin'],
      { cwd: repoRoot, env }
    )
  } catch {
    return { deletedRemoteBranches, mergedPrHeadShaByRef }
  }

  const hasOriginDev = remoteLines
    .split(/\r?\n/)
    .some((l) => l.startsWith(`origin/${devBranch}|`))
  const hasOriginMain = remoteLines
    .split(/\r?\n/)
    .some((l) => l.startsWith(`origin/${mainBranch}|`))

  const isAlreadyAncestorOfStanding = (remoteRef: string): boolean => {
    const bases = [
      ...(hasOriginDev ? [`refs/remotes/origin/${devBranch}`] : []),
      ...(hasOriginMain ? [`refs/remotes/origin/${mainBranch}`] : [])
    ]
    for (const base of bases) {
      try {
        exec('git', ['merge-base', '--is-ancestor', remoteRef, base], { cwd: repoRoot, env })
        return true
      } catch {
        // Try next base
      }
    }
    return false
  }

  const isAlreadyReleasedEphemeral = (branchName: string): boolean => {
    const extractVer = (): string | null => {
      if (branchName.startsWith(`${releaseStem}/v`)) {
        return branchName.slice(`${releaseStem}/v`.length)
      }
      if (hotfixBranch && branchName.startsWith(`${hotfixBranch}/v`)) {
        return branchName.slice(`${hotfixBranch}/v`.length)
      }
      return null
    }
    const ver = extractVer()
    if (!ver) return false
    const parsed = parseReleaseSemver(ver)
    if (!parsed) return false
    if (tagSet.has(`v${parsed.version}`)) return true
    if (latestTag && compareReleaseSemver(parsed, latestTag) <= 0) return true
    return false
  }

  for (const rawLine of remoteLines.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const [fullShort = '', remoteSha = ''] = trimmed.split('|')
    if (!fullShort.startsWith('origin/') || fullShort === 'origin/HEAD') continue
    const branchName = fullShort.slice('origin/'.length)
    if (
      !branchName ||
      standingRemoteSet.has(branchName) ||
      openPrHeadRefs.has(branchName)
    ) {
      continue
    }

    // Protect active local branch if it is NOT proven merged via PR
    const mergedShas = mergedPrHeadShaByRef.get(branchName)
    const isMergedPrTip = Boolean(mergedShas && remoteSha && mergedShas.has(remoteSha))
    if (branchName === activeLocalBranch && !isMergedPrTip) {
      continue
    }

    const derivedTitle = normalizeTitleKey(deriveCommitTitleFromBranch(branchName))
    const hasMatchingOpenIssue =
      openIssueProtectedBranches.has(branchName) ||
      Boolean(derivedTitle && openIssueTitles.has(derivedTitle))
    if (hasMatchingOpenIssue && !isMergedPrTip) {
      continue
    }

    const isStaleReleasedEphemeral = isAlreadyReleasedEphemeral(branchName)
    const isEmptyOrMergedAncestor = isAlreadyAncestorOfStanding(`refs/remotes/origin/${branchName}`)

    if (!isMergedPrTip && !isStaleReleasedEphemeral && !isEmptyOrMergedAncestor) {
      continue
    }

    // Verify remote ref SHA on GitHub right before deleting (prevents racing a fresh push!)
    const liveRefRes = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(branchName)}`
    )
    if (!liveRefRes.ok) continue
    const liveSha =
      typeof liveRefRes.data?.object?.sha === 'string' ? liveRefRes.data.object.sha.trim() : ''
    if (!liveSha || (remoteSha && liveSha !== remoteSha)) continue

    const delRes = await client.request(
      `${repoPath}/git/refs/heads/${encodeRefPath(branchName)}`,
      { method: 'DELETE' }
    )
    if (delRes.ok || delRes.status === 404) {
      deletedRemoteBranches.push(branchName)
      log(`Pruned stale remote branch 'origin/${branchName}'.`)
      try {
        exec('git', ['update-ref', '-d', `refs/remotes/origin/${branchName}`], {
          cwd: repoRoot,
          env
        })
      } catch {
        // Non-fatal local remote-tracking ref cleanup
      }
    }
  }

  return { deletedRemoteBranches, mergedPrHeadShaByRef }
}
