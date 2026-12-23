/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Canonical Public GitFlow, SemVer 2.0, Branch Governance, & Release Lifecycle Enums.
 *
 * Single Source of Truth (`@eggysh/core/enums`) — Rule A (`as const` Readonly Tuple +
 * Derived Union Type, Node 24 `erasableSyntaxOnly` compatible) & Rule B (Public Ecosystem Scope).
 */

export const DEFAULT_COMMIT_TYPES = [
  'feat',
  'fix',
  'security',
  'perf',
  'refactor',
  'docs',
  'build',
  'ci',
  'chore',
  'test',
  'style',
  'revert',
] as const
export type CommitType = (typeof DEFAULT_COMMIT_TYPES)[number]

export const DEFAULT_BRANCH_AUTHOR_ASSOCIATIONS = [
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
] as const
export type BranchAuthorAssociation =
  (typeof DEFAULT_BRANCH_AUTHOR_ASSOCIATIONS)[number]

export const DEFAULT_DEV_ALIASES = ['dev', 'development'] as const
export type DevBranchAlias = (typeof DEFAULT_DEV_ALIASES)[number]

export const DEFAULT_MAIN_ALLOWED_SOURCES = ['hotfix'] as const
export const DEFAULT_MAIN_ALLOWED_PREFIXES = ['release/', 'hotfix/'] as const
export const DEFAULT_DEV_ALLOWED_SOURCES = ['main'] as const

export const TARGET_BRANCH_KINDS = [
  'release',
  'hotfix',
  'integration',
] as const
export type TargetBranchKind = (typeof TARGET_BRANCH_KINDS)[number]

export const GITOPS_ENGINE_MODES = [
  'app',
  'actions',
  'unified-action',
] as const
export type GitopsEngineMode = (typeof GITOPS_ENGINE_MODES)[number]

export const EGGY_WORKFLOW_MODES = [
  'app',
  'unified-action',
  'split-actions',
] as const
export type EggyWorkflowMode = (typeof EGGY_WORKFLOW_MODES)[number]

export const CLI_GITOPS_MODES = ['app', 'actions'] as const
export type CliGitopsMode = (typeof CLI_GITOPS_MODES)[number]

export const DEV_QUEUE_LOCK_MODES = ['all', 'ready-only', 'off'] as const
export type DevQueueLockMode = (typeof DEV_QUEUE_LOCK_MODES)[number]

export const DEPENDABOT_POOL_MODES = ['draft-pool', 'branch-pool', 'auto-merge'] as const
export type DependabotPoolMode = (typeof DEPENDABOT_POOL_MODES)[number]

export const DEPENDABOT_PROMOTE_MODES = ['rolling-pr', 'manual', 'auto-merge'] as const
export type DependabotPromoteMode = (typeof DEPENDABOT_PROMOTE_MODES)[number]

export const DEPENDABOT_PROMOTE_SCHEDULES = ['weekly', 'biweekly', 'monthly'] as const
export type DependabotPromoteSchedule = (typeof DEPENDABOT_PROMOTE_SCHEDULES)[number]

export const DEPENDABOT_PROMOTE_DAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
] as const
export type DependabotPromoteDay = (typeof DEPENDABOT_PROMOTE_DAYS)[number]

export const DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS = [
  'dependencies',
  'do-not-close',
] as const
export type DependabotPoolIssueLabel =
  (typeof DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS)[number]

export const GOVERNANCE_ACCOUNT_MODES = ['personal', 'organization'] as const
export type GovernanceAccountMode = (typeof GOVERNANCE_ACCOUNT_MODES)[number]

export const ALLOWED_MERGE_METHODS = ['merge', 'squash', 'rebase'] as const
export type AllowedMergeMethod = (typeof ALLOWED_MERGE_METHODS)[number]

export const GIT_HASH_ALGORITHMS = ['sha-1', 'sha-256'] as const
export type GitHashAlgorithm = (typeof GIT_HASH_ALGORITHMS)[number]

export const SEMVER_PRERELEASE_CHANNELS = ['alpha', 'beta', 'rc'] as const
export type SemverPrereleaseChannel =
  (typeof SEMVER_PRERELEASE_CHANNELS)[number]

export const SEMVER_BUMP_LEVELS = ['patch', 'minor', 'major'] as const
export type SemverBumpLevel = (typeof SEMVER_BUMP_LEVELS)[number]

export const EGGY_LICENSE_IDS = [
  'MIT',
  'Apache-2.0',
  'ISC',
  'BSD-3-Clause',
  'MPL-2.0',
  'GPL-3.0',
  'Unlicense',
  'none',
] as const
export type EggyLicenseId = (typeof EGGY_LICENSE_IDS)[number]

export const GIT_GRAPH_LANE_IDS = [
  'main',
  'hotfix',
  'release',
  'dev',
  'work',
] as const
export type GitGraphLaneId = (typeof GIT_GRAPH_LANE_IDS)[number]

export const RELEASE_LIFECYCLE_ACTIONS = [
  'stage-release',
  'publish-production',
  'start-hotfix',
  'prepare-rollback',
] as const
export type ReleaseLifecycleAction =
  (typeof RELEASE_LIFECYCLE_ACTIONS)[number]
