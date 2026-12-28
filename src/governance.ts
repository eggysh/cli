/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Repository security hardening, Branch & Tag Rulesets payload builder, and
 * server-usable governance provisioner (consolidated from `eggy-cli`).
 */

import type { AllowedMergeMethod, GovernanceAccountMode } from './enums/index.js'

export const GITHUB_ACTIONS_INTEGRATION_ID = 15368

export const KNOWN_EGGY_GITHUB_APPS = {
  eggysh: 6149935,
  'eggysh-hot': 6300616,
  'eggysh-stg': 6300614,
  'eggysh-dev': 6151206,
  'eggysh-local': 6300610
} as const

export type KnownEggyGitHubAppSlug = keyof typeof KNOWN_EGGY_GITHUB_APPS

export const EGGY_STAGE_ENVIRONMENTS = {
  prod: {
    appSlug: 'eggysh' as const,
    appId: KNOWN_EGGY_GITHUB_APPS.eggysh,
    webUrl: 'https://eggy.sh',
    apiUrl: 'https://api.eggy.sh'
  },
  hot: {
    appSlug: 'eggysh-hot' as const,
    appId: KNOWN_EGGY_GITHUB_APPS['eggysh-hot'],
    webUrl: 'https://hot.eggy.sh',
    apiUrl: 'https://api-hot.eggy.sh'
  },
  stg: {
    appSlug: 'eggysh-stg' as const,
    appId: KNOWN_EGGY_GITHUB_APPS['eggysh-stg'],
    webUrl: 'https://stg.eggy.sh',
    apiUrl: 'https://api-stg.eggy.sh'
  },
  dev: {
    appSlug: 'eggysh-dev' as const,
    appId: KNOWN_EGGY_GITHUB_APPS['eggysh-dev'],
    webUrl: 'https://dev.eggy.sh',
    apiUrl: 'https://api-dev.eggy.sh'
  },
  local: {
    appSlug: 'eggysh-local' as const,
    appId: KNOWN_EGGY_GITHUB_APPS['eggysh-local'],
    webUrl: 'http://localhost:3000',
    apiUrl: 'http://localhost:3000'
  }
} as const

export type EggyStageEnvironmentKey = keyof typeof EGGY_STAGE_ENVIRONMENTS

export function resolveEggyAppSlugForUrl(rawUrl?: string | null): KnownEggyGitHubAppSlug {
  const trimmed = String(rawUrl ?? '').trim()
  if (!trimmed) return 'eggysh'
  let hostname: string
  try {
    hostname = new URL(trimmed).hostname.toLowerCase()
  } catch {
    return 'eggysh'
  }
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '::1'
  ) {
    return 'eggysh-local'
  }
  if (hostname === 'dev.eggy.sh' || hostname === 'api-dev.eggy.sh') {
    return 'eggysh-dev'
  }
  if (hostname === 'stg.eggy.sh' || hostname === 'api-stg.eggy.sh') {
    return 'eggysh-stg'
  }
  if (hostname === 'hot.eggy.sh' || hostname === 'api-hot.eggy.sh') {
    return 'eggysh-hot'
  }
  return 'eggysh'
}

export function resolveKnownEggyAppId(slug?: string | null): number | null {
  const normalized = String(slug ?? '').trim().toLowerCase()
  if (!normalized || !Object.hasOwn(KNOWN_EGGY_GITHUB_APPS, normalized)) {
    return null
  }
  return KNOWN_EGGY_GITHUB_APPS[normalized as KnownEggyGitHubAppSlug]
}

