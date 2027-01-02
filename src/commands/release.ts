/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { existsSync, readFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { join, resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  CODERABBIT_GITHUB_APP_SLUG,
  resolveConfiguredActiveReviewers,
  type ActiveReviewerProvider
} from '../features-preset.js'
import { getReviewerTriggerCommand } from '../scaffolding/reviewer-adapter.js'
import {
  projectHasBackend,
  projectHasWebFrontend,
  validateProjectTypeInput
} from '../shadcn-preset.js'
import {
  checkRequiredCommands,
  defaultExecRunner,
  reinforceLocalBranchLocksAndTrustedHooks,
  validateGitRemoteUrl,
  type ExecRunner
} from '../git.js'
import {
  assertPublicDnsResolution,
  checkOnlineAndApiAvailability,
  createGitHubClient,
  formatUnprotectedRepositoryWarning,
  isGitHubDraftPrPlanRestrictionError,
  isGitHubRulesetPlanRestrictionError,
  isPrivateOrReservedIpAddress,
  listOpenRepositoryIssues,
  parseTimeoutMs,
  type AuthenticatedIdentity,
  type CreatedIssue
} from '../github.js'
import {
  inspectRepositoryStashes,
  isLocalBranchSafelyMerged,
  pruneRedundantStashes,
  pruneRemoteGarbageBranches,
  pruneWorktreesAndReleaseCleanLocks
} from '../branch-hygiene.js'
import { resolveEggyAppPoolClient, syncDependabotPoolWithDev } from './deps.js'
import { selfHealDisabledEggyRulesets } from './ops.js'
import {
  encodeTier3SyncMetaComment,
  isSystemMainToDevSyncBranch,
  parseTier3SyncMetaComment,
  sanitizeReplayedCommitBody
} from '../sync-linear.js'

export { assertPublicDnsResolution, isPrivateOrReservedIpAddress }
import type { Prompter } from '../prompts.js'
import {
  extractVersionedBranchStemInput,
  normalizeOptionalPhoneE164,
  parseRepoTarget,
  resolveMultiEnvDomains,
  validateBranchNameInput
} from './create.js'
import { resolveFourStageCustomDomains } from '../eggy-preset-token.js'
import {
  buildStandardEggyPrDescription,
  detectInProgressGitOperation,
  detectLocalConflicts,
  EXCLUDED_TRIGGER_BOT_LOGINS,
  fetchUniversalPrGateSnapshot,
  isNonBlockingCodeRabbitThread,
  isVerifiedCodeRabbitBotUser,
  loadRepoEggyPushConfig,
  parseGitHubRepoFromRemoteUrl,
  type PushCheckFailure,
  type PushReviewFinding
} from './push.js'

const SEMVER_PART =
  '(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(alpha|beta|rc)\\.(0|[1-9]\\d*))?'
const SEMVER_RE = new RegExp(`^v?${SEMVER_PART}$`)
const RELEASE_BRANCH_RE = new RegExp(`^release/v(${SEMVER_PART})$`)
const STRICT_FQDN_RE =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const TRUSTED_TRIGGER_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

export type PrereleaseChannel = 'alpha' | 'beta' | 'rc'

export interface ParsedReleaseSemver {
  version: string
  major: number
  minor: number
  patch: number
  prereleaseChannel: PrereleaseChannel | null
  prereleaseNumber: number | null
}

export interface ReleaseCommitEntry {
  sha: string
  subject: string
  body: string
  message: string
}

export interface ReleaseVersionPlan {
  previousVersion: string | null
  previousTag: string | null
  nextVersion: string
  nextTag: string
  semver: ParsedReleaseSemver
  bump: 'initial' | 'initial-major' | 'major' | 'minor' | 'patch' | 'prerelease' | 'explicit'
  breakingNotes: string[]
  reason: string
}

export interface ReleaseVerificationSummary {
  mergeCommitVerified: boolean
  tagExists: boolean
  tagPointsToMergeCommit: boolean
  tagVerified: boolean
  releasePublished: boolean
  releaseUrl: string
  releaseNotesSource: 'github-auto-generated' | 'conventional-changelog' | 'existing-release'
  packagePublishConfigured: boolean
  packageWorkflowPresent: boolean
  floatingTagsSynced?: string[]
  deployWorkflowsStatus?: 'passed' | 'skipped'
  healthCheckStatus?: 'passed' | 'skipped'
  healthCheckUrl?: string
}

export interface ReleaseWorkflowOptions {
  cwd?: string
  repo?: string
  mainBranch?: string
  devBranch?: string
  hotfix?: boolean
  breaking?: boolean
  minor?: boolean
  prerelease?: PrereleaseChannel
  explicitVersion?: string
  domain?: string
  confirmToken?: string
  dryRun?: boolean
  draftOnly?: boolean
  stageOnly?: boolean
  readyOnly?: boolean
  /** Explicitly merge straight into `main` in one step (default: false — `eggy release` stages to `stg` & waits for `eggy production`). */
  mergeToMain?: boolean
  /** Explicitly resume gating an already-staged frozen `release/vX.Y.Z` PR without pulling newer `<devBranch>` commits. */
  resume?: boolean
  /** [NOT RECOMMENDED] Sync newer non-breaking `fix` commits from `<devBranch>` into an already-staged `release/vX.Y.Z` branch (breaks release freeze; forbidden on `--hotfix`). */
  syncDev?: boolean
  /** Merge `<mainBranch>` server-side into `<sourceBranch>` when `<sourceBranch>` is behind `<mainBranch>` (e.g. after a hotfix). */
  syncMain?: boolean
  /** Allow cutting a new release branch even if HEAD of `<sourceBranch>` currently reports a failing CI check. */
  allowFailingSource?: boolean
  /** Allow cutting a new release branch even if non-standing remote branches still exist on `origin`. */
  allowDirtyRemote?: boolean
  /** Wait for post-release CD & package GitHub Actions workflows (`*-deploy.yml`, `package.yml`) to complete green. */
  waitDeploy?: boolean
  /** Run post-release HTTPS health check against `<productionUrl>/api/health` (or `healthPath`). */
  healthCheck?: boolean
  /** Custom relative path for post-release HTTPS health check (e.g. `/api/health` or `/healthz`). */
  healthPath?: string
  /** Optional custom fetch implementation for unit-testing HTTPS health probes without real DNS. */
  healthFetch?: typeof globalThis.fetch
  /** Internal flag set by `runProductionWorkflow` so Organization peer-review blocks fail closed on `eggy production`. */
  calledFromProduction?: boolean
  /** Auto-confirm computed release version when `--yes` was explicitly supplied by caller. */
  autoConfirmWhenYes?: boolean
  /** Allow proceeding with `eggy release` / `eggy production` even when unapplied `[conflict]` Eggy auto-stashes remain in `git stash list`. */
  ignoreStashes?: boolean
  waitTimeoutMs?: number
  pollIntervalMs?: number
  timeoutMs?: string | number
  prompter?: Prompter
  isInteractiveTty?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
  sleep?: (ms: number) => Promise<void>
}

export interface ReleaseWorkflowResult {
  status:
    | 'dry-run'
    | 'draft-opened'
    | 'staged-for-uat'
    | 'ready-for-review'
    | 'ready-for-production'
    | 'checks-failed'
    | 'changes-requested'
    | 'released'
  repository: string
  sourceBranch: string
  releaseBranch: string
  mainBranch: string
  devBranch: string
  stagingUrl: string
  productionUrl: string
  hasWebDeployment?: boolean
  awaitingHumanReview?: boolean
  versionPlan: ReleaseVersionPlan
  confirmationMatched: string
  resumedExistingReleasePr: boolean
  commits: Array<{ sha: string; subject: string }>
  issue: CreatedIssue | null
  issueReused: boolean
  pullRequest: {
    number: number
    nodeId: string
    title: string
    body: string
    htmlUrl: string
    draft: boolean
    merged: boolean
    mergedSha: string | null
  } | null
  verification: ReleaseVerificationSummary | null
  devSyncStatus:
    | 'already-synced'
    | 'fast-forwarded'
    | 'linear-replayed'
    | 'conflict-pr-opened'
    | 'merged-pr'
    | 'pr-opened'
    | 'skipped'
  failedChecks: PushCheckFailure[]
  reviewFindings: PushReviewFinding[]
  deletedLocalBranches: string[]
  activeLocalBranch?: string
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

export function formatCommitTitleWithPrNumber(title: string, prNumber: number): string {
  const clean = String(title ?? '').trim()
  if (!Number.isSafeInteger(prNumber) || prNumber < 1) return clean
  const suffix = `(#${prNumber})`
  if (clean.endsWith(suffix)) return clean
  return `${clean} ${suffix}`
}

function randomShortHexNonce(): string {
  const bytes = new Uint8Array(4)
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function buildReplayedLinearCommitMessage(
  rawMessage: unknown,
  author?: { name?: unknown; email?: unknown } | null
): string {
  const cleanMsg = sanitizeReplayedCommitBody(rawMessage)
  const rawName =
    typeof author?.name === 'string' ? author.name.replace(/[\r\n<>]+/g, ' ').trim() : ''
  const rawEmail =
    typeof author?.email === 'string' ? author.email.replace(/[\r\n\s<>]+/g, '').trim() : ''
  if (
    !rawName ||
    !rawEmail ||
    !rawEmail.includes('@') ||
    /^noreply@github\.com$/i.test(rawEmail) ||
    /\[bot\]/i.test(rawName)
  ) {
    return cleanMsg
  }
  if (cleanMsg.toLowerCase().includes(rawEmail.toLowerCase())) {
    return cleanMsg
  }
  return `${cleanMsg}\n\nCo-authored-by: ${rawName} <${rawEmail}>`
}

export interface ZeroCommitCliBranchSyncResult {
  status: 'already-synced' | 'fast-forwarded' | 'linear-replayed' | 'conflict' | 'skipped'
  sha?: string
  replayedCount?: number
  conflictCommitSha?: string
  prefixTipSha?: string
  baseTargetSha?: string
  remainingCommitShas?: string[]
  errorDetail?: string
}

/**
 * 3-Tier Zero-Sync-Commit Branch Synchronizer for `eggy release` & `eggy production`:
 * - Tier 1 (`targetBranch` has 0 unique commits ahead of `baseSha`): Atomic Fast-Forward (`SHA(target) === baseSha`, 0 diff).
 * - Tier 2 (`targetBranch` has parallel unreleased commits): Computes exact 3-way merged trees on an ephemeral `__eggy-sync-tmp-*` scratch ref, mints 1-parent linear GitHub GPG-signed (`Verified`) commits directly on top of `baseSha`, and CAS-updates `targetBranch` with ZERO synthetic `chore: sync` merge commits.
 * - Tier 3 (HTTP 409 line-level conflict): Returns `{ status: 'conflict' }` safely without overwriting any commit.
 */
export async function inspectRemoteTagSignature(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  tagName: string
  expectedCommitSha: string
}): Promise<{ tagExists: boolean; tagPointsToMergeCommit: boolean; tagVerified: boolean }> {
  const tagRefRes = await options.client.request<{ object?: { type?: unknown; sha?: unknown } }>(
    `${options.repoPath}/git/ref/tags/${encodeRefPath(options.tagName)}`
  )
  if (!tagRefRes.ok || typeof tagRefRes.data?.object?.sha !== 'string') {
    return { tagExists: false, tagPointsToMergeCommit: false, tagVerified: false }
  }
  const objType = String(tagRefRes.data.object.type || '')
  const objSha = tagRefRes.data.object.sha
  if (objType === 'tag') {
    const tagObjRes = await options.client.request<{
      object?: { sha?: unknown }
      verification?: { verified?: unknown }
    }>(`${options.repoPath}/git/tags/${encodeURIComponent(objSha)}`)
    if (tagObjRes.ok && tagObjRes.data) {
      return {
        tagExists: true,
        tagPointsToMergeCommit: tagObjRes.data.object?.sha === options.expectedCommitSha,
        tagVerified: Boolean(tagObjRes.data.verification?.verified)
      }
    }
    return { tagExists: true, tagPointsToMergeCommit: false, tagVerified: false }
  }
  return {
    tagExists: true,
    tagPointsToMergeCommit: objSha === options.expectedCommitSha,
    tagVerified: false
  }
}

export async function syncBranchOntoBaseZeroCommit(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  baseBranch: string
  baseSha?: string
  targetBranch: string
  protectedMainBranch?: string
  allowScopedRulesetWindow?: boolean
}): Promise<ZeroCommitCliBranchSyncResult> {
  const { client, repoPath, baseBranch, targetBranch } = options
  const protectedMain = options.protectedMainBranch ?? 'main'
  if (!repoPath || !baseBranch || !targetBranch || baseBranch === targetBranch) {
    return { status: 'skipped' }
  }

  let resolvedBaseSha = (options.baseSha || '').trim()
  if (!resolvedBaseSha) {
    const baseRefRes = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(baseBranch)}`
    )
    resolvedBaseSha =
      baseRefRes.ok && typeof baseRefRes.data?.object?.sha === 'string'
        ? baseRefRes.data.object.sha.trim()
        : ''
  }
  if (!resolvedBaseSha) {
    return { status: 'skipped', errorDetail: `Could not resolve '${baseBranch}' SHA.` }
  }

  const readTargetSha = async (): Promise<{ sha: string; err: string }> => {
    const refRes = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(targetBranch)}`
    )
    return {
      sha:
        refRes.ok && typeof refRes.data?.object?.sha === 'string'
          ? refRes.data.object.sha.trim()
          : '',
      err: refRes.ok ? '' : refRes.errorMessage
    }
  }

  const branchRequiresSignatures = async (branchName: string): Promise<boolean> => {
    if (!branchName) return false
    const rulesRes = await client.request<Array<{ type?: unknown }>>(
      `${repoPath}/rules/branches/${encodeRefPath(branchName)}`
    )
    return Boolean(
      rulesRes.ok &&
        Array.isArray(rulesRes.data) &&
        rulesRes.data.some((r) => r?.type === 'required_signatures')
    )
  }

  const patchTargetRef = async (
    nextSha: string,
    force: boolean
  ): Promise<{ ok: boolean; err: string }> => {
    if (targetBranch === protectedMain) {
      return { ok: false, err: `Direct ref writes to '${protectedMain}' are forbidden.` }
    }
    // Never disable repository Branch Rulesets (`enforcement: "disabled"`). Only authorized bypass actors
    // (Eggy GitHub App) or unprotected repository refs may update the branch ref directly.
    const direct = await client.request(
      `${repoPath}/git/refs/heads/${encodeRefPath(targetBranch)}`,
      {
        method: 'PATCH',
        body: { sha: nextSha, force }
      }
    )
    if (direct.ok) return { ok: true, err: '' }

    const recheck = await readTargetSha()
    if (recheck.sha === nextSha) return { ok: true, err: '' }

    return { ok: false, err: direct.errorMessage }
  }

  for (let casAttempt = 0; casAttempt < 2; casAttempt += 1) {
    const initialTarget = await readTargetSha()
    if (!initialTarget.sha) {
      return { status: 'skipped', errorDetail: initialTarget.err }
    }
    if (initialTarget.sha === resolvedBaseSha) {
      return { status: 'already-synced', sha: resolvedBaseSha, replayedCount: 0 }
    }

    const cmp = await client.request<{ behind_by?: unknown; ahead_by?: unknown }>(
      `${repoPath}/compare/${encodeURIComponent(targetBranch)}...${encodeURIComponent(resolvedBaseSha)}`
    )
    if (!cmp.ok) {
      return { status: 'skipped', errorDetail: cmp.errorMessage }
    }

    const targetAheadOfBase = Number(cmp.data?.behind_by ?? 0)
    const baseAheadOfTarget = Number(cmp.data?.ahead_by ?? 0)
    if (baseAheadOfTarget <= 0) {
      return { status: 'already-synced', sha: initialTarget.sha, replayedCount: 0 }
    }

    // Tier 1: Atomic Fast-Forward (`SHA(target) === resolvedBaseSha`)
    if (targetAheadOfBase === 0) {
      const patched = await patchTargetRef(resolvedBaseSha, false)
      return patched.ok
        ? { status: 'fast-forwarded', sha: resolvedBaseSha, replayedCount: 0 }
        : { status: 'skipped', errorDetail: patched.err }
    }

    const MAX_LINEAR_REPLAY_COMMITS = 1000
    if (targetAheadOfBase > MAX_LINEAR_REPLAY_COMMITS) {
      return {
        status: 'skipped',
        errorDetail: `Branch '${targetBranch}' has >${MAX_LINEAR_REPLAY_COMMITS} diverged commits.`
      }
    }

    // Tier 2: Server-Side Verified Linear Replay
    type RawReplayCommitItem = {
      sha?: unknown
      parents?: Array<{ sha?: unknown }>
      commit?: {
        message?: unknown
        author?: { name?: unknown; email?: unknown } | null
      } | null
    }
    const revCmp = await client.request<{
      merge_base_commit?: { sha?: unknown } | null
      commits?: Array<RawReplayCommitItem>
    }>(
      `${repoPath}/compare/${encodeURIComponent(resolvedBaseSha)}...${encodeURIComponent(initialTarget.sha)}`
    )
    if (!revCmp.ok) {
      return { status: 'skipped', errorDetail: revCmp.errorMessage }
    }

    let rawDivergedCommits: RawReplayCommitItem[] = Array.isArray(revCmp.data?.commits)
      ? revCmp.data.commits
      : []

    if (targetAheadOfBase > 250) {
      const stopSha =
        typeof revCmp.data?.merge_base_commit?.sha === 'string' &&
        revCmp.data.merge_base_commit.sha.trim().length >= 7
          ? revCmp.data.merge_base_commit.sha.trim()
          : resolvedBaseSha
      const collectedNewestFirst: RawReplayCommitItem[] = []
      let reachedStop = false
      const maxPages = Math.min(12, Math.ceil(targetAheadOfBase / 100) + 1)
      for (let page = 1; page <= maxPages; page += 1) {
        const pageRes = await client.request<Array<RawReplayCommitItem>>(
          `${repoPath}/commits?sha=${encodeURIComponent(initialTarget.sha)}&per_page=100&page=${page}`
        )
        if (!pageRes.ok || !Array.isArray(pageRes.data) || pageRes.data.length === 0) {
          break
        }
        for (const item of pageRes.data) {
          const itemSha = typeof item?.sha === 'string' ? item.sha.trim() : ''
          if (!itemSha) continue
          if (itemSha === stopSha || itemSha === resolvedBaseSha) {
            reachedStop = true
            break
          }
          collectedNewestFirst.push(item)
          if (collectedNewestFirst.length >= targetAheadOfBase) {
            const parents = Array.isArray(item.parents) ? item.parents : []
            if (
              parents.some(
                (p) =>
                  typeof p?.sha === 'string' &&
                  (p.sha.trim() === stopSha || p.sha.trim() === resolvedBaseSha)
              )
            ) {
              reachedStop = true
              break
            }
          }
        }
        if (reachedStop || pageRes.data.length < 100) break
      }
      if (!reachedStop) {
        return {
          status: 'skipped',
          errorDetail: `Could not walk paginated history of '${targetBranch}' back to merge-base.`
        }
      }
      rawDivergedCommits = collectedNewestFirst.reverse()
    } else if (!Array.isArray(revCmp.data?.commits)) {
      return { status: 'skipped', errorDetail: revCmp.errorMessage }
    }

    const commitsToReplay = rawDivergedCommits.filter((c) => {
      if (typeof c?.sha !== 'string' || c.sha.trim().length < 7) return false
      const parentCount = Array.isArray(c.parents) ? c.parents.length : 1
      const firstLine = String(c.commit?.message ?? '')
        .split(/\r?\n/)[0]!
        .trim()
      if (parentCount > 1 && /^chore:\s*sync\s+/i.test(firstLine)) {
        return false
      }
      return true
    })

    if (commitsToReplay.length === 0) {
      const patched = await patchTargetRef(resolvedBaseSha, true)
      return patched.ok
        ? { status: 'fast-forwarded', sha: resolvedBaseSha, replayedCount: 0 }
        : { status: 'skipped', errorDetail: patched.err }
    }

    const scratchBranch = `__eggy-sync-tmp-${Date.now().toString(36)}-${randomShortHexNonce()}`
    const createScratch = await client.request(`${repoPath}/git/refs`, {
      method: 'POST',
      body: {
        ref: `refs/heads/${scratchBranch}`,
        sha: resolvedBaseSha
      }
    })
    if (!createScratch.ok) {
      return { status: 'skipped', errorDetail: createScratch.errorMessage }
    }

    let currentTip = resolvedBaseSha
    let currentTipTreeSha = ''
    const baseGitCommitLookup = await client.request<{
      tree?: { sha?: unknown }
      commit?: { tree?: { sha?: unknown } }
    }>(`${repoPath}/git/commits/${encodeURIComponent(resolvedBaseSha)}`)
    if (baseGitCommitLookup.ok) {
      if (typeof baseGitCommitLookup.data?.tree?.sha === 'string') {
        currentTipTreeSha = baseGitCommitLookup.data.tree.sha.trim()
      } else if (typeof baseGitCommitLookup.data?.commit?.tree?.sha === 'string') {
        currentTipTreeSha = baseGitCommitLookup.data.commit.tree.sha.trim()
      }
    }
    let replayedCount = 0
    let replayErr = ''
    try {
      for (let idx = 0; idx < commitsToReplay.length; idx += 1) {
        const entry = commitsToReplay[idx]!
        const commitSha = String(entry.sha).trim()
        const mergeStep = await client.request<{
          sha?: unknown
          tree?: { sha?: unknown }
          commit?: { tree?: { sha?: unknown } }
        }>(`${repoPath}/merges`, {
          method: 'POST',
          body: {
            base: scratchBranch,
            head: commitSha,
            commit_message: 'eggy: compute 3-way merged tree'
          }
        })
        if (mergeStep.status === 204) {
          continue
        }
        if (mergeStep.status === 409) {
          return {
            status: 'conflict',
            conflictCommitSha: commitSha,
            prefixTipSha: currentTip,
            baseTargetSha: initialTarget.sha,
            remainingCommitShas: commitsToReplay
              .slice(idx)
              .map((c) => String(c?.sha ?? '').trim())
              .filter(Boolean)
          }
        }
        if (!mergeStep.ok) {
          replayErr = mergeStep.errorMessage
          break
        }

        let mergedTreeSha =
          typeof mergeStep.data?.commit?.tree?.sha === 'string'
            ? mergeStep.data.commit.tree.sha.trim()
            : typeof mergeStep.data?.tree?.sha === 'string'
              ? mergeStep.data.tree.sha.trim()
              : ''
        if (!mergedTreeSha && typeof mergeStep.data?.sha === 'string' && mergeStep.data.sha) {
          const gitCommitLookup = await client.request<{ tree?: { sha?: unknown } }>(
            `${repoPath}/git/commits/${encodeURIComponent(mergeStep.data.sha)}`
          )
          if (gitCommitLookup.ok && typeof gitCommitLookup.data?.tree?.sha === 'string') {
            mergedTreeSha = gitCommitLookup.data.tree.sha.trim()
          }
        }
        if (!mergedTreeSha) {
          replayErr = 'Could not resolve 3-way merged tree SHA from GitHub API.'
          break
        }
        if (currentTipTreeSha && mergedTreeSha === currentTipTreeSha) {
          // Patch-equivalent commit already applied in `currentTip` (e.g. via `--sync-main` or squash):
          // skip minting an empty 0-diff duplicate commit while keeping `scratchBranch`'s merge-base ancestry!
          continue
        }

        const preservedMessage = buildReplayedLinearCommitMessage(
          entry.commit?.message,
          entry.commit?.author
        )
        const linearCommitRes = await client.request<{
          sha?: unknown
          verification?: { verified?: unknown } | null
        }>(
          `${repoPath}/git/commits`,
          {
            method: 'POST',
            body: {
              message: preservedMessage,
              tree: mergedTreeSha,
              parents: [currentTip]
            }
          }
        )
        if (!linearCommitRes.ok || typeof linearCommitRes.data?.sha !== 'string') {
          replayErr = linearCommitRes.errorMessage
          break
        }
        if (
          linearCommitRes.data?.verification?.verified === false &&
          ((await branchRequiresSignatures(targetBranch)) ||
            (await branchRequiresSignatures(baseBranch)))
        ) {
          replayErr = `Minted commit on '${targetBranch}' is unsigned ('verified: false'), which violates active 'required_signatures' branch protection. Install the free Eggy GitHub App ('https://github.com/apps/eggysh') so branch sync runs with Verified GitHub App signatures.`
          break
        }
        currentTip = linearCommitRes.data.sha.trim()
        currentTipTreeSha = mergedTreeSha
        replayedCount += 1
      }
    } finally {
      await client
        .request(`${repoPath}/git/refs/heads/${encodeRefPath(scratchBranch)}`, {
          method: 'DELETE'
        })
        .catch(() => undefined)
    }

    if (replayErr) {
      return { status: 'skipped', errorDetail: replayErr }
    }

    const latestTargetNow = await readTargetSha()
    if (latestTargetNow.sha && latestTargetNow.sha !== initialTarget.sha) {
      if (casAttempt === 0) continue
      return { status: 'skipped', errorDetail: `Concurrent update on '${targetBranch}'.` }
    }

    const patched = await patchTargetRef(currentTip, true)
    if (!patched.ok) {
      return { status: 'skipped', errorDetail: patched.err }
    }
    return {
      status: replayedCount === 0 ? 'fast-forwarded' : 'linear-replayed',
      sha: currentTip,
      replayedCount
    }
  }

  return { status: 'skipped' }
}

/**
 * Automatically cascades Verified Linear Replay onto open same-repository work PR branches
 * (`<type>/* -> devBranch`) whenever `devBranch` was linearly replayed onto `mainBranch`,
 * ensuring open PRs drop old pre-replay `dev` ancestor commits and strictly satisfy `1 PR = 1 Issue`.
 */
export async function cascadeReplayOpenWorkBranchesOntoBase(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  repositoryFullName: string
  devBranch: string
  newDevSha: string
  protectedMainBranch?: string
}): Promise<string[]> {
  const { client, repoPath, repositoryFullName, devBranch, newDevSha } = options
  const protectedMain = options.protectedMainBranch ?? 'main'
  if (!repoPath || !devBranch || !newDevSha) return []

  const openPrs = await client.request<
    Array<{
      number?: unknown
      head?: {
        ref?: unknown
        repo?: { fork?: unknown; full_name?: unknown } | null
      } | null
    }>
  >(`${repoPath}/pulls?state=open&base=${encodeURIComponent(devBranch)}&per_page=50`)
  if (!openPrs.ok || !Array.isArray(openPrs.data) || openPrs.data.length === 0) {
    return []
  }

  const protectedHeads = new Set([protectedMain, devBranch, 'main', 'dev', 'hotfix', 'release'])
  const seenHeads = new Set<string>()
  const cascaded: string[] = []
  for (const pr of openPrs.data) {
    if (pr?.head?.repo?.fork === true) continue
    const headRepoName =
      typeof pr?.head?.repo?.full_name === 'string' ? pr.head.repo.full_name.trim() : ''
    if (headRepoName && headRepoName.toLowerCase() !== repositoryFullName.toLowerCase()) {
      continue
    }
    const headRef = typeof pr?.head?.ref === 'string' ? pr.head.ref.trim() : ''
    if (
      !headRef ||
      seenHeads.has(headRef) ||
      protectedHeads.has(headRef) ||
      headRef.startsWith('release/') ||
      headRef.startsWith('hotfix/') ||
      isSystemMainToDevSyncBranch(headRef, protectedMain) ||
      headRef === 'chore/dependabot' ||
      headRef.startsWith('__eggy-')
    ) {
      continue
    }
    seenHeads.add(headRef)
    const outcome = await syncBranchOntoBaseZeroCommit({
      client,
      repoPath,
      baseBranch: devBranch,
      baseSha: newDevSha,
      targetBranch: headRef,
      protectedMainBranch: protectedMain,
      allowScopedRulesetWindow: false
    }).catch(() => ({ status: 'skipped' as const }))
    if (outcome.status === 'fast-forwarded' || outcome.status === 'linear-replayed') {
      cascaded.push(headRef)
    }
  }
  return cascaded
}

export function parseReleaseSemver(raw: unknown): ParsedReleaseSemver | null {
  const text = String(raw ?? '').trim()
  if (!text || text.length > 64) return null
  const match = text.match(SEMVER_RE)
  if (!match) return null
  return {
    version: `${match[1]}.${match[2]}.${match[3]}${match[4] ? `-${match[4]}.${match[5]}` : ''}`,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prereleaseChannel: (match[4] as PrereleaseChannel | undefined) ?? null,
    prereleaseNumber: match[5] !== undefined ? Number(match[5]) : null
  }
}

