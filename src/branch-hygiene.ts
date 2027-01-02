/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { rmSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import type { ExecRunner } from './git.js'
import type { Prompter } from './prompts.js'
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
  const m = title.match(/^([a-z][a-z0-9-]*)(?:\(([a-z0-9][a-z0-9._-]{0,31})\))?(!)?:\s+(.+)$/i)
  if (!m) return out
  const type = (m[1] ?? '').toLowerCase()
  const scope = (m[2] ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  const canonicalScopeSlug = scope.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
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
  const scopeVariants = Array.from(new Set([scope, canonicalScopeSlug].filter(Boolean)))
  const candidates = [
    `${prefix}/${slug}`,
    ...scopeVariants.map((s) => `${prefix}/${s}/${slug}`),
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
  let releaseStem = options.releaseStem || 'release'
  while (releaseStem.endsWith('/')) {
    releaseStem = releaseStem.slice(0, -1)
  }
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

    // Preserve any branch (including already-released ephemeral branches) that still has unique unmerged commits not yet contained in standing base.
    const isContainedReleasedEphemeral = isStaleReleasedEphemeral && isEmptyOrMergedAncestor
    if (!isMergedPrTip && !isContainedReleasedEphemeral && !isEmptyOrMergedAncestor) {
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

export type StashOriginKind = 'eggy-conflict' | 'eggy-parked' | 'eggy-auto' | 'manual'

export interface InspectedStashEntry {
  index: number
  selector: string
  oid: string
  baseOid: string
  indexOid: string | null
  untrackedOid: string | null
  createdAtUnix: number
  subject: string
  originKind: StashOriginKind
  changedFiles: string[]
  redundant: boolean
  redundantIn: string | null
}

export interface RepositoryStashSummary {
  stashCount: number
  eggyAutoStashCount: number
  conflictAutoStashCount: number
  parkedAutoStashCount: number
  manualStashCount: number
  redundantStashCount: number
}

const EGGY_STASH_SUBJECT_RE =
  /(?:^|:\s*)(?:eggy:\s*(?:auto-stash|sync auto-stash|hotfix auto-stash|post-merge auto-stash)|eggy-(?:commit-post-sync|create-auto-stash))/i
const EMPTY_TREE_OIDS = new Set([
  '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321'
])

export function classifyStashOriginKind(subject: string): StashOriginKind {
  const trimmed = String(subject ?? '').trim()
  if (!EGGY_STASH_SUBJECT_RE.test(trimmed)) {
    return 'manual'
  }
  if (/\[no-carry\]|\(no-carry\)/i.test(trimmed)) {
    return 'eggy-parked'
  }
  if (/\[conflict\]|\(conflict\)/i.test(trimmed)) {
    return 'eggy-conflict'
  }
  return 'eggy-auto'
}

export function summarizeRepositoryStashes(
  entries: readonly InspectedStashEntry[]
): RepositoryStashSummary {
  let eggyAutoStashCount = 0
  let conflictAutoStashCount = 0
  let parkedAutoStashCount = 0
  let manualStashCount = 0
  let redundantStashCount = 0
  for (const entry of entries) {
    if (entry.redundant) redundantStashCount += 1
    if (entry.originKind === 'manual') {
      manualStashCount += 1
    } else {
      eggyAutoStashCount += 1
      if (entry.originKind === 'eggy-parked') {
        parkedAutoStashCount += 1
      } else {
        conflictAutoStashCount += 1
      }
    }
  }
  return {
    stashCount: entries.length,
    eggyAutoStashCount,
    conflictAutoStashCount,
    parkedAutoStashCount,
    manualStashCount,
    redundantStashCount
  }
}

function readVerifiedTreeOid(
  repoRoot: string,
  refExpr: string,
  exec: ExecRunner,
  env: NodeJS.ProcessEnv
): string {
  try {
    const raw = exec('git', ['rev-parse', '--verify', '--quiet', `${refExpr}^{tree}`], {
      cwd: repoRoot,
      env
    }).trim()
    return HEX_OID_RE.test(raw) ? raw : ''
  } catch {
    return ''
  }
}

function parseNulLsTreeRecords(
  raw: string
): Array<{ mode: string; type: string; oid: string; path: string }> {
  const out: Array<{ mode: string; type: string; oid: string; path: string }> = []
  for (const chunk of raw.split('\0')) {
    if (!chunk) continue
    const tabIdx = chunk.indexOf('\t')
    if (tabIdx <= 0) continue
    const meta = chunk.slice(0, tabIdx).trim().split(/\s+/)
    const filePath = chunk.slice(tabIdx + 1)
    if (meta.length < 3 || !filePath) continue
    out.push({
      mode: meta[0] ?? '',
      type: meta[1] ?? '',
      oid: meta[2] ?? '',
      path: filePath
    })
  }
  return out
}

export interface StashRedundancyCheckOptions {
  repoRoot: string
  stashOid: string
  baseOid: string
  indexOid: string | null
  untrackedOid: string | null
  targetRefs: readonly string[]
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}

/**
 * 3-Parent Cryptographic Redundancy Proof (`S` working tree, `S^2` staged index, `S^3` untracked/all).
 * Returns `{ redundant: true, redundantIn }` if and ONLY if 100% of tracked edits, staged-only edits,
 * deletions, file permission modes, AND untracked/ignored files in the stash are already identically
 * present in at least one standing target ref (read-only; never mutates working tree or index).
 */
export function isStashMathematicallyRedundant(
  options: StashRedundancyCheckOptions
): { redundant: boolean; redundantIn: string | null } {
  const { repoRoot, stashOid, baseOid, indexOid, untrackedOid, targetRefs, exec, env } = options
  if (!HEX_OID_RE.test(stashOid) || !HEX_OID_RE.test(baseOid)) {
    return { redundant: false, redundantIn: null }
  }

  const baseTreeOid = readVerifiedTreeOid(repoRoot, baseOid, exec, env)
  const workTreeOid = readVerifiedTreeOid(repoRoot, stashOid, exec, env)
  if (!baseTreeOid || !workTreeOid) {
    return { redundant: false, redundantIn: null }
  }
  const indexTreeOid = indexOid ? readVerifiedTreeOid(repoRoot, indexOid, exec, env) : baseTreeOid
  if (indexOid && !indexTreeOid) {
    return { redundant: false, redundantIn: null }
  }

  let untrackedEntries: Array<{ mode: string; type: string; oid: string; path: string }> = []
  if (untrackedOid && HEX_OID_RE.test(untrackedOid)) {
    const untrackedTreeOid = readVerifiedTreeOid(repoRoot, untrackedOid, exec, env)
    if (!untrackedTreeOid) {
      return { redundant: false, redundantIn: null }
    }
    if (!EMPTY_TREE_OIDS.has(untrackedTreeOid)) {
      try {
        const rawUntracked = exec('git', ['ls-tree', '-r', '-z', untrackedOid], {
          cwd: repoRoot,
          env
        })
        untrackedEntries = parseNulLsTreeRecords(rawUntracked)
      } catch {
        return { redundant: false, redundantIn: null }
      }
    }
  }

  for (const targetRef of targetRefs) {
    if (!targetRef) continue
    const targetTreeOid = readVerifiedTreeOid(repoRoot, targetRef, exec, env)
    if (!targetTreeOid) continue

    // 1. Working tree commit (`S`) 3-way merge-tree equivalence
    if (workTreeOid !== baseTreeOid) {
      try {
        const out = exec(
          'git',
          ['merge-tree', '--write-tree', `--merge-base=${baseOid}`, targetRef, stashOid],
          { cwd: repoRoot, env }
        ).trim()
        const mergedTree = out.split(/\r?\n/)[0]?.trim() ?? ''
        if (!HEX_OID_RE.test(mergedTree) || mergedTree !== targetTreeOid) {
          continue
        }
      } catch {
        continue
      }
    }

    // 2. Staged index commit (`S^2`) 3-way merge-tree equivalence (protects staged-only divergence)
    if (indexOid && indexTreeOid !== baseTreeOid && indexTreeOid !== workTreeOid) {
      try {
        const out = exec(
          'git',
          ['merge-tree', '--write-tree', `--merge-base=${baseOid}`, targetRef, indexOid],
          { cwd: repoRoot, env }
        ).trim()
        const mergedIdxTree = out.split(/\r?\n/)[0]?.trim() ?? ''
        if (!HEX_OID_RE.test(mergedIdxTree) || mergedIdxTree !== targetTreeOid) {
          continue
        }
      } catch {
        continue
      }
    }

    // 3. Untracked / `--all` commit (`S^3`) exact mode + blob OID inclusion inside committed `targetRef`
    let untrackedAllMatched = true
    for (const item of untrackedEntries) {
      if (item.type !== 'blob' || !HEX_OID_RE.test(item.oid)) {
        untrackedAllMatched = false
        break
      }
      try {
        const targetRaw = exec('git', ['ls-tree', '-z', targetRef, '--', item.path], {
          cwd: repoRoot,
          env
        })
        const matched = parseNulLsTreeRecords(targetRaw).find(
          (t) =>
            t.path === item.path &&
            t.type === 'blob' &&
            t.mode === item.mode &&
            t.oid === item.oid
        )
        if (!matched) {
          untrackedAllMatched = false
          break
        }
      } catch {
        untrackedAllMatched = false
        break
      }
    }
    if (!untrackedAllMatched) {
      continue
    }

    return { redundant: true, redundantIn: targetRef }
  }

  return { redundant: false, redundantIn: null }
}

function collectStashChangedFiles(
  repoRoot: string,
  baseOid: string,
  stashOid: string,
  untrackedOid: string | null,
  exec: ExecRunner,
  env: NodeJS.ProcessEnv
): string[] {
  const files = new Set<string>()
  try {
    const rawTracked = exec('git', ['diff', '--name-only', '-z', baseOid, stashOid], {
      cwd: repoRoot,
      env
    })
    for (const p of rawTracked.split('\0')) {
      if (p) files.add(p)
    }
  } catch {
    // Non-fatal
  }
  if (untrackedOid && HEX_OID_RE.test(untrackedOid)) {
    try {
      const rawUntracked = exec('git', ['ls-tree', '-r', '--name-only', '-z', untrackedOid], {
        cwd: repoRoot,
        env
      })
      for (const p of rawUntracked.split('\0')) {
        if (p) files.add(p)
      }
    } catch {
      // Non-fatal
    }
  }
  return [...files]
}

export interface InspectRepositoryStashesOptions {
  repoRoot: string
  mainBranch: string
  devBranch: string
  extraTargetRefs?: readonly string[]
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}

export function inspectRepositoryStashes(
  options: InspectRepositoryStashesOptions
): InspectedStashEntry[] {
  const { repoRoot, mainBranch, devBranch, exec, env } = options
  try {
    const top = exec('git', ['rev-parse', '--verify', '--quiet', 'refs/stash'], {
      cwd: repoRoot,
      env
    }).trim()
    if (!HEX_OID_RE.test(top)) return []
  } catch {
    return []
  }

  let rawList = ''
  try {
    rawList = exec(
      'git',
      ['log', '-g', '--format=%H%x1f%gd%x1f%P%x1f%ct%x1f%gs%x1e', 'refs/stash'],
      { cwd: repoRoot, env }
    )
  } catch {
    return []
  }

  const standingRemoteRefs: string[] = []
  for (const candidate of [
    `refs/remotes/origin/${devBranch}`,
    `refs/remotes/origin/${mainBranch}`,
    ...(options.extraTargetRefs ?? [])
  ]) {
    if (!candidate || standingRemoteRefs.includes(candidate)) continue
    try {
      const sha = exec('git', ['rev-parse', '--verify', '--quiet', candidate], {
        cwd: repoRoot,
        env
      }).trim()
      if (HEX_OID_RE.test(sha)) {
        standingRemoteRefs.push(candidate)
      }
    } catch {
      // Ref absent
    }
  }

  const entries: InspectedStashEntry[] = []
  const records = rawList.split('\x1e')
  let idx = 0
  for (const rec of records) {
    const lines = rec
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    const payloadLine = lines.find((l) => l.includes('\x1f'))
    if (!payloadLine) continue
    const [oid = '', rawSelector = '', parentsRaw = '', ctRaw = '0', subject = ''] =
      payloadLine.split('\x1f')
    if (!HEX_OID_RE.test(oid)) continue
    const parents = parentsRaw.trim().split(/\s+/).filter((p) => HEX_OID_RE.test(p))
    const baseOid = parents[0] ?? ''
    const indexOid = parents[1] ?? null
    const untrackedOid = parents[2] ?? null
    const selectorMatch = rawSelector.match(/stash@\{(\d+)\}/)
    const parsedIndex = selectorMatch ? Number.parseInt(selectorMatch[1] ?? String(idx), 10) : idx
    const selector = `stash@{${parsedIndex}}`
    const createdAtUnix = Number.parseInt(ctRaw, 10) || 0
    const originKind = classifyStashOriginKind(subject)
    const changedFiles = baseOid
      ? collectStashChangedFiles(repoRoot, baseOid, oid, untrackedOid, exec, env)
      : []
    const red =
      baseOid && standingRemoteRefs.length > 0
        ? isStashMathematicallyRedundant({
            repoRoot,
            stashOid: oid,
            baseOid,
            indexOid,
            untrackedOid,
            targetRefs: standingRemoteRefs,
            exec,
            env
          })
        : { redundant: false, redundantIn: null }
    const friendlyRedundantIn = red.redundantIn
      ? red.redundantIn.replace(/^refs\/remotes\//, '')
      : null

    entries.push({
      index: parsedIndex,
      selector,
      oid,
      baseOid,
      indexOid,
      untrackedOid,
      createdAtUnix,
      subject: subject.trim(),
      originKind,
      changedFiles,
      redundant: red.redundant,
      redundantIn: friendlyRedundantIn
    })
    idx += 1
  }

  return entries
}

export function findStashSelectorByOid(options: {
  repoRoot: string
  oid: string
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}): string | null {
  const { repoRoot, oid, exec, env } = options
  if (!HEX_OID_RE.test(oid)) return null
  try {
    const raw = exec('git', ['log', '-g', '--format=%H%x1f%gd%x1e', 'refs/stash'], {
      cwd: repoRoot,
      env
    })
    for (const rec of raw.split('\x1e')) {
      const line = rec
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.includes('\x1f'))
      if (!line) continue
      const [entryOid = '', rawSelector = ''] = line.split('\x1f')
      if (entryOid.toLowerCase() === oid.toLowerCase()) {
        const m = rawSelector.match(/stash@\{\d+\}/)
        return m ? m[0] : rawSelector.trim() || null
      }
    }
  } catch {
    return null
  }
  return null
}

export function dropStashVerifiedByOid(options: {
  repoRoot: string
  selector: string
  expectedOid: string
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}): boolean {
  const { repoRoot, selector, expectedOid, exec, env } = options
  if (!/^stash@\{\d+\}$/.test(selector) || !HEX_OID_RE.test(expectedOid)) {
    return false
  }
  try {
    const liveOid = exec('git', ['rev-parse', '--verify', '--quiet', selector], {
      cwd: repoRoot,
      env
    }).trim()
    if (!liveOid || liveOid.toLowerCase() !== expectedOid.toLowerCase()) {
      return false
    }
    exec('git', ['stash', 'drop', selector], { cwd: repoRoot, env })
    return true
  } catch {
    return false
  }
}

export interface PruneRedundantStashesOptions {
  repoRoot: string
  mainBranch: string
  devBranch: string
  includeManual?: boolean
  dryRun?: boolean
  exec: ExecRunner
  env: NodeJS.ProcessEnv
  log?: (line: string) => void
}

export interface PruneRedundantStashesResult {
  pruned: InspectedStashEntry[]
  remaining: InspectedStashEntry[]
}

/**
 * TOCTOU-safe, reverse-order redundant stash sweeper.
 * By default (`includeManual: false`), automatically drops ONLY Eggy-managed stashes
 * mathematically proven 100% redundant in `origin/<dev>` or `origin/<main>`.
 * When `includeManual: true` (e.g. `eggy sync --clean` / `eggy stash clean`), also drops
 * manual stashes proven 100% redundant — NEVER dropping any stash with unique unmerged work.
 */
export function pruneRedundantStashes(
  options: PruneRedundantStashesOptions
): PruneRedundantStashesResult {
  const { repoRoot, mainBranch, devBranch, exec, env } = options
  const includeManual = Boolean(options.includeManual)
  const dryRun = Boolean(options.dryRun)
  const log = options.log ?? (() => {})

  const all = inspectRepositoryStashes({ repoRoot, mainBranch, devBranch, exec, env })
  if (all.length === 0) {
    return { pruned: [], remaining: [] }
  }

  const candidates = all
    .filter((entry) => entry.redundant && (includeManual || entry.originKind !== 'manual'))
    .sort((a, b) => b.index - a.index)

  const prunedOids = new Set<string>()
  const pruned: InspectedStashEntry[] = []

  for (const entry of candidates) {
    if (dryRun) {
      prunedOids.add(entry.oid)
      pruned.push(entry)
      continue
    }
    const dropped = dropStashVerifiedByOid({
      repoRoot,
      selector: entry.selector,
      expectedOid: entry.oid,
      exec,
      env
    })
    if (dropped) {
      prunedOids.add(entry.oid)
      pruned.push(entry)
      log(
        `Pruned redundant stash '${entry.selector}' (${entry.subject}; 100% already in ${entry.redundantIn ?? `origin/${devBranch}`}).`
      )
    }
  }

  const remaining = dryRun
    ? all.filter((e) => !prunedOids.has(e.oid))
    : inspectRepositoryStashes({ repoRoot, mainBranch, devBranch, exec, env })

  return { pruned, remaining }
}

export interface ManagedStashPushResult {
  created: boolean
  oid: string
  message: string
}

export function pushManagedEggyStash(options: {
  repoRoot: string
  message: string
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}): ManagedStashPushResult {
  const { repoRoot, message, exec, env } = options
  const readTop = (): string => {
    try {
      const raw = exec('git', ['rev-parse', '--verify', '--quiet', 'refs/stash'], {
        cwd: repoRoot,
        env
      }).trim()
      return HEX_OID_RE.test(raw) ? raw : ''
    } catch {
      return ''
    }
  }
  const beforeOid = readTop()
  exec('git', ['stash', 'push', '--include-untracked', '-m', message], { cwd: repoRoot, env })
  const afterOid = readTop()
  const created = Boolean(afterOid && afterOid !== beforeOid)
  return { created, oid: created ? afterOid : '', message }
}

export function markManagedStashConflict(options: {
  repoRoot: string
  oid: string
  originalMessage: string
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}): { selector: string | null; message: string } {
  const { repoRoot, oid, originalMessage, exec, env } = options
  let cleanMsg = originalMessage.trim()
  const lowerCleanMsg = cleanMsg.toLowerCase()
  if (lowerCleanMsg.endsWith('[conflict]')) {
    cleanMsg = cleanMsg.slice(0, -'[conflict]'.length).trimEnd()
  } else if (lowerCleanMsg.endsWith('[no-carry]')) {
    cleanMsg = cleanMsg.slice(0, -'[no-carry]'.length).trimEnd()
  }
  const conflictMsg = `${cleanMsg} [conflict]`
  const currentSelector = findStashSelectorByOid({ repoRoot, oid, exec, env })
  if (!currentSelector) {
    return { selector: null, message: conflictMsg }
  }
  const match = currentSelector.match(/^stash@\{(\d+)\}$/)
  const oldIndex = match ? Number.parseInt(match[1] ?? '0', 10) : 0
  try {
    // Store first so `oid` is NEVER unreachable even for 1 microsecond, then drop shifted old slot
    exec('git', ['stash', 'store', '-m', conflictMsg, oid], { cwd: repoRoot, env })
    const shiftedOldSelector = `stash@{${oldIndex + 1}}`
    dropStashVerifiedByOid({
      repoRoot,
      selector: shiftedOldSelector,
      expectedOid: oid,
      exec,
      env
    })
    return { selector: 'stash@{0}', message: conflictMsg }
  } catch {
    return { selector: currentSelector, message: originalMessage }
  }
}

export type RestoreManagedStashOutcome =
  | 'applied'
  | 'dropped-redundant'
  | 'parked-conflict'
  | 'conflict-in-working-tree'
  | 'discarded-by-user'
  | 'missing'

export interface RestoreManagedStashResult {
  outcome: RestoreManagedStashOutcome
  selector: string | null
  message: string
  conflictingFiles: string[]
  errorMessage?: string
}

/**
 * 3-Stage Exact-SHA Managed Stash Restore:
 *  Stage 1: `stash apply --index` (fallback `stash apply`) + OID-verified `stash drop`
 *  Stage 2: On conflict, reset clean target HEAD & prove 3-parent mathematical redundancy -> auto-drop if 100% redundant
 *  Stage 3: Real non-redundant conflict -> tag `[conflict]`; if interactive TTY + prompter, offer Keep / Resolve Now / Discard
 */
export async function restoreManagedEggyStash(options: {
  repoRoot: string
  oid: string
  message: string
  mainBranch: string
  devBranch: string
  targetBranch: string
  prompter?: Prompter
  isInteractiveTty?: boolean
  exec: ExecRunner
  env: NodeJS.ProcessEnv
  log?: (line: string) => void
}): Promise<RestoreManagedStashResult> {
  const { repoRoot, oid, message, mainBranch, devBranch, targetBranch, exec, env } = options
  const log = options.log ?? (() => {})
  const selector = findStashSelectorByOid({ repoRoot, oid, exec, env })
  if (!selector) {
    return { outcome: 'missing', selector: null, message, conflictingFiles: [] }
  }

  const listUntrackedPaths = (): string[] => {
    try {
      return exec('git', ['ls-files', '--others', '--exclude-standard', '-z'], {
        cwd: repoRoot,
        env
      })
        .split('\0')
        .filter(Boolean)
    } catch {
      return []
    }
  }
  const preExistingUntracked = new Set(listUntrackedPaths())
  const cleanNewlyCreatedUntracked = (): void => {
    const absRoot = resolve(repoRoot)
    for (const relPath of listUntrackedPaths()) {
      if (preExistingUntracked.has(relPath)) continue
      const targetAbs = resolve(absRoot, relPath)
      const rel = relative(absRoot, targetAbs)
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue
      try {
        rmSync(targetAbs, { force: true })
      } catch {
        // Best-effort cleanup of half-applied untracked stash entry
      }
    }
  }

  // Stage 1: Clean apply + OID-verified drop
  let applyErr: unknown = null
  let appliedClean = false
  try {
    exec('git', ['stash', 'apply', '--index', selector], { cwd: repoRoot, env })
    appliedClean = true
  } catch {
    try {
      exec('git', ['reset', '--hard', 'HEAD'], { cwd: repoRoot, env })
    } catch {
      // Best-effort cleanup before retry without --index
    }
    cleanNewlyCreatedUntracked()
    try {
      exec('git', ['stash', 'apply', selector], { cwd: repoRoot, env })
      appliedClean = true
    } catch (err) {
      applyErr = err
      appliedClean = false
    }
  }

  if (appliedClean) {
    dropStashVerifiedByOid({ repoRoot, selector, expectedOid: oid, exec, env })
    return { outcome: 'applied', selector: null, message, conflictingFiles: [] }
  }

  // Stage 2: Clean half-applied conflict markers & check 3-parent mathematical redundancy against HEAD / standing remotes
  try {
    exec('git', ['reset', '--hard', 'HEAD'], { cwd: repoRoot, env })
  } catch {
    // Best-effort reset
  }
  cleanNewlyCreatedUntracked()

  const inspected = inspectRepositoryStashes({
    repoRoot,
    mainBranch,
    devBranch,
    extraTargetRefs: ['HEAD'],
    exec,
    env
  }).find((s) => s.oid.toLowerCase() === oid.toLowerCase())

  if (inspected?.redundant) {
    dropStashVerifiedByOid({ repoRoot, selector: inspected.selector, expectedOid: oid, exec, env })
    log(
      `Auto-dropped redundant stash '${inspected.selector}' (changes were already applied in '${inspected.redundantIn ?? targetBranch}').`
    )
    return {
      outcome: 'dropped-redundant',
      selector: null,
      message,
      conflictingFiles: []
    }
  }

  // Stage 3: Genuine non-redundant conflict -> tag `[conflict]` & offer Just-In-Time TTY choice
  const conflictingFiles = inspected?.changedFiles ?? []
  const tagged = markManagedStashConflict({
    repoRoot,
    oid,
    originalMessage: message,
    exec,
    env
  })
  const errMsg = applyErr instanceof Error ? applyErr.message : String(applyErr ?? '')

  if (options.isInteractiveTty && options.prompter) {
    const filePreview =
      conflictingFiles.length > 0
        ? ` (${conflictingFiles.slice(0, 4).join(', ')}${conflictingFiles.length > 4 ? `, +${conflictingFiles.length - 4} more` : ''})`
        : ''
    try {
      const choice = await options.prompter.askChoice({
        label: `Auto-stashed changes conflicted onto '${targetBranch}'${filePreview}. How would you like to handle '${tagged.selector ?? selector}'?`,
        choices: ['keep', 'resolve-now', 'discard'] as const,
        defaultValue: 'keep',
        descriptions: {
          keep: "Keep safely in Eggy Stash Inbox (clean working tree; inspect via 'eggy stash')",
          'resolve-now': 'Apply with 3-way conflict markers so you can resolve in your editor now',
          discard: 'Discard obsolete stashed edits permanently'
        }
      })
      if (choice === 'discard') {
        const dropTarget = tagged.selector ?? selector
        dropStashVerifiedByOid({ repoRoot, selector: dropTarget, expectedOid: oid, exec, env })
        return {
          outcome: 'discarded-by-user',
          selector: null,
          message: tagged.message,
          conflictingFiles,
          errorMessage: errMsg
        }
      }
      if (choice === 'resolve-now') {
        const applyTarget = tagged.selector ?? selector
        try {
          exec('git', ['stash', 'apply', applyTarget], { cwd: repoRoot, env })
        } catch {
          // Expected non-zero exit: 3-way conflict markers are now in working tree for editor resolution
        }
        return {
          outcome: 'conflict-in-working-tree',
          selector: applyTarget,
          message: tagged.message,
          conflictingFiles,
          errorMessage: errMsg
        }
      }
    } catch {
      // Fall back to safe 'keep' on Ctrl+C / EOF
    }
  }

  return {
    outcome: 'parked-conflict',
    selector: tagged.selector ?? selector,
    message: tagged.message,
    conflictingFiles,
    errorMessage: errMsg
  }
}