function parseStrictPositiveAppId(raw: unknown): number | null {
  const trimmed = String(raw ?? '').trim()
  if (!/^\d+$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null
}

export function resolveEnvironmentEggyAppId(
  envLike: Record<string, string | undefined> | undefined = globalThis.process?.env
): number | null {
  for (const raw of [envLike?.GITHUB_APP_ID, envLike?.EGGY_GITHUB_APP_ID]) {
    const parsed = parseStrictPositiveAppId(raw)
    if (parsed !== null) {
      return parsed
    }
  }
  return resolveKnownEggyAppId(envLike?.GITHUB_APP_SLUG || envLike?.EGGY_GITHUB_APP_SLUG)
}

export function resolveEnvironmentBypassAppIds(
  envLike: Record<string, string | undefined> | undefined = globalThis.process?.env
): number[] {
  const ids: number[] = []
  const seen = new Set<number>()
  const primary = resolveEnvironmentEggyAppId(envLike)
  if (primary !== null) {
    seen.add(primary)
    ids.push(primary)
  }
  for (const csv of [envLike?.EGGY_BYPASS_APP_IDS, envLike?.GITHUB_BYPASS_APP_IDS]) {
    for (const part of String(csv ?? '').split(',')) {
      const parsed = parseStrictPositiveAppId(part)
      if (parsed !== null && !seen.has(parsed)) {
        seen.add(parsed)
        ids.push(parsed)
      }
    }
  }
  return ids
}

export function isGitHubRulesetPlanRestrictionError(status: number, message: unknown): boolean {
  if (status !== 403) return false
  const text = String(message ?? '')
  return /upgrade to github|make this repository public|rulesets?\b.*not (?:available|supported)|not (?:available|supported).*(?:current )?plan|enable this feature/i.test(
    text
  )
}

export function isGitHubDraftPrPlanRestrictionError(status: number, message: unknown): boolean {
  if (status !== 403 && status !== 422 && status !== 200) return false
  const text = String(message ?? '')
  return /draft pull requests?\b.*not (?:supported|available)|not supported.*current plan|upgrade to github|make this repository public/i.test(
    text
  )
}

export function formatUnprotectedRepositoryWarning(params: {
  repository: string
  mode: GovernanceAccountMode
  mainBranch: string
  devBranch: string
  isPrivate?: boolean
  unprotectedBranches?: readonly string[]
  planRestricted?: boolean
}): string {
  const owner = params.repository.split('/')[0] || params.repository
  const branchList = (
    params.unprotectedBranches && params.unprotectedBranches.length > 0
      ? params.unprotectedBranches
      : [params.mainBranch, params.devBranch]
  )
    .map((b) => `'${b}'`)
    .join(', ')

  if (params.isPrivate !== false || params.planRestricted) {
    const upgradeTarget =
      params.mode === 'organization'
        ? `Upgrade organization '${owner}' to GitHub Team/Enterprise`
        : `Upgrade '${owner}' to GitHub Pro`
    return `UNPROTECTED PRIVATE REPOSITORY WARNING: '${params.repository}' is proceeding without GitHub Branch & Tag Rulesets on ${branchList} (GitHub Free blocks Rulesets on private repositories). Eggy software GitFlow guards & local .githooks remain active and auto-delete-branch-on-merge is disabled to protect '${params.devBranch}', but server-side GitHub branch protection is NOT active. ${upgradeTarget} (or make '${params.repository}' public) and run 'eggy init' (or comment '/eggy setup') to lock zero-bypass protection.`
  }

  return `UNPROTECTED REPOSITORY WARNING: '${params.repository}' is proceeding while required branch(es) (${branchList}) are unprotected on GitHub. GitHub Branch & Tag Rulesets are 100% free ($0) on public repositories — run 'eggy init' (or comment '/eggy setup') to lock zero-bypass branch & tag protection.`
}

export function formatUnsupportedPrivateRepoRulesetsMessage(params: {
  repository: string
  mode: GovernanceAccountMode
  mainBranch: string
  devBranch: string
}): string {
  const owner = params.repository.split('/')[0] || params.repository
  if (params.mode === 'organization') {
    return `Repository '${params.repository}' cannot enforce GitHub Branch & Tag Rulesets on '${params.mainBranch}' and '${params.devBranch}' because GitHub Free blocks Rulesets on private organization repositories. Upgrade organization '${owner}' to GitHub Team/Enterprise, or make '${params.repository}' public.`
  }
  return `Repository '${params.repository}' cannot enforce GitHub Branch & Tag Rulesets on '${params.mainBranch}' and '${params.devBranch}' because GitHub Free blocks Rulesets on private personal repositories. Upgrade '${owner}' to GitHub Pro, or make '${params.repository}' public.`
}

export class UnsupportedPrivateRepoRulesetsError extends Error {
  readonly code = 'UNSUPPORTED_PRIVATE_REPO_RULESETS'

  constructor(params: {
    repository: string
    mode: GovernanceAccountMode
    mainBranch: string
    devBranch: string
  }) {
    super(formatUnsupportedPrivateRepoRulesetsMessage(params))
    this.name = 'UnsupportedPrivateRepoRulesetsError'
  }
}

export type { AllowedMergeMethod, GovernanceAccountMode }

export interface BranchRulesetOptions {
  mode: GovernanceAccountMode
  botReviewer?: string
  mainBranch: string
  devBranch: string
  releaseBranch?: string | null
  hotfixBranch?: string | null
  dependabotPoolBranch?: string | null
  requiredStatusChecks?: string[]
  statusCheckIntegrationId?: number | null
  gitopsMode?: 'app' | 'actions'
  /** Optional installed Eggy GitHub App ID granted bypass ONLY on `dev`/`hotfix`/`release`/`chore/dependabot` (`main` & tags remain 0-bypass). */
  eggyAppId?: number | null
  /** Optional additional installed Eggy GitHub App IDs (multi-env installs) granted bypass on `dev`/`hotfix`/`release`/`chore/dependabot`. */
  eggyAppIds?: number[] | null
}

export interface RulesetPayload {
  name: string
  target: 'branch' | 'tag'
  enforcement: 'active'
  bypass_actors: unknown[]
  conditions: {
    ref_name: {
      include: string[]
      exclude: string[]
    }
  }
  rules: Array<Record<string, unknown>>
}

export function buildRulesetPayloads(options: BranchRulesetOptions): RulesetPayload[] {
  const cleanBot = options.botReviewer?.trim().toLowerCase() ?? ''
  const hasBotReviewer = Boolean(cleanBot && cleanBot !== 'none')
  const isOrg = options.mode === 'organization'
  // Solo developers on personal repos keep `required_approving_review_count: 0` (GitHub forbids PR self-approval
  // and bot reviews do not increment GitHub's human approval count) while enforcing `required_review_thread_resolution: true`
  // so CodeRabbit review findings still block merges until resolved.
  const requiredApprovals = isOrg ? 1 : 0

  const sharedPrReviewParams = {
    required_approving_review_count: requiredApprovals,
    dismiss_stale_reviews_on_push: isOrg || hasBotReviewer,
    require_code_owner_review: isOrg,
    require_last_push_approval: isOrg,
    required_review_thread_resolution: isOrg || hasBotReviewer
  }

  const integrationId =
    options.statusCheckIntegrationId === undefined
      ? GITHUB_ACTIONS_INTEGRATION_ID
      : options.statusCheckIntegrationId
  const collectedAppIds: number[] = []
  const seenAppIds = new Set<number>()
  for (const rawId of [options.eggyAppId, ...(options.eggyAppIds ?? [])]) {
    if (typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId >= 1 && !seenAppIds.has(rawId)) {
      seenAppIds.add(rawId)
      collectedAppIds.push(rawId)
    }
  }
  const validEggyAppId = collectedAppIds[0] ?? null

  const statusContexts = [
    ...new Set(
      (options.requiredStatusChecks ?? ['validate'])
        .map((ctx) => ctx.trim())
        .filter(Boolean)
    )
  ]

  const resolveContextIntegrationId = (context: string): number | null => {
    if (context === 'validate' && options.gitopsMode === 'app') {
      return validEggyAppId
    }
    return typeof integrationId === 'number' ? integrationId : null
  }

  const statusChecksRules: Array<Record<string, unknown>> =
    statusContexts.length > 0
      ? [
          {
            type: 'required_status_checks',
            parameters: {
              strict_required_status_checks_policy: true,
              do_not_enforce_on_create: true,
              required_status_checks: statusContexts.map((context) => {
                const resolvedId = resolveContextIntegrationId(context)
                return typeof resolvedId === 'number'
                  ? { context, integration_id: resolvedId }
                  : { context }
              })
            }
          }
        ]
      : []

  const mainRuleset: RulesetPayload = {
    name: `Eggy ${options.mainBranch} Protection`,
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: {
      ref_name: {
        include: [`refs/heads/${options.mainBranch}`],
        exclude: []
      }
    },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      { type: 'required_signatures' },
      {
        type: 'pull_request',
        parameters: {
          ...sharedPrReviewParams,
          allowed_merge_methods: ['merge'] satisfies AllowedMergeMethod[]
        }
      },
      ...statusChecksRules
    ]
  }

  // `dev` stays permanently protected against deletion (`deletion` rule) and requires Squash-only PRs (`allowed_merge_methods: ['squash']`).
  // `hotfix` and `release/*` are ephemeral branches (deleted automatically once merged into `main` via Signed Merge Commit),
  // so they live together in `releaseRuleset` without a `deletion` lock while still enforcing `non_fast_forward`, `required_signatures`, and Squash-only `fix/*` PRs!
  const devIncludeRefs = [`refs/heads/${options.devBranch}`]

  const devBypassActors = collectedAppIds.map((actor_id) => ({
    actor_id,
    actor_type: 'Integration',
    bypass_mode: 'always'
  }))

  const devRuleset: RulesetPayload = {
    name: `Eggy ${options.devBranch} Protection`,
    target: 'branch',
    enforcement: 'active',
    bypass_actors: devBypassActors,
    conditions: {
      ref_name: {
        include: devIncludeRefs,
        exclude: []
      }
    },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      { type: 'required_signatures' },
      {
        type: 'pull_request',
        parameters: {
          ...sharedPrReviewParams,
          allowed_merge_methods: ['squash'] satisfies AllowedMergeMethod[]
        }
      },
      ...statusChecksRules
    ]
  }

  const stripBranchGlob = (val: string): string => {
    let s = val.trim()
    if (s.endsWith('/v*')) s = s.slice(0, -3)
    else if (s.endsWith('/*')) s = s.slice(0, -2)
    let end = s.length
    while (end > 0 && s.charCodeAt(end - 1) === 47) end -= 1
    return s.slice(0, end)
  }
  const resolvedHotfixStem =
    options.hotfixBranch === undefined
      ? 'hotfix'
      : options.hotfixBranch && options.hotfixBranch.trim().toLowerCase() !== 'none'
        ? stripBranchGlob(options.hotfixBranch) || 'hotfix'
        : null
  const resolvedReleaseStem =
    options.releaseBranch && options.releaseBranch.trim()
      ? stripBranchGlob(options.releaseBranch) || 'release'
      : 'release'
  const releaseAndHotfixIncludeRefs = [
    `refs/heads/${resolvedReleaseStem}/v*`,
    `refs/heads/${resolvedReleaseStem}/*`
  ]
  if (
    resolvedHotfixStem &&
    resolvedHotfixStem !== options.mainBranch &&
    resolvedHotfixStem !== options.devBranch
  ) {
    releaseAndHotfixIncludeRefs.push(
      `refs/heads/${resolvedHotfixStem}/v*`,
      `refs/heads/${resolvedHotfixStem}/*`,
      `refs/heads/${resolvedHotfixStem}`
    )
  }

  const releaseRuleset: RulesetPayload = {
    name: 'Eggy release Protection',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: devBypassActors,
    conditions: {
      ref_name: {
        include: releaseAndHotfixIncludeRefs,
        exclude: []
      }
    },
    rules: [
      { type: 'non_fast_forward' },
      { type: 'required_signatures' },
      {
        type: 'pull_request',
        parameters: {
          ...sharedPrReviewParams,
          allowed_merge_methods: ['squash'] satisfies AllowedMergeMethod[]
        }
      },
      ...statusChecksRules
    ]
  }

  const semverTagRuleset: RulesetPayload = {
    name: 'Eggy SemVer Tag Protection',
    target: 'tag',
    enforcement: 'active',
    bypass_actors: [],
    conditions: {
      ref_name: {
        include: ['refs/tags/v*.*.*'],
        exclude: []
      }
    },
    rules: [{ type: 'deletion' }, { type: 'non_fast_forward' }, { type: 'required_signatures' }]
  }

  const floatingTagRuleset: RulesetPayload = {
    name: 'Eggy Floating Tag Protection',
    target: 'tag',
    enforcement: 'active',
    bypass_actors: [],
    conditions: {
      ref_name: {
        include: ['refs/tags/v*'],
        exclude: ['refs/tags/v*.*.*']
      }
    },
    rules: [{ type: 'deletion' }, { type: 'required_signatures' }]
  }

  const baseRulesets = [
    mainRuleset,
    devRuleset,
    releaseRuleset,
    semverTagRuleset,
    floatingTagRuleset
  ]

  const cleanPoolBranch = options.dependabotPoolBranch?.trim()
  if (
    cleanPoolBranch &&
    cleanPoolBranch !== options.mainBranch &&
    cleanPoolBranch !== options.devBranch
  ) {
    const dependabotPoolRuleset: RulesetPayload = {
      name: 'Eggy dependabot Pool Protection',
      target: 'branch',
      enforcement: 'active',
      bypass_actors: devBypassActors,
      conditions: {
        ref_name: {
          include: [`refs/heads/${cleanPoolBranch}`],
          exclude: []
        }
      },
      rules: [
        { type: 'deletion' },
        { type: 'non_fast_forward' },
        ...(devBypassActors.length > 0
          ? [{ type: 'update', parameters: { update_allows_fetch_and_merge: false } }]
          : []),
        { type: 'required_signatures' },
        {
          type: 'pull_request',
          parameters: {
            ...sharedPrReviewParams,
            required_approving_review_count: 0,
            allowed_merge_methods: ['squash'] satisfies AllowedMergeMethod[]
          }
        },
        ...statusChecksRules
      ]
    }
    return [...baseRulesets, dependabotPoolRuleset]
  }

  return baseRulesets
}