export function compareReleaseSemver(
  a: string | ParsedReleaseSemver,
  b: string | ParsedReleaseSemver
): number {
  const pa = typeof a === 'string' ? parseReleaseSemver(a) : a
  const pb = typeof b === 'string' ? parseReleaseSemver(b) : b
  if (!pa || !pb) {
    throw new CliError(`Invalid SemVer comparison: '${String(a)}' vs '${String(b)}'.`)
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

export function findLatestReleaseTag(
  tagNames: ReadonlyArray<string | { name: string }>,
  options: { stableOnly?: boolean } = {}
): ParsedReleaseSemver | null {
  const parsed: ParsedReleaseSemver[] = []
  for (const raw of tagNames) {
    const name = String(typeof raw === 'string' ? raw : raw?.name ?? '').trim()
    if (!name.startsWith('v')) continue
    const sv = parseReleaseSemver(name.slice(1))
    if (!sv || `v${sv.version}` !== name) continue
    if (options.stableOnly && sv.prereleaseChannel) continue
    parsed.push(sv)
  }
  if (parsed.length === 0) return null
  parsed.sort((x, y) => compareReleaseSemver(y, x))
  return parsed[0]!
}

function extractBreakingNotesFromText(text: string): string[] {
  const out: string[] = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = line.trim().match(/^BREAKING[ -]CHANGES?\s*:\s*(.+)$/)
    if (m?.[1]) {
      const clean = m[1].trim()
      if (clean && !out.includes(clean)) out.push(clean)
    }
  }
  return out
}

/**
 * Zero-dependency Native Eggy SemVer 2.0 calculator:
 * - `--breaking` (or `<type>!:` / `BREAKING CHANGE:` commit) -> Major bump (`v1.0.0` initial or `v(X+1).0.0`)
 * - `--minor` (or `feat:` commit) -> Minor bump (`v0.1.0` initial or `vX.(Y+1).0`)
 * - Any other commit (`fix`, `chore`, `docs`, `refactor`, `ci`, `test`, `perf`, `security`, `build`, `style`, `revert`) ->
 *   `v0.1.0` on initial release, or `vX.Y.(Z+1)` Patch bump!
 */
export function calculateReleaseVersionPlan(options: {
  existingTagNames?: ReadonlyArray<string | { name: string }>
  commits?: ReadonlyArray<{ sha?: string; message?: string; subject?: string; body?: string }>
  forceBreaking?: boolean
  forceMinor?: boolean
  prereleaseChannel?: PrereleaseChannel | null
  explicitVersion?: string | null
}): ReleaseVersionPlan {
  const {
    existingTagNames = [],
    commits = [],
    forceBreaking = false,
    forceMinor = false,
    prereleaseChannel = null,
    explicitVersion = null
  } = options

  const latest = findLatestReleaseTag(existingTagNames)
  const previousVersion = latest ? latest.version : null
  const previousTag = latest ? `v${latest.version}` : null

  const breakingNotes: string[] = []
  let featCount = 0
  let fixCount = 0
  let otherCount = 0

  for (const item of commits) {
    const fullMsg =
      typeof item.message === 'string' && item.message.trim()
        ? item.message.trim()
        : [item.subject ?? '', item.body ?? ''].filter(Boolean).join('\n').trim()
    if (!fullMsg) continue

    const [firstLine = '', ...rest] = fullMsg.split(/\r?\n/)
    for (const note of extractBreakingNotesFromText(rest.join('\n'))) {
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
    const parsedExplicit = parseReleaseSemver(String(explicitVersion).trim())
    if (!parsedExplicit) {
      throw new CliError(
        `Invalid --version '${explicitVersion}'. Expected SemVer 'v<major>.<minor>.<patch>' (or '-alpha.N' / '-beta.N' / '-rc.N').`
      )
    }
    if (latest && compareReleaseSemver(parsedExplicit, latest) <= 0) {
      throw new CliError(
        `Release version v${parsedExplicit.version} must be strictly higher than existing tag v${latest.version}.`
      )
    }
    if (
      ((latest && parsedExplicit.major > latest.major) || forceBreaking) &&
      breakingNotes.length === 0
    ) {
      breakingNotes.push(`Major version release v${parsedExplicit.version}`)
    }
    return {
      previousVersion,
      previousTag,
      nextVersion: parsedExplicit.version,
      nextTag: `v${parsedExplicit.version}`,
      semver: parsedExplicit,
      bump: 'explicit',
      breakingNotes,
      reason: `explicit version v${parsedExplicit.version}`
    }
  }

  const isBreaking = Boolean(forceBreaking) || breakingNotes.length > 0
  const hasFeat = Boolean(forceMinor) || featCount > 0

  let nextVersionStr: string
  let bump: ReleaseVersionPlan['bump']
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
        ? 'initial major release (--breaking)'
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
        : `patch bump (${otherCount || 1} chore/docs/maintenance commit${(otherCount || 1) === 1 ? '' : 's'} since v${latest.version})`
  }

  const semver = parseReleaseSemver(nextVersionStr)!
  if (
    ((latest && semver.major > latest.major) || (!latest && semver.major >= 1) || forceBreaking) &&
    breakingNotes.length === 0
  ) {
    breakingNotes.push(`Major version release v${semver.version}`)
  }

  return {
    previousVersion,
    previousTag,
    nextVersion: semver.version,
    nextTag: `v${semver.version}`,
    semver,
    bump,
    breakingNotes,
    reason
  }
}

export function buildVersionedBranchRegex(stem: string): RegExp {
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped}/v(${SEMVER_PART})$`)
}

export function parseVersionedHotfixBranch(
  rawBranch: string,
  hotfixConfigOrStem: string | null | undefined = 'hotfix'
): { stem: string; version: string; tag: string; semver: ParsedReleaseSemver } | null {
  const text = String(rawBranch ?? '').trim()
  const cleanStem = extractVersionedBranchStemInput(hotfixConfigOrStem, 'hotfix-branch')
  if (!cleanStem) return null
  const match = text.match(buildVersionedBranchRegex(cleanStem))
  if (!match?.[1]) return null
  const semver = parseReleaseSemver(match[1])
  if (!semver) return null
  return {
    stem: cleanStem,
    version: semver.version,
    tag: `v${semver.version}`,
    semver
  }
}

export interface ResolvedRemoteHotfixTarget {
  hotfixStem: string
  branchName: string
  targetTag: string
  existsOnRemote: boolean
  existingSha: string | null
  aheadOfMain: number
  behindMain: number
  staleBranchesToPrune: string[]
}

export async function resolveRemoteHotfixBranchTarget(options: {
  client: ReturnType<typeof createGitHubClient>
  owner: string
  repo: string
  mainBranch: string
  mainSha: string
  hotfixConfigValue: string | null | undefined
  repoRoot?: string
  exec?: ExecRunner
  localGitEnv?: NodeJS.ProcessEnv
  knownTagNames?: ReadonlyArray<string | { name: string }>
}): Promise<ResolvedRemoteHotfixTarget> {
  const {
    client,
    owner,
    repo,
    mainBranch,
    mainSha,
    hotfixConfigValue,
    repoRoot,
    exec,
    localGitEnv,
    knownTagNames
  } = options
  const hotfixStem = extractVersionedBranchStemInput(hotfixConfigValue, 'hotfix-branch')
  if (!hotfixStem) {
    throw new CliError(
      "Hotfix branch is disabled ('hotfixBranch: null' in .github/eggy.json). Configure 'hotfixBranch' (e.g. 'hotfix/v*')."
    )
  }
  const fullRepo = `${owner}/${repo}`
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  const hotfixRe = buildVersionedBranchRegex(hotfixStem)

  const tagSet = new Set<string>()
  if (knownTagNames) {
    for (const item of knownTagNames) {
      const name = String(typeof item === 'string' ? item : item?.name ?? '').trim()
      if (name) tagSet.add(name)
    }
  } else {
    for (let page = 1; page <= 10; page += 1) {
      const tagsRes = await client.request<Array<{ name?: unknown }>>(
        `${repoPath}/tags?per_page=100${page === 1 ? '' : `&page=${page}`}`
      )
      if (!tagsRes.ok || !Array.isArray(tagsRes.data) || tagsRes.data.length === 0) {
        break
      }
      for (const item of tagsRes.data) {
        if (typeof item?.name === 'string' && item.name.trim()) {
          tagSet.add(item.name.trim())
        }
      }
      if (tagsRes.data.length < 100) break
    }
  }

  // Inspect remote/local `main` commit subject & local tags as well so release commits on `main`
  // (`release: vX.Y.Z (#N)`) are detected even when local `origin/main` has not been fetched yet.
  if (repoRoot && exec) {
    let hasMainObjectLocally = false
    try {
      exec('git', ['cat-file', '-e', `${mainSha}^{commit}`], {
        cwd: repoRoot,
        env: localGitEnv
      })
      hasMainObjectLocally = true
    } catch {
      try {
        exec('git', ['fetch', '--quiet', 'origin', mainBranch], {
          cwd: repoRoot,
          env: localGitEnv
        })
        hasMainObjectLocally = true
      } catch {
        // Non-fatal
      }
    }
    const candidates = hasMainObjectLocally
      ? [mainSha]
      : [mainSha, `refs/remotes/origin/${mainBranch}`, `refs/heads/${mainBranch}`]
    for (const refCandidate of candidates) {
      try {
        const subj = exec('git', ['log', '-1', '--format=%s', refCandidate], {
          cwd: repoRoot,
          env: localGitEnv
        }).trim()
        const relSubjMatch = subj.match(
          /^release:\s+v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(?:0|[1-9]\d*))?)/i
        )
        if (relSubjMatch?.[1]) {
          tagSet.add(`v${relSubjMatch[1]}`)
          break
        }
      } catch {
        // Ignore if local ref is not fetched yet
      }
    }
    try {
      const localTagsOut = exec('git', ['tag', '-l', 'v*'], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim()
      for (const line of localTagsOut.split(/\r?\n/)) {
        const cleanTag = line.trim()
        if (cleanTag) tagSet.add(cleanTag)
      }
    } catch {
      // Non-fatal
    }
  }

  const nextPlan = calculateReleaseVersionPlan({
    existingTagNames: [...tagSet],
    commits: [{ message: 'fix: hotfix' }]
  })
  const expectedNextTag = nextPlan.nextTag
  const expectedHotfixBranch = `${hotfixStem}/${expectedNextTag}`

  const candidateBranchNames = new Set<string>()
  const openMainPrsRes = await client.request<
    Array<{
      head?: {
        ref?: unknown
        label?: unknown
        repo?: { full_name?: unknown; fork?: unknown } | null
      } | null
    }>
  >(`${repoPath}/pulls?state=open&base=${encodeURIComponent(mainBranch)}&per_page=50`)
  if (openMainPrsRes.ok && Array.isArray(openMainPrsRes.data)) {
    for (const pr of openMainPrsRes.data) {
      if (!isSameRepoPullRequestHead(pr?.head, fullRepo, owner)) continue
      const headRef = typeof pr?.head?.ref === 'string' ? pr.head.ref.trim() : ''
      if (hotfixRe.test(headRef)) {
        candidateBranchNames.add(headRef)
      }
    }
  }

  const matchingRefsRes = await client.request<Array<{ ref?: unknown }>>(
    `${repoPath}/git/matching-refs/heads/${encodeRefPath(hotfixStem)}/v`
  )
  if (matchingRefsRes.ok && Array.isArray(matchingRefsRes.data)) {
    for (const item of matchingRefsRes.data) {
      const refStr = typeof item?.ref === 'string' ? item.ref.trim() : ''
      const shortName = refStr.startsWith('refs/heads/')
        ? refStr.slice('refs/heads/'.length)
        : ''
      if (hotfixRe.test(shortName)) {
        candidateBranchNames.add(shortName)
      }
    }
  }

  if (repoRoot && exec) {
    try {
      const remoteTracked = exec(
        'git',
        ['for-each-ref', '--format=%(refname:short)', `refs/remotes/origin/${hotfixStem}/v*`],
        { cwd: repoRoot, env: localGitEnv }
      ).trim()
      for (const line of remoteTracked.split(/\r?\n/)) {
        const trimmed = line.trim()
        const shortName = trimmed.startsWith('origin/') ? trimmed.slice('origin/'.length) : ''
        if (hotfixRe.test(shortName)) {
          candidateBranchNames.add(shortName)
        }
      }
    } catch {
      // Non-fatal
    }
  }

  candidateBranchNames.add(expectedHotfixBranch)

  const sortedCandidates = [...candidateBranchNames].sort((a, b) => {
    const pa = parseVersionedHotfixBranch(a, hotfixStem)
    const pb = parseVersionedHotfixBranch(b, hotfixStem)
    if (pa && pb) return compareReleaseSemver(pb.semver, pa.semver)
    return b.localeCompare(a)
  })

  const staleBranchesToPrune: string[] = []
  let matchedExpectedExisting: { sha: string; behindMain: number } | null = null

  for (const cand of sortedCandidates) {
    const refRes = await client.request<{ ref?: unknown; object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(cand)}`
    )
    const rawCandSha =
      refRes.ok && !Array.isArray(refRes.data) && typeof refRes.data?.object?.sha === 'string'
        ? refRes.data.object.sha.trim()
        : ''
    if (!/^[0-9a-f]{40,64}$/i.test(rawCandSha)) {
      continue
    }
    if (
      typeof refRes.data?.ref === 'string' &&
      refRes.data.ref.trim() !== `refs/heads/${cand}`
    ) {
      continue
    }
    const sha = rawCandSha
    const parsedCand = parseVersionedHotfixBranch(cand, hotfixStem)
    if (sha === mainSha) {
      if (cand === expectedHotfixBranch) {
        matchedExpectedExisting = { sha, behindMain: 0 }
      } else {
        staleBranchesToPrune.push(cand)
      }
      continue
    }
    const cmpRes = await client.request<{ behind_by?: unknown; ahead_by?: unknown }>(
      `${repoPath}/compare/${encodeURIComponent(cand)}...${encodeURIComponent(mainSha)}`
    )
    if (!cmpRes.ok) {
      if (cand === expectedHotfixBranch) {
        return {
          hotfixStem,
          branchName: cand,
          targetTag: parsedCand?.tag ?? expectedNextTag,
          existsOnRemote: true,
          existingSha: sha,
          aheadOfMain: 0,
          behindMain: 0,
          staleBranchesToPrune
        }
      }
      continue
    }
    const aheadOfMain = Number(cmpRes.data?.behind_by ?? 0)
    const behindMain = Number(cmpRes.data?.ahead_by ?? 0)
    if (aheadOfMain > 0) {
      return {
        hotfixStem,
        branchName: cand,
        targetTag: parsedCand?.tag ?? expectedNextTag,
        existsOnRemote: true,
        existingSha: sha,
        aheadOfMain,
        behindMain,
        staleBranchesToPrune
      }
    }
    if (cand === expectedHotfixBranch) {
      matchedExpectedExisting = { sha, behindMain }
    } else {
      staleBranchesToPrune.push(cand)
    }
  }

  // Check if a legacy top-level `refs/heads/<hotfixStem>` exists (either in-flight with commits, or stale D/F collision blocker)
  const legacyRefRes = await client.request<{ ref?: unknown; object?: { sha?: unknown } }>(
    `${repoPath}/git/ref/heads/${encodeRefPath(hotfixStem)}`
  )
  const rawLegacySha =
    legacyRefRes.ok &&
    !Array.isArray(legacyRefRes.data) &&
    typeof legacyRefRes.data?.object?.sha === 'string'
      ? legacyRefRes.data.object.sha.trim()
      : ''
  const isExactLegacyRef =
    /^[0-9a-f]{40,64}$/i.test(rawLegacySha) &&
    (typeof legacyRefRes.data?.ref !== 'string' ||
      legacyRefRes.data.ref.trim() === `refs/heads/${hotfixStem}`)
  if (isExactLegacyRef) {
    const legacySha = rawLegacySha
    if (legacySha !== mainSha) {
      const cmpLegacy = await client.request<{ behind_by?: unknown; ahead_by?: unknown }>(
        `${repoPath}/compare/${encodeURIComponent(hotfixStem)}...${encodeURIComponent(mainSha)}`
      )
      const legAhead = Number(cmpLegacy.data?.behind_by ?? 0)
      const legBehind = Number(cmpLegacy.data?.ahead_by ?? 0)
      if (cmpLegacy.ok && legAhead > 0) {
        return {
          hotfixStem,
          branchName: hotfixStem,
          targetTag: expectedNextTag,
          existsOnRemote: true,
          existingSha: legacySha,
          aheadOfMain: legAhead,
          behindMain: legBehind,
          staleBranchesToPrune
        }
      }
    }
    staleBranchesToPrune.push(hotfixStem)
  }

  if (matchedExpectedExisting) {
    return {
      hotfixStem,
      branchName: expectedHotfixBranch,
      targetTag: expectedNextTag,
      existsOnRemote: true,
      existingSha: matchedExpectedExisting.sha,
      aheadOfMain: 0,
      behindMain: matchedExpectedExisting.behindMain,
      staleBranchesToPrune
    }
  }

  return {
    hotfixStem,
    branchName: expectedHotfixBranch,
    targetTag: expectedNextTag,
    existsOnRemote: false,
    existingSha: null,
    aheadOfMain: 0,
    behindMain: 0,
    staleBranchesToPrune
  }
}

/**
 * Validate release confirmation input:
 * - Interactive typed prompt requires exact `<owner>/<repo> v<version>` (or `<owner>/<repo>@v<version>`).
 * - One-line CLI `--confirm <token>` accepts `<owner>/<repo>@v<version>`, `<owner>/<repo> v<version>`, or `v<version>`,
 *   failing closed if the calculated release version or repository differs!
 */
export function verifyReleaseConfirmationToken(options: {
  input: string
  fullRepo: string
  nextTag: string
  allowTagOnly?: boolean
}): string {
  const cleaned = String(options.input ?? '').trim()
  const canonicalSpace = `${options.fullRepo} ${options.nextTag}`
  const canonicalAt = `${options.fullRepo}@${options.nextTag}`

  if (cleaned === canonicalSpace || cleaned === canonicalAt) {
    return cleaned
  }
  if (options.allowTagOnly && cleaned === options.nextTag) {
    return canonicalAt
  }

  const expectedHint = options.allowTagOnly
    ? `'${canonicalAt}' (or '${options.nextTag}')`
    : `'${canonicalSpace}'`
  throw new CliError(
    `Release cancelled: confirmation '${cleaned || '(empty)'}' did not match expected ${expectedHint}.`
  )
}

/**
 * Verify that a Pull Request `head` object originates from the exact same repository (`owner/repo`)
 * rather than an untrusted external fork (`attacker:release/v9.9.9 -> owner:main`).
 */
export function isSameRepoPullRequestHead(
  head:
    | {
        ref?: unknown
        label?: unknown
        repo?: { full_name?: unknown; fork?: unknown } | null
      }
    | null
    | undefined,
  expectedFullRepo: string,
  expectedOwner: string
): boolean {
  if (!head || typeof head !== 'object') return false
  if (head.repo === null) {
    // On GitHub REST API, `head.repo === null` means the source fork repository was deleted!
    return false
  }
  if (head.repo && typeof head.repo === 'object') {
    if (head.repo.fork === true) return false
    if (typeof head.repo.full_name === 'string' && head.repo.full_name.trim()) {
      if (head.repo.full_name.trim().toLowerCase() !== expectedFullRepo.trim().toLowerCase()) {
        return false
      }
    }
  }
  if (typeof head.label === 'string' && head.label.includes(':')) {
    const labelOwner = head.label.slice(0, head.label.indexOf(':')).trim().toLowerCase()
    if (labelOwner && labelOwner !== expectedOwner.trim().toLowerCase()) {
      return false
    }
  }
  return true
}

const FORBIDDEN_INTERNAL_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
  '.corp',
  '.lan'
] as const

const WILDCARD_DNS_REBIND_DOMAINS = [
  '.sslip.io',
  '.nip.io',
  '.xip.io',
  '.localtest.me',
  '.lvh.me'
] as const

/**
 * Validate and construct a strict, SSRF-safe HTTPS Production health-check URL:
 * - Enforces `https:` exclusively (no `http:`, `file:`, userinfo, or custom ports)
 * - Enforces `sanitizeStrictFqdn` on hostname (blocks IPv4/IPv6 literals, `169.254.169.254`, `localhost`)
 * - Blocks reserved internal/mDNS suffixes (`.local`, `.internal`, `.localhost`, `metadata.google.internal`)
 * - Validates relative `healthPath` (default `/api/health`, blocking `//`, `..`, `\`, or control chars).
 */
export function validateSafeProductionHealthUrl(
  productionBaseUrl: string,
  healthPath = '/api/health'
): string {
  const rawBase = String(productionBaseUrl ?? '').trim()
  if (!rawBase) {
    throw new CliError(
      'Cannot run --health-check because no web Production URL is configured for this repository.'
    )
  }
  let parsedBase: URL
  try {
    parsedBase = new URL(rawBase)
  } catch {
    throw new CliError(`Invalid Production URL for --health-check: '${rawBase}'.`)
  }
  if (parsedBase.protocol !== 'https:') {
    throw new CliError(
      `Refusing non-HTTPS Production health-check URL '${rawBase}' (HTTPS is mandatory).`
    )
  }
  if (parsedBase.username || parsedBase.password || parsedBase.port) {
    throw new CliError(
      `Refusing Production health-check URL '${rawBase}' containing credentials or non-standard port.`
    )
  }
  const cleanHost = sanitizeStrictFqdn(parsedBase.hostname)
  if (
    !cleanHost ||
    cleanHost === 'localhost' ||
    cleanHost === 'localtest.me' ||
    cleanHost === 'lvh.me' ||
    cleanHost === 'metadata.google.internal' ||
    FORBIDDEN_INTERNAL_HOST_SUFFIXES.some((suf) => cleanHost.endsWith(suf))
  ) {
    throw new CliError(
      `Refusing Production health-check against internal, IP-literal, or invalid hostname '${parsedBase.hostname}'.`
    )
  }
  if (WILDCARD_DNS_REBIND_DOMAINS.some((suf) => cleanHost.endsWith(suf))) {
    if (cleanHost.endsWith('.localtest.me') || cleanHost.endsWith('.lvh.me')) {
      throw new CliError(
        `Refusing Production health-check against loopback wildcard domain '${cleanHost}'.`
      )
    }
    const embeddedIpv4Match = cleanHost.match(
      /(?:^|[.-])(\d{1,3})[.-](\d{1,3})[.-](\d{1,3})[.-](\d{1,3})(?:[.-]|$)/
    )
    if (embeddedIpv4Match) {
      const candidateIp = `${embeddedIpv4Match[1]}.${embeddedIpv4Match[2]}.${embeddedIpv4Match[3]}.${embeddedIpv4Match[4]}`
      if (isIP(candidateIp) === 4 && isPrivateOrReservedIpAddress(candidateIp)) {
        throw new CliError(
          `Refusing Production health-check against private/reserved wildcard DNS IP '${cleanHost}' (${candidateIp}).`
        )
      }
    }
  }

  const rawPath = String(healthPath ?? '/api/health').trim() || '/api/health'
  if (
    !rawPath.startsWith('/') ||
    rawPath.startsWith('//') ||
    rawPath.includes('..') ||
    rawPath.includes('\\') ||
    /[\x00-\x20\x7f]/.test(rawPath)
  ) {
    throw new CliError(
      `Invalid --health-path '${healthPath}'. Expected a clean relative path starting with '/' such as '/api/health'.`
    )
  }

  return `https://${cleanHost}${rawPath}`
}

/**
 * Probe a validated HTTPS Production health endpoint with `redirect: 'error'` and bounded timeout/retries.
 */
export async function probeProductionHealthEndpoint(options: {
  url: string
  maxAttempts?: number
  intervalMs?: number
  perRequestTimeoutMs?: number
  sleep?: (ms: number) => Promise<void>
  fetchFn?: typeof globalThis.fetch
  dnsLookupFn?: (hostname: string) => Promise<Array<{ address: string }>>
}): Promise<{ url: string; statusCode: number; attempts: number }> {
  const safeUrl = validateSafeProductionHealthUrl(
    new URL(options.url).origin,
    `${new URL(options.url).pathname}${new URL(options.url).search}`
  )
  const maxAttempts = Math.max(1, Math.min(options.maxAttempts ?? 6, 30))
  const intervalMs = Math.max(10, options.intervalMs ?? 2_000)
  const perRequestTimeoutMs = Math.max(500, Math.min(options.perRequestTimeoutMs ?? 10_000, 30_000))
  const sleep = options.sleep ?? defaultSleep
  const fetchFn = options.fetchFn ?? globalThis.fetch

  // Anti-DNS-Rebinding SSRF defense when using real network `fetch` or explicit `dnsLookupFn`
  if (options.dnsLookupFn || !options.fetchFn) {
    const targetHostname = new URL(safeUrl).hostname
    await assertPublicDnsResolution(
      targetHostname,
      'Production health-check',
      options.dnsLookupFn
    )
  }

  let lastDetail = 'no response'
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetchFn(safeUrl, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(perRequestTimeoutMs),
        headers: {
          Accept: 'application/json, text/plain, */*',
          'User-Agent': 'eggy-cli-production-health-check'
        }
      })
      if (res.status >= 200 && res.status < 300) {
        return { url: safeUrl, statusCode: res.status, attempts: attempt }
      }
      lastDetail = `HTTP ${res.status}`
    } catch (err) {
      lastDetail = err instanceof Error ? err.message : String(err)
    }
    if (attempt < maxAttempts) {
      await sleep(intervalMs)
    }
  }

  throw new CliError(
    `Production health check failed after ${maxAttempts} attempt(s) against '${safeUrl}' (${lastDetail}). Inspect deployment logs or prepare an immutable rollback via 'eggy rollback'.`
  )
}

/**
 * Validate a clean, strict FQDN (lowercase DNS labels + TLD, max 253 chars) with zero
 * scheme, port, path, query, fragment, userinfo (`@`), or control characters.
 */