export function buildRepositorySecuritySettings(options: { isPublic: boolean }) {
  const repoPatch: Record<string, unknown> = {
    allow_squash_merge: true,
    squash_merge_commit_title: 'PR_TITLE',
    squash_merge_commit_message: 'PR_BODY',
    allow_merge_commit: true,
    merge_commit_title: 'PR_TITLE',
    merge_commit_message: 'PR_BODY',
    allow_rebase_merge: false,
    delete_branch_on_merge: true,
    ...(options.isPublic
      ? {
          security_and_analysis: {
            secret_scanning: { status: 'enabled' },
            secret_scanning_push_protection: { status: 'enabled' }
          }
        }
      : {})
  }

  const actionsPermissions = {
    enabled: true,
    allowed_actions: 'all',
    sha_pinning_required: true
  }

  const workflowPermissions = {
    default_workflow_permissions: 'read',
    can_approve_pull_request_reviews: false
  }

  return { repoPatch, actionsPermissions, workflowPermissions }
}

export interface GovernanceRestLike {
  repository: string
  rest: <T = unknown>(
    path: string,
    init?: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown }
  ) => Promise<{ status: number; ok: boolean; data: T | null }>
}

export interface GovernanceProvisionResult {
  devBranchReady: boolean
  settingsHardened: boolean
  rulesetsApplied: boolean
  rulesetsSkippedDueToPlan?: boolean
  protectionWarning?: string | null
  createdRulesets: string[]
  skippedExistingRulesets: string[]
  warnings: string[]
}