export function sanitizeStrictFqdn(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const cleaned = raw.trim().toLowerCase()
  if (/[\x00-\x1f\x7f/@:?#\\]/.test(cleaned)) return ''
  return STRICT_FQDN_RE.test(cleaned) ? cleaned : ''
}

/**
 * Sanitize a commit subject or breaking-change summary for safe embedding in GitHub Release
 * Notes and Release Issue Markdown:
 * - Strips ASCII control characters & newlines
 * - Neutralizes HTML comment markers (`<!--` / `-->`) so fake governance tags cannot be injected
 * - Wraps raw `@username` / `@org/team` mentions outside inline backticks as `` `@mention` ``
 *   to prevent mass notification spam when publishing Release Notes / Issues.
 */
function stripReviewHtmlComments(raw: unknown): string {
  let current = String(raw ?? '')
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

export function sanitizeReleaseMarkdownLine(text: string): string {
  const flat = String(text ?? '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/<!--/g, '< !--')
    .replace(/--!?>/g, '-- >')
    .trim()
  if (!flat) return ''

  const segments = flat.split('`')
  for (let i = 0; i < segments.length; i += 2) {
    segments[i] = segments[i]!.replace(
      /(^|[^A-Za-z0-9_])@([A-Za-z0-9](?:[A-Za-z0-9_-]{0,38})(?:\/[A-Za-z0-9_-]{1,100})?)/g,
      '$1`@$2`'
    )
  }
  return segments.join('`')
}

/**
 * Resolve the web origin (`https://github.com` or custom GitHub Enterprise origin) for links.
 */
export function resolveReleaseWebOrigin(remoteUrl: string, hostname?: string): string {
  const cleanHost = typeof hostname === 'string' ? hostname.trim().toLowerCase() : ''
  if (
    cleanHost &&
    cleanHost !== 'github.com' &&
    cleanHost !== 'localhost' &&
    cleanHost !== '127.0.0.1' &&
    /^[a-z0-9.-]+(?::\d+)?$/.test(cleanHost)
  ) {
    return `https://${cleanHost}`
  }

  const trimmedUrl = remoteUrl.trim()
  const httpsOrSsh = trimmedUrl.match(/^(?:https?|ssh):\/\/(?:[^@/]+@)?([A-Za-z0-9.-]+(?::\d+)?)\//i)
  const scp = trimmedUrl.match(/^(?:[A-Za-z0-9._-]+@)?([A-Za-z0-9.-]+):[^/\s]+\/[^/\s]+$/i)
  const candidateHost = (httpsOrSsh?.[1] ?? scp?.[1] ?? '').trim().toLowerCase()
  if (
    candidateHost &&
    candidateHost !== 'github.com' &&
    !candidateHost.startsWith('127.0.0.1') &&
    !candidateHost.startsWith('localhost')
  ) {
    return `https://${candidateHost}`
  }
  return 'https://github.com'
}

export function buildFallbackConventionalReleaseNotes(options: {
  version: string
  previousTag: string | null
  currentTag: string
  fullRepo: string
  repoWebOrigin?: string
  commits: ReadonlyArray<ReleaseCommitEntry>
  breakingNotes: readonly string[]
}): string {
  const origin = (options.repoWebOrigin || 'https://github.com').replace(/\/+$/, '')
  const repoWebUrl = `${origin}/${options.fullRepo}`
  const datePart = new Date().toISOString().slice(0, 10)
  const heading = options.previousTag
    ? `## [${options.version}](${repoWebUrl}/compare/${options.previousTag}...${options.currentTag}) (${datePart})`
    : `## ${options.version} (${datePart})`

  const lines: string[] = [heading]
  if (options.breakingNotes.length > 0) {
    lines.push(
      '',
      '### ⚠ BREAKING CHANGES',
      '',
      ...options.breakingNotes.map((n) => `* ${sanitizeReleaseMarkdownLine(n)}`)
    )
  }

  if (options.commits.length > 0) {
    lines.push(
      '',
      "### What's Changed",
      '',
      ...options.commits.map(
        (c) =>
          `* ${sanitizeReleaseMarkdownLine(c.subject) || 'commit'} ([${c.sha.slice(0, 7)}](${repoWebUrl}/commit/${c.sha}))`
      )
    )
  }

  if (options.previousTag) {
    lines.push(
      '',
      `**Full Changelog**: ${repoWebUrl}/compare/${options.previousTag}...${options.currentTag}`
    )
  }
  return lines.join('\n')
}

function extractCustomNonHostingDomain(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  let host = ''
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'https:') return ''
      host = parsed.hostname.toLowerCase().replace(/\.+$/, '')
    } catch {
      return ''
    }
  } else {
    host = sanitizeStrictFqdn(trimmed)
  }
  if (!host || !STRICT_FQDN_RE.test(host)) return ''
  if (
    host === 'localhost' ||
    host === 'github.com' ||
    host.endsWith('.github.com') ||
    host === 'npmjs.com' ||
    host === 'www.npmjs.com' ||
    host === 'registry.npmjs.org' ||
    host === 'example.com' ||
    host.endsWith('.example.com') ||
    host === 'example.org' ||
    host.endsWith('.example.org') ||
    host === 'example.net' ||
    host.endsWith('.example.net') ||
    host.endsWith('.vercel.app') ||
    host.endsWith('.sslip.io') ||
    host.endsWith('.nip.io')
  ) {
    return ''
  }
  return host
}

function readGitHubAppManifestHost(filePath: string): string {
  if (!existsSync(filePath)) return ''
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as { url?: unknown }
    return extractCustomNonHostingDomain(parsed?.url)
  } catch {
    return ''
  }
}

export function resolveRepoReleaseEnvironmentUrls(options: {
  repoRoot: string
  repoName: string
  fullRepo?: string
  repoWebOrigin?: string
  explicitDomain?: string
}): {
  stagingUrl: string
  productionUrl: string
  developmentUrl: string
  hasCustomDomain: boolean
  hasWebDeployment: boolean
} {
  let savedProd = ''
  let savedStg = ''
  let savedDev = ''
  let savedDeploymentCustomDomain = ''
  let savedDeploymentVercelSlug = ''
  let domainsExplicitlyNull = false
  let configuredProjectType: string | null = null
  let hasShadcnOrBackendCfg = false
  let publishPackageFlag: boolean | null = null
  let npmRegistry = ''

  const eggyJsonPath = join(options.repoRoot, '.github/eggy.json')
  if (existsSync(eggyJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(eggyJsonPath, 'utf8')) as {
        projectType?: unknown
        shadcn?: unknown
        backend?: unknown
        publishPackage?: unknown
        npmRegistry?: unknown
        domains?:
          | null
          | { production?: unknown; staging?: unknown; hotfix?: unknown; development?: unknown }
        deployment?: { domain?: unknown; productionUrl?: unknown } | null
        vercel?: { appDomain?: unknown; userDomain?: unknown } | null
        coolify?: { appDomain?: unknown; userDomain?: unknown } | null
      }
      if (parsed.domains === null) {
        domainsExplicitlyNull = true
      } else if (parsed.domains && typeof parsed.domains === 'object') {
        if (typeof parsed.domains.production === 'string') {
          savedProd = sanitizeStrictFqdn(parsed.domains.production)
        }
        if (typeof parsed.domains.staging === 'string') {
          savedStg = sanitizeStrictFqdn(parsed.domains.staging)
        }
        if (typeof parsed.domains.development === 'string') {
          savedDev = sanitizeStrictFqdn(parsed.domains.development)
        }
      }
      const rawDeployDom =
        (typeof parsed.deployment?.domain === 'string' && parsed.deployment.domain.trim()) ||
        (typeof parsed.deployment?.productionUrl === 'string' &&
          parsed.deployment.productionUrl.trim()) ||
        (typeof parsed.vercel?.appDomain === 'string' && parsed.vercel.appDomain.trim()) ||
        (typeof parsed.vercel?.userDomain === 'string' && parsed.vercel.userDomain.trim()) ||
        (typeof parsed.coolify?.appDomain === 'string' && parsed.coolify.appDomain.trim()) ||
        (typeof parsed.coolify?.userDomain === 'string' && parsed.coolify.userDomain.trim()) ||
        ''
      if (rawDeployDom) {
        const customFromDeploy = extractCustomNonHostingDomain(rawDeployDom)
        if (customFromDeploy) {
          savedDeploymentCustomDomain = customFromDeploy
        } else {
          const cleanHost = sanitizeStrictFqdn(rawDeployDom)
          if (cleanHost.endsWith('.vercel.app')) {
            savedDeploymentVercelSlug = cleanHost.slice(0, -'.vercel.app'.length)
          }
        }
      }
      if (typeof parsed.projectType === 'string' && parsed.projectType.trim()) {
        try {
          configuredProjectType = validateProjectTypeInput(parsed.projectType)
        } catch {
          configuredProjectType = null
        }
      }
      if (
        (parsed.shadcn && typeof parsed.shadcn === 'object') ||
        (parsed.backend && typeof parsed.backend === 'object')
      ) {
        hasShadcnOrBackendCfg = true
      }
      if (typeof parsed.publishPackage === 'boolean') {
        publishPackageFlag = parsed.publishPackage
      }
      if (typeof parsed.npmRegistry === 'string' && parsed.npmRegistry.trim()) {
        npmRegistry = parsed.npmRegistry.trim().toLowerCase()
      }
    } catch {
      // Ignore malformed .github/eggy.json
    }
  }

  const hasActionManifest =
    existsSync(join(options.repoRoot, 'action.yml')) ||
    existsSync(join(options.repoRoot, 'action.yaml'))

  const hasWebOrBackendFiles =
    hasShadcnOrBackendCfg ||
    existsSync(join(options.repoRoot, 'vercel.json')) ||
    existsSync(join(options.repoRoot, 'apps/web')) ||
    existsSync(join(options.repoRoot, 'apps/api')) ||
    existsSync(join(options.repoRoot, 'coolify.compose.yaml')) ||
    existsSync(join(options.repoRoot, 'mau.json')) ||
    existsSync(join(options.repoRoot, 'nest-cli.json')) ||
    existsSync(join(options.repoRoot, 'next.config.js')) ||
    existsSync(join(options.repoRoot, 'next.config.mjs')) ||
    existsSync(join(options.repoRoot, 'next.config.ts')) ||
    existsSync(join(options.repoRoot, 'nuxt.config.js')) ||
    existsSync(join(options.repoRoot, 'nuxt.config.ts')) ||
    existsSync(join(options.repoRoot, 'vite.config.js')) ||
    existsSync(join(options.repoRoot, 'vite.config.mjs')) ||
    existsSync(join(options.repoRoot, 'vite.config.ts')) ||
    existsSync(join(options.repoRoot, 'svelte.config.js')) ||
    existsSync(join(options.repoRoot, 'astro.config.mjs')) ||
    existsSync(join(options.repoRoot, 'app-manifest.json')) ||
    existsSync(join(options.repoRoot, 'github-apps/app-manifest.prod.json'))

  let pkgName = ''
  let pkgPrivate = false
  let hasBin = false
  let hasPublishConfig = false
  let pkgHomepageDomain = ''
  const pkgPath = join(options.repoRoot, 'package.json')
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
        name?: unknown
        private?: unknown
        bin?: unknown
        homepage?: unknown
        publishConfig?: { registry?: unknown } | null
      }
      pkgPrivate = pkg.private === true
      if (typeof pkg.name === 'string' && pkg.name.trim() && !pkgPrivate) {
        pkgName = pkg.name.trim()
      }
      hasBin = Boolean(pkg.bin)
      if (pkg.publishConfig && typeof pkg.publishConfig === 'object') {
        hasPublishConfig = true
        if (!npmRegistry && typeof pkg.publishConfig.registry === 'string' && pkg.publishConfig.registry.trim()) {
          try {
            const parsedRegistry = new URL(pkg.publishConfig.registry.trim())
            if (
              parsedRegistry.protocol === 'https:' &&
              parsedRegistry.hostname.toLowerCase() === 'npm.pkg.github.com'
            ) {
              npmRegistry = 'github'
            }
          } catch {
            // Ignore malformed publishConfig.registry URL
          }
        }
      }
      pkgHomepageDomain = extractCustomNonHostingDomain(pkg.homepage)
    } catch {
      pkgName = ''
    }
  }
  if (!npmRegistry) {
    npmRegistry = 'npmjs'
  }

  const manifestProdDomain =
    readGitHubAppManifestHost(join(options.repoRoot, 'github-apps/app-manifest.prod.json')) ||
    readGitHubAppManifestHost(join(options.repoRoot, 'app-manifest.json'))
  const manifestStgDomain = readGitHubAppManifestHost(
    join(options.repoRoot, 'github-apps/app-manifest.stg.json')
  )
  const manifestDevDomain = readGitHubAppManifestHost(
    join(options.repoRoot, 'github-apps/app-manifest.dev.json')
  )

  const isExplicitWebOrBackendProject =
    configuredProjectType !== null &&
    configuredProjectType !== 'general' &&
    (projectHasWebFrontend(configuredProjectType as Parameters<typeof projectHasWebFrontend>[0]) ||
      projectHasBackend(configuredProjectType as Parameters<typeof projectHasBackend>[0]) ||
      configuredProjectType === 'github-app')

  const isExplicitNonWebProject =
    configuredProjectType !== null &&
    configuredProjectType !== 'general' &&
    !isExplicitWebOrBackendProject

  // 1. Explicit CLI `--domain` or saved/detected custom domain on web/backend repos
  const effectiveCustomDomain =
    options.explicitDomain ||
    savedProd ||
    (!domainsExplicitlyNull && !isExplicitNonWebProject ? savedDeploymentCustomDomain : '') ||
    (!domainsExplicitlyNull && !isExplicitNonWebProject ? manifestProdDomain : '') ||
    (!domainsExplicitlyNull &&
    !isExplicitNonWebProject &&
    (hasWebOrBackendFiles || isExplicitWebOrBackendProject)
      ? pkgHomepageDomain
      : '')

  const resolvedFromCustom = effectiveCustomDomain
    ? options.explicitDomain
      ? resolveMultiEnvDomains(options.explicitDomain)
      : resolveFourStageCustomDomains(effectiveCustomDomain)
    : null

  if (resolvedFromCustom) {
    return {
      productionUrl: `https://${resolvedFromCustom.production}`,
      stagingUrl: `https://${savedStg || (!options.explicitDomain && manifestStgDomain) || resolvedFromCustom.staging}`,
      developmentUrl: `https://${savedDev || (!options.explicitDomain && manifestDevDomain) || resolvedFromCustom.development}`,
      hasCustomDomain: true,
      hasWebDeployment: true
    }
  }

  // 2. Non-web repositories (NPM libraries, CLIs, GitHub Actions, polyglot libraries, mobile/desktop/docker)
  const pkgStatus = detectRepoPackagePublishSetting(options.repoRoot)
  const hasPolyglotLibraryManifest =
    existsSync(join(options.repoRoot, 'Cargo.toml')) ||
    existsSync(join(options.repoRoot, 'pyproject.toml')) ||
    existsSync(join(options.repoRoot, 'go.mod'))

  const isInferredNonWebRepo =
    domainsExplicitlyNull ||
    isExplicitNonWebProject ||
    (!isExplicitWebOrBackendProject &&
      !hasWebOrBackendFiles &&
      (publishPackageFlag === true ||
        hasActionManifest ||
        hasBin ||
        hasPublishConfig ||
        pkgStatus.packageWorkflowPresent ||
        Boolean(pkgName) ||
        hasPolyglotLibraryManifest))

  if (isInferredNonWebRepo) {
    const webOrigin = (options.repoWebOrigin || 'https://github.com').replace(/\/+$/, '')
    const repoWebUrl = options.fullRepo
      ? `${webOrigin}/${options.fullRepo}`
      : `${webOrigin}/${options.repoName}`
    const isGitHubActionOnly =
      (configuredProjectType === 'github-action' || hasActionManifest) &&
      publishPackageFlag !== true &&
      configuredProjectType !== 'cli' &&
      configuredProjectType !== 'npm-library'
    const isNpmType =
      !isGitHubActionOnly &&
      (configuredProjectType === 'cli' ||
        configuredProjectType === 'npm-library' ||
        publishPackageFlag === true ||
        hasBin ||
        hasPublishConfig ||
        pkgStatus.packageWorkflowPresent)
    const productionTarget =
      isNpmType && pkgName
        ? npmRegistry === 'github'
          ? `${repoWebUrl}/packages`
          : `https://www.npmjs.com/package/${pkgName}`
        : `${repoWebUrl}/releases`
    return {
      productionUrl: productionTarget,
      stagingUrl: '',
      developmentUrl: '',
      hasCustomDomain: false,
      hasWebDeployment: false
    }
  }

  // 3. Zero-domain web fallback (`<slug>.vercel.app`, `<slug>-stg.vercel.app`, `<slug>-dev.vercel.app`)
  const cleanSlug =
    savedDeploymentVercelSlug ||
    options.repoName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') ||
    'app'
  return {
    productionUrl: `https://${cleanSlug}.vercel.app`,
    stagingUrl: `https://${cleanSlug}-stg.vercel.app`,
    developmentUrl: `https://${cleanSlug}-dev.vercel.app`,
    hasCustomDomain: false,
    hasWebDeployment: true
  }
}

function detectRepoPackagePublishSetting(repoRoot: string): {
  packagePublishConfigured: boolean
  packageWorkflowPresent: boolean
} {
  let releaseWorkflowAttestsPackage = false
  const releaseYmlPath = join(repoRoot, '.github/workflows/release.yml')
  if (existsSync(releaseYmlPath)) {
    try {
      const relTxt = readFileSync(releaseYmlPath, 'utf8')
      releaseWorkflowAttestsPackage =
        relTxt.includes('actions/attest') || relTxt.includes('pnpm publish') || relTxt.includes('npm publish')
    } catch {
      releaseWorkflowAttestsPackage = false
    }
  }
  const packageWorkflowPresent =
    existsSync(join(repoRoot, '.github/workflows/package.yml')) || releaseWorkflowAttestsPackage
  let publishOverride: boolean | null = null
  let configuredProjectType = ''
  const eggyJsonPath = join(repoRoot, '.github/eggy.json')
  if (existsSync(eggyJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(eggyJsonPath, 'utf8')) as {
        publishPackage?: unknown
        projectType?: unknown
      }
      if (typeof parsed?.publishPackage === 'boolean') {
        publishOverride = parsed.publishPackage
      }
      if (typeof parsed?.projectType === 'string') {
        configuredProjectType = parsed.projectType.trim().toLowerCase()
      }
    } catch {
      // Ignore malformed config
    }
  }
  if (publishOverride === false) {
    return { packagePublishConfigured: false, packageWorkflowPresent }
  }
  if (publishOverride === true) {
    return { packagePublishConfigured: true, packageWorkflowPresent }
  }
  if (
    configuredProjectType === 'github-action' ||
    ((existsSync(join(repoRoot, 'action.yml')) || existsSync(join(repoRoot, 'action.yaml'))) &&
      !packageWorkflowPresent)
  ) {
    return { packagePublishConfigured: false, packageWorkflowPresent }
  }

  const pkgPath = join(repoRoot, 'package.json')
  if (!existsSync(pkgPath)) {
    return { packagePublishConfigured: false, packageWorkflowPresent }
  }
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: unknown; private?: unknown }
    return {
      packagePublishConfigured: Boolean(pkg?.name) && pkg?.private !== true,
      packageWorkflowPresent
    }
  } catch {
    return { packagePublishConfigured: false, packageWorkflowPresent }
  }
}

export interface RawReleaseCheckRun {
  id?: unknown
  name?: unknown
  status?: unknown
  conclusion?: unknown
  started_at?: unknown
  completed_at?: unknown
  html_url?: unknown
  details_url?: unknown
  app?: { slug?: unknown } | null
  output?: { title?: unknown; summary?: unknown } | null
}

export interface CheckRunSummary {
  id?: number
  name: string
  status: string
  conclusion: string | null
  appSlug: string
  detailsUrl: string
  summary: string
  completedAtMs?: number | null
}

function isDraftSkippedCodeRabbitText(text: string): boolean {
  return /\bdraft\b/i.test(text) && /skip|not reviewed|disabled|auto review/i.test(text)
}

function parseReleaseIsoTimestampMs(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : null
}

export function selectLatestReleaseCheckRuns(
  allCheckRuns: readonly RawReleaseCheckRun[]
): CheckRunSummary[] {
  const latestByKey = new Map<string, CheckRunSummary>()
  for (const raw of allCheckRuns) {
    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    if (!name) continue
    const appSlug = typeof raw.app?.slug === 'string' ? raw.app.slug : ''
    const key = `${appSlug.toLowerCase()}::${name.toLowerCase()}`
    const candidateId = typeof raw.id === 'number' ? raw.id : undefined
    const existing = latestByKey.get(key)
    if (existing) {
      if (existing.id !== undefined && candidateId !== undefined) {
        if (candidateId <= existing.id) continue
      } else {
        continue
      }
    }
    latestByKey.set(key, {
      id: candidateId,
      name,
      status: typeof raw.status === 'string' ? raw.status : 'queued',
      conclusion: typeof raw.conclusion === 'string' ? raw.conclusion : null,
      appSlug,
      detailsUrl:
        (typeof raw.details_url === 'string' && raw.details_url) ||
        (typeof raw.html_url === 'string' && raw.html_url) ||
        '',
      summary: [
        typeof raw.output?.title === 'string' ? raw.output.title.trim() : '',
        typeof raw.output?.summary === 'string' ? raw.output.summary.trim().slice(0, 240) : ''
      ]
        .filter(Boolean)
        .join(': '),
      completedAtMs: parseReleaseIsoTimestampMs(raw.completed_at)
    })
  }
  return [...latestByKey.values()]
}

function isCodeRabbitCheck(check: { name: string; appSlug: string }): boolean {
  const n = check.name.toLowerCase()
  const app = check.appSlug.toLowerCase()
  return app.includes('coderabbit') || n.includes('coderabbit')
}

function isFailingConclusion(conclusion: string | null): boolean {
  if (!conclusion) return false
  return ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(
    conclusion.toLowerCase()
  )
}

async function inspectAndWarnRemoteProtectedBranches(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  fullRepo: string
  accountType: 'personal' | 'organization'
  mainBranch: string
  devBranch: string
  warnings: string[]
  log: (line: string) => void
}): Promise<{ mainBranchUnprotected: boolean; unprotectedBranches: string[] }> {
  const { client, repoPath, fullRepo, accountType, mainBranch, devBranch, warnings, log } = options
  await selfHealDisabledEggyRulesets({
    client,
    repoPath,
    mainBranch,
    devBranch
  }).catch(() => [])

  let planRestricted = false
  const rulesetsCheck = await client
    .request<Array<{ name?: unknown; target?: unknown; enforcement?: unknown }>>(
      `${repoPath}/rulesets?per_page=100`
    )
    .catch(() => ({ ok: false, status: 0, data: null, errorMessage: '' }))

  if (isGitHubRulesetPlanRestrictionError(rulesetsCheck.status, rulesetsCheck.errorMessage)) {
    planRestricted = true
  }

  const unprotectedBranches: string[] = []
  let mainProtectionConfirmed = false
  for (const requiredBranch of Array.from(new Set([mainBranch, devBranch]))) {
    const brRes = await client
      .request<{ protected?: unknown }>(`${repoPath}/branches/${encodeRefPath(requiredBranch)}`)
      .catch(() => ({ ok: false, status: 0, data: null, errorMessage: '' }))
    if (brRes.ok && brRes.data && brRes.data.protected === true) {
      if (requiredBranch === mainBranch) {
        mainProtectionConfirmed = true
      }
    } else if (brRes.ok && brRes.data && brRes.data.protected === false) {
      unprotectedBranches.push(requiredBranch)
    } else {
      // Fail-safe: unknown / failed branch protection lookup must NOT be treated as confirmed protection
      unprotectedBranches.push(requiredBranch)
    }
  }

  if (planRestricted || unprotectedBranches.length > 0) {
    let isPrivate: boolean | undefined = planRestricted ? true : undefined
    let resolvedMode: 'personal' | 'organization' = accountType
    let deleteBranchOnMergeDisabled = false
    const repoMeta = await client
      .request<{
        private?: unknown
        delete_branch_on_merge?: unknown
        owner?: { type?: unknown }
      }>(repoPath)
      .catch(() => ({ ok: false, status: 0, data: null, errorMessage: '' }))
    if (repoMeta.ok && repoMeta.data) {
      if (typeof repoMeta.data.private === 'boolean') {
        isPrivate = repoMeta.data.private
      }
      if (repoMeta.data.delete_branch_on_merge === false) {
        deleteBranchOnMergeDisabled = true
      }
      if (String(repoMeta.data.owner?.type || '').toLowerCase() === 'organization') {
        resolvedMode = 'organization'
      }
    }
    const warning = formatUnprotectedRepositoryWarning({
      repository: fullRepo,
      mode: resolvedMode,
      mainBranch,
      devBranch,
      isPrivate: isPrivate ?? planRestricted,
      unprotectedBranches:
        unprotectedBranches.length > 0 ? unprotectedBranches : [mainBranch, devBranch],
      planRestricted,
      deleteBranchOnMergeDisabled
    })
    if (!warnings.includes(warning)) {
      warnings.push(warning)
      log(`⚠️  ${warning}`)
    }
    return {
      mainBranchUnprotected: !mainProtectionConfirmed || planRestricted || unprotectedBranches.includes(mainBranch),
      unprotectedBranches
    }
  }

  return { mainBranchUnprotected: !mainProtectionConfirmed, unprotectedBranches: [] }
}

export async function runReleaseWorkflow(
  options: ReleaseWorkflowOptions
): Promise<ReleaseWorkflowResult> {
  const env = options.env ?? process.env
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const sleep = options.sleep ?? defaultSleep
  const log = options.log ?? (() => {})
  const waitTimeoutMs =
    typeof options.waitTimeoutMs === 'number' && options.waitTimeoutMs > 0
      ? options.waitTimeoutMs
      : 15 * 60 * 1000
  const pollIntervalMs =
    typeof options.pollIntervalMs === 'number' && options.pollIntervalMs >= 10
      ? options.pollIntervalMs
      : 5_000
  const warnings: string[] = []

  const stopModes = [options.draftOnly, options.stageOnly, options.readyOnly].filter(Boolean).length
  if (stopModes > 1) {
    throw new CliError('Specify at most one of --draft-only, --stage, or --ready-only.')
  }
  if (options.breaking && options.minor) {
    throw new CliError('Cannot specify both --breaking (--major) and --minor.')
  }
  if (options.hotfix && options.breaking) {
    throw new CliError('Cannot combine --hotfix with --breaking; hotfix releases only ship non-breaking bugfixes.')
  }
  if (options.hotfix && options.syncDev) {
    throw new CliError(
      "Refusing '--sync-dev' with '--hotfix': syncing 'dev' into a 'hotfix/v*' branch is strictly forbidden because 'dev' can carry unreleased features into Production. To backport a specific non-breaking 'fix' commit onto 'hotfix/v*', use: eggy task fix \"<title>\" --hotfix --cherry-pick <commit-sha> (not recommended)."
    )
  }
  if (options.resume && options.syncDev) {
    throw new CliError("Cannot combine '--resume' (advance frozen release as-is) with '--sync-dev'.")
  }

  const gitLocalEnv: NodeJS.ProcessEnv = { ...env, GIT_TERMINAL_PROMPT: '0' }
  delete gitLocalEnv.GH_TOKEN
  delete gitLocalEnv.GITHUB_TOKEN

  checkRequiredCommands({ exec, env: gitLocalEnv })

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env: gitLocalEnv }).trim()
    )
  } catch {
    throw new CliError(
      `Current directory '${baseCwd}' is not inside a Git repository. Run 'eggy release' inside a cloned repository.`
    )
  }

  const conflicts = detectLocalConflicts({ repoRoot, exec, env: gitLocalEnv })
  if (conflicts.length > 0) {
    throw new CliError(
      `Cannot start release while unresolved Git conflicts exist: ${conflicts.join(', ')}.`
    )
  }
  const activeOp = detectInProgressGitOperation({ repoRoot, exec, env: gitLocalEnv })
  if (activeOp) {
    throw new CliError(
      `Cannot start release while a Git ${activeOp} operation is in progress.`
    )
  }

  const dirtyPorcelain = exec('git', ['status', '--porcelain'], {
    cwd: repoRoot,
    env: gitLocalEnv
  }).trim()
  const localWorkingTreeDirty = dirtyPorcelain.length > 0
  if (localWorkingTreeDirty) {
    if (options.dryRun) {
      warnings.push(
        "Local working tree has uncommitted changes (not yet pushed to remote 'dev' and not included in this dry-run preview)."
      )
    } else if (!options.calledFromProduction) {
      throw new CliError(
        "Local working tree has uncommitted changes. Ship them to 'dev' first (via 'eggy push') or stash them so you know with 100% certainty what is included in this release."
      )
    } else {
      log(
        'Local working tree has uncommitted changes — promoting remote release via GitHub API without switching your active local branch...'
      )
    }
  }

  const repoCfg = loadRepoEggyPushConfig(repoRoot, options.devBranch)
  const mainBranch = options.mainBranch
    ? validateBranchNameInput(options.mainBranch, 'main-branch')
    : repoCfg.mainBranch
  const devBranch = repoCfg.devBranch

  let rawOriginUrl = ''
  try {
    rawOriginUrl = exec('git', ['remote', 'get-url', 'origin'], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()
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
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  void normalizeOptionalPhoneE164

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
  const repoWebOrigin = resolveReleaseWebOrigin(safeOriginUrl, auth.hostname)
  const repoWebUrl = `${repoWebOrigin}/${fullRepo}`

  let envUrls = resolveRepoReleaseEnvironmentUrls({
    repoRoot,
    repoName: repo,
    fullRepo,
    repoWebOrigin,
    explicitDomain: options.domain
  })

  const gitNetEnv: NodeJS.ProcessEnv = {
    ...gitLocalEnv,
    GH_TOKEN: auth.token,
    GH_HOST: auth.hostname || 'github.com',
    GIT_TERMINAL_PROMPT: '0'
  }
  const credArgs = gitCredentialArgs(safeOriginUrl)

  const hooksSetup = reinforceLocalBranchLocksAndTrustedHooks({
    repoRoot,
    repoOwner: owner,
    actorLogin: identity.login,
    devBranch,
    hotfixBranch: repoCfg.hotfixBranch,
    exec,
    env: gitLocalEnv
  })
  if (hooksSetup.untrustedHooksWarning) {
    warnings.push(hooksSetup.untrustedHooksWarning)
  }

  // Non-blocking remote branch protection & ruleset verification (emits persistent WARNING on unprotected / Free private repos)
  let mainBranchUnprotected = false
  if (!options.dryRun) {
    const protectionStatus = await inspectAndWarnRemoteProtectedBranches({
      client,
      repoPath,
      fullRepo,
      accountType: repoCfg.accountType === 'organization' ? 'organization' : 'personal',
      mainBranch,
      devBranch,
      warnings,
      log
    })
    mainBranchUnprotected = protectionStatus.mainBranchUnprotected

    // Pre-flight Zero-Orphan-Stash sweep & unapplied `[conflict]` Eggy auto-stash gate
    try {
      exec('git', [...credArgs, 'fetch', 'origin', mainBranch, devBranch], {
        cwd: repoRoot,
        env: gitNetEnv
      })
    } catch {
      // Best-effort offline/mock fetch; inspectRepositoryStashes evaluates existing standing remote refs
    }
    const stashSweep = pruneRedundantStashes({
      repoRoot,
      mainBranch,
      devBranch,
      includeManual: false,
      exec,
      env: gitLocalEnv,
      log
    })
    const remainingStashes =
      stashSweep.remaining.length > 0
        ? stashSweep.remaining
        : inspectRepositoryStashes({ repoRoot, mainBranch, devBranch, exec, env: gitLocalEnv })
    const unappliedConflictStashes = remainingStashes.filter(
      (s) => s.originKind === 'eggy-conflict' || s.originKind === 'eggy-auto'
    )
    const parkedNoCarryStashes = remainingStashes.filter((s) => s.originKind === 'eggy-parked')
    if (unappliedConflictStashes.length > 0 && !options.ignoreStashes) {
      const first = unappliedConflictStashes[0]!
      const fileHint =
        first.changedFiles.length > 0
          ? ` touching ${first.changedFiles.slice(0, 4).join(', ')}${first.changedFiles.length > 4 ? ` (+${first.changedFiles.length - 4} more)` : ''}`
          : ''
      if (options.hotfix) {
        warnings.push(
          `Emergency hotfix proceeding with ${unappliedConflictStashes.length} unapplied Eggy auto-stash(es) in 'git stash list' (${first.selector}: '${first.subject}'${fileHint}). Inspect later with 'eggy stash list'.`
        )
      } else {
        throw new CliError(
          `Pre-flight blocked: ${unappliedConflictStashes.length} unapplied Eggy auto-stash(es) remain in 'git stash list' (${first.selector}: '${first.subject}'${fileHint}). Inspect/resolve with 'eggy stash list', 'eggy stash apply ${first.selector}', or 'eggy stash drop ${first.selector}', or pass '--ignore-stashes' to proceed.`
        )
      }
    }
    if (parkedNoCarryStashes.length > 0) {
      warnings.push(
        `Reminder: ${parkedNoCarryStashes.length} intentionally parked '--no-carry' stash(es) remain in 'git stash list' (inspect anytime with 'eggy stash list').`
      )
    }
  }

  async function fetchPaginatedArray<T>(
    basePathWithPerPage: string,
    maxPages = 10
  ): Promise<{ ok: boolean; status: number; errorMessage: string; items: T[]; truncated: boolean }> {
    const items: T[] = []
    let truncated = false
    for (let page = 1; page <= maxPages; page += 1) {
      const pagePath =
        page === 1 ? basePathWithPerPage : `${basePathWithPerPage}&page=${page}`
      const res = await client.request<T[]>(pagePath)
      if (!res.ok || !Array.isArray(res.data)) {
        return {
          ok: false,
          status: res.status,
          errorMessage: res.errorMessage,
          items: [],
          truncated: page > 1
        }
      }
      items.push(...res.data)
      if (res.data.length < 100) break
      if (page === maxPages) truncated = true
    }
    return { ok: true, status: 200, errorMessage: '', items, truncated }
  }

  let releasePromotedFromDraft = false
  let releaseReadyTransitionAtMs = 0
  let releaseReadyTimestampFromServer = false
  const preReadyCompletedReleaseCrIds = new Set<number>()
  const preReadyCompletedReleaseCrStatusKeys = new Set<string>()

  async function inspectCommitChecksForSha(
    targetSha: string,
    includeCodeRabbit: boolean
  ): Promise<{
    pending: string[]
    failures: PushCheckFailure[]
    totalSeen: number
    seenLowerNames: Set<string>
    codeRabbitCheckSeen: boolean
    codeRabbitCheckDone: boolean
    codeRabbitAppSeenAny: boolean
    onlyQueuedCodeRabbitPending: boolean
    completedCodeRabbitCheckIds: number[]
    completedCodeRabbitStatusKeys: string[]
  }> {
    const fetchAllCheckRuns = async (): Promise<RawReleaseCheckRun[]> => {
      const allRuns: RawReleaseCheckRun[] = []
      const basePath = `${repoPath}/commits/${encodeURIComponent(targetSha)}/check-runs?per_page=100&filter=latest`
      for (let page = 1; page <= 10; page += 1) {
        const pagePath = page === 1 ? basePath : `${basePath}&page=${page}`
        const res = await client.request<{ check_runs?: RawReleaseCheckRun[] }>(pagePath)
        if (!res.ok || !Array.isArray(res.data?.check_runs)) break
        allRuns.push(...res.data.check_runs)
        if (res.data.check_runs.length < 100) break
      }
      return allRuns
    }

    const [allCheckRuns, statusRes] = await Promise.all([
      fetchAllCheckRuns(),
      client.request<{
        statuses?: Array<{
          context?: unknown
          state?: unknown
          target_url?: unknown
          description?: unknown
          updated_at?: unknown
          created_at?: unknown
        }>
      }>(`${repoPath}/commits/${encodeURIComponent(targetSha)}/status`)
    ])

    const latestCheckRuns = selectLatestReleaseCheckRuns(allCheckRuns)

    const seenLowerNames = new Set<string>()
    const pending: string[] = []
    const failures: PushCheckFailure[] = []
    let codeRabbitCheckSeen = false
    let codeRabbitCheckDone = true
    let codeRabbitAppSeenAny = false
    let nonQueuedOrNonCrPendingCount = 0
    const completedCodeRabbitCheckIds: number[] = []
    const completedCodeRabbitStatusKeys: string[] = []
    const readyCutoffMs = releaseReadyTimestampFromServer
      ? releaseReadyTransitionAtMs
      : releaseReadyTransitionAtMs - 2_000

    for (const check of latestCheckRuns) {
      seenLowerNames.add(check.name.toLowerCase())
      const isCr = isCodeRabbitCheck(check)
      if (isCr) {
        codeRabbitAppSeenAny = true
        if (check.status === 'completed' && check.id !== undefined) {
          completedCodeRabbitCheckIds.push(check.id)
        }
        const isStaleDraftCr =
          includeCodeRabbit &&
          releasePromotedFromDraft &&
          check.status === 'completed' &&
          ((check.id !== undefined && preReadyCompletedReleaseCrIds.has(check.id)) ||
            (check.completedAtMs !== undefined &&
              check.completedAtMs !== null &&
              check.completedAtMs < readyCutoffMs) ||
            isDraftSkippedCodeRabbitText(check.summary) ||
            (check.conclusion?.toLowerCase() === 'skipped' &&
              (!check.summary || /\bdraft\b/i.test(check.summary))))
        if (isStaleDraftCr) continue
        codeRabbitCheckSeen = true
        if (check.status !== 'completed') codeRabbitCheckDone = false
        if (!includeCodeRabbit) continue
      }
      if (check.status !== 'completed') {
        if (!isCr || check.status.toLowerCase() !== 'queued') {
          nonQueuedOrNonCrPendingCount += 1
        }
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
      { state: string; url: string; description: string; updatedAtMs: number | null }
    >()
    for (const st of statusRes.data?.statuses ?? []) {
      const ctx = typeof st.context === 'string' ? st.context.trim() : ''
      if (!ctx || latestStatusByCtx.has(ctx)) continue
      latestStatusByCtx.set(ctx, {
        state: typeof st.state === 'string' ? st.state : 'pending',
        url: typeof st.target_url === 'string' ? st.target_url : '',
        description: typeof st.description === 'string' ? st.description : '',
        updatedAtMs: parseReleaseIsoTimestampMs(st.updated_at ?? st.created_at)
      })
    }

    for (const [ctx, st] of latestStatusByCtx.entries()) {
      seenLowerNames.add(ctx.toLowerCase())
      const isCr = ctx.toLowerCase().includes('coderabbit')
      if (isCr) {
        codeRabbitAppSeenAny = true
        const statusKey = `${ctx.toLowerCase()}::${st.updatedAtMs ?? ''}`
        if (st.state !== 'pending') {
          completedCodeRabbitStatusKeys.push(statusKey)
        }
        const isStaleDraftStatus =
          includeCodeRabbit &&
          releasePromotedFromDraft &&
          st.state !== 'pending' &&
          (preReadyCompletedReleaseCrStatusKeys.has(statusKey) ||
            (st.updatedAtMs !== null && st.updatedAtMs < readyCutoffMs) ||
            isDraftSkippedCodeRabbitText(st.description))
        if (isStaleDraftStatus) continue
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
          detailsUrl: st.url || undefined,
          summary: st.description || undefined
        })
      }
    }

    return {
      pending,
      failures,
      totalSeen: latestCheckRuns.length + latestStatusByCtx.size,
      seenLowerNames,
      codeRabbitCheckSeen,
      codeRabbitCheckDone,
      codeRabbitAppSeenAny,
      onlyQueuedCodeRabbitPending: pending.length > 0 && nonQueuedOrNonCrPendingCount === 0,
      completedCodeRabbitCheckIds,
      completedCodeRabbitStatusKeys
    }
  }

  // Load all existing SemVer tags on the repository (up to 5,000 tags; fail closed on lookup error or truncation)
  const MAX_TAG_PAGES = 50
  const allTags: Array<{ name: string; sha: string }> = []
  for (let page = 1; page <= MAX_TAG_PAGES; page += 1) {
    const tagsRes = await client.request<Array<{ name?: unknown; commit?: { sha?: unknown } }>>(
      `${repoPath}/tags?per_page=100&page=${page}`
    )
    if (!tagsRes.ok || !Array.isArray(tagsRes.data)) {
      throw new CliError(
        `Failed to list existing SemVer tags on '${fullRepo}' (${tagsRes.errorMessage}).`
      )
    }
    if (tagsRes.data.length === 0) break
    for (const item of tagsRes.data) {
      if (typeof item?.name === 'string' && typeof item?.commit?.sha === 'string') {
        allTags.push({ name: item.name, sha: item.commit.sha })
      }
    }
    if (tagsRes.data.length < 100) break
    if (page === MAX_TAG_PAGES) {
      throw new CliError(
        `Repository '${fullRepo}' has more than ${MAX_TAG_PAGES * 100} Git tags; refusing to compute next SemVer from a truncated tag list. Pass '--version <vX.Y.Z>' after pruning legacy non-SemVer tags.`
      )
    }
  }

  // Check if an active Release PR targeting `<mainBranch>` already exists (paginated across all same-repo open PRs)
  const openMainPrsRes = await fetchPaginatedArray<{
    number?: unknown
    node_id?: unknown
    title?: unknown
    body?: unknown
    html_url?: unknown
    draft?: unknown
    head?: {
      ref?: unknown
      sha?: unknown
      label?: unknown
      repo?: { full_name?: unknown; fork?: unknown } | null
    } | null
  }>(`${repoPath}/pulls?state=open&base=${encodeURIComponent(mainBranch)}&per_page=100`)

  interface StagedReleasePrInfo {
    number: number
    nodeId: string
    title: string
    body: string
    htmlUrl: string
    draft: boolean
    headRef: string
    headSha: string
    version: string
  }
  let existingStagedPr: StagedReleasePrInfo | null = null

  const configuredReleaseStem = repoCfg.releaseBranch || 'release'
  const configuredReleaseRe = buildVersionedBranchRegex(configuredReleaseStem)
  const latestTagBeforeStage = findLatestReleaseTag(allTags)
  let activeHotfixMainPr: { number: number; headRef: string } | null = null

  if (openMainPrsRes.ok) {
    let matchedOpenReleasePrs: StagedReleasePrInfo[] = []
    for (const pr of openMainPrsRes.items) {
      if (!isSameRepoPullRequestHead(pr?.head, fullRepo, owner)) continue
      const headRef = typeof pr?.head?.ref === 'string' ? pr.head.ref.trim() : ''
      const titleText = typeof pr?.title === 'string' ? pr.title.trim() : ''
      const relMatch = headRef.match(RELEASE_BRANCH_RE) ?? headRef.match(configuredReleaseRe)
      const parsedHfBranch = repoCfg.hotfixBranch
        ? parseVersionedHotfixBranch(headRef, repoCfg.hotfixBranch)
        : null
      const isHotfixPr =
        Boolean(parsedHfBranch) ||
        (Boolean(
          repoCfg.hotfixBranch &&
            (headRef === repoCfg.hotfixBranch || headRef.startsWith(`${repoCfg.hotfixBranch}/`))
        ) &&
          /^release:\s+v/i.test(titleText))
      if (isHotfixPr && typeof pr?.number === 'number' && !activeHotfixMainPr) {
        activeHotfixMainPr = { number: pr.number, headRef }
      }
      const parsedTitleVer = isHotfixPr
        ? parseReleaseSemver(titleText.replace(/^release:\s+v?/i, '').trim())
        : null
      const matchedVersion =
        relMatch?.[1] ?? parsedHfBranch?.version ?? parsedTitleVer?.version ?? null

      if (matchedVersion && typeof pr?.number === 'number') {
        if (options.hotfix && !isHotfixPr) continue
        if (!options.hotfix && isHotfixPr && !options.mergeToMain) continue
        matchedOpenReleasePrs.push({
          number: pr.number,
          nodeId: typeof pr.node_id === 'string' ? pr.node_id : '',
          title: titleText || `release: v${matchedVersion}`,
          body: typeof pr.body === 'string' ? pr.body : '',
          htmlUrl: typeof pr.html_url === 'string' ? pr.html_url : '',
          draft: Boolean(pr.draft),
          headRef,
          headSha: typeof pr?.head?.sha === 'string' ? pr.head.sha : '',
          version: matchedVersion
        })
      }
    }

    if (!options.mergeToMain && !options.hotfix && latestTagBeforeStage && matchedOpenReleasePrs.length > 0) {
      const monotonicPrs: StagedReleasePrInfo[] = []
      for (const candidate of matchedOpenReleasePrs) {
        if (compareReleaseSemver(candidate.version, latestTagBeforeStage) <= 0) {
          const msg = `Existing staged release branch '${candidate.headRef}' (PR #${candidate.number}) has version 'v${candidate.version}' <= latest tag 'v${latestTagBeforeStage.version}'; cutting next monotonic release branch instead.`
          warnings.push(msg)
          log(`Warning: ${msg}`)
        } else {
          monotonicPrs.push(candidate)
        }
      }
      matchedOpenReleasePrs = monotonicPrs
    }

    if (matchedOpenReleasePrs.length > 1) {
      const wantedFromFlag = options.explicitVersion
        ? parseReleaseSemver(options.explicitVersion)?.version ?? null
        : options.confirmToken
          ? (() => {
              const raw = options.confirmToken.trim()
              const verToken = raw.includes('@')
                ? raw.slice(raw.lastIndexOf('@') + 1)
                : raw.includes(' ')
                  ? raw.slice(raw.lastIndexOf(' ') + 1)
                  : raw
              return parseReleaseSemver(verToken)?.version ?? null
            })()
          : null
      const exactFiltered = wantedFromFlag
        ? matchedOpenReleasePrs.filter((c) => c.version === wantedFromFlag)
        : []
      if (exactFiltered.length === 1) {
        existingStagedPr = exactFiltered[0]!
      } else {
        const listStr = matchedOpenReleasePrs
          .map((c) => `PR #${c.number} ('${c.headRef}')`)
          .join(', ')
        throw new CliError(
          `Multiple open release Pull Requests targeting '${mainBranch}' exist on '${fullRepo}': ${listStr}. Close stale release PRs or disambiguate with '--version <vX.Y.Z>'.`
        )
      }
    } else if (matchedOpenReleasePrs.length === 1) {
      const single = matchedOpenReleasePrs[0]!
      if (options.explicitVersion) {
        const wanted = parseReleaseSemver(options.explicitVersion)
        if (wanted && wanted.version !== single.version) {
          throw new CliError(
            `An open release Pull Request #${single.number} ('${single.headRef}' -> '${mainBranch}') is already in flight on '${fullRepo}'. Run 'eggy production' to ship PR #${single.number} or close it before starting 'v${wanted.version}'.`
          )
        }
      }
      existingStagedPr = single
    }
  }

  // Also warn (without crashing!) if an orphaned `release/v<old>` branch exists on remote with `old <= latestTag`
  if (!existingStagedPr && !options.mergeToMain && !options.hotfix && latestTagBeforeStage) {
    try {
      const matchingRelRefs = await client.request<Array<{ ref?: unknown }>>(
        `${repoPath}/git/matching-refs/heads/${encodeRefPath(configuredReleaseStem)}/v`
      )
      if (matchingRelRefs.ok && Array.isArray(matchingRelRefs.data)) {
        for (const item of matchingRelRefs.data) {
          const refStr = typeof item?.ref === 'string' ? item.ref.trim() : ''
          const shortName = refStr.startsWith('refs/heads/')
            ? refStr.slice('refs/heads/'.length)
            : ''
          const m = shortName.match(RELEASE_BRANCH_RE) ?? shortName.match(configuredReleaseRe)
          const oldVer = m?.[1]
          if (oldVer && compareReleaseSemver(oldVer, latestTagBeforeStage) <= 0) {
            const msg = `Existing release branch '${shortName}' has version 'v${oldVer}' <= latest tag 'v${latestTagBeforeStage.version}'; pruning stale branch and cutting next monotonic release branch instead.`
            if (!warnings.includes(msg)) {
              warnings.push(msg)
              log(`Warning: ${msg}`)
            }
            if (!options.dryRun) {
              await client
                .request(`${repoPath}/git/refs/heads/${encodeRefPath(shortName)}`, {
                  method: 'DELETE'
                })
                .catch(() => undefined)
            }
          }
        }
      }
    } catch {
      // Best-effort check for orphaned release branches
    }
  }

  const mainBranchSha = await client.getBranchSha!(owner, repo, mainBranch)

  if (options.resume && !existingStagedPr) {
    throw new CliError(
      `No active staged release Pull Request targeting '${mainBranch}' exists on '${fullRepo}' to '--resume'.`
    )
  }

  // Active Hotfix Priority Lock: whenever an emergency `hotfix/v*` PR or unmerged `hotfix/v*` branch ahead of `main`
  // is in flight, block both non-hotfix `eggy release` AND non-hotfix `eggy production` so Production never regresses
  // or breaks monotonic SemVer tags.
  if (!options.hotfix && repoCfg.hotfixBranch) {
    let blockingHotfixRef: string | null = activeHotfixMainPr?.headRef ?? null
    const blockingHotfixPrNum: number | null = activeHotfixMainPr?.number ?? null
    if (!blockingHotfixRef) {
      const hfProbe = await resolveRemoteHotfixBranchTarget({
        client,
        owner,
        repo,
        mainBranch,
        mainSha: mainBranchSha,
        hotfixConfigValue: repoCfg.hotfixBranch,
        repoRoot,
        exec,
        localGitEnv: gitLocalEnv,
        knownTagNames: allTags
      }).catch(() => null)
      if (hfProbe && hfProbe.existsOnRemote && hfProbe.aheadOfMain > 0) {
        blockingHotfixRef = hfProbe.branchName
      }
    }
    if (blockingHotfixRef) {
      const invokedCmd = options.calledFromProduction ? 'eggy production' : 'eggy release'
      const syncStagedHint = existingStagedPr
        ? ` (and '${existingStagedPr.headRef}' via '--sync-main')`
        : ''
      throw new CliError(
        `Release blocked by active emergency hotfix '${blockingHotfixRef}'${blockingHotfixPrNum ? ` (PR #${blockingHotfixPrNum})` : ''}. Ship '${blockingHotfixRef}' to '${mainBranch}' first via 'eggy production --hotfix' and ensure '${mainBranch}' is synced into '${devBranch}'${syncStagedHint} before running '${invokedCmd}'.`
      )
    }
  }

  let sourceBranch: string
  if (options.hotfix) {
    if (!repoCfg.hotfixBranch) {
      throw new CliError(
        "Hotfix branch is disabled ('hotfixBranch: null' in .github/eggy.json). Configure 'hotfixBranch' before running 'eggy release --hotfix'."
      )
    }
    if (existingStagedPr) {
      sourceBranch = existingStagedPr.headRef
    } else {
      const resolvedHf = await resolveRemoteHotfixBranchTarget({
        client,
        owner,
        repo,
        mainBranch,
        mainSha: mainBranchSha,
        hotfixConfigValue: repoCfg.hotfixBranch,
        repoRoot,
        exec,
        localGitEnv: gitLocalEnv,
        knownTagNames: allTags
      })
      sourceBranch = resolvedHf.branchName
    }
  } else if (existingStagedPr) {
    sourceBranch = existingStagedPr.headRef
  } else {
    sourceBranch = devBranch
  }

  let sourceBranchSha = await client.getBranchSha!(owner, repo, sourceBranch)

  type RawCommitPayload = {
    sha?: unknown
    commit?: { message?: unknown }
    parents?: unknown[]
  }

  async function parseAndGatherReleaseCommits(
    baseBranch: string,
    headBranch: string,
    baseKnownSha: string
  ): Promise<{ aheadBy: number; behindBy: number; commits: ReleaseCommitEntry[] }> {
    const cmp = await client.request<{
      ahead_by?: unknown
      behind_by?: unknown
      total_commits?: unknown
      merge_base_commit?: { sha?: unknown } | null
      commits?: RawCommitPayload[]
    }>(`${repoPath}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(headBranch)}`)

    if (!cmp.ok || !cmp.data) {
      throw new CliError(
        `Failed to compare '${baseBranch}...${headBranch}' on '${fullRepo}' (${cmp.errorMessage}).`
      )
    }

    const ahead = Number(cmp.data.ahead_by ?? 0)
    const behind = Number(cmp.data.behind_by ?? 0)
    let rawCommitItems: RawCommitPayload[] = Array.isArray(cmp.data.commits)
      ? [...cmp.data.commits]
      : []

    // GitHub's REST `/compare` endpoint caps `commits` at 250 entries even when `ahead_by` > 250!
    // Fetch remaining commits via paginated `/commits?sha=<headBranch>` so later `feat:` or `BREAKING CHANGE:` commits are never truncated.
    if (ahead > rawCommitItems.length && ahead > 0) {
      const stopSha =
        typeof cmp.data.merge_base_commit?.sha === 'string' && cmp.data.merge_base_commit.sha.trim()
          ? cmp.data.merge_base_commit.sha.trim()
          : baseKnownSha
      const walkedReverse: RawCommitPayload[] = []
      let reachedBase = false
      for (let page = 1; page <= 25 && !reachedBase && walkedReverse.length < ahead; page += 1) {
        const listRes = await client.request<RawCommitPayload[]>(
          `${repoPath}/commits?sha=${encodeURIComponent(headBranch)}&per_page=100&page=${page}`
        )
        if (!listRes.ok || !Array.isArray(listRes.data) || listRes.data.length === 0) {
          break
        }
        for (const item of listRes.data) {
          const itemSha = typeof item?.sha === 'string' ? item.sha.trim() : ''
          if (!itemSha) continue
          if (itemSha === stopSha || itemSha === baseKnownSha) {
            reachedBase = true
            break
          }
          walkedReverse.push(item)
          if (walkedReverse.length >= ahead) break
        }
        if (listRes.data.length < 100) break
      }

      if (walkedReverse.length > rawCommitItems.length) {
        rawCommitItems = walkedReverse.reverse()
      } else if (walkedReverse.length > 0) {
        const seenShas = new Set(
          rawCommitItems
            .map((c) => (typeof c?.sha === 'string' ? c.sha.trim() : ''))
            .filter(Boolean)
        )
        for (const extra of walkedReverse.reverse()) {
          const extraSha = typeof extra?.sha === 'string' ? extra.sha.trim() : ''
          if (extraSha && !seenShas.has(extraSha)) {
            seenShas.add(extraSha)
            rawCommitItems.push(extra)
          }
        }
      }
    }

    const parsedCommits: ReleaseCommitEntry[] = []
    for (const raw of rawCommitItems) {
      const sha = typeof raw?.sha === 'string' ? raw.sha.trim() : ''
      const message = typeof raw?.commit?.message === 'string' ? raw.commit.message.trim() : ''
      const parentCount = Array.isArray(raw?.parents) ? raw.parents.length : 1
      if (!sha || parentCount > 1) continue
      const [firstLine = '', ...rest] = message.split(/\r?\n/)
      const subject = firstLine.trim()
      if (/^chore:\s+sync\s+/i.test(subject) || /^release:\s+v/i.test(subject)) continue
      parsedCommits.push({
        sha,
        subject: subject || 'commit',
        body: rest.join('\n').trim(),
        message
      })
    }

    if (parsedCommits.length === 0 && rawCommitItems.length > 0) {
      for (const raw of rawCommitItems) {
        const sha = typeof raw?.sha === 'string' ? raw.sha.trim() : ''
        const message = typeof raw?.commit?.message === 'string' ? raw.commit.message.trim() : ''
        if (!sha) continue
        const [firstLine = '', ...rest] = message.split(/\r?\n/)
        parsedCommits.push({
          sha,
          subject: firstLine.trim() || 'commit',
          body: rest.join('\n').trim(),
          message
        })
      }
    }

    return { aheadBy: ahead, behindBy: behind, commits: parsedCommits }
  }

  // Guard 1: Check open child fix PRs targeting `<sourceBranch>` (`release/vX.Y.Z` OR `hotfix`!)
  // and when resuming an existing staged Release PR (`release/vX.Y.Z -> main`), check if `dev` has advanced (`--sync-dev`).
  let didSyncReleaseBranch = false
  if (existingStagedPr || options.hotfix) {
    const childTargetBranch = existingStagedPr ? existingStagedPr.headRef : sourceBranch
    const openChildFixPrsRes = await fetchPaginatedArray<{
      number?: unknown
      title?: unknown
      head?: {
        ref?: unknown
        label?: unknown
        repo?: { full_name?: unknown; fork?: unknown } | null
      } | null
    }>(`${repoPath}/pulls?state=open&base=${encodeURIComponent(childTargetBranch)}&per_page=100`)

    const sameRepoChildPrs = openChildFixPrsRes.ok
      ? openChildFixPrsRes.items.filter((p) => isSameRepoPullRequestHead(p?.head, fullRepo, owner))
      : []

    if (sameRepoChildPrs.length > 0) {
      const nonFixChildPrs = sameRepoChildPrs.filter((p) => {
        const h = typeof p?.head?.ref === 'string' ? p.head.ref.trim() : ''
        return !h.startsWith('fix/') || h.length <= 'fix/'.length
      })
      if (!options.stageOnly && nonFixChildPrs.length > 0) {
        const invalidList = nonFixChildPrs
          .filter((p) => typeof p?.number === 'number')
          .map((p) => `#${p.number}${typeof p.head?.ref === 'string' ? ` (${p.head.ref})` : ''}`)
          .slice(0, 5)
          .join(', ')
        throw new CliError(
          `Refusing to promote '${childTargetBranch}' into '${mainBranch}' while non-'fix/*' Pull Request(s) target '${childTargetBranch}': ${invalidList}. '${childTargetBranch}' strictly accepts non-breaking 'fix/*' branches only — close those PR(s) and recreate them on '${devBranch}' via 'eggy task <type> "<title>"'.`
        )
      }
      const uatList = sameRepoChildPrs
        .filter((p) => typeof p?.number === 'number')
        .map((p) => `#${p.number}${typeof p.head?.ref === 'string' ? ` (${p.head.ref})` : ''}`)
        .slice(0, 5)
        .join(', ')
      const kindLabel = options.hotfix ? 'hotfix' : 'UAT fix'
      if (options.mergeToMain) {
        throw new CliError(
          `Refusing to merge '${childTargetBranch}' into '${mainBranch}' while ${sameRepoChildPrs.length} open ${kindLabel} Pull Request(s) targeting '${childTargetBranch}' remain unmerged: ${uatList}. Finish merging or close them first.`
        )
      }
      warnings.push(
        `Open ${kindLabel} Pull Request(s) targeting '${childTargetBranch}' are still unmerged: ${uatList}. Merge them before running 'eggy production'.`
      )
    }
  }

  if (existingStagedPr && !options.hotfix) {
    const cmpStagedToDev = await client.request<{
      ahead_by?: unknown
      behind_by?: unknown
    }>(
      `${repoPath}/compare/${encodeURIComponent(existingStagedPr.headRef)}...${encodeURIComponent(devBranch)}`
    )
    if (cmpStagedToDev.ok && cmpStagedToDev.data) {
      const devAheadOfStaged = Number(cmpStagedToDev.data.ahead_by ?? 0)
      const devBehindStaged = Number(cmpStagedToDev.data.behind_by ?? 0)
      if (devAheadOfStaged > 0) {
        if (options.calledFromProduction) {
          log(
            `Note: ${devAheadOfStaged} newer commit(s) on '${devBranch}' remain strictly excluded from frozen '${existingStagedPr.headRef}' and queued for the next release after '${mainBranch} -> ${devBranch}' sync.`
          )
        } else if (options.resume) {
          warnings.push(
            `Resuming frozen '${existingStagedPr.headRef}' (PR #${existingStagedPr.number}) via '--resume': ${devAheadOfStaged} newer commit(s) on '${devBranch}' remain strictly excluded.`
          )
        } else if (options.syncDev) {
          const openDevSyncPrsRes = await fetchPaginatedArray<{
            number?: unknown
            head?: {
              ref?: unknown
              label?: unknown
              repo?: { full_name?: unknown; fork?: unknown } | null
            } | null
          }>(`${repoPath}/pulls?state=open&base=${encodeURIComponent(devBranch)}&per_page=100`)
          const unresolvedSyncPr = openDevSyncPrsRes.ok
            ? openDevSyncPrsRes.items.find((p) => {
                if (!isSameRepoPullRequestHead(p?.head, fullRepo, owner)) return false
                const h = typeof p?.head?.ref === 'string' ? p.head.ref.trim() : ''
                return h === mainBranch || h.startsWith(`chore/sync-${mainBranch}-`)
              })
            : undefined
          if (unresolvedSyncPr && typeof unresolvedSyncPr.number === 'number') {
            throw new CliError(
              `Refusing '--sync-dev': unresolved '${mainBranch} -> ${devBranch}' sync conflict PR #${unresolvedSyncPr.number} ('${String(unresolvedSyncPr.head?.ref ?? '')}') is still open on '${devBranch}'. Resolve and merge it via 'eggy push' first.`
            )
          }
          const stagedToDevDelta = await parseAndGatherReleaseCommits(
            existingStagedPr.headRef,
            devBranch,
            sourceBranchSha
          )
          const offendingDeltaCommit = stagedToDevDelta.commits.find(
            (c) =>
              !/^fix(?:\([a-z0-9._-]{1,32}\))?:\s+\S/i.test(c.subject) ||
              /BREAKING[ -]CHANGE:/i.test(c.message)
          )
          if (offendingDeltaCommit) {
            throw new CliError(
              `Refusing '--sync-dev' into staged release branch '${existingStagedPr.headRef}': commit '${offendingDeltaCommit.subject}' (${offendingDeltaCommit.sha.slice(0, 7)}) on '${devBranch}' is not a non-breaking 'fix' commit. Staged 'release/v*' branches strictly accept non-breaking 'fix' changes only — ship '${existingStagedPr.headRef}' first via 'eggy production', or backport a single 'fix' commit via 'eggy task fix "<title>" --release --cherry-pick <sha>' (not recommended).`
            )
          }
          const freezeBreakWarning = `NOT RECOMMENDED: '--sync-dev' breaks strict release freeze on '${existingStagedPr.headRef}' by pulling ${devAheadOfStaged} late 'fix' commit(s) from '${devBranch}'. Full CI, Codecov, CodeRabbit, and Staging UAT re-verification is mandatory before 'eggy production'.`
          warnings.push(freezeBreakWarning)
          log(`Warning: ${freezeBreakWarning}`)
          if (
            options.isInteractiveTty &&
            options.prompter &&
            !options.autoConfirmWhenYes &&
            options.confirmToken === undefined &&
            !options.dryRun
          ) {
            const approvedFreezeBreak = await options.prompter.askChoice({
              label: `NOT RECOMMENDED: Break release freeze and sync ${devAheadOfStaged} late 'fix' commit(s) from '${devBranch}' into '${existingStagedPr.headRef}'?`,
              choices: ['no', 'yes'] as const,
              defaultValue: 'no'
            })
            if (approvedFreezeBreak !== 'yes') {
              throw new CliError(
                `Cancelled '--sync-dev'; active release '${existingStagedPr.headRef}' remains frozen.`
              )
            }
          }
          const devFullCmp = await parseAndGatherReleaseCommits(mainBranch, devBranch, mainBranchSha)
          if (devFullCmp.behindBy > 0 && !options.syncMain) {
            throw new CliError(
              `Refusing '--sync-dev': '${devBranch}' is behind '${mainBranch}' by ${devFullCmp.behindBy} commit(s). Sync '${mainBranch}' into '${devBranch}' first (or pass '--sync-main').`
            )
          }
          const devCalculatedPlan = calculateReleaseVersionPlan({
            existingTagNames: allTags,
            commits: devFullCmp.commits,
            forceBreaking: options.breaking,
            forceMinor: options.minor,
            prereleaseChannel: options.prerelease ?? null,
            explicitVersion: options.explicitVersion ?? null
          })
          if (devCalculatedPlan.nextVersion !== existingStagedPr.version) {
            if (devBehindStaged === 0 && !options.dryRun) {
              const oldPrNum = existingStagedPr.number
              const oldRef = existingStagedPr.headRef
              const oldTitle = `release: v${existingStagedPr.version}`
              log(
                `Superseding staged Release PR #${oldPrNum} ('${oldRef}') -> '${devCalculatedPlan.nextTag}' (${devCalculatedPlan.reason}) with 0 unmerged UAT commits...`
              )
              await client
                .request(`${repoPath}/pulls/${oldPrNum}`, {
                  method: 'PATCH',
                  body: { state: 'closed' }
                })
                .catch(() => undefined)
              const openIssuesForSupersede = await listOpenRepositoryIssues(client, repoPath, 3)
              if (openIssuesForSupersede.ok) {
                const supersededIssue = openIssuesForSupersede.items.find(
                  (it) =>
                    typeof it.number === 'number' &&
                    typeof it.title === 'string' &&
                    it.title.trim() === oldTitle
                )
                if (supersededIssue && typeof supersededIssue.number === 'number') {
                  await client
                    .request(`${repoPath}/issues/${supersededIssue.number}`, {
                      method: 'PATCH',
                      body: { state: 'closed', state_reason: 'not_planned' }
                    })
                    .catch(() => undefined)
                }
              }
              await client
                .request(`${repoPath}/git/refs/heads/${encodeRefPath(oldRef)}`, {
                  method: 'DELETE'
                })
                .catch(() => undefined)
              existingStagedPr = null
              sourceBranch = devBranch
              sourceBranchSha = await client.getBranchSha!(owner, repo, devBranch)
            } else {
              throw new CliError(
                `New commits on '${devBranch}' change the required release SemVer from 'v${existingStagedPr.version}' to '${devCalculatedPlan.nextTag}' (${devCalculatedPlan.reason}). Close Pull Request #${existingStagedPr.number} ('${existingStagedPr.headRef}') first, then run 'eggy release' to stage '${devCalculatedPlan.nextTag}'.`
              )
            }
          }
          if (existingStagedPr && !options.dryRun) {
          const latestDevSha = await client.getBranchSha!(owner, repo, devBranch)
          if (devBehindStaged === 0) {
            log(
              `Fast-forwarding '${existingStagedPr.headRef}' (${sourceBranchSha.slice(0, 7)} -> ${latestDevSha.slice(0, 7)}) with ${devAheadOfStaged} new commit(s) from '${devBranch}' (--sync-dev)...`
            )
            const ffRelRes = await client.request(
              `${repoPath}/git/refs/heads/${encodeRefPath(existingStagedPr.headRef)}`,
              { method: 'PATCH', body: { sha: latestDevSha, force: false } }
            )
            if (!ffRelRes.ok) {
              throw new CliError(
                `Failed to fast-forward '${existingStagedPr.headRef}' from '${devBranch}' (${ffRelRes.errorMessage}).`
              )
            }
            sourceBranchSha = latestDevSha
            existingStagedPr.headSha = latestDevSha
            didSyncReleaseBranch = true
          } else {
            log(
              `Linearly syncing ${devAheadOfStaged} new commit(s) from '${devBranch}' into '${existingStagedPr.headRef}' (--sync-dev) with zero synthetic merge commits...`
            )
            const syncDevRes = await syncBranchOntoBaseZeroCommit({
              client,
              repoPath,
              baseBranch: devBranch,
              baseSha: latestDevSha,
              targetBranch: existingStagedPr.headRef,
              protectedMainBranch: mainBranch,
              allowScopedRulesetWindow: true
            })
            if (syncDevRes.status === 'conflict') {
              throw new CliError(
                `Merge conflict while syncing '${devBranch}' into '${existingStagedPr.headRef}'. Resolve the conflict via a 'fix/...' branch targeting '${existingStagedPr.headRef}'.`
              )
            }
            if (!syncDevRes.sha) {
              throw new CliError(
                `Failed to sync '${devBranch}' into '${existingStagedPr.headRef}' (${syncDevRes.errorDetail || 'unable to update branch'}).`
              )
            }
            sourceBranchSha = syncDevRes.sha
            existingStagedPr.headSha = syncDevRes.sha
            didSyncReleaseBranch = true
          }
          }
        } else if (options.dryRun) {
          warnings.push(
            `Release freeze active: Branch '${devBranch}' has ${devAheadOfStaged} newer commit(s) pushed after '${existingStagedPr.headRef}' was staged and strictly excluded from Release PR #${existingStagedPr.number}. Ship '${existingStagedPr.headRef}' via 'eggy production' first (or use 'eggy release --resume' for frozen staging gate; not recommended: '--sync-dev' for non-breaking 'fix' commits only).`
          )
        } else {
          throw new CliError(
            `Release freeze active: '${existingStagedPr.headRef}' (PR #${existingStagedPr.number}) is currently in flight, and '${devBranch}' has ${devAheadOfStaged} newer commit(s) strictly excluded by default. Wait for 'eggy production' to merge '${existingStagedPr.headRef}' into '${mainBranch}' and sync '${mainBranch} -> ${devBranch}' before releasing newer '${devBranch}' commits — or run 'eggy release --resume' to advance ONLY frozen '${existingStagedPr.headRef}' (not recommended: '--sync-dev' for non-breaking 'fix' commits only).`
          )
        }
      }
    }
  }

  // Guard 2: When cutting a fresh release from `<devBranch>`, block on unresolved `main -> dev` conflict sync PRs,
  // warn if open PRs targeting `<devBranch>` are still unmerged, and fail fast if `<sourceBranch>` HEAD has failing CI checks!
  if (!existingStagedPr) {
    if (!options.hotfix) {
      const openDevPrsRes = await fetchPaginatedArray<{
        number?: unknown
        title?: unknown
        head?: {
          ref?: unknown
          label?: unknown
          repo?: { full_name?: unknown; fork?: unknown } | null
        } | null
      }>(`${repoPath}/pulls?state=open&base=${encodeURIComponent(devBranch)}&per_page=100`)
      const sameRepoOpenDevPrs = openDevPrsRes.ok
        ? openDevPrsRes.items.filter((p) => isSameRepoPullRequestHead(p?.head, fullRepo, owner))
        : []
      const unresolvedMainSyncPr = sameRepoOpenDevPrs.find((p) => {
        const h = typeof p?.head?.ref === 'string' ? p.head.ref.trim() : ''
        return h === mainBranch || h.startsWith(`chore/sync-${mainBranch}-`)
      })
      if (unresolvedMainSyncPr && typeof unresolvedMainSyncPr.number === 'number') {
        throw new CliError(
          `Refusing to cut a new release from '${devBranch}': unresolved '${mainBranch} -> ${devBranch}' sync conflict PR #${unresolvedMainSyncPr.number} ('${String(unresolvedMainSyncPr.head?.ref ?? '')}') is still open. Resolve and merge it via 'eggy push' so '${devBranch}' has 100% of '${mainBranch}' commits first.`
        )
      }
      if (sameRepoOpenDevPrs.length > 0) {
        const devPrList = sameRepoOpenDevPrs
          .filter((p) => typeof p?.number === 'number')
          .map(
            (p) =>
              `#${p.number}${typeof p.head?.ref === 'string' ? ` (${sanitizeReleaseMarkdownLine(p.head.ref)})` : ''}`
          )
          .slice(0, 5)
          .join(', ')
        warnings.push(
          `${sameRepoOpenDevPrs.length} open Pull Request(s) targeting '${devBranch}' (${devPrList}) are not yet merged and will not be included in this release.`
        )
      }

      // Mandatory Pre-Release Clean Remote Gate: prune stale remote branches and require ONLY standing
      // branches (`main`, `dev`, and `chore/dependabot`) on `origin` before creating `release/v*`.
      if (!options.dryRun && !options.calledFromProduction) {
        await pruneRemoteGarbageBranches({
          client,
          repoPath,
          repoRoot,
          mainBranch,
          devBranch,
          hotfixBranch: repoCfg.hotfixBranch,
          dependabotPoolBranch: repoCfg.dependabotPoolBranch,
          exec,
          env: gitLocalEnv,
          log
        }).catch(() => undefined)

        if (!options.allowDirtyRemote) {
          const liveBranchesRes = await fetchPaginatedArray<{ name?: unknown }>(
            `${repoPath}/branches?per_page=100`
          )
          if (!liveBranchesRes.ok || liveBranchesRes.truncated) {
            throw new CliError(
              `Pre-flight clean-remote gate could not verify the complete remote branch inventory (${liveBranchesRes.truncated ? 'branch list truncated beyond pagination limit' : liveBranchesRes.errorMessage || `HTTP ${liveBranchesRes.status}`}). Retry when GitHub API is healthy (or pass '--allow-dirty-remote' to override).`
            )
          }
          const standingRemoteBranches = new Set(
            [
              mainBranch,
              devBranch,
              repoCfg.dependabotPoolBranch || 'chore/dependabot'
            ].filter(Boolean)
          )
          const nonStandingBranches = liveBranchesRes.items
            .map((b) => (typeof b?.name === 'string' ? b.name.trim() : ''))
            .filter((name) => Boolean(name) && !standingRemoteBranches.has(name))
          if (nonStandingBranches.length > 0) {
            const allowedList = [...standingRemoteBranches].join(', ')
            throw new CliError(
              `Pre-flight clean-remote gate blocked: remote 'origin' still has ${nonStandingBranches.length} non-standing branch(es): ${nonStandingBranches.slice(0, 10).join(', ')}. Before creating 'release/v*', remote must contain ONLY standing branches (${allowedList}). Merge/delete remaining branches or run 'eggy sync --clean' (or pass '--allow-dirty-remote' to override).`
            )
          }
        }
      }
    }

    if (!options.dryRun && !options.allowFailingSource) {
      const sourceHeadChecks = await inspectCommitChecksForSha(sourceBranchSha, false)
      if (sourceHeadChecks.failures.length > 0) {
        const failList = sourceHeadChecks.failures
          .map((f) => `${f.name} [${f.conclusion}]`)
          .join(', ')
        throw new CliError(
          `Refusing to cut a new release from '${sourceBranch}' (${sourceBranchSha.slice(0, 7)}) while HEAD has failing CI check(s): ${failList}. Fix '${sourceBranch}' first (or pass '--allow-failing-source' to override).`
        )
      }
    }
  }

  let fullComparison = await parseAndGatherReleaseCommits(mainBranch, sourceBranch, mainBranchSha)
  let aheadBy = fullComparison.aheadBy
  let behindBy = fullComparison.behindBy
  let didSyncFromMain = false
  if (aheadBy <= 0) {
    throw new CliError(
      `Branch '${sourceBranch}' has 0 new commits ahead of '${mainBranch}'. Ship at least one commit to '${sourceBranch}' before running 'eggy release'.`
    )
  }
  if (behindBy > 0) {
    if (!options.syncMain || options.dryRun) {
      const cmdHint = options.calledFromProduction
        ? `eggy production${options.hotfix ? ' --hotfix' : ''} --sync-main`
        : `eggy release${options.hotfix ? ' --hotfix' : ''} --sync-main`
      throw new CliError(
        `Branch '${sourceBranch}' is behind '${mainBranch}' by ${behindBy} commit(s) (e.g. from a recent hotfix on '${mainBranch}'). Re-run '${cmdHint}' to merge '${mainBranch}' into '${sourceBranch}' server-side via GitHub API so 100% of '${mainBranch}' commit hashes are preserved.`
      )
    }
    log(
      `Syncing '${mainBranch}' (${mainBranchSha.slice(0, 7)}) into '${sourceBranch}' server-side (--sync-main) with zero synthetic merge commits...`
    )
    const syncMainRes = await syncBranchOntoBaseZeroCommit({
      client,
      repoPath,
      baseBranch: mainBranch,
      baseSha: mainBranchSha,
      targetBranch: sourceBranch,
      protectedMainBranch: mainBranch,
      allowScopedRulesetWindow: true
    })
    if (syncMainRes.status === 'conflict') {
      throw new CliError(
        `Merge conflict while syncing '${mainBranch}' into '${sourceBranch}'. Resolve the conflict via a 'fix/...' branch targeting '${sourceBranch}' (or close PR${existingStagedPr ? ` #${existingStagedPr.number}` : ''}, sync '${mainBranch}' into '${devBranch}', and re-run 'eggy release').`
      )
    }
    if (!syncMainRes.sha) {
      throw new CliError(
        `Failed to sync '${mainBranch}' into '${sourceBranch}' (${syncMainRes.errorDetail || 'unable to update branch'}).`
      )
    }
    sourceBranchSha = syncMainRes.sha
    if (existingStagedPr) {
      existingStagedPr.headSha = syncMainRes.sha
    }
    didSyncReleaseBranch = true
    didSyncFromMain = true
    fullComparison = await parseAndGatherReleaseCommits(mainBranch, sourceBranch, mainBranchSha)
    aheadBy = fullComparison.aheadBy
    behindBy = fullComparison.behindBy
  }

  const releaseCommits: ReleaseCommitEntry[] = fullComparison.commits

  if (options.hotfix) {
    const offendingHotfixCommit = releaseCommits.find(
      (c) =>
        !/^fix(?:\([a-z0-9._-]{1,32}\))?:\s+\S/i.test(c.subject) ||
        /BREAKING[ -]CHANGE:/i.test(c.message)
    )
    if (offendingHotfixCommit || options.breaking || options.minor) {
      const detail = offendingHotfixCommit
        ? `found non-hotfix commit '${offendingHotfixCommit.subject}' (${offendingHotfixCommit.sha.slice(0, 7)})`
        : 'minor/breaking bump flags are not allowed on hotfix releases'
      throw new CliError(
        `Refusing '--hotfix' release from '${sourceBranch}': ${detail}. Hotfix branches from '${mainBranch}' strictly accept non-breaking 'fix' commits only — ship features, chores, docs, refactors, or breaking changes through '${devBranch}' via 'eggy release'.`
      )
    }
  }

  if (existingStagedPr && (options.breaking || options.minor)) {
    const requestedPlan = calculateReleaseVersionPlan({
      existingTagNames: allTags,
      commits: releaseCommits,
      forceBreaking: options.breaking,
      forceMinor: options.minor,
      prereleaseChannel: options.prerelease ?? null,
      explicitVersion: null
    })
    if (compareReleaseSemver(requestedPlan.semver, existingStagedPr.version) > 0) {
      throw new CliError(
        `An open Release Pull Request #${existingStagedPr.number} ('${existingStagedPr.headRef}') is already staged for 'v${existingStagedPr.version}', whereas '${options.breaking ? '--breaking' : '--minor'}' requires '${requestedPlan.nextTag}'. Close Pull Request #${existingStagedPr.number} first, then re-run 'eggy release ${options.breaking ? '--breaking' : '--minor'}'.`
      )
    }
  }

  const parsedHotfixBranchVer = options.hotfix
    ? parseVersionedHotfixBranch(sourceBranch, repoCfg.hotfixBranch ?? 'hotfix')
    : null
  const latestExistingTag = findLatestReleaseTag(allTags)
  const validHotfixBranchVer =
    parsedHotfixBranchVer &&
    (!latestExistingTag || compareReleaseSemver(parsedHotfixBranchVer.semver, latestExistingTag) > 0)
      ? parsedHotfixBranchVer.version
      : null

  const versionPlan = calculateReleaseVersionPlan({
    existingTagNames: allTags,
    commits: releaseCommits,
    forceBreaking: options.breaking,
    forceMinor: options.minor,
    prereleaseChannel: options.prerelease ?? null,
    explicitVersion: existingStagedPr
      ? existingStagedPr.version
      : (options.explicitVersion ?? validHotfixBranchVer ?? null)
  })

  const releaseBranch = options.hotfix
    ? sourceBranch
    : existingStagedPr
      ? existingStagedPr.headRef
      : `${configuredReleaseStem}/${versionPlan.nextTag}`
  const releaseTitle = `release: ${versionPlan.nextTag}`

  // Step #1: Log clear Release Preview Banner so the user knows with 100% clarity what version & commits will ship
  log('────────────────────────────────────────────────────────────')
  log(`Eggy Release Plan — ${fullRepo}`)
  log(`  Version      : ${versionPlan.previousTag ?? '(first release)'} -> ${versionPlan.nextTag} (${versionPlan.reason})`)
  log(
    `  Pipeline     : ${options.hotfix ? `${sourceBranch} -> ${mainBranch}` : `${devBranch} -> ${releaseBranch} -> ${mainBranch}`} (Signed Merge Commit)`
  )
  if (existingStagedPr) {
    log(`  Resuming PR  : #${existingStagedPr.number} (${existingStagedPr.draft ? 'Draft' : 'Ready for Review'})`)
  }
  if (versionPlan.breakingNotes.length > 0) {
    for (const note of versionPlan.breakingNotes) {
      log(`  BREAKING     : ${note}`)
    }
  }
  log(`  Commits (${releaseCommits.length})  :`)
  for (const c of releaseCommits.slice(0, 15)) {
    log(`    - ${c.subject} (${c.sha.slice(0, 7)})`)
  }
  if (releaseCommits.length > 15) {
    log(`    ... and ${releaseCommits.length - 15} more commit(s)`)
  }
  log('────────────────────────────────────────────────────────────')

  if (options.dryRun) {
    if (options.healthCheck || (options.healthPath && options.healthPath.trim())) {
      if (!envUrls.hasWebDeployment || !envUrls.productionUrl) {
        throw new CliError(
          `Cannot run --health-check on non-web repository '${fullRepo}' (no web Production URL configured).`
        )
      }
      validateSafeProductionHealthUrl(envUrls.productionUrl, options.healthPath ?? '/api/health')
    }
    return {
      status: 'dry-run',
      repository: fullRepo,
      sourceBranch,
      releaseBranch,
      mainBranch,
      devBranch,
      stagingUrl: envUrls.stagingUrl,
      productionUrl: envUrls.productionUrl,
      hasWebDeployment: envUrls.hasWebDeployment,
      versionPlan,
      confirmationMatched: 'dry-run',
      resumedExistingReleasePr: Boolean(existingStagedPr),
      commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
      issue: null,
      issueReused: false,
      pullRequest: null,
      verification: null,
      devSyncStatus: 'skipped',
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  // Step #2 & #3: Require exact confirmation (`<owner>/<repo> v<version>`) or validate `--confirm` token
  let confirmationMatched = ''
  if (options.confirmToken !== undefined) {
    confirmationMatched = verifyReleaseConfirmationToken({
      input: options.confirmToken,
      fullRepo,
      nextTag: versionPlan.nextTag,
      allowTagOnly: true
    })
  } else if (options.autoConfirmWhenYes) {
    confirmationMatched = `${fullRepo}@${versionPlan.nextTag}`
  } else if (options.prompter) {
    if (
      !options.mergeToMain &&
      !existingStagedPr &&
      envUrls.hasWebDeployment &&
      !envUrls.hasCustomDomain &&
      !options.domain &&
      options.isInteractiveTty
    ) {
      const enteredDomain = await options.prompter.askText({
        label: `Custom domain for staging/production (optional, press Enter for ${envUrls.stagingUrl})`,
        defaultValue: ''
      })
      if (enteredDomain.trim()) {
        envUrls = resolveRepoReleaseEnvironmentUrls({
          repoRoot,
          repoName: repo,
          fullRepo,
          repoWebOrigin,
          explicitDomain: enteredDomain.trim()
        })
      }
    }
    const typed = await options.prompter.askText({
      label: `Type "${fullRepo} ${versionPlan.nextTag}" to confirm release`,
      required: true
    })
    confirmationMatched = verifyReleaseConfirmationToken({
      input: typed,
      fullRepo,
      nextTag: versionPlan.nextTag,
      allowTagOnly: false
    })
  } else {
    throw new CliError(
      `Release confirmation required for ${fullRepo} ${versionPlan.nextTag}. Run interactively in a TTY or pass '--confirm ${fullRepo}@${versionPlan.nextTag}' (or '--confirm ${versionPlan.nextTag}').`
    )
  }

  // Step #7: Create (or reuse open) GitHub Issue `release: v<version>` and self-assign
  let releaseIssue: CreatedIssue | null = null
  let issueReused = false

  const openIssuesRes = await listOpenRepositoryIssues(client, repoPath)

  const issuePreviewBody = [
    ...(options.hotfix ? ['<!-- eggy-release-source:hotfix -->', ''] : []),
    ...(versionPlan.breakingNotes.length > 0
      ? [
          versionPlan.breakingNotes
            .map((n) => `BREAKING CHANGE: ${sanitizeReleaseMarkdownLine(n)}`)
            .join('\n'),
          ''
        ]
      : []),
    'commits:',
    ...releaseCommits.map(
      (c) => `- ${sanitizeReleaseMarkdownLine(c.subject) || 'commit'} (${c.sha.slice(0, 7)})`
    )
  ].join('\n')

  if (openIssuesRes.ok) {
    const existingIssue = openIssuesRes.items.find(
      (it) =>
        typeof it.number === 'number' &&
        typeof it.title === 'string' &&
        it.title.trim() === releaseTitle
    )
    if (existingIssue && typeof existingIssue.number === 'number') {
      releaseIssue = {
        number: existingIssue.number,
        nodeId: typeof existingIssue.node_id === 'string' ? existingIssue.node_id : '',
        title: releaseTitle,
        htmlUrl: typeof existingIssue.html_url === 'string' ? existingIssue.html_url : ''
      }
      issueReused = true
      log(`Reusing open Release Issue #${releaseIssue.number} ('${releaseTitle}')...`)
      if (String(existingIssue.body ?? '').trim() !== issuePreviewBody.trim()) {
        await client
          .request(`${repoPath}/issues/${releaseIssue.number}`, {
            method: 'PATCH',
            body: { body: issuePreviewBody }
          })
          .catch(() => undefined)
      }
    }
  }

  if (!releaseIssue) {
    log(`Creating GitHub Release Issue '${releaseTitle}' on '${fullRepo}'...`)
    releaseIssue = await client.createIssue!(owner, repo, releaseTitle, issuePreviewBody)
  }

  await client.request(`${repoPath}/issues/${releaseIssue.number}/assignees`, {
    method: 'POST',
    body: { assignees: [identity.login] }
  })

  // Step #8: Create `release/v<version>` from latest `<devBranch>` strictly linked to the Release Issue (unless `--hotfix`)
  let releaseHeadSha = ''
  if (!options.hotfix) {
    const checkRelBranch = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(releaseBranch)}`
    )
    if (checkRelBranch.ok && typeof checkRelBranch.data?.object?.sha === 'string') {
      const existingBranchSha = checkRelBranch.data.object.sha
      if (!existingStagedPr) {
        const devRemoteSha = await client.getBranchSha!(owner, repo, devBranch)
        if (existingBranchSha !== devRemoteSha) {
          log(
            `Resetting stale orphaned release branch '${releaseBranch}' (${existingBranchSha.slice(0, 7)} -> ${devRemoteSha.slice(0, 7)}) to latest '${devBranch}'...`
          )
          const resetRefRes = await client.request(
            `${repoPath}/git/refs/heads/${encodeRefPath(releaseBranch)}`,
            { method: 'PATCH', body: { sha: devRemoteSha, force: true } }
          )
          if (resetRefRes.ok) {
            releaseHeadSha = devRemoteSha
          } else {
            await client.request(`${repoPath}/git/refs/heads/${encodeRefPath(releaseBranch)}`, {
              method: 'DELETE'
            })
            await client.createLinkedBranch!({
              owner,
              repo,
              issueNodeId: releaseIssue.nodeId || undefined,
              issueNumber: releaseIssue.number,
              baseSha: devRemoteSha,
              branchName: releaseBranch,
              requireIssueLink: true
            })
            releaseHeadSha = devRemoteSha
          }
        } else {
          releaseHeadSha = existingBranchSha
          log(`Using existing release branch '${releaseBranch}' (${releaseHeadSha.slice(0, 7)})...`)
        }
      } else {
        releaseHeadSha = existingBranchSha
        log(`Using existing release branch '${releaseBranch}' (${releaseHeadSha.slice(0, 7)})...`)
      }
    } else if (checkRelBranch.status === 404) {
      const devRemoteSha = await client.getBranchSha!(owner, repo, devBranch)
      log(
        `Creating release branch '${releaseBranch}' from '${devBranch}' (${devRemoteSha.slice(0, 7)}) linked to Issue #${releaseIssue.number}...`
      )
      await client.createLinkedBranch!({
        owner,
        repo,
        issueNodeId: releaseIssue.nodeId || undefined,
        issueNumber: releaseIssue.number,
        baseSha: devRemoteSha,
        branchName: releaseBranch,
        requireIssueLink: true
      })
      releaseHeadSha = devRemoteSha
    } else {
      throw new CliError(
        `Failed to inspect release branch '${releaseBranch}' (${checkRelBranch.errorMessage}).`
      )
    }
  } else {
    releaseHeadSha = await client.getBranchSha!(owner, repo, releaseBranch)
  }

  try {
    exec('git', [...credArgs, 'fetch', '--all', '--prune'], { cwd: repoRoot, env: gitNetEnv })
  } catch {
    // Non-fatal if remote mock is HTTP-only
  }

  // Step #9, #10, & #11: Open (or update) Draft PR `<releaseBranch> -> <mainBranch>` with standardized Eggy PR description
  const prBody = buildStandardEggyPrDescription({
    issue: releaseIssue,
    commits: releaseCommits,
    prTitle: releaseTitle,
    extraBreakingNotes: versionPlan.breakingNotes
  })

  let prNumber = 0
  let prNodeId = ''
  let prHtmlUrl = ''
  let prIsDraft = true

  const existingReleasePrRes = await client.request<
    Array<{
      number?: unknown
      node_id?: unknown
      html_url?: unknown
      title?: unknown
      draft?: unknown
      head?: { sha?: unknown } | null
      user?: { login?: unknown } | null
    }>
  >(
    `${repoPath}/pulls?state=open&head=${encodeURIComponent(`${owner}:${releaseBranch}`)}&base=${encodeURIComponent(mainBranch)}`
  )
  const foundPr =
    existingReleasePrRes.ok && Array.isArray(existingReleasePrRes.data)
      ? existingReleasePrRes.data[0]
      : undefined
  const prAuthorLogin =
    typeof foundPr?.user?.login === 'string' && foundPr.user.login.trim()
      ? foundPr.user.login.trim()
      : identity.login

  const verifyPeerWriteApprover = async (reviewerLogin: string): Promise<boolean> => {
    if (repoCfg.accountType !== 'organization') return true
    const permRes = await client
      .request<{ permission?: unknown }>(
        `${repoPath}/collaborators/${encodeURIComponent(reviewerLogin)}/permission`
      )
      .catch(() => ({ ok: false, status: 0, data: null, errorMessage: '' }))
    const permLevel =
      permRes.ok && typeof permRes.data?.permission === 'string'
        ? permRes.data.permission.trim().toLowerCase()
        : ''
    return permLevel === 'admin' || permLevel === 'maintain' || permLevel === 'write'
  }

  if (foundPr && typeof foundPr.number === 'number') {
    prNumber = foundPr.number
    prNodeId = typeof foundPr.node_id === 'string' ? foundPr.node_id : ''
    prHtmlUrl = typeof foundPr.html_url === 'string' ? foundPr.html_url : ''
    prIsDraft = Boolean(foundPr.draft)
    const foundPrTitle = typeof foundPr.title === 'string' ? foundPr.title : ''
    if (!didSyncReleaseBranch && typeof foundPr.head?.sha === 'string' && foundPr.head.sha) {
      releaseHeadSha = foundPr.head.sha
    }
    if (
      !options.calledFromProduction ||
      prIsDraft ||
      didSyncReleaseBranch ||
      foundPrTitle !== releaseTitle
    ) {
      log(`Updating Release Pull Request #${prNumber} ('${releaseTitle}')...`)
      await client.request(`${repoPath}/pulls/${prNumber}`, {
        method: 'PATCH',
        body: { title: releaseTitle, body: prBody }
      })
    }
  } else {
    log(`Creating Draft Release Pull Request '${releaseTitle}' (${releaseBranch} -> ${mainBranch})...`)
    let createPrRes = await client.request<{
      number?: unknown
      node_id?: unknown
      html_url?: unknown
      draft?: unknown
      head?: { sha?: unknown } | null
    }>(`${repoPath}/pulls`, {
      method: 'POST',
      body: {
        title: releaseTitle,
        head: releaseBranch,
        base: mainBranch,
        body: prBody,
        draft: true
      }
    })
    if (
      !createPrRes.ok &&
      isGitHubDraftPrPlanRestrictionError(createPrRes.status, createPrRes.errorMessage)
    ) {
      const draftWarn =
        'GitHub Free blocks Draft Pull Requests on private organization repositories; opening non-Draft Release Pull Request under Eggy software CI/review gates — upgrade organization to GitHub Team/Enterprise to enable Draft PRs.'
      if (!warnings.includes(draftWarn)) warnings.push(draftWarn)
      log(`⚠️  ${draftWarn}`)
      createPrRes = await client.request<{
        number?: unknown
        node_id?: unknown
        html_url?: unknown
        draft?: unknown
        head?: { sha?: unknown } | null
      }>(`${repoPath}/pulls`, {
        method: 'POST',
        body: {
          title: releaseTitle,
          head: releaseBranch,
          base: mainBranch,
          body: prBody,
          draft: false
        }
      })
    }
    if (!createPrRes.ok || typeof createPrRes.data?.number !== 'number') {
      throw new CliError(
        `Failed to create Draft Release Pull Request into '${mainBranch}' (${createPrRes.errorMessage}).`
      )
    }
    prNumber = createPrRes.data.number
    prNodeId = typeof createPrRes.data.node_id === 'string' ? createPrRes.data.node_id : ''
    prHtmlUrl = typeof createPrRes.data.html_url === 'string' ? createPrRes.data.html_url : ''
    prIsDraft = Boolean(createPrRes.data.draft ?? true)
    if (typeof createPrRes.data.head?.sha === 'string' && createPrRes.data.head.sha) {
      releaseHeadSha = createPrRes.data.head.sha
    }
  }

  await client.request(`${repoPath}/issues/${prNumber}/assignees`, {
    method: 'POST',
    body: { assignees: [identity.login] }
  })

  if (options.draftOnly) {
    return {
      status: 'draft-opened',
      repository: fullRepo,
      sourceBranch,
      releaseBranch,
      mainBranch,
      devBranch,
      stagingUrl: envUrls.stagingUrl,
      productionUrl: envUrls.productionUrl,
      hasWebDeployment: envUrls.hasWebDeployment,
      versionPlan,
      confirmationMatched,
      resumedExistingReleasePr: Boolean(existingStagedPr),
      commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
      issue: releaseIssue,
      issueReused,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: releaseTitle,
        body: prBody,
        htmlUrl: prHtmlUrl,
        draft: prIsDraft,
        merged: false,
        mergedSha: null
      },
      verification: null,
      devSyncStatus: 'skipped',
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  const inspectHeadChecks = (includeCodeRabbit: boolean) =>
    inspectCommitChecksForSha(releaseHeadSha, includeCodeRabbit)

  // Step #12: Wait for Draft CI & Codecov checks (including requiredChecks cold-start), then promote to Ready for Review (or pause at `--stage` for UAT)
  const expectDraftChecks =
    repoCfg.tester.provider !== 'none' || repoCfg.requiredChecks.length > 0

  if ((prIsDraft || didSyncReleaseBranch || didSyncFromMain || options.mergeToMain) && expectDraftChecks) {
    log(
      `Waiting for ${prIsDraft ? 'Draft ' : ''}Release Pull Request #${prNumber} CI & ${repoCfg.tester.provider === 'codecov' ? 'Codecov' : 'test'} checks — watch live at ${repoWebUrl}/actions ...`
    )
    const draftStart = Date.now()
    let emptyPolls = 0
    let missingRequiredPolls = 0
    const maxEmptyPolls = pollIntervalMs >= 1_000 ? 8 : 2
    const maxMissingRequiredPolls = pollIntervalMs >= 1_000 ? 12 : 2

    while (true) {
      const snap = await inspectHeadChecks(false)
      if (snap.failures.length > 0) {
        return {
          status: 'checks-failed',
          repository: fullRepo,
          sourceBranch,
          releaseBranch,
          mainBranch,
          devBranch,
          stagingUrl: envUrls.stagingUrl,
          productionUrl: envUrls.productionUrl,
          hasWebDeployment: envUrls.hasWebDeployment,
          versionPlan,
          confirmationMatched,
          resumedExistingReleasePr: Boolean(existingStagedPr),
          commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
          issue: releaseIssue,
          issueReused,
          pullRequest: {
            number: prNumber,
            nodeId: prNodeId,
            title: releaseTitle,
            body: prBody,
            htmlUrl: prHtmlUrl,
            draft: true,
            merged: false,
            mergedSha: null
          },
          verification: null,
          devSyncStatus: 'skipped',
          failedChecks: snap.failures,
          reviewFindings: [],
          deletedLocalBranches: [],
          warnings,
          actor: identity
        }
      }

      const missingRequired = repoCfg.expectedRequiredChecks.filter(
        (reqName) => !snap.seenLowerNames.has(reqName.toLowerCase())
      )

      if (snap.pending.length === 0) {
        if (missingRequired.length > 0 && missingRequiredPolls < maxMissingRequiredPolls) {
          missingRequiredPolls += 1
        } else if (mainBranchUnprotected && (missingRequired.length > 0 || snap.totalSeen === 0)) {
          if (snap.totalSeen === 0 && emptyPolls < maxEmptyPolls) {
            emptyPolls += 1
          } else {
            throw new CliError(
              `Compensating software CI gate blocked on unprotected '${fullRepo}': required check(s) [${missingRequired.length > 0 ? missingRequired.join(', ') : 'none registered'}] did not register and pass on Release Pull Request #${prNumber}.`
            )
          }
        } else if (snap.totalSeen > 0 || emptyPolls >= maxEmptyPolls) {
          if (missingRequired.length > 0 && snap.totalSeen > 0) {
            warnings.push(
              `Expected required check(s) [${missingRequired.join(', ')}] did not register on '${fullRepo}' within cold-start grace window; continuing.`
            )
          }
          break
        } else {
          emptyPolls += 1
        }
      }

      if (Date.now() - draftStart >= waitTimeoutMs) {
        throw new CliError(
          `Timed out waiting for Draft checks on Release Pull Request #${prNumber}.`
        )
      }
      await sleep(pollIntervalMs)
    }
  }

  if (options.stageOnly) {
    return {
      status: 'staged-for-uat',
      repository: fullRepo,
      sourceBranch,
      releaseBranch,
      mainBranch,
      devBranch,
      stagingUrl: envUrls.stagingUrl,
      productionUrl: envUrls.productionUrl,
      hasWebDeployment: envUrls.hasWebDeployment,
      versionPlan,
      confirmationMatched,
      resumedExistingReleasePr: Boolean(existingStagedPr),
      commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
      issue: releaseIssue,
      issueReused,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: releaseTitle,
        body: prBody,
        htmlUrl: prHtmlUrl,
        draft: prIsDraft,
        merged: false,
        mergedSha: null
      },
      verification: null,
      devSyncStatus: 'skipped',
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  if (prIsDraft) {
    const preReadySnap = await inspectHeadChecks(false)
    for (const crId of preReadySnap.completedCodeRabbitCheckIds) {
      preReadyCompletedReleaseCrIds.add(crId)
    }
    for (const statusKey of preReadySnap.completedCodeRabbitStatusKeys) {
      preReadyCompletedReleaseCrStatusKeys.add(statusKey)
    }
    releasePromotedFromDraft = true
    releaseReadyTransitionAtMs = Date.now()
    log(`Marking Release Pull Request #${prNumber} as Ready for Review...`)
    let markedReady = false
    if (prNodeId && client.graphql) {
      const readyGql = await client.graphql<{
        markPullRequestReadyForReview?: { pullRequest?: { isDraft?: boolean; updatedAt?: unknown } }
      }>(
        `mutation($pullRequestId: ID!) {
          markPullRequestReadyForReview(input: { pullRequestId: $pullRequestId }) {
            pullRequest { isDraft updatedAt }
          }
        }`,
        { pullRequestId: prNodeId }
      )
      if (
        readyGql.ok &&
        readyGql.data?.markPullRequestReadyForReview?.pullRequest?.isDraft === false
      ) {
        markedReady = true
        prIsDraft = false
        const serverReadyMs = parseReleaseIsoTimestampMs(
          readyGql.data?.markPullRequestReadyForReview?.pullRequest?.updatedAt
        )
        if (serverReadyMs !== null) {
          releaseReadyTransitionAtMs = serverReadyMs
          releaseReadyTimestampFromServer = true
        }
      }
    }
    if (!markedReady) {
      const patchReady = await client.request<{ draft?: unknown; updated_at?: unknown }>(
        `${repoPath}/pulls/${prNumber}`,
        { method: 'PATCH', body: { draft: false } }
      )
      if (!patchReady.ok) {
        throw new CliError(
          `Failed to mark Release Pull Request #${prNumber} as Ready for Review (${patchReady.errorMessage}).`
        )
      }
      const serverReadyMs = parseReleaseIsoTimestampMs(patchReady.data?.updated_at)
      if (serverReadyMs !== null) {
        releaseReadyTransitionAtMs = serverReadyMs
        releaseReadyTimestampFromServer = true
      }
      prIsDraft = false
    }
  }

  function isTrustedReleaseTriggerAuthor(comment: {
    user?: { login?: unknown; type?: unknown } | null
    author_association?: unknown
  }): boolean {
    const login =
      typeof comment.user?.login === 'string' ? comment.user.login.trim().toLowerCase() : ''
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

  // Step #13: Trigger & wait for CodeRabbit review + all reviewers
  let hasPeerHumanApproval = false
  type ReleaseReviewThreadNode = {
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

  type ReleaseReviewThreadsGqlData = {
    repository?: {
      pullRequest?: {
        reviewThreads?: {
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null }
          nodes?: ReleaseReviewThreadNode[]
        }
      }
    }
  }

  async function fetchAllReleaseReviewThreads(): Promise<{
    complete: boolean
    nodes: ReleaseReviewThreadNode[]
  }> {
    if (!client.graphql) return { complete: true, nodes: [] }
    const nodes: ReleaseReviewThreadNode[] = []
    let after: string | null = null
    const MAX_THREAD_PAGES = 20
    for (let page = 1; page <= MAX_THREAD_PAGES; page += 1) {
      const res: {
        ok: boolean
        errorMessage: string
        data: ReleaseReviewThreadsGqlData | null
      } = await client.graphql<ReleaseReviewThreadsGqlData>(
        `query($owner: String!, $name: String!, $pr: Int!, $after: String) {
          repository(owner: $owner, name: $name) {
            pullRequest(number: $pr) {
              reviewThreads(first: 100, after: $after) {
                pageInfo { hasNextPage endCursor }
                nodes {
                  isResolved
                  isOutdated
                  comments(first: 10) {
                    nodes {
                      body
                      path
                      line
                      author { __typename login }
                    }
                  }
                }
              }
            }
          }
        }`,
        { owner, name: repo, pr: prNumber, after }
      )
      const conn = res.data?.repository?.pullRequest?.reviewThreads
      if (!res.ok || Boolean(res.errorMessage) || !Array.isArray(conn?.nodes)) {
        return { complete: false, nodes }
      }
      nodes.push(...conn.nodes)
      const hasNextPage =
        typeof conn.pageInfo?.hasNextPage === 'boolean'
          ? conn.pageInfo.hasNextPage
          : conn.nodes.length >= 100
      if (!hasNextPage) {
        return { complete: true, nodes }
      }
      const nextCursor =
        typeof conn.pageInfo?.endCursor === 'string' && conn.pageInfo.endCursor.trim()
          ? conn.pageInfo.endCursor.trim()
          : null
      if (!nextCursor || page === MAX_THREAD_PAGES) {
        return { complete: false, nodes }
      }
      after = nextCursor
    }
    return { complete: false, nodes }
  }

  function buildChangesRequestedReleaseResult(
    reviewFindings: PushReviewFinding[]
  ): ReleaseWorkflowResult {
    return {
      status: 'changes-requested',
      repository: fullRepo,
      sourceBranch,
      releaseBranch,
      mainBranch,
      devBranch,
      stagingUrl: envUrls.stagingUrl,
      productionUrl: envUrls.productionUrl,
      hasWebDeployment: envUrls.hasWebDeployment,
      versionPlan,
      confirmationMatched,
      resumedExistingReleasePr: Boolean(existingStagedPr),
      commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
      issue: releaseIssue,
      issueReused,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: releaseTitle,
        body: prBody,
        htmlUrl: prHtmlUrl,
        draft: false,
        merged: false,
        mergedSha: null
      },
      verification: null,
      devSyncStatus: 'skipped',
      failedChecks: [],
      reviewFindings,
      deletedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  function buildPostReadyChecksFailedReleaseResult(failedChecks: PushCheckFailure[]): ReleaseWorkflowResult {
    return { ...buildChangesRequestedReleaseResult([]), status: 'checks-failed', failedChecks }
  }

  const activeReleaseReviewers = resolveConfiguredActiveReviewers(repoCfg.reviewer)
  if (activeReleaseReviewers.length === 1 && activeReleaseReviewers[0] === 'coderabbit') {
    const triggerMarker = `<!-- eggy-release-review:${releaseHeadSha} -->`
    const existingCommentsRes = await fetchPaginatedArray<{
      body?: unknown
      author_association?: unknown
      user?: { login?: unknown; type?: unknown } | null
    }>(`${repoPath}/issues/${prNumber}/comments?per_page=100`)
    let alreadyRequested =
      existingCommentsRes.ok &&
      existingCommentsRes.items.some(
        (c) =>
          typeof c?.body === 'string' &&
          c.body.includes(triggerMarker) &&
          isTrustedReleaseTriggerAuthor(c)
      )
    if (!alreadyRequested && releasePromotedFromDraft && pollIntervalMs >= 1_000) {
      const autoWaitStepMs = Math.min(pollIntervalMs, 5_000)
      for (let probe = 0; probe < 3; probe += 1) {
        await sleep(autoWaitStepMs)
        const probeSnap = await inspectHeadChecks(true)
        if (probeSnap.codeRabbitCheckSeen) {
          alreadyRequested = true
          break
        }
      }
    }
    let triggerPostedOk = false
    if (!alreadyRequested) {
      log(`Requesting CodeRabbit review on Release Pull Request #${prNumber}...`)
      const postRes = await client.request(`${repoPath}/issues/${prNumber}/comments`, {
        method: 'POST',
        body: { body: `@coderabbitai review\n${triggerMarker}` }
      })
      triggerPostedOk = postRes.ok
    }

    const reviewStart = Date.now()
    let lastReleaseCrSeenAny = preReadyCompletedReleaseCrIds.size > 0
    let reviewPolls = 0
    while (true) {
      const [checkSnap, reviewsRes, commentsRes, threadsRes] = await Promise.all([
        inspectHeadChecks(true),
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
        fetchAllReleaseReviewThreads()
      ])

      if (checkSnap.codeRabbitAppSeenAny) {
        lastReleaseCrSeenAny = true
      }

      if (checkSnap.failures.length > 0) {
        return buildPostReadyChecksFailedReleaseResult(checkSnap.failures)
      }

      const findings: PushReviewFinding[] = []
      const latestByAuthor = new Map<
        string,
        { state: string; body: string; isBot: boolean; authorAssociation: string; commitId: string }
      >()
      let codeRabbitResponded = false
      let codeRabbitReviewedTerminalHead = false
      hasPeerHumanApproval = false

      for (const rev of reviewsRes.items) {
        const login = typeof rev.user?.login === 'string' ? rev.user.login.trim() : ''
        const state = typeof rev.state === 'string' ? rev.state.toUpperCase() : ''
        const body = typeof rev.body === 'string' ? rev.body.trim() : ''
        const commitId = typeof rev.commit_id === 'string' ? rev.commit_id.trim() : ''
        const authorAssociation =
          typeof rev.author_association === 'string'
            ? rev.author_association.trim().toUpperCase()
            : ''
        const isCrBot = isVerifiedCodeRabbitBotUser(rev.user)
        const isAnyBot =
          isCrBot ||
          login.toLowerCase().endsWith('[bot]') ||
          (typeof rev.user?.type === 'string' && rev.user.type.toLowerCase() === 'bot')
        if (!login || !state || state === 'PENDING') continue
        if (state === 'DISMISSED') {
          latestByAuthor.delete(login)
          continue
        }
        if (state !== 'COMMENTED' || !latestByAuthor.has(login)) {
          latestByAuthor.set(login, { state, body, isBot: isAnyBot, authorAssociation, commitId })
        }
        if (isCrBot && (!commitId || commitId === releaseHeadSha)) {
          codeRabbitResponded = true
          if (
            commitId === releaseHeadSha &&
            (state === 'APPROVED' || state === 'CHANGES_REQUESTED')
          ) {
            codeRabbitReviewedTerminalHead = true
          }
        }
      }

      if (!codeRabbitResponded) {
        const allComments = commentsRes.items
        let trigIdx = -1
        for (let i = allComments.length - 1; i >= 0; i -= 1) {
          const item = allComments[i]
          if (
            item &&
            typeof item.body === 'string' &&
            item.body.includes(triggerMarker) &&
            isTrustedReleaseTriggerAuthor(item)
          ) {
            trigIdx = i
            break
          }
        }
        if (trigIdx >= 0) {
          for (let i = trigIdx + 1; i < allComments.length; i += 1) {
            if (isVerifiedCodeRabbitBotUser(allComments[i]?.user)) {
              codeRabbitResponded = true
              break
            }
          }
        }
      }

      for (const [author, rev] of latestByAuthor.entries()) {
        if (rev.state === 'CHANGES_REQUESTED') {
          findings.push({
            author,
            body: (rev.body.split(/\r?\n/)[0] || 'Requested changes on Release Pull Request.').slice(0, 240)
          })
        } else if (
          rev.state === 'APPROVED' &&
          !rev.isBot &&
          rev.commitId === releaseHeadSha &&
          author.toLowerCase() !== prAuthorLogin.toLowerCase() &&
          TRUSTED_TRIGGER_ASSOCIATIONS.has(rev.authorAssociation) &&
          (await verifyPeerWriteApprover(author))
        ) {
          hasPeerHumanApproval = true
        }
      }

      for (const thread of threadsRes.nodes) {
        if (thread.isResolved || thread.isOutdated) continue
        const firstComment = thread.comments?.nodes?.[0]
        if (!firstComment) continue
        if (isNonBlockingCodeRabbitThread(firstComment.author, firstComment.body)) continue
        const firstLine = stripReviewHtmlComments(firstComment.body)
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find(Boolean)
        findings.push({
          author: firstComment.author?.login ?? 'reviewer',
          path: firstComment.path,
          line: typeof firstComment.line === 'number' ? firstComment.line : undefined,
          body: (firstLine || 'Unresolved review thread.').slice(0, 240)
        })
      }

      const releaseSettledWithOrphanQueued =
        codeRabbitReviewedTerminalHead && checkSnap.onlyQueuedCodeRabbitPending
      const reviewSettled =
        (checkSnap.codeRabbitCheckSeen && checkSnap.codeRabbitCheckDone) || codeRabbitResponded
      if (reviewSettled && (checkSnap.pending.length === 0 || releaseSettledWithOrphanQueued)) {
        if (findings.length > 0) {
          return buildChangesRequestedReleaseResult(findings)
        }
        if (threadsRes.complete) {
          break
        }
        if (reviewPolls >= 1) {
          return buildChangesRequestedReleaseResult([
            {
              author: 'github',
              body: 'Unable to verify complete Pull Request review threads (GraphQL pagination incomplete).'
            }
          ])
        }
      }

      // Fast-path when `eggy production` promotes an already-staged Ready-for-Review release PR whose checks & review threads are clean
      if (
        options.mergeToMain &&
        existingStagedPr &&
        !existingStagedPr.draft &&
        !didSyncReleaseBranch &&
        alreadyRequested &&
        checkSnap.pending.length === 0 &&
        (!checkSnap.codeRabbitCheckSeen || checkSnap.codeRabbitCheckDone) &&
        threadsRes.complete &&
        findings.length === 0
      ) {
        break
      }

      reviewPolls += 1
      const crConfirmedPresent = alreadyRequested || triggerPostedOk || lastReleaseCrSeenAny
      const maxReleaseCrGracePolls =
        pollIntervalMs >= 1_000 ? (crConfirmedPresent ? 24 : 12) : 3
      if (
        !checkSnap.codeRabbitCheckSeen &&
        !codeRabbitResponded &&
        checkSnap.pending.length === 0 &&
        reviewPolls >= maxReleaseCrGracePolls
      ) {
        if (!threadsRes.complete) {
          findings.push({
            author: 'github',
            body: 'Unable to verify complete Pull Request review threads (GraphQL pagination incomplete).'
          })
        }
        if (findings.length > 0) {
          return buildChangesRequestedReleaseResult(findings)
        }
        warnings.push(
          `CodeRabbit ('${CODERABBIT_GITHUB_APP_SLUG}') did not report a review check on '${fullRepo}'. Proceeding with release merge.`
        )
        break
      }

      if (Date.now() - reviewStart >= waitTimeoutMs) {
        throw new CliError(
          `Timed out waiting for CodeRabbit review on Release Pull Request #${prNumber}.`
        )
      }
      await sleep(pollIntervalMs)
    }
  } else if (activeReleaseReviewers.length > 0) {
    const triggerMarker = `<!-- eggy-release-review:${releaseHeadSha} -->`
    const existingCommentsRes = await fetchPaginatedArray<{ body?: unknown; author_association?: unknown; user?: { login?: unknown; type?: unknown } | null }>(`${repoPath}/issues/${prNumber}/comments?per_page=100`)
    const alreadyRequested = existingCommentsRes.ok && existingCommentsRes.items.some((c) => typeof c?.body === 'string' && c.body.includes(triggerMarker) && isTrustedReleaseTriggerAuthor(c))
    if (!alreadyRequested) {
      if (activeReleaseReviewers.includes('copilot')) {
        await client.request(`${repoPath}/pulls/${prNumber}/requested_reviewers`, { method: 'POST', body: { reviewers: ['copilot-pull-request-reviewer[bot]'] } }).catch(() => undefined)
      }
      const triggers = activeReleaseReviewers.map((prov: ActiveReviewerProvider) => getReviewerTriggerCommand(prov)).filter(Boolean)
      if (triggers.length > 0) {
        log(`Requesting ${activeReleaseReviewers.join(', ')} review on Release Pull Request #${prNumber}...`)
        await client.request(`${repoPath}/issues/${prNumber}/comments`, { method: 'POST', body: { body: `${triggers.join('\n')}\n${triggerMarker}` } }).catch(() => undefined)
      }
    }
    const releaseReadyIso = releaseReadyTransitionAtMs ? new Date(releaseReadyTransitionAtMs).toISOString() : null
    const maxMultiReleaseGracePolls = pollIntervalMs >= 1_000 ? 18 : 3
    const reviewStart = Date.now()
    let multiReleasePolls = 0
    let providerActivitySeen = false
    const includeCrInChecks = activeReleaseReviewers.includes('coderabbit')
    while (true) {
      const [checkSnap, snap] = await Promise.all([
        inspectHeadChecks(includeCrInChecks),
        fetchUniversalPrGateSnapshot({ client, owner, repo, prNumber, headSha: releaseHeadSha, providers: activeReleaseReviewers, readyAfterIso: releaseReadyIso, trustedActorLogin: identity.login })
      ])
      if (checkSnap.failures.length > 0) return buildPostReadyChecksFailedReleaseResult(checkSnap.failures)
      if (snap.apiError) {
        if (Date.now() - reviewStart >= waitTimeoutMs) {
          throw new CliError(`GitHub API error while checking Release Pull Request #${prNumber} reviews (${snap.apiErrorMessage || 'review snapshot unavailable'}).`)
        }
        await sleep(pollIntervalMs)
        continue
      }
      const latestMultiByAuthor = new Map<
        string,
        { login: string; state: string; commitId: string; assoc: string; isBot: boolean }
      >()
      for (const rev of snap.reviews) {
        const login = typeof rev.user?.login === 'string' ? rev.user.login.trim() : ''
        const state = typeof rev.state === 'string' ? rev.state.toUpperCase() : ''
        if (!login || !state || state === 'PENDING') continue
        const key = login.toLowerCase()
        if (state === 'DISMISSED') {
          latestMultiByAuthor.delete(key)
          continue
        }
        if (state === 'APPROVED' || state === 'CHANGES_REQUESTED') {
          const commitId = typeof rev.commit_id === 'string' ? rev.commit_id.trim() : ''
          const assoc =
            typeof rev.author_association === 'string'
              ? rev.author_association.trim().toUpperCase()
              : ''
          const isBot =
            key.endsWith('[bot]') ||
            (typeof rev.user?.type === 'string' && rev.user.type.toLowerCase() === 'bot')
          latestMultiByAuthor.set(key, { login, state, commitId, assoc, isBot })
        }
      }
      hasPeerHumanApproval = false
      for (const rev of latestMultiByAuthor.values()) {
        if (
          rev.state === 'APPROVED' &&
          !rev.isBot &&
          rev.commitId === releaseHeadSha &&
          rev.login.toLowerCase() !== prAuthorLogin.toLowerCase() &&
          TRUSTED_TRIGGER_ASSOCIATIONS.has(rev.assoc) &&
          (await verifyPeerWriteApprover(rev.login))
        ) {
          hasPeerHumanApproval = true
          break
        }
      }
      if (snap.providerActivitySeen) providerActivitySeen = true
      if (snap.evalGate.outcome === 'changes_requested' || snap.hasMoreThreads) {
        const mapped: PushReviewFinding[] = snap.evalGate.blockingFindings.map((bf) => ({ author: bf.authorLogin, ...(bf.path ? { path: bf.path } : {}), ...(bf.line !== null ? { line: bf.line } : {}), body: bf.summary }))
        if (mapped.length === 0) mapped.push({ author: snap.evalGate.changesRequestedBy[0] ?? 'reviewer', body: 'Changes requested or unresolved blocking review threads on Release Pull Request.' })
        return buildChangesRequestedReleaseResult(mapped)
      }
      if (checkSnap.pending.length === 0 && snap.evalGate.outcome === 'passed') break
      multiReleasePolls += 1
      if (!providerActivitySeen && checkSnap.pending.length === 0 && multiReleasePolls >= maxMultiReleaseGracePolls) {
        warnings.push(`Configured reviewer(s) [${activeReleaseReviewers.join(', ')}] did not report a review check on '${fullRepo}'. Proceeding with release merge.`)
        break
      }
      if (Date.now() - reviewStart >= waitTimeoutMs) {
        throw new CliError(`Timed out waiting for [${snap.evalGate.pendingProviders.join(', ')}] review on Release Pull Request #${prNumber}.`)
      }
      await sleep(pollIntervalMs)
    }
  } else {
    // Even when automated CodeRabbit review is disabled (`reviewer.provider === 'none'`),
    // inspect human reviews & unresolved GraphQL review threads so human `CHANGES_REQUESTED`
    // and Organization peer approvals (`hasPeerHumanApproval`) are strictly enforced!
    const [reviewsRes, threadsRes] = await Promise.all([
      fetchPaginatedArray<{
        state?: unknown
        body?: unknown
        commit_id?: unknown
        author_association?: unknown
        user?: { login?: unknown; type?: unknown } | null
      }>(`${repoPath}/pulls/${prNumber}/reviews?per_page=100`),
      fetchAllReleaseReviewThreads()
    ])

    const latestHumanByAuthor = new Map<
      string,
      { state: string; body: string; isBot: boolean; authorAssociation: string; commitId: string }
    >()
    for (const rev of reviewsRes.items) {
      const login = typeof rev.user?.login === 'string' ? rev.user.login.trim() : ''
      const state = typeof rev.state === 'string' ? rev.state.toUpperCase() : ''
      const body = typeof rev.body === 'string' ? rev.body.trim() : ''
      const commitId = typeof rev.commit_id === 'string' ? rev.commit_id.trim() : ''
      const authorAssociation =
        typeof rev.author_association === 'string'
          ? rev.author_association.trim().toUpperCase()
          : ''
      const isBot =
        isVerifiedCodeRabbitBotUser(rev.user) ||
        login.toLowerCase().endsWith('[bot]') ||
        (typeof rev.user?.type === 'string' && rev.user.type.toLowerCase() === 'bot')
      if (!login || !state || state === 'PENDING') continue
      if (state === 'DISMISSED') {
        latestHumanByAuthor.delete(login)
        continue
      }
      if (state !== 'COMMENTED' || !latestHumanByAuthor.has(login)) {
        latestHumanByAuthor.set(login, { state, body, isBot, authorAssociation, commitId })
      }
    }

    const humanFindings: PushReviewFinding[] = []
    for (const [author, rev] of latestHumanByAuthor.entries()) {
      if (rev.state === 'CHANGES_REQUESTED') {
        humanFindings.push({
          author,
          body: (
            rev.body.split(/\r?\n/)[0] || 'Requested changes on Release Pull Request.'
          ).slice(0, 240)
        })
      } else if (
        rev.state === 'APPROVED' &&
        !rev.isBot &&
        rev.commitId === releaseHeadSha &&
        author.toLowerCase() !== prAuthorLogin.toLowerCase() &&
        TRUSTED_TRIGGER_ASSOCIATIONS.has(rev.authorAssociation) &&
        (await verifyPeerWriteApprover(author))
      ) {
        hasPeerHumanApproval = true
      }
    }

    for (const thread of threadsRes.nodes) {
      if (thread.isResolved || thread.isOutdated) continue
      const firstComment = thread.comments?.nodes?.[0]
      if (!firstComment) continue
      const firstLine = stripReviewHtmlComments(firstComment.body)
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean)
      humanFindings.push({
        author: firstComment.author?.login ?? 'reviewer',
        path: firstComment.path,
        line: typeof firstComment.line === 'number' ? firstComment.line : undefined,
        body: (firstLine || 'Unresolved review thread.').slice(0, 240)
      })
    }
    if (!threadsRes.complete) {
      humanFindings.push({
        author: 'github',
        body: 'Unable to verify complete Pull Request review threads (GraphQL pagination incomplete).'
      })
    }

    if (humanFindings.length > 0) {
      return buildChangesRequestedReleaseResult(humanFindings)
    }
  }

  if (options.readyOnly) {
    return {
      status: 'ready-for-review',
      repository: fullRepo,
      sourceBranch,
      releaseBranch,
      mainBranch,
      devBranch,
      stagingUrl: envUrls.stagingUrl,
      productionUrl: envUrls.productionUrl,
      hasWebDeployment: envUrls.hasWebDeployment,
      versionPlan,
      confirmationMatched,
      resumedExistingReleasePr: Boolean(existingStagedPr),
      commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
      issue: releaseIssue,
      issueReused,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: releaseTitle,
        body: prBody,
        htmlUrl: prHtmlUrl,
        draft: false,
        merged: false,
        mergedSha: null
      },
      verification: null,
      devSyncStatus: 'skipped',
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  // Default `eggy release` behavior (`todo.txt` #27–28 & `Prompt #79` #2):
  // Stops once `release/vX.Y.Z` is staged on `stg` and PR `release/vX.Y.Z -> main` passed CI + CodeRabbit & is Ready for Review!
  // Merging into `main` and deploying Production is reserved for `eggy production` (unless `options.mergeToMain` is explicitly set).
  if (!options.mergeToMain) {
    const stgNote = envUrls.hasWebDeployment && envUrls.stagingUrl
      ? ` & deployed to stg (${envUrls.stagingUrl})`
      : ''
    log(
      `Release '${versionPlan.nextTag}' is Ready for Review${stgNote}. Run 'eggy production' to merge into '${mainBranch}' & ship Production.`
    )
    const awaitingOrgPeerApproval =
      repoCfg.accountType === 'organization' && !hasPeerHumanApproval
    return {
      status: 'ready-for-production',
      repository: fullRepo,
      sourceBranch,
      releaseBranch,
      mainBranch,
      devBranch,
      stagingUrl: envUrls.stagingUrl,
      productionUrl: envUrls.productionUrl,
      hasWebDeployment: envUrls.hasWebDeployment,
      ...(awaitingOrgPeerApproval ? { awaitingHumanReview: true } : {}),
      versionPlan,
      confirmationMatched,
      resumedExistingReleasePr: Boolean(existingStagedPr),
      commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
      issue: releaseIssue,
      issueReused,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: releaseTitle,
        body: prBody,
        htmlUrl: prHtmlUrl,
        draft: false,
        merged: false,
        mergedSha: null
      },
      verification: null,
      devSyncStatus: 'skipped',
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  // Final pre-merge child-PR guard in case an in-flight `fix/* -> release/v*` OR `fix/* -> hotfix` PR was opened while CI/CodeRabbit ran
  {
    const preMergeChildPrs = await fetchPaginatedArray<{
      number?: unknown
      head?: {
        ref?: unknown
        label?: unknown
        repo?: { full_name?: unknown; fork?: unknown } | null
      } | null
    }>(`${repoPath}/pulls?state=open&base=${encodeURIComponent(releaseBranch)}&per_page=100`)
    const sameRepoPreMergePrs = preMergeChildPrs.ok
      ? preMergeChildPrs.items.filter((p) => isSameRepoPullRequestHead(p?.head, fullRepo, owner))
      : []
    if (sameRepoPreMergePrs.length > 0) {
      const nonFixPreMergePrs = sameRepoPreMergePrs.filter((p) => {
        const h = typeof p?.head?.ref === 'string' ? p.head.ref.trim() : ''
        return !h.startsWith('fix/') || h.length <= 'fix/'.length
      })
      if (!options.stageOnly && nonFixPreMergePrs.length > 0) {
        const invalidList = nonFixPreMergePrs
          .filter((p) => typeof p?.number === 'number')
          .map((p) => `#${p.number}${typeof p.head?.ref === 'string' ? ` (${p.head.ref})` : ''}`)
          .slice(0, 5)
          .join(', ')
        throw new CliError(
          `Refusing to merge '${releaseBranch}' into '${mainBranch}' while non-'fix/*' Pull Request(s) target '${releaseBranch}': ${invalidList}. '${releaseBranch}' strictly accepts non-breaking 'fix/*' branches only.`
        )
      }
      const childList = sameRepoPreMergePrs
        .filter((p) => typeof p?.number === 'number')
        .map((p) => `#${p.number}${typeof p.head?.ref === 'string' ? ` (${p.head.ref})` : ''}`)
        .slice(0, 5)
        .join(', ')
      const kindLabel = options.hotfix ? 'hotfix' : 'UAT fix'
      throw new CliError(
        `Refusing to merge '${releaseBranch}' into '${mainBranch}' while ${sameRepoPreMergePrs.length} open ${kindLabel} Pull Request(s) targeting '${releaseBranch}' remain unmerged: ${childList}. Finish merging or close them first.`
      )
    }
  }

  // Software-Layer Guard (Unprotected `main`): enforce Organization 2-member peer review before merging into `main`
  if (mainBranchUnprotected && repoCfg.accountType === 'organization' && !hasPeerHumanApproval) {
    if (options.calledFromProduction) {
      throw new CliError(
        `Organization governance requires at least 1 peer human approval on ${prHtmlUrl} before 'eggy production' can merge into '${mainBranch}'.`
      )
    }
    warnings.push(
      `Organization governance requires a peer human approval on ${prHtmlUrl}. Once approved, run 'eggy production --confirm ${fullRepo}@${versionPlan.nextTag}' to ship to '${mainBranch}'.`
    )
    return {
      status: 'ready-for-production',
      repository: fullRepo,
      sourceBranch,
      releaseBranch,
      mainBranch,
      devBranch,
      stagingUrl: envUrls.stagingUrl,
      productionUrl: envUrls.productionUrl,
      hasWebDeployment: envUrls.hasWebDeployment,
      awaitingHumanReview: true,
      versionPlan,
      confirmationMatched,
      resumedExistingReleasePr: Boolean(existingStagedPr),
      commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
      issue: releaseIssue,
      issueReused,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: releaseTitle,
        body: prBody,
        htmlUrl: prHtmlUrl,
        draft: false,
        merged: false,
        mergedSha: null
      },
      verification: null,
      devSyncStatus: 'skipped',
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  // Software-Layer Guard (Unprotected `main`): re-check base-branch drift immediately before merge
  if (mainBranchUnprotected) {
    const preMergeMainRef = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(mainBranch)}`
    )
    const liveMainSha =
      preMergeMainRef.ok && typeof preMergeMainRef.data?.object?.sha === 'string'
        ? preMergeMainRef.data.object.sha.trim()
        : ''
    if (!liveMainSha) {
      throw new CliError(
        `Could not verify live '${mainBranch}' SHA before merging unprotected Release Pull Request #${prNumber} (${preMergeMainRef.errorMessage || `HTTP ${preMergeMainRef.status}`}). Re-run 'eggy production' once GitHub connectivity is restored.`
      )
    }
    if (liveMainSha !== mainBranchSha) {
      throw new CliError(
        `Base branch '${mainBranch}' advanced from ${mainBranchSha.slice(0, 7)} to ${liveMainSha.slice(0, 7)} while release gates ran on unprotected '${fullRepo}'. Sync '${releaseBranch}' with '${mainBranch}' and re-run required CI/review checks before merging.`
      )
    }
  }

  // Step #14 & #15: Merge into `<mainBranch>` using `merge_method: 'merge'` ONLY (never squash or rebase!)
  log(
    `All checks and reviews passed! Merging Release Pull Request #${prNumber} into '${mainBranch}' (merge commit)...`
  )
  const mergeRes = await client.request<{ merged?: unknown; sha?: unknown }>(
    `${repoPath}/pulls/${prNumber}/merge`,
    {
      method: 'PUT',
      body: {
        commit_title: formatCommitTitleWithPrNumber(releaseTitle, prNumber),
        commit_message: prBody,
        sha: releaseHeadSha,
        merge_method: 'merge'
      }
    }
  )

  let mergedSha =
    mergeRes.ok && mergeRes.data?.merged && typeof mergeRes.data?.sha === 'string'
      ? mergeRes.data.sha
      : ''

  if (!mergedSha) {
    // Concurrent merge recovery: check if PR #prNumber was just merged milliseconds ago
    const prCheckRes = await client.request<{ merged?: unknown; merge_commit_sha?: unknown }>(
      `${repoPath}/pulls/${prNumber}`
    )
    if (
      prCheckRes.ok &&
      prCheckRes.data?.merged === true &&
      typeof prCheckRes.data.merge_commit_sha === 'string' &&
      prCheckRes.data.merge_commit_sha.trim()
    ) {
      mergedSha = prCheckRes.data.merge_commit_sha.trim()
    } else {
      const isOrgPeerReviewBlock =
        repoCfg.accountType === 'organization' && (mergeRes.status === 405 || mergeRes.status === 409)
      if (
        isOrgPeerReviewBlock &&
        !options.calledFromProduction &&
        (!hasPeerHumanApproval || /review/i.test(mergeRes.errorMessage))
      ) {
        warnings.push(
          `Organization branch protection requires a peer human approval on ${prHtmlUrl}. Once approved, run 'eggy production --confirm ${fullRepo}@${versionPlan.nextTag}' to ship to '${mainBranch}'.`
        )
        return {
          status: 'ready-for-production',
          repository: fullRepo,
          sourceBranch,
          releaseBranch,
          mainBranch,
          devBranch,
          stagingUrl: envUrls.stagingUrl,
          productionUrl: envUrls.productionUrl,
          hasWebDeployment: envUrls.hasWebDeployment,
          awaitingHumanReview: true,
          versionPlan,
          confirmationMatched,
          resumedExistingReleasePr: Boolean(existingStagedPr),
          commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
          issue: releaseIssue,
          issueReused,
          pullRequest: {
            number: prNumber,
            nodeId: prNodeId,
            title: releaseTitle,
            body: prBody,
            htmlUrl: prHtmlUrl,
            draft: false,
            merged: false,
            mergedSha: null
          },
          verification: null,
          devSyncStatus: 'skipped',
          failedChecks: [],
          reviewFindings: [],
          deletedLocalBranches: [],
          warnings,
          actor: identity
        }
      }
      const approvalHint = isOrgPeerReviewBlock
        ? ` Ensure all required peer reviewer approvals have been submitted on ${prHtmlUrl}, then run 'eggy production --confirm ${fullRepo}@${versionPlan.nextTag}'.`
        : ''
      throw new CliError(
        `Failed to merge Release Pull Request #${prNumber} into '${mainBranch}' (${mergeRes.errorMessage}).${approvalHint}`
      )
    }
  }

  // Auto-close linked Release Issue & clean up ephemeral `release/v*` remote branch
  try {
    await client.request(`${repoPath}/issues/${releaseIssue.number}`, {
      method: 'PATCH',
      body: { state: 'closed', state_reason: 'completed' }
    })
  } catch {
    // Best-effort close (Eggy GitHub App also closes linked Issue on pull_request.closed)
  }

  const releaseStem =
    repoCfg.releaseBranch?.replace(/\/v\*$/, '').replace(/\/+$/, '') || 'release'
  const isEphemeralReleaseOrHotfixBranch =
    releaseBranch.startsWith(`${releaseStem}/v`) ||
    releaseBranch.startsWith('release/v') ||
    Boolean(
      repoCfg.hotfixBranch &&
        (releaseBranch === repoCfg.hotfixBranch ||
          releaseBranch.startsWith(`${repoCfg.hotfixBranch}/`))
    )
  if (isEphemeralReleaseOrHotfixBranch) {
    await client.request(`${repoPath}/git/refs/heads/${encodeRefPath(releaseBranch)}`, {
      method: 'DELETE'
    })
    try {
      exec('git', [...credArgs, 'push', 'origin', '--delete', releaseBranch], {
        cwd: repoRoot,
        env: gitNetEnv
      })
    } catch {
      // Expected on real GitHub where REST DELETE already removed the ref
    }
  }

  // Step #18: Ensure & cryptographically verify Signed Merge Commit, Signed Annotated Tag, & GitHub Release with Auto-Generated Release Notes!
  let mergeCommitVerified = false
  const mergedCommitRes = await client.request<{
    commit?: { verification?: { verified?: unknown } }
  }>(`${repoPath}/commits/${encodeURIComponent(mergedSha)}`)
  if (mergedCommitRes.ok) {
    mergeCommitVerified = Boolean(mergedCommitRes.data?.commit?.verification?.verified)
  }

  // Poll with an adaptive window (up to ~9-10s in real production so Eggy GitHub App serverless cold-start
  // finishes creating its GitHub-App-signed tag & Release without racing CLI fallback, while remaining <100ms in unit tests!)
  let tagExists = false
  let tagPointsToMergeCommit = false
  let tagVerified = false
  let releasePublished = false
  let existingDraftReleaseId: number | null = null
  let releaseUrl = ''
  let releaseNotesSource: ReleaseVerificationSummary['releaseNotesSource'] = 'existing-release'

  const inspectRemoteTagAndRelease = async (): Promise<void> => {
    const [tagInspection, relRes] = await Promise.all([
      inspectRemoteTagSignature({
        client,
        repoPath,
        tagName: versionPlan.nextTag,
        expectedCommitSha: mergedSha
      }),
      client.request<{ id?: unknown; draft?: unknown; html_url?: unknown }>(
        `${repoPath}/releases/tags/${encodeURIComponent(versionPlan.nextTag)}`
      )
    ])

    if (tagInspection.tagExists) {
      tagExists = true
      tagPointsToMergeCommit = tagInspection.tagPointsToMergeCommit
      tagVerified = tagInspection.tagVerified
    }

    if (relRes.ok) {
      if (relRes.data?.draft === true) {
        if (typeof relRes.data.id === 'number') {
          existingDraftReleaseId = relRes.data.id
        }
      } else {
        releasePublished = true
        releaseUrl = typeof relRes.data?.html_url === 'string' ? relRes.data.html_url : ''
      }
    }
  }

  const hasInRepoReleaseAction = existsSync(join(repoRoot, '.github', 'workflows', 'release.yml'))
  const expectsServerSignedTag = repoCfg.gitopsMode === 'app' || hasInRepoReleaseAction
  const tagPollStepMs = pollIntervalMs < 100 ? pollIntervalMs : Math.min(pollIntervalMs, 1_000)
  const maxTagWaitAttempts =
    pollIntervalMs >= 1_000 && expectsServerSignedTag ? 25 : 10
  for (let attempt = 0; attempt < maxTagWaitAttempts; attempt += 1) {
    await inspectRemoteTagAndRelease()
    if (tagExists && releasePublished) break
    if (attempt < maxTagWaitAttempts - 1) {
      await sleep(tagPollStepMs)
    }
  }

  // In `gitopsMode: 'actions'` (`.github/workflows/release.yml`), the `verify` + `release` job takes ~45-120s
  // before minting the server-signed SemVer tag & GitHub Release. Poll `/actions/runs?head_sha=<mergedSha>` while
  // `Release` is actively queued/in_progress so CLI fallback never races and creates an unsigned tag early!
  if (!(tagExists && releasePublished) && hasInRepoReleaseAction) {
    const releaseWfStart = Date.now()
    while (Date.now() - releaseWfStart < waitTimeoutMs) {
      const runsRes = await client.request<{
        workflow_runs?: Array<{
          name?: unknown
          path?: unknown
          status?: unknown
          conclusion?: unknown
        }>
      }>(`${repoPath}/actions/runs?head_sha=${encodeURIComponent(mergedSha)}&per_page=30`)
      if (!runsRes.ok || !Array.isArray(runsRes.data?.workflow_runs)) {
        break
      }
      const matchingReleaseRuns = runsRes.data.workflow_runs.filter((r) => {
        const wfName = typeof r.name === 'string' ? r.name.trim().toLowerCase() : ''
        const wfPath = typeof r.path === 'string' ? r.path.trim().toLowerCase() : ''
        return wfName === 'release' || wfPath.endsWith('/release.yml') || wfPath.endsWith('/release.yaml')
      })
      const activeReleaseRuns = matchingReleaseRuns.filter((r) => {
        const st = typeof r.status === 'string' ? r.status.toLowerCase() : ''
        return st !== 'completed'
      })
      if (activeReleaseRuns.length === 0) {
        await inspectRemoteTagAndRelease()
        if (!tagExists) {
          const failedRelWf = matchingReleaseRuns.find((r) =>
            isFailingConclusion(typeof r.conclusion === 'string' ? r.conclusion : null)
          )
          if (failedRelWf) {
            const wfConc =
              typeof failedRelWf.conclusion === 'string' ? failedRelWf.conclusion : 'failure'
            warnings.push(
              `GitHub Actions 'Release' workflow on ${mergedSha.slice(0, 7)} finished with '${wfConc}' before minting tag '${versionPlan.nextTag}' (${repoWebUrl}/actions); attempting fallback tag creation.`
            )
          }
        }
        break
      }
      log(
        `Waiting for GitHub Actions 'Release' workflow on ${mergedSha.slice(0, 7)} to mint server-signed tag '${versionPlan.nextTag}'...`
      )
      await sleep(pollIntervalMs)
      await inspectRemoteTagAndRelease()
      if (tagExists && releasePublished) break
    }
  }

  let usedCliFallbackTagCreation = false
  // Fallback tag creation when Eggy GitHub App webhook / release.yml hasn't created the tag yet (e.g. `--eggy none` standalone CLI mode)
  if (!tagExists) {
    usedCliFallbackTagCreation = true
    log(`Creating GitHub-verified cloud Git tag '${versionPlan.nextTag}' on ${mergedSha.slice(0, 7)}...`)
    const tagObjCreate = await client.request<{
      sha?: unknown
      verification?: { verified?: unknown }
    }>(`${repoPath}/git/tags`, {
      method: 'POST',
      body: {
        tag: versionPlan.nextTag,
        message: `release: ${versionPlan.nextTag}`,
        object: mergedSha,
        type: 'commit'
      }
    })
    const annotatedTagSha =
      tagObjCreate.ok && typeof tagObjCreate.data?.sha === 'string' && tagObjCreate.data.sha
        ? tagObjCreate.data.sha
        : null
    const tagRefCreate = await client.request(`${repoPath}/git/refs`, {
      method: 'POST',
      body: {
        ref: `refs/tags/${versionPlan.nextTag}`,
        sha: annotatedTagSha ?? mergedSha
      }
    })
    if (tagRefCreate.status === 422 || tagRefCreate.status === 403) {
      // Concurrent Eggy GitHub App webhook / release.yml may be finishing its cloud tag ref
      for (let retry = 0; retry < 3; retry += 1) {
        await inspectRemoteTagAndRelease()
        if (tagExists) break
        await sleep(tagPollStepMs)
      }
      if (!tagExists) {
        throw new CliError(
          `Failed to create tag 'refs/tags/${versionPlan.nextTag}' (${tagRefCreate.errorMessage}). Ensure the Eggy GitHub App ('eggysh') is installed or your GitHub token has 'contents: write' permission.`
        )
      }
    } else if (!tagRefCreate.ok) {
      throw new CliError(
        `Failed to create tag 'refs/tags/${versionPlan.nextTag}' (${tagRefCreate.errorMessage}). Ensure the Eggy GitHub App ('eggysh') is installed or your GitHub token has 'contents: write' permission.`
      )
    } else {
      tagExists = true
      tagPointsToMergeCommit = true
      tagVerified = annotatedTagSha ? Boolean(tagObjCreate.data?.verification?.verified) : false
    }
  }

  if (tagExists && !tagPointsToMergeCommit) {
    throw new CliError(
      `Tag '${versionPlan.nextTag}' does not point to release merge commit ${mergedSha.slice(0, 7)}!`
    )
  }

  // Publish GitHub Release using GitHub's official Auto-Generated Release Notes API (`POST /releases/generate-notes`) if not already published
  if (!releasePublished) {
    log(
      `Generating release notes via GitHub Auto-Generated Release Notes API for '${versionPlan.nextTag}'...`
    )
    let autoGeneratedNotes = ''
    const genNotesRes = await client.request<{ body?: unknown }>(
      `${repoPath}/releases/generate-notes`,
      {
        method: 'POST',
        body: {
          tag_name: versionPlan.nextTag,
          target_commitish: mergedSha,
          ...(versionPlan.previousTag ? { previous_tag_name: versionPlan.previousTag } : {})
        }
      }
    )
    if (
      genNotesRes.ok &&
      typeof genNotesRes.data?.body === 'string' &&
      genNotesRes.data.body.trim()
    ) {
      autoGeneratedNotes = genNotesRes.data.body.trim()
      releaseNotesSource = 'github-auto-generated'
    } else {
      releaseNotesSource = 'conventional-changelog'
    }

    const breakingHeader =
      versionPlan.breakingNotes.length > 0
        ? `### ⚠ BREAKING CHANGES\n\n${versionPlan.breakingNotes.map((n) => `* ${sanitizeReleaseMarkdownLine(n)}`).join('\n')}`
        : ''
    const releaseBody = autoGeneratedNotes
      ? [breakingHeader, autoGeneratedNotes].filter(Boolean).join('\n\n')
      : buildFallbackConventionalReleaseNotes({
          version: versionPlan.nextVersion,
          previousTag: versionPlan.previousTag,
          currentTag: versionPlan.nextTag,
          fullRepo,
          repoWebOrigin,
          commits: releaseCommits,
          breakingNotes: versionPlan.breakingNotes
        })

    const isPrerelease = Boolean(versionPlan.semver.prereleaseChannel)
    const tryPublishExistingDraftRelease = async (draftId: number): Promise<boolean> => {
      const patchDraftRes = await client.request<{ html_url?: unknown; draft?: unknown }>(
        `${repoPath}/releases/${draftId}`,
        {
          method: 'PATCH',
          body: {
            tag_name: versionPlan.nextTag,
            target_commitish: mergedSha,
            name: versionPlan.nextTag,
            body: releaseBody,
            draft: false,
            prerelease: isPrerelease,
            make_latest: isPrerelease ? 'false' : 'true'
          }
        }
      )
      if (patchDraftRes.ok && patchDraftRes.data?.draft !== true) {
        releasePublished = true
        releaseUrl =
          typeof patchDraftRes.data?.html_url === 'string' ? patchDraftRes.data.html_url : ''
        return true
      }
      return false
    }

    let publishedFromExistingDraft = false
    if (existingDraftReleaseId !== null) {
      publishedFromExistingDraft = await tryPublishExistingDraftRelease(existingDraftReleaseId)
    }

    if (!publishedFromExistingDraft) {
      const createRelRes = await client.request<{ html_url?: unknown }>(`${repoPath}/releases`, {
        method: 'POST',
        body: {
          tag_name: versionPlan.nextTag,
          target_commitish: mergedSha,
          name: versionPlan.nextTag,
          body: releaseBody,
          draft: false,
          prerelease: isPrerelease,
          make_latest: isPrerelease ? 'false' : 'true'
        }
      })
      if (createRelRes.status === 422) {
        // Concurrent Eggy GitHub App webhook published the Release, OR an unindexed Draft Release exists for `nextTag`!
        await inspectRemoteTagAndRelease()
        if (!releasePublished) {
          const allReleasesRes = await client.request<
            Array<{ id?: unknown; tag_name?: unknown; draft?: unknown; html_url?: unknown }>
          >(`${repoPath}/releases?per_page=30`)
          const matchingRel = (allReleasesRes.data ?? []).find(
            (r) => typeof r?.tag_name === 'string' && r.tag_name === versionPlan.nextTag
          )
          if (matchingRel && matchingRel.draft === true && typeof matchingRel.id === 'number') {
            await tryPublishExistingDraftRelease(matchingRel.id)
          } else if (matchingRel && matchingRel.draft !== true) {
            releasePublished = true
            releaseUrl = typeof matchingRel.html_url === 'string' ? matchingRel.html_url : ''
          }
        }
      } else if (!createRelRes.ok) {
        throw new CliError(
          `Failed to publish GitHub Release '${versionPlan.nextTag}' (${createRelRes.errorMessage}).`
        )
      } else {
        releasePublished = true
        releaseUrl = typeof createRelRes.data?.html_url === 'string' ? createRelRes.data.html_url : ''
      }
    }
  }

  // Optional floating major/minor tag sync (`v1`, `v1.2`) on CLI fallback when `syncFloatingTags: true` in `.github/eggy.json` (stable releases ONLY!)
  const floatingTagsSynced: string[] = []
  let isGitHubMarketplaceRepo =
    existsSync(join(repoRoot, 'action.yml')) || existsSync(join(repoRoot, 'app-manifest.json'))
  let marketplacePrimaryCategory = ''
  const eggyCfgPath = join(repoRoot, '.github/eggy.json')
  if (existsSync(eggyCfgPath)) {
    try {
      const parsedCfg = JSON.parse(readFileSync(eggyCfgPath, 'utf8')) as {
        projectType?: unknown
        githubMarketplace?: { primaryCategory?: unknown; syncFloatingMajorMinorTags?: unknown }
      }
      if (parsedCfg.projectType === 'github-action' || parsedCfg.projectType === 'github-app') {
        isGitHubMarketplaceRepo = true
      }
      if (typeof parsedCfg.githubMarketplace?.primaryCategory === 'string') {
        marketplacePrimaryCategory = parsedCfg.githubMarketplace.primaryCategory
      }
    } catch {
      // Ignore malformed config
    }
  }
  if (usedCliFallbackTagCreation && !versionPlan.semver.prereleaseChannel) {
    let shouldSyncFloating = false
    if (existsSync(eggyCfgPath)) {
      try {
        const parsedCfg = JSON.parse(readFileSync(eggyCfgPath, 'utf8')) as {
          syncFloatingTags?: unknown
          githubMarketplace?: { syncFloatingMajorMinorTags?: unknown }
        }
        shouldSyncFloating =
          parsedCfg.syncFloatingTags === true &&
          parsedCfg.githubMarketplace?.syncFloatingMajorMinorTags !== false
      } catch {
        shouldSyncFloating = false
      }
    }
    if (shouldSyncFloating) {
      const candidateFloatingTags = [
        ...(versionPlan.semver.major >= 1 ? [`v${versionPlan.semver.major}`] : []),
        `v${versionPlan.semver.major}.${versionPlan.semver.minor}`
      ]
      for (const floatTag of candidateFloatingTags) {
        try {
          // Point floating tag ref directly to the GitHub `web-flow` cloud-signed merge commit (`mergedSha`)
          const patchFloat = await client.request(
            `${repoPath}/git/refs/tags/${encodeRefPath(floatTag)}`,
            { method: 'PATCH', body: { sha: mergedSha, force: true } }
          )
          if (patchFloat.ok) {
            floatingTagsSynced.push(floatTag)
          } else if (patchFloat.status === 404 || patchFloat.status === 422) {
            const createFloat = await client.request(`${repoPath}/git/refs`, {
              method: 'POST',
              body: { ref: `refs/tags/${floatTag}`, sha: mergedSha }
            })
            if (createFloat.ok) {
              floatingTagsSynced.push(floatTag)
            }
          }
        } catch {
          // Best-effort floating tag sync (respects tag protection rulesets)
        }
      }
    }
  }
  if (isGitHubMarketplaceRepo && releasePublished && !versionPlan.semver.prereleaseChannel) {
    log(
      `GitHub Marketplace Ready (${marketplacePrimaryCategory || 'continuous-integration'}): Verified signed tag '${versionPlan.nextTag}' + release package ready to list at ${repoWebUrl}/releases/edit/${encodeURIComponent(versionPlan.nextTag)}`
    )
  }

  if (!mergeCommitVerified) {
    warnings.push(
      `Merge commit ${mergedSha.slice(0, 7)} on '${mainBranch}' did not report 'verification.verified = true'. Verify your primary email in GitHub Settings -> Emails.`
    )
  }
  if (!tagVerified) {
    warnings.push(
      `Tag '${versionPlan.nextTag}' did not report 'verification.verified = true'. Install the Eggy GitHub App ('https://github.com/apps/eggysh') or configure local Git SSH/GPG signing so tags are cryptographically Verified.`
    )
  }

  const pkgStatus = detectRepoPackagePublishSetting(repoRoot)
  if (pkgStatus.packagePublishConfigured && !pkgStatus.packageWorkflowPresent) {
    warnings.push(
      "Package publishing is enabled in package.json, but '.github/workflows/package.yml' was not found for Sigstore build provenance attestation."
    )
  }

  // Post-release 3-Tier Zero-Sync-Commit sync of `main` (`mergedSha`) into `dev` (`devBranch`):
  // - Tier 1: Atomic Fast-Forward (`SHA(dev) === mergedSha`, 0 diff in both directions).
  // - Tier 2: Server-Side Verified Linear Replay (`dev` inherits 100% of `main` commit hashes with 0 synthetic `chore: sync` commits).
  // - Tier 3: True HTTP 409 line-level conflict -> opens Draft conflict-alert PR without overwriting any work.
  let devSyncStatus: ReleaseWorkflowResult['devSyncStatus'] = 'skipped'
  let devSyncFailureDetail = ''
  try {
    const readCurrentDevSha = async (): Promise<string> => {
      const devRefRes = await client.request<{ object?: { sha?: unknown } }>(
        `${repoPath}/git/ref/heads/${encodeRefPath(devBranch)}`
      )
      if (!devRefRes.ok) {
        devSyncFailureDetail = devRefRes.errorMessage
      }
      return devRefRes.ok && typeof devRefRes.data?.object?.sha === 'string'
        ? devRefRes.data.object.sha
        : ''
    }

    let currentDevSha = await readCurrentDevSha()
    const maxDevSyncPolls = pollIntervalMs >= 1_000 && expectsServerSignedTag ? 6 : 1
    for (
      let poll = 0;
      poll < maxDevSyncPolls && currentDevSha && currentDevSha !== mergedSha;
      poll += 1
    ) {
      await sleep(tagPollStepMs)
      currentDevSha = await readCurrentDevSha()
    }

    if (currentDevSha) {
      if (currentDevSha === mergedSha) {
        devSyncStatus = 'already-synced'
      } else {
        const appSyncClient = await resolveEggyAppPoolClient({
          env,
          owner,
          repo,
          timeoutMs: parseTimeoutMs(options.timeoutMs, 15_000)
        })
        const zeroSync = await syncBranchOntoBaseZeroCommit({
          client: appSyncClient ?? client,
          repoPath,
          baseBranch: mainBranch,
          baseSha: mergedSha,
          targetBranch: devBranch,
          protectedMainBranch: mainBranch,
          allowScopedRulesetWindow: false
        })
        if (
          zeroSync.status === 'already-synced' ||
          zeroSync.status === 'fast-forwarded' ||
          zeroSync.status === 'linear-replayed'
        ) {
          devSyncStatus = zeroSync.status
          if (zeroSync.status === 'linear-replayed' && zeroSync.sha) {
            await cascadeReplayOpenWorkBranchesOntoBase({
              client,
              repoPath,
              repositoryFullName: fullRepo,
              devBranch,
              newDevSha: zeroSync.sha,
              protectedMainBranch: mainBranch
            }).catch(() => [])
          }
        } else if (zeroSync.status === 'conflict') {
          const tagSlug = versionPlan.nextTag
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
          const syncBranch = `chore/sync-${mainBranch}-${tagSlug}`
          const conflictTitle = `chore: sync ${mainBranch} ${versionPlan.nextTag}`
          const seedSyncSha = zeroSync.prefixTipSha || mergedSha
          const syncMetaComment = encodeTier3SyncMetaComment({
            mainSha: mergedSha,
            prefixTipSha: seedSyncSha,
            ...(zeroSync.baseTargetSha ? { baseDevSha: zeroSync.baseTargetSha } : {}),
            ...(zeroSync.conflictCommitSha ? { conflictCommitSha: zeroSync.conflictCommitSha } : {}),
            tag: versionPlan.nextTag,
            ...(zeroSync.remainingCommitShas && zeroSync.remainingCommitShas.length > 0
              ? { remainingCommits: zeroSync.remainingCommitShas }
              : {})
          })
          const conflictSummaryBody = `Release \`${versionPlan.nextTag}\` (\`${mergedSha.slice(0, 7)}\`) modified lines overlapping with unreleased commit \`${(zeroSync.conflictCommitSha || '').slice(0, 7)}\` on \`${devBranch}\`. Run \`eggy sync --resolve\` locally (or use GitHub Web UI "Resolve conflicts" on \`${syncBranch}\`) and run \`eggy push\` to promote linearly onto \`${devBranch}\` with 0 synthetic sync commits.`

          let syncIssue: CreatedIssue | null = null
          try {
            const openIssuesForSync = await listOpenRepositoryIssues(client, repoPath)
            if (openIssuesForSync.ok) {
              const foundSyncIssue = openIssuesForSync.items.find(
                (it) =>
                  typeof it.number === 'number' &&
                  typeof it.title === 'string' &&
                  it.title.trim().toLowerCase() === conflictTitle.toLowerCase()
              )
              if (foundSyncIssue && typeof foundSyncIssue.number === 'number') {
                syncIssue = {
                  number: foundSyncIssue.number,
                  nodeId:
                    typeof foundSyncIssue.node_id === 'string' ? foundSyncIssue.node_id : '',
                  title: conflictTitle,
                  htmlUrl:
                    typeof foundSyncIssue.html_url === 'string' ? foundSyncIssue.html_url : ''
                }
              }
            }
            if (!syncIssue) {
              syncIssue = await client.createIssue!(
                owner,
                repo,
                conflictTitle,
                conflictSummaryBody
              )
            }
            if (syncIssue && syncIssue.number >= 1) {
              await client
                .request(`${repoPath}/issues/${syncIssue.number}/assignees`, {
                  method: 'POST',
                  body: { assignees: [identity.login] }
                })
                .catch(() => undefined)
            }
          } catch {
            syncIssue = null
          }

          let syncHeadBranch = syncBranch
          let createdFreshSyncBranch = false
          let existingSyncHeadSha = ''
          try {
            const existingSyncRef = await client.request<{ object?: { sha?: unknown } }>(
              `${repoPath}/git/ref/heads/${encodeRefPath(syncBranch)}`
            )
            if (existingSyncRef.status === 404) {
              if (syncIssue) {
                try {
                  await client.createLinkedBranch!({
                    owner,
                    repo,
                    issueNodeId: syncIssue.nodeId || undefined,
                    issueNumber: syncIssue.number,
                    baseSha: seedSyncSha,
                    branchName: syncBranch
                  })
                  createdFreshSyncBranch = true
                } catch {
                  await client.createRemoteBranch!(owner, repo, syncBranch, seedSyncSha)
                  createdFreshSyncBranch = true
                }
              } else {
                await client.createRemoteBranch!(owner, repo, syncBranch, seedSyncSha)
                createdFreshSyncBranch = true
              }
            } else if (
              existingSyncRef.ok &&
              typeof existingSyncRef.data?.object?.sha === 'string'
            ) {
              existingSyncHeadSha = existingSyncRef.data.object.sha.trim()
            }
          } catch {
            syncHeadBranch = mainBranch
          }

          const existingSync = await client.request<Array<{ number?: unknown; body?: unknown }>>(
            `${repoPath}/pulls?state=open&head=${encodeURIComponent(`${owner}:${syncHeadBranch}`)}&base=${encodeURIComponent(devBranch)}&per_page=5`
          )
          let syncPrNum =
            existingSync.ok &&
            Array.isArray(existingSync.data) &&
            typeof existingSync.data[0]?.number === 'number'
              ? existingSync.data[0].number
              : null
          const existingPrBody =
            existingSync.ok &&
            Array.isArray(existingSync.data) &&
            typeof existingSync.data[0]?.body === 'string'
              ? existingSync.data[0].body
              : ''
          let effectiveMetaComment = syncMetaComment
          if (!createdFreshSyncBranch && syncPrNum !== null) {
            const existingMeta = parseTier3SyncMetaComment(existingPrBody)
            if (existingMeta) {
              if (existingMeta.mainSha === mergedSha) {
                effectiveMetaComment = encodeTier3SyncMetaComment(existingMeta)
              } else {
                const isUntouchedExistingSeed =
                  Boolean(existingSyncHeadSha) &&
                  (existingSyncHeadSha === existingMeta.prefixTipSha ||
                    existingSyncHeadSha === existingMeta.mainSha)
                let reseededExistingBranch = false
                if (isUntouchedExistingSeed && syncHeadBranch !== mainBranch) {
                  const reseedRes = await client
                    .request(`${repoPath}/git/refs/heads/${encodeRefPath(syncHeadBranch)}`, {
                      method: 'PATCH',
                      body: { sha: seedSyncSha, force: true }
                    })
                    .catch(() => ({ ok: false }))
                  reseededExistingBranch = Boolean(reseedRes.ok)
                }
                if (!reseededExistingBranch) {
                  effectiveMetaComment = encodeTier3SyncMetaComment({
                    ...existingMeta,
                    ...(zeroSync.baseTargetSha && !existingMeta.baseDevSha
                      ? { baseDevSha: zeroSync.baseTargetSha }
                      : {})
                  })
                }
              }
            }
          }
          const prSyncBody = [
            ...(syncIssue ? [`issues:\n- ${conflictTitle} (#${syncIssue.number})`] : []),
            conflictSummaryBody,
            ...(effectiveMetaComment ? [effectiveMetaComment] : [])
          ].join('\n\n')
          if (syncPrNum === null) {
            let createdSyncPr = await client.request<{ number?: unknown }>(
              `${repoPath}/pulls`,
              {
                method: 'POST',
                body: {
                  title: conflictTitle,
                  head: syncHeadBranch,
                  base: devBranch,
                  draft: true,
                  body: prSyncBody
                }
              }
            )
            if (
              !createdSyncPr.ok &&
              isGitHubDraftPrPlanRestrictionError(createdSyncPr.status, createdSyncPr.errorMessage)
            ) {
              createdSyncPr = await client.request<{ number?: unknown }>(
                `${repoPath}/pulls`,
                {
                  method: 'POST',
                  body: {
                    title: conflictTitle,
                    head: syncHeadBranch,
                    base: devBranch,
                    draft: false,
                    body: prSyncBody
                  }
                }
              )
            }
            if (createdSyncPr.ok && typeof createdSyncPr.data?.number === 'number') {
              syncPrNum = createdSyncPr.data.number
            }
          } else {
            await client
              .request(`${repoPath}/pulls/${syncPrNum}`, {
                method: 'PATCH',
                body: { title: conflictTitle, body: prSyncBody }
              })
              .catch(() => undefined)
          }
          devSyncStatus = syncPrNum !== null ? 'conflict-pr-opened' : 'skipped'
          warnings.push(
            `Release '${versionPlan.nextTag}' has overlapping line edits with an unreleased commit on '${devBranch}'${syncPrNum !== null ? ` (${repoWebUrl}/pull/${syncPrNum})` : ''}. Resolve on '${syncHeadBranch}' and run 'eggy push' to keep zero sync commits.`
          )
        } else {
          devSyncFailureDetail = zeroSync.errorDetail || devSyncFailureDetail
        }
      }
    }
  } catch (syncErr) {
    devSyncStatus = 'skipped'
    devSyncFailureDetail = syncErr instanceof Error ? syncErr.message : String(syncErr)
  }
  if (devSyncStatus === 'skipped') {
    warnings.push(
      `Post-release back-sync of '${mainBranch}' (${mergedSha.slice(0, 7)}) into '${devBranch}' did not complete automatically${devSyncFailureDetail ? ` (${devSyncFailureDetail})` : ''}. Run 'eggy sync' or open a merge-commit PR '${mainBranch} -> ${devBranch}' so 100% commit-hash parity is preserved.`
    )
  } else if (
    (devSyncStatus === 'already-synced' ||
      devSyncStatus === 'fast-forwarded' ||
      devSyncStatus === 'linear-replayed') &&
    repoCfg.dependabotMode === 'branch-pool' &&
    repoCfg.dependabotPoolBranch
  ) {
    try {
      const appPoolClient = await resolveEggyAppPoolClient({
        env,
        owner,
        repo,
        timeoutMs: parseTimeoutMs(options.timeoutMs, 15_000)
      })
      const poolClient = appPoolClient ?? client
      await syncDependabotPoolWithDev({
        client: poolClient,
        repoPath,
        devBranch,
        poolBranch: repoCfg.dependabotPoolBranch,
        log
      })
    } catch {
      // Best-effort post-production pool alignment (e.g. when local CLI lacks Eggy App bypass token)
    }
  }

  // When a hotfix (or concurrent release) merges to `main`, also sync `mergedSha` into any active open same-repo `release/v* -> main` staging branch
  try {
    const activeOpenMainPrs = await fetchPaginatedArray<{
      number?: unknown
      head?: {
        ref?: unknown
        label?: unknown
        repo?: { full_name?: unknown; fork?: unknown } | null
      } | null
    }>(`${repoPath}/pulls?state=open&base=${encodeURIComponent(mainBranch)}&per_page=100`)

    if (activeOpenMainPrs.ok) {
      for (const openPr of activeOpenMainPrs.items) {
        if (!isSameRepoPullRequestHead(openPr?.head, fullRepo, owner)) continue
        const openPrNum = typeof openPr?.number === 'number' ? openPr.number : 0
        const openHeadRef = typeof openPr?.head?.ref === 'string' ? openPr.head.ref.trim() : ''
        if (!openHeadRef || openHeadRef === releaseBranch || openPrNum === prNumber) continue
        const relMatch =
          openHeadRef.match(RELEASE_BRANCH_RE) ?? openHeadRef.match(configuredReleaseRe)
        if (!relMatch) continue
        const stagedVer = relMatch[1]
        if (stagedVer && compareReleaseSemver(stagedVer, versionPlan.semver) <= 0) {
          warnings.push(
            `Active staging release branch '${openHeadRef}' (PR #${openPrNum}) targets 'v${stagedVer}', which collides with or is <= newly published '${versionPlan.nextTag}'. Close PR #${openPrNum} and re-run 'eggy release' to cut the next monotonic SemVer branch.`
          )
        }
        const syncStaged = await syncBranchOntoBaseZeroCommit({
          client,
          repoPath,
          baseBranch: mainBranch,
          baseSha: mergedSha,
          targetBranch: openHeadRef,
          protectedMainBranch: mainBranch,
          allowScopedRulesetWindow: true
        })
        if (syncStaged.status === 'fast-forwarded' || syncStaged.status === 'linear-replayed') {
          log(
            `Synced '${mainBranch}' (${mergedSha.slice(0, 7)}) into active staging branch '${openHeadRef}' (${syncStaged.status}).`
          )
        } else if (syncStaged.status === 'conflict') {
          warnings.push(
            `Active staging branch '${openHeadRef}' (PR #${openPrNum}) has overlapping line edits with '${versionPlan.nextTag}' on '${mainBranch}'. Resolve via 'eggy release --sync-main' or a 'fix/*' branch targeting '${openHeadRef}'.`
          )
        } else if (syncStaged.status === 'skipped') {
          warnings.push(
            `Post-hotfix sync of '${mainBranch}' (${mergedSha.slice(0, 7)}) into active staging branch '${openHeadRef}' (PR #${openPrNum}) did not complete automatically${syncStaged.errorDetail ? ` (${syncStaged.errorDetail})` : ''}. Run 'eggy release --sync-main' before promoting PR #${openPrNum}.`
          )
        }
      }
    }
  } catch (syncStageErr) {
    if (syncStageErr instanceof CliError && syncStageErr.message.startsWith('CRITICAL:')) {
      warnings.push(syncStageErr.message)
    }
  }

  // Optional post-release CD & Package workflow verification (`--wait-deploy`) + anti-SSRF HTTPS health probe (`--health-check` / `--health-path`)
  let deployWorkflowsStatus: 'passed' | 'skipped' = 'skipped'
  if (options.waitDeploy) {
    log(
      `Waiting for post-release deployment & package workflows on ${mergedSha.slice(0, 7)} / '${versionPlan.nextTag}' (--wait-deploy)...`
    )
    const deployStart = Date.now()
    let emptyDeployPolls = 0
    const maxEmptyDeployPolls = pollIntervalMs >= 1_000 ? 6 : 2
    const DEPLOY_WORKFLOW_RE = /(?:deploy|vercel|coolify|mau|package|marketplace|cd-prod)/i

    while (true) {
      const runsRes = await client.request<{
        workflow_runs?: Array<{
          name?: unknown
          path?: unknown
          head_sha?: unknown
          head_branch?: unknown
          status?: unknown
          conclusion?: unknown
          html_url?: unknown
        }>
      }>(`${repoPath}/actions/runs?per_page=30`)

      if (!runsRes.ok || !Array.isArray(runsRes.data?.workflow_runs)) {
        warnings.push(
          `Could not inspect GitHub Actions deployment runs on '${fullRepo}' (${runsRes.errorMessage || 'unavailable'}); skipping --wait-deploy.`
        )
        break
      }

      const relevantRuns = runsRes.data.workflow_runs.filter((r) => {
        const wfLabel = `${typeof r.name === 'string' ? r.name : ''} ${typeof r.path === 'string' ? r.path : ''}`
        if (!DEPLOY_WORKFLOW_RE.test(wfLabel)) return false
        const rSha = typeof r.head_sha === 'string' ? r.head_sha.trim() : ''
        const rBranch = typeof r.head_branch === 'string' ? r.head_branch.trim() : ''
        return rSha === mergedSha || rBranch === versionPlan.nextTag
      })

      if (relevantRuns.length === 0) {
        emptyDeployPolls += 1
        if (emptyDeployPolls >= maxEmptyDeployPolls) {
          deployWorkflowsStatus = 'passed'
          break
        }
      } else {
        const failingRun = relevantRuns.find(
          (r) =>
            String(r.status || '').toLowerCase() === 'completed' &&
            isFailingConclusion(typeof r.conclusion === 'string' ? r.conclusion : null)
        )
        if (failingRun) {
          const wfName = typeof failingRun.name === 'string' ? failingRun.name : 'Deployment workflow'
          const wfConc = typeof failingRun.conclusion === 'string' ? failingRun.conclusion : 'failure'
          const wfUrl = typeof failingRun.html_url === 'string' && failingRun.html_url ? ` (${failingRun.html_url})` : ''
          throw new CliError(
            `Post-release workflow '${wfName}' failed [${wfConc}]${wfUrl}. Inspect logs or prepare an immutable rollback via 'eggy rollback ${versionPlan.nextTag}'.`
          )
        }
        const pendingRuns = relevantRuns.filter(
          (r) => String(r.status || '').toLowerCase() !== 'completed'
        )
        if (pendingRuns.length === 0) {
          deployWorkflowsStatus = 'passed'
          break
        }
      }

      if (Date.now() - deployStart >= waitTimeoutMs) {
        throw new CliError(
          `Timed out waiting for post-release deployment workflows for '${versionPlan.nextTag}'. Check ${repoWebUrl}/actions.`
        )
      }
      await sleep(pollIntervalMs)
    }
  }

  let healthCheckStatus: 'passed' | 'skipped' = 'skipped'
  let healthCheckUrl: string | undefined
  if (options.healthCheck || (options.healthPath && options.healthPath.trim())) {
    if (!envUrls.hasWebDeployment || !envUrls.productionUrl) {
      throw new CliError(
        `Cannot run --health-check on non-web repository '${fullRepo}' (no web Production URL configured).`
      )
    }
    const validatedHealthUrl = validateSafeProductionHealthUrl(
      envUrls.productionUrl,
      options.healthPath ?? '/api/health'
    )
    log(`Probing Production health endpoint '${validatedHealthUrl}'...`)
    const probeRes = await probeProductionHealthEndpoint({
      url: validatedHealthUrl,
      maxAttempts: pollIntervalMs >= 1_000 ? 6 : 3,
      intervalMs: Math.min(pollIntervalMs, 3_000),
      sleep,
      fetchFn: options.healthFetch
    })
    healthCheckStatus = 'passed'
    healthCheckUrl = probeRes.url
  }

  // Sync local Git workspace to latest `<mainBranch>` + `<devBranch>` + tags and prune merged local `release/v*` branch.
  // Security invariant: ONLY `fetch` and `pull` receive `gitNetEnv` (`GH_TOKEN`); all local Git commands & hooks run with `gitLocalEnv`.
  const deletedLocalBranches: string[] = []
  let activeLocalBranch = ''
  try {
    try {
      activeLocalBranch = exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
    } catch {
      activeLocalBranch = ''
    }

    exec('git', [...credArgs, 'fetch', '--all', '--prune', '--tags'], {
      cwd: repoRoot,
      env: gitNetEnv
    })

    pruneWorktreesAndReleaseCleanLocks({
      repoRoot,
      targetBranches: [mainBranch, devBranch, releaseBranch],
      exec,
      env: gitLocalEnv
    })

    const hasUnpushedLocalPatches = (localRef: string, remoteRef: string): boolean => {
      try {
        exec('git', ['merge-base', '--is-ancestor', localRef, remoteRef], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        return false
      } catch {
        try {
          const cherry = exec('git', ['cherry', remoteRef, localRef], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
          return cherry
            .split(/\r?\n/)
            .some((line) => line.trim().startsWith('+'))
        } catch {
          return true
        }
      }
    }

    const safeFastForwardLocalBranch = (branchName: string): void => {
      if (!branchName || branchName === activeLocalBranch) return
      try {
        const remoteRef = `refs/remotes/origin/${branchName}`
        const remoteSha = exec('git', ['rev-parse', '--verify', '--quiet', remoteRef], {
          cwd: repoRoot,
          env: gitLocalEnv
        }).trim()
        if (!remoteSha) return
        let localExists = false
        try {
          exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branchName}`], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
          localExists = true
        } catch {
          localExists = false
        }
        if (localExists && hasUnpushedLocalPatches(`refs/heads/${branchName}`, remoteRef)) {
          return
        }
        exec('git', ['branch', '-f', branchName, remoteSha], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
      } catch {
        // Non-fatal if branch cannot be fast-forwarded
      }
    }

    if (!localWorkingTreeDirty) {
      let hasLocalDev = false
      try {
        exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${devBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        hasLocalDev = true
      } catch {
        hasLocalDev = false
      }
      let hasRemoteDev = false
      try {
        exec('git', ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${devBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        hasRemoteDev = true
      } catch {
        hasRemoteDev = false
      }
      const configuredHotfixStem = repoCfg.hotfixBranch || 'hotfix'
      const shouldSwitchToDev =
        (hasLocalDev || hasRemoteDev) &&
        (activeLocalBranch === devBranch ||
          activeLocalBranch === mainBranch ||
          activeLocalBranch === releaseBranch ||
          activeLocalBranch.startsWith('release/') ||
          activeLocalBranch.startsWith(`${configuredReleaseStem}/`) ||
          activeLocalBranch === 'hotfix' ||
          activeLocalBranch.startsWith('hotfix/') ||
          activeLocalBranch === configuredHotfixStem ||
          activeLocalBranch.startsWith(`${configuredHotfixStem}/`))
      if (shouldSwitchToDev) {
        if (activeLocalBranch !== devBranch) {
          if (hasLocalDev) {
            exec('git', ['checkout', devBranch], { cwd: repoRoot, env: gitLocalEnv })
          } else {
            exec(
              'git',
              ['checkout', '-b', devBranch, '--track', `origin/${devBranch}`],
              { cwd: repoRoot, env: gitLocalEnv }
            )
          }
          activeLocalBranch = devBranch
        }
        try {
          exec('git', [...credArgs, 'pull', 'origin', devBranch, '--ff-only'], {
            cwd: repoRoot,
            env: gitNetEnv
          })
        } catch {
          if (
            !hasUnpushedLocalPatches(
              `refs/heads/${devBranch}`,
              `refs/remotes/origin/${devBranch}`
            )
          ) {
            exec('git', ['reset', '--hard', `refs/remotes/origin/${devBranch}`], {
              cwd: repoRoot,
              env: gitLocalEnv
            })
          }
        }
      }
    }

    safeFastForwardLocalBranch(mainBranch)
    safeFastForwardLocalBranch(devBranch)

    if (isEphemeralReleaseOrHotfixBranch && activeLocalBranch !== releaseBranch) {
      try {
        exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${releaseBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        exec('git', ['branch', '-D', '--', releaseBranch], { cwd: repoRoot, env: gitLocalEnv })
        deletedLocalBranches.push(releaseBranch)
      } catch {
        // Local ephemeral release/hotfix branch wasn't checked out locally
      }
    }

    // Keep local repository clean: prune any remaining clean ephemeral (`release/v*`, `hotfix/v*`, `chore/dependabot`) or remote-deleted local branches
    const standingPostProd = new Set([mainBranch, devBranch, activeLocalBranch].filter(Boolean))
    const postProdLocalRefs = exec(
      'git',
      ['for-each-ref', '--format=%(refname:short)\t%(upstream:short)\t%(upstream:track)', 'refs/heads'],
      { cwd: repoRoot, env: gitLocalEnv }
    )
    for (const rawLine of postProdLocalRefs.split(/\r?\n/)) {
      if (!rawLine.trim()) continue
      const [localName = '', upstream = '', track = ''] = rawLine.split('\t')
      if (!localName || standingPostProd.has(localName)) continue
      const isEphemeral =
        localName.startsWith('release/') ||
        localName.startsWith(`${configuredReleaseStem}/`) ||
        localName.startsWith('hotfix/') ||
        localName === 'chore/dependabot' ||
        (repoCfg.hotfixBranch &&
          (localName === repoCfg.hotfixBranch || localName.startsWith(`${repoCfg.hotfixBranch}/`)))
      const isGone = track.includes('[gone]') || (upstream.startsWith('origin/') && track.includes('gone'))
      if (!isEphemeral && !isGone) continue
      const safeToDelete = isLocalBranchSafelyMerged({
        repoRoot,
        branch: localName,
        comparisonBases: [`refs/remotes/origin/${devBranch}`, `refs/remotes/origin/${mainBranch}`],
        exec,
        env: gitLocalEnv
      })
      if (safeToDelete) {
        pruneWorktreesAndReleaseCleanLocks({
          repoRoot,
          targetBranches: [localName],
          exec,
          env: gitLocalEnv
        })
        try {
          exec('git', ['branch', '-D', '--', localName], { cwd: repoRoot, env: gitLocalEnv })
          deletedLocalBranches.push(localName)
        } catch {
          // Best-effort post-production prune
        }
      }
    }
  } catch {
    // Non-fatal local sync best-effort
  }

  return {
    status: 'released',
    repository: fullRepo,
    sourceBranch,
    releaseBranch,
    mainBranch,
    devBranch,
    stagingUrl: envUrls.stagingUrl,
    productionUrl: envUrls.productionUrl,
    hasWebDeployment: envUrls.hasWebDeployment,
    versionPlan,
    confirmationMatched,
    resumedExistingReleasePr: Boolean(existingStagedPr),
    commits: releaseCommits.map((c) => ({ sha: c.sha, subject: c.subject })),
    issue: releaseIssue,
    issueReused,
    pullRequest: {
      number: prNumber,
      nodeId: prNodeId,
      title: releaseTitle,
      body: prBody,
      htmlUrl: prHtmlUrl,
      draft: false,
      merged: true,
      mergedSha
    },
    verification: {
      mergeCommitVerified,
      tagExists,
      tagPointsToMergeCommit,
      tagVerified,
      releasePublished,
      releaseUrl,
      releaseNotesSource,
      packagePublishConfigured: pkgStatus.packagePublishConfigured,
      packageWorkflowPresent: pkgStatus.packageWorkflowPresent,
      ...(floatingTagsSynced.length > 0 ? { floatingTagsSynced } : {}),
      deployWorkflowsStatus,
      healthCheckStatus,
      ...(healthCheckUrl ? { healthCheckUrl } : {})
    },
    devSyncStatus,
    failedChecks: [],
    reviewFindings: [],
    deletedLocalBranches,
    ...(activeLocalBranch ? { activeLocalBranch } : {}),
    warnings,
    actor: identity
  }
}

export interface ProductionWorkflowOptions {
  cwd?: string
  repo?: string
  mainBranch?: string
  devBranch?: string
  hotfix?: boolean
  syncMain?: boolean
  allowDraft?: boolean
  waitDeploy?: boolean
  healthCheck?: boolean
  healthPath?: string
  healthFetch?: typeof globalThis.fetch
  domain?: string
  confirmToken?: string
  yes?: boolean
  dryRun?: boolean
  ignoreStashes?: boolean
  waitTimeoutMs?: number
  pollIntervalMs?: number
  timeoutMs?: string | number
  prompter?: Prompter
  isInteractiveTty?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
  sleep?: (ms: number) => Promise<void>
}

/**
 * `eggy production` — Ship an already-staged `release/vX.Y.Z -> main` PR (or an urgent `hotfix -> main` branch/PR)
 * to Production:
 * 1. Verifies an active `release/vX.Y.Z -> main` PR (or unreleased `hotfix` commits strictly cut from `main`) exists.
 * 2. Merges into `main` strictly via Signed Merge Commit (`merge_method: 'merge'`).
 * 3. Deletes the ephemeral `release/vX.Y.Z` or `hotfix` branch automatically.
 * 4. Mints/verifies Signed SemVer Tag + Signed GitHub Release, triggers Production deployment (`https://<domain>`),
 *    and performs hash-preserving `main -> dev` back-sync with 0 background daemon left running.
 */
export async function runProductionWorkflow(
  options: ProductionWorkflowOptions = {}
): Promise<ReleaseWorkflowResult> {
  const env = options.env ?? process.env
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner

  const gitLocalEnv: NodeJS.ProcessEnv = { ...env, GIT_TERMINAL_PROMPT: '0' }
  delete gitLocalEnv.GH_TOKEN
  delete gitLocalEnv.GITHUB_TOKEN

  checkRequiredCommands({ exec, env: gitLocalEnv })

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env: gitLocalEnv }).trim()
    )
  } catch {
    throw new CliError(
      `Current directory '${baseCwd}' is not inside a Git repository. Run 'eggy production' inside a cloned repository.`
    )
  }

  const repoCfg = loadRepoEggyPushConfig(repoRoot, options.devBranch)
  const mainBranch = options.mainBranch
    ? validateBranchNameInput(options.mainBranch, 'main-branch')
    : repoCfg.mainBranch

  let rawOriginUrl = ''
  try {
    rawOriginUrl = exec('git', ['remote', 'get-url', 'origin'], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()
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
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`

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

  const prodWarnings: string[] = []
  const prodProtectionStatus = options.dryRun
    ? null
    : await inspectAndWarnRemoteProtectedBranches({
        client,
        repoPath,
        fullRepo,
        accountType: repoCfg.accountType === 'organization' ? 'organization' : 'personal',
        mainBranch,
        devBranch: repoCfg.devBranch,
        warnings: prodWarnings,
        log: options.log ?? (() => {})
      })
  void prodProtectionStatus

  type RawOpenMainPr = {
    number?: unknown
    title?: unknown
    draft?: unknown
    head?: {
      ref?: unknown
      label?: unknown
      repo?: { full_name?: unknown; fork?: unknown } | null
    } | null
  }
  const openMainPrItems: RawOpenMainPr[] = []
  const baseMainPrsPath = `${repoPath}/pulls?state=open&base=${encodeURIComponent(mainBranch)}&per_page=100`
  for (let page = 1; page <= 10; page += 1) {
    const pageRes = await client.request<RawOpenMainPr[]>(
      page === 1 ? baseMainPrsPath : `${baseMainPrsPath}&page=${page}`
    )
    if (!pageRes.ok || !Array.isArray(pageRes.data)) break
    openMainPrItems.push(...pageRes.data)
    if (pageRes.data.length < 100) break
  }

  interface ProductionCandidatePr {
    number: number
    headRef: string
    title: string
    draft: boolean
    isHotfix: boolean
    version: string | null
  }
  const candidates: ProductionCandidatePr[] = []

  const configuredRelStem =
    repoCfg.releaseBranch?.replace(/\/v\*$/, '').replace(/\/+$/, '') || 'release'
  const dynamicReleaseBranchRe = new RegExp(
    `^${configuredRelStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/v(${SEMVER_PART})$`
  )
  for (const pr of openMainPrItems) {
    if (typeof pr?.number !== 'number') continue
    // Security: Reject fork / cross-repo PRs (`attacker:release/v9.9.9 -> owner:main`)
    if (!isSameRepoPullRequestHead(pr.head, fullRepo, owner)) continue

    const headRef = typeof pr.head?.ref === 'string' ? pr.head.ref.trim() : ''
    const titleText = typeof pr.title === 'string' ? pr.title.trim() : ''
    const relMatch = headRef.match(dynamicReleaseBranchRe) || headRef.match(RELEASE_BRANCH_RE)
    if (relMatch?.[1]) {
      if (!options.hotfix) {
        candidates.push({
          number: pr.number,
          headRef,
          title: titleText || `release: v${relMatch[1]}`,
          draft: Boolean(pr.draft),
          isHotfix: false,
          version: relMatch[1]
        })
      }
      continue
    }
    const parsedHfHead = repoCfg.hotfixBranch
      ? parseVersionedHotfixBranch(headRef, repoCfg.hotfixBranch)
      : null
    if (
      parsedHfHead ||
      (repoCfg.hotfixBranch &&
        (headRef === repoCfg.hotfixBranch || headRef.startsWith(`${repoCfg.hotfixBranch}/`)))
    ) {
      const parsedHotfixVer =
        parsedHfHead?.semver ??
        parseReleaseSemver(titleText.replace(/^release:\s+v?/i, '').trim())
      candidates.push({
        number: pr.number,
        headRef,
        title: titleText,
        draft: Boolean(pr.draft),
        isHotfix: true,
        version: parsedHotfixVer?.version ?? null
      })
    }
  }

  // Allow `--confirm <owner/repo@vX.Y.Z>` (or `vX.Y.Z`) to disambiguate when multiple candidate PRs exist
  let filteredCandidates = candidates
  if (filteredCandidates.length > 1 && options.confirmToken) {
    const rawConfirm = options.confirmToken.trim()
    const verPart = rawConfirm.includes('@')
      ? rawConfirm.slice(rawConfirm.lastIndexOf('@') + 1)
      : rawConfirm.includes(' ')
        ? rawConfirm.slice(rawConfirm.lastIndexOf(' ') + 1)
        : rawConfirm
    const parsedConfirmVer = parseReleaseSemver(verPart)
    if (parsedConfirmVer) {
      const exactVerMatches = filteredCandidates.filter(
        (c) => c.version === parsedConfirmVer.version
      )
      if (exactVerMatches.length === 1) {
        filteredCandidates = exactVerMatches
      }
    }
  }

  if (filteredCandidates.length > 1) {
    const candidateLines = filteredCandidates.map((c) => {
      const selectorHint = c.isHotfix
        ? 'eggy production --hotfix'
        : c.version
          ? `eggy production --confirm ${fullRepo}@v${c.version}`
          : 'eggy production'
      return `  • PR #${c.number} ('${c.headRef}' -> '${mainBranch}'${c.draft ? ', Draft' : ''}) — select via '${selectorHint}'`
    })
    throw new CliError(
      [
        `Multiple open release/hotfix Pull Requests targeting '${mainBranch}' were found on '${fullRepo}'. Disambiguate explicitly:`,
        ...candidateLines
      ].join('\n')
    )
  }

  const hasOpenHotfixCandidate = candidates.some((c) => c.isHotfix)
  const selectedCandidate = filteredCandidates[0] ?? null
  if (selectedCandidate && !selectedCandidate.isHotfix && hasOpenHotfixCandidate) {
    const activeHf = candidates.find((c) => c.isHotfix)!
    throw new CliError(
      `Release blocked by active emergency hotfix '${activeHf.headRef}' (PR #${activeHf.number}). Ship '${activeHf.headRef}' to '${mainBranch}' first via 'eggy production --hotfix' and sync '${mainBranch}' into '${selectedCandidate.headRef}' & '${repoCfg.devBranch}' before promoting '${selectedCandidate.headRef}'.`
    )
  }
  if (selectedCandidate && !selectedCandidate.isHotfix && selectedCandidate.draft && !options.allowDraft) {
    throw new CliError(
      `Refusing to promote Release Pull Request #${selectedCandidate.number} ('${selectedCandidate.headRef}' -> '${mainBranch}') to Production because it is still in Draft (Staging & CodeRabbit review gate has not completed yet). Run 'eggy release${selectedCandidate.version ? ` --confirm ${fullRepo}@v${selectedCandidate.version}` : ''}' to complete Staging readiness first (or pass '--allow-draft' on 'eggy production' to override).`
    )
  }

  let foundReleaseBranchVer: string | null = selectedCandidate?.version ?? null
  let foundHotfixRelease = Boolean(options.hotfix || selectedCandidate?.isHotfix)

  // If no open PR to `main` exists yet, check if an unreleased `hotfix/v*` branch ahead of `main` is ready to ship!
  if (!selectedCandidate && repoCfg.hotfixBranch) {
    const mainShaForProd = await client.getBranchSha!(owner, repo, mainBranch)
    const resolvedHfProd = await resolveRemoteHotfixBranchTarget({
      client,
      owner,
      repo,
      mainBranch,
      mainSha: mainShaForProd,
      hotfixConfigValue: repoCfg.hotfixBranch,
      repoRoot,
      exec,
      localGitEnv: gitLocalEnv
    })
    if (resolvedHfProd.existsOnRemote && resolvedHfProd.aheadOfMain > 0) {
      if (resolvedHfProd.behindMain === 0 || options.syncMain) {
        foundHotfixRelease = true
        const parsedProdHfVer = parseVersionedHotfixBranch(
          resolvedHfProd.branchName,
          repoCfg.hotfixBranch
        )
        if (parsedProdHfVer && !foundReleaseBranchVer) {
          foundReleaseBranchVer = parsedProdHfVer.version
        }
      } else {
        throw new CliError(
          `Hotfix branch '${resolvedHfProd.branchName}' has ${resolvedHfProd.aheadOfMain} unreleased commit(s) ahead of '${mainBranch}', but is behind '${mainBranch}' by ${resolvedHfProd.behindMain} commit(s). Run 'eggy production --hotfix --sync-main' to sync '${mainBranch}' into '${resolvedHfProd.branchName}' server-side and ship to Production.`
        )
      }
    }
  }

  if (!foundReleaseBranchVer && !foundHotfixRelease) {
    throw new CliError(
      `No active staged release Pull Request targeting '${mainBranch}' (and no unreleased '${repoCfg.hotfixBranch ?? 'hotfix'}/v*' commits ahead of '${mainBranch}') found on '${fullRepo}'. Run 'eggy release' first to stage on 'stg' and verify UAT, then run 'eggy production'.`
    )
  }

  // Resolve confirmation token when `--yes` is passed and we already know the exact staged version
  let resolvedConfirmToken = options.confirmToken
  if (resolvedConfirmToken === undefined && options.yes && foundReleaseBranchVer) {
    resolvedConfirmToken = `${fullRepo}@v${foundReleaseBranchVer}`
  }

  return runReleaseWorkflow({
    cwd: options.cwd,
    repo: options.repo,
    mainBranch: options.mainBranch,
    devBranch: options.devBranch,
    hotfix: foundHotfixRelease,
    syncMain: options.syncMain,
    draftOnly: false,
    waitDeploy: options.waitDeploy,
    healthCheck: options.healthCheck,
    healthPath: options.healthPath,
    healthFetch: options.healthFetch,
    domain: options.domain,
    explicitVersion: foundReleaseBranchVer ?? undefined,
    confirmToken: resolvedConfirmToken,
    autoConfirmWhenYes: Boolean(options.yes),
    dryRun: options.dryRun,
    ignoreStashes: Boolean(options.ignoreStashes),
    mergeToMain: true,
    calledFromProduction: true,
    waitTimeoutMs: options.waitTimeoutMs,
    pollIntervalMs: options.pollIntervalMs,
    timeoutMs: options.timeoutMs,
    prompter: options.prompter,
    isInteractiveTty: options.isInteractiveTty,
    env: options.env,
    exec: options.exec,
    readGhCliToken: options.readGhCliToken,
    log: options.log,
    sleep: options.sleep
  })
}