const encodeRef = (ref: string): string => ref.split('/').map(encodeURIComponent).join('/')

/**
 * Provision repository governance directly from Eggy App (`/eggy setup` or
 * `installation` / `installation_repositories` onboarding when granted `administration: write`):
 * 1. Ensures `<devBranch>` exists (branching from `<mainBranch>` if missing).
 * 2. Applies repository merge & Actions SHA-pinning / read-only `GITHUB_TOKEN` settings.
 * 3. Idempotently applies the 4 Branch & Tag Rulesets (skipping already-existing rulesets by name,
 *    with Free-plan private repo `delete_branch_on_merge: false` safety rollback on HTTP 403).
 */
export async function applyRepositoryGovernance(
  gh: GovernanceRestLike,
  options: BranchRulesetOptions & { isPublic?: boolean }
): Promise<GovernanceProvisionResult> {
  const warnings: string[] = []
  let devBranchReady = false
  let settingsHardened = false
  const createdRulesets: string[] = []
  const skippedExistingRulesets: string[] = []

  const repoMeta = await gh.rest<{ private?: unknown; default_branch?: unknown }>(
    `/repos/${gh.repository}`
  )
  const isPublic = options.isPublic ?? (repoMeta.ok ? repoMeta.data?.private === false : true)

  // 1. Ensure `<devBranch>` exists on the repository
  const devRefRes = await gh.rest<{ object?: { sha?: unknown } }>(
    `/repos/${gh.repository}/git/ref/heads/${encodeRef(options.devBranch)}`
  )
  if (devRefRes.ok && typeof devRefRes.data?.object?.sha === 'string') {
    devBranchReady = true
  } else {
    const mainRefRes = await gh.rest<{ object?: { sha?: unknown } }>(
      `/repos/${gh.repository}/git/ref/heads/${encodeRef(options.mainBranch)}`
    )
    if (mainRefRes.ok && typeof mainRefRes.data?.object?.sha === 'string') {
      const createDev = await gh.rest(`/repos/${gh.repository}/git/refs`, {
        method: 'POST',
        body: {
          ref: `refs/heads/${options.devBranch}`,
          sha: mainRefRes.data.object.sha
        }
      })
      if (createDev.status === 201 || createDev.status === 422) {
        devBranchReady = true
      } else {
        warnings.push(`Could not create '${options.devBranch}' branch (HTTP ${createDev.status}).`)
      }
    } else {
      warnings.push(
        `Main branch '${options.mainBranch}' has no initial commit yet; create README.md before provisioning '${options.devBranch}'.`
      )
    }
  }

  // 2. Harden repository settings (requires `administration: write` on the GitHub App installation)
  const { repoPatch, actionsPermissions, workflowPermissions } = buildRepositorySecuritySettings({
    isPublic
  })
  const patchRes = await gh.rest(`/repos/${gh.repository}`, {
    method: 'PATCH',
    body: repoPatch
  })
  if (patchRes.ok) {
    settingsHardened = true
  } else if (patchRes.status === 403 || patchRes.status === 404) {
    warnings.push(
      "Repository settings hardening requires 'Administration: Read and write' permission on the Eggy GitHub App installation."
    )
    return {
      devBranchReady,
      settingsHardened: false,
      rulesetsApplied: false,
      createdRulesets,
      skippedExistingRulesets,
      warnings
    }
  } else if (isPublic) {
    const fallbackPatch = { ...repoPatch }
    delete fallbackPatch.security_and_analysis
    const retry = await gh.rest(`/repos/${gh.repository}`, {
      method: 'PATCH',
      body: fallbackPatch
    })
    settingsHardened = retry.ok
  }

  await gh.rest(`/repos/${gh.repository}/actions/permissions`, {
    method: 'PUT',
    body: actionsPermissions
  })
  await gh.rest(`/repos/${gh.repository}/actions/permissions/workflow`, {
    method: 'PUT',
    body: workflowPermissions
  })
  if (isPublic) {
    await gh.rest(`/repos/${gh.repository}/private-vulnerability-reporting`, { method: 'PUT' })
  }
  await gh.rest(`/repos/${gh.repository}/vulnerability-alerts`, { method: 'PUT' })
  await gh.rest(`/repos/${gh.repository}/automated-security-fixes`, { method: 'PUT' })

  const handleRulesetPlanRestriction = async (): Promise<GovernanceProvisionResult> => {
    const rbRes = await gh.rest(`/repos/${gh.repository}`, {
      method: 'PATCH',
      body: { delete_branch_on_merge: false }
    })
    const rollbackFailedMsg = !rbRes.ok
      ? `Failed to roll back 'delete_branch_on_merge: false' on '${gh.repository}' (HTTP ${rbRes.status}). Automatic head-branch deletion may still be enabled — disable it in GitHub Settings before merging into '${options.devBranch}'.`
      : null
    if (rollbackFailedMsg) {
      warnings.push(rollbackFailedMsg)
    }
    const baseProtectionWarning = formatUnprotectedRepositoryWarning({
      repository: gh.repository,
      mode: options.mode,
      mainBranch: options.mainBranch,
      devBranch: options.devBranch,
      isPrivate: !isPublic,
      planRestricted: true
    })
    const protectionWarning = rollbackFailedMsg
      ? `${baseProtectionWarning} ${rollbackFailedMsg}`
      : baseProtectionWarning
    warnings.push(protectionWarning)
    return {
      devBranchReady,
      settingsHardened: rollbackFailedMsg ? false : settingsHardened,
      rulesetsApplied: false,
      rulesetsSkippedDueToPlan: true,
      protectionWarning,
      createdRulesets,
      skippedExistingRulesets,
      warnings
    }
  }

  // 3. Idempotently apply Rulesets (and upgrade existing `Eggy <dev> Protection` when `eggyAppId` is provided)
  const existingRes = await gh.rest<Array<{ id?: unknown; name?: unknown }> | { message?: unknown }>(
    `/repos/${gh.repository}/rulesets?per_page=100`
  )
  const existingErrMsg =
    existingRes.data && !Array.isArray(existingRes.data) && typeof existingRes.data.message === 'string'
      ? existingRes.data.message
      : ''
  if (isGitHubRulesetPlanRestrictionError(existingRes.status, existingErrMsg)) {
    return handleRulesetPlanRestriction()
  }
  const existingByName = new Map<string, number | null>()
  if (Array.isArray(existingRes.data)) {
    for (const r of existingRes.data) {
      const name = typeof r?.name === 'string' ? r.name.trim() : ''
      if (!name) continue
      const id =
        typeof r?.id === 'number' && Number.isSafeInteger(r.id) && r.id >= 1 ? r.id : null
      existingByName.set(name, id)
    }
  }

  const upgradableBypassRulesetNames = new Set([
    `Eggy ${options.devBranch} Protection`,
    'Eggy release Protection',
    'Eggy dependabot Pool Protection'
  ])
  const rejectedBypassActorIds = new Set<number>()
  let acceptedBypassActorIds: number[] | null = null
  const getBypassActorId = (actor: unknown): number | null => {
    if (!actor || typeof actor !== 'object') return null
    const id = (actor as { actor_id?: unknown }).actor_id
    return typeof id === 'number' && Number.isSafeInteger(id) && id >= 1 ? id : null
  }
  const stripPoolUpdateRuleIfEmptyBypass = (
    ruleset: RulesetPayload,
    actors: unknown[]
  ): RulesetPayload => {
    if (ruleset.name !== 'Eggy dependabot Pool Protection' || actors.length > 0) {
      return { ...ruleset, bypass_actors: actors }
    }
    return {
      ...ruleset,
      bypass_actors: [],
      rules: ruleset.rules.filter((r) => r.type !== 'update')
    }
  }
  const sendRulesetWithBypassFallback = async (
    path: string,
    method: 'POST' | 'PUT',
    ruleset: RulesetPayload
  ) => {
    const initialActors = Array.isArray(ruleset.bypass_actors)
      ? ruleset.bypass_actors.filter((a) => {
          const actorId = getBypassActorId(a)
          if (actorId === null) return true
          if (acceptedBypassActorIds !== null) {
            return acceptedBypassActorIds.includes(actorId)
          }
          return !rejectedBypassActorIds.has(actorId)
        })
      : []
    const targetPayload = stripPoolUpdateRuleIfEmptyBypass(ruleset, initialActors)
    let res = await gh.rest<{ id?: unknown; message?: unknown }>(path, {
      method,
      body: targetPayload
    })
    if (res.status === 422 && initialActors.length > 1) {
      let currentPath = path
      let currentMethod = method
      const accepted: unknown[] = []
      for (const actor of initialActors) {
        const probeRes = await gh.rest<{ id?: unknown; message?: unknown }>(currentPath, {
          method: currentMethod,
          body: stripPoolUpdateRuleIfEmptyBypass(ruleset, [actor])
        })
        if (probeRes.ok) {
          accepted.push(actor)
          if (
            currentMethod === 'POST' &&
            typeof probeRes.data?.id === 'number' &&
            Number.isSafeInteger(probeRes.data.id) &&
            probeRes.data.id >= 1
          ) {
            currentMethod = 'PUT'
            currentPath = `/repos/${gh.repository}/rulesets/${probeRes.data.id}`
          }
        } else if (probeRes.status === 422) {
          const actorId = getBypassActorId(actor)
          if (actorId !== null) rejectedBypassActorIds.add(actorId)
        } else {
          // Reconcile the live ruleset with already-accepted actors before returning a non-422 failure
          // (e.g. 503/403), without caching the incomplete actor set.
          if (accepted.length > 1) {
            await gh
              .rest<{ id?: unknown; message?: unknown }>(currentPath, {
                method: currentMethod,
                body: stripPoolUpdateRuleIfEmptyBypass(ruleset, accepted)
              })
              .catch(() => null)
          }
          return probeRes
        }
      }
      acceptedBypassActorIds = accepted
        .map(getBypassActorId)
        .filter((id): id is number => id !== null)
      res = await gh.rest<{ id?: unknown; message?: unknown }>(currentPath, {
        method: currentMethod,
        body: stripPoolUpdateRuleIfEmptyBypass(ruleset, accepted)
      })
      if (res.status === 422 && accepted.length > 1) {
        const firstId = getBypassActorId(accepted[0])
        acceptedBypassActorIds = firstId !== null ? [firstId] : []
        res = await gh.rest<{ id?: unknown; message?: unknown }>(currentPath, {
          method: currentMethod,
          body: stripPoolUpdateRuleIfEmptyBypass(ruleset, [accepted[0]])
        })
      }
    } else if (res.status === 422 && initialActors.length === 1) {
      const onlyId = getBypassActorId(initialActors[0])
      if (onlyId !== null) rejectedBypassActorIds.add(onlyId)
      acceptedBypassActorIds = []
      res = await gh.rest<{ id?: unknown; message?: unknown }>(path, {
        method,
        body: stripPoolUpdateRuleIfEmptyBypass(ruleset, [])
      })
    } else if (res.ok && initialActors.length > 0 && acceptedBypassActorIds === null) {
      acceptedBypassActorIds = initialActors
        .map(getBypassActorId)
        .filter((id): id is number => id !== null)
    }
    return res
  }
  const payloads = buildRulesetPayloads(options)
  for (const ruleset of payloads) {
    if (existingByName.has(ruleset.name)) {
      const existingId = existingByName.get(ruleset.name) ?? null
      const shouldUpdateRuleset =
        upgradableBypassRulesetNames.has(ruleset.name) ||
        ruleset.name === 'Eggy hotfix Protection' ||
        ruleset.name === 'Eggy dependabot Pool Protection'
      if (existingId !== null && shouldUpdateRuleset) {
        const updateRes = await sendRulesetWithBypassFallback(
          `/repos/${gh.repository}/rulesets/${existingId}`,
          'PUT',
          ruleset
        )
        const updateErrMsg = typeof updateRes.data?.message === 'string' ? updateRes.data.message : ''
        if (isGitHubRulesetPlanRestrictionError(updateRes.status, updateErrMsg)) {
          return handleRulesetPlanRestriction()
        }
        if (!updateRes.ok) {
          warnings.push(
            `Failed to update ruleset '${ruleset.name}' with Eggy App bypass (HTTP ${updateRes.status}).`
          )
          continue
        }
      }
      skippedExistingRulesets.push(ruleset.name)
      continue
    }

    const createRes = await sendRulesetWithBypassFallback(`/repos/${gh.repository}/rulesets`, 'POST', ruleset)

    const errMsg = typeof createRes.data?.message === 'string' ? createRes.data.message : ''
    if (isGitHubRulesetPlanRestrictionError(createRes.status, errMsg)) {
      return handleRulesetPlanRestriction()
    }

    if (createRes.ok) {
      createdRulesets.push(ruleset.name)
    } else {
      warnings.push(`Failed to create ruleset '${ruleset.name}' (HTTP ${createRes.status}).`)
    }
  }

  const devRulesetName = `Eggy ${options.devBranch} Protection`
  const devRulesetProtected =
    createdRulesets.includes(devRulesetName) || skippedExistingRulesets.includes(devRulesetName)
  let rollbackFailedNotice: string | null = null
  if (!devRulesetProtected) {
    const rbRes = await gh.rest(`/repos/${gh.repository}`, {
      method: 'PATCH',
      body: { delete_branch_on_merge: false }
    })
    if (!rbRes.ok) {
      rollbackFailedNotice = `Failed to roll back 'delete_branch_on_merge: false' on '${gh.repository}' (HTTP ${rbRes.status}). Automatic head-branch deletion may still be enabled — disable it in GitHub Settings before merging into '${options.devBranch}'.`
      warnings.push(rollbackFailedNotice)
    }
  }

  const rulesetsApplied = createdRulesets.length + skippedExistingRulesets.length === payloads.length
  const baseWarning = rulesetsApplied
    ? null
    : formatUnprotectedRepositoryWarning({
        repository: gh.repository,
        mode: options.mode,
        mainBranch: options.mainBranch,
        devBranch: options.devBranch,
        isPrivate: !isPublic
      })
  const protectionWarning =
    baseWarning && rollbackFailedNotice
      ? `${baseWarning} ${rollbackFailedNotice}`
      : (baseWarning ?? rollbackFailedNotice)
  if (protectionWarning && !warnings.includes(protectionWarning)) {
    warnings.push(protectionWarning)
  }

  return {
    devBranchReady,
    settingsHardened: rollbackFailedNotice ? false : settingsHardened,
    rulesetsApplied,
    rulesetsSkippedDueToPlan: false,
    protectionWarning,
    createdRulesets,
    skippedExistingRulesets,
    warnings
  }
}
