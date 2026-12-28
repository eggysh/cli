/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { AppHttpError, type VerifiedOidcClaims } from './errors.js'

export const POLICY_FILE_PATH = '.github/eggy-token-policy.json'
export const EGGY_CONFIG_FILE_PATH = '.github/eggy.json'

const MAX_POLICY_BYTES = 16_384
const MAX_RULES = 20
const MAX_EVENTS_PER_RULE = 20

export const BROKER_ALLOWED_PERMISSIONS = [
  'contents',
  'pull_requests',
  'issues',
  'checks',
  'statuses',
  'actions',
  'metadata'
] as const

export type BrokerPermissionName = (typeof BROKER_ALLOWED_PERMISSIONS)[number]

const ALLOWED_PERMISSIONS = new Set<string>(BROKER_ALLOWED_PERMISSIONS)
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const WORKFLOW_REGEX = /^[A-Za-z0-9_.-]{1,100}\.(ya?ml)$/
const BRANCH_REGEX = /^[A-Za-z0-9_./-]{1,255}$/
const EVENT_REGEX = /^[a-z_]{1,64}$/

const UTF8_ENCODER = new TextEncoder()

export function isValidPolicyBranch(branch: string): boolean {
  const segments = branch.split('/')
  const hasInvalidSegment = segments.some(
    (seg) =>
      !seg ||
      seg.startsWith('.') ||
      seg.startsWith('-') ||
      seg.endsWith('.') ||
      seg.endsWith('.lock')
  )
  return (
    BRANCH_REGEX.test(branch) &&
    branch !== '@' &&
    !branch.includes('..') &&
    !branch.includes('//') &&
    !branch.includes('@{') &&
    !branch.startsWith('/') &&
    !branch.endsWith('/') &&
    !branch.startsWith('-') &&
    !hasInvalidSegment
  )
}

function parseInRepoHeadsWorkflowRef(
  repository: string,
  rawRef: string
): { workflow: string; branch: string } | null {
  const prefix = `${repository}/.github/workflows/`
  if (!rawRef.startsWith(prefix)) return null

  const remainder = rawRef.slice(prefix.length)
  const atHeadsIdx = remainder.indexOf('@refs/heads/')
  if (atHeadsIdx <= 0) return null

  const workflow = remainder.slice(0, atHeadsIdx)
  const branch = remainder.slice(atHeadsIdx + '@refs/heads/'.length)
  if (!WORKFLOW_REGEX.test(workflow) || !isValidPolicyBranch(branch)) {
    return null
  }

  return { workflow, branch }
}

export interface DynamicPolicyRule {
  workflow: string
  branch: string
  events: string[]
  permissions: Record<string, 'read' | 'write'>
}

export interface RepoPolicyConfig {
  policies: DynamicPolicyRule[]
}

export function parseAndValidatePolicy(rawJson: string): RepoPolicyConfig {
  if (UTF8_ENCODER.encode(rawJson).byteLength > MAX_POLICY_BYTES) {
    throw new AppHttpError(403, `Policy file exceeds ${MAX_POLICY_BYTES} bytes limit.`)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    throw new AppHttpError(403, 'Invalid JSON in repository policy file.')
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppHttpError(403, "Policy file must contain a 'policies' or 'tokenPolicies' array.")
  }

  const obj = parsed as { policies?: unknown; tokenPolicies?: unknown }
  const candidateRules = Array.isArray(obj.policies)
    ? obj.policies
    : Array.isArray(obj.tokenPolicies)
      ? obj.tokenPolicies
      : null

  if (!candidateRules) {
    throw new AppHttpError(
      403,
      "Policy file must contain a 'policies' array (or 'tokenPolicies' in .github/eggy.json)."
    )
  }

  if (candidateRules.length === 0 || candidateRules.length > MAX_RULES) {
    throw new AppHttpError(403, `Policy must define between 1 and ${MAX_RULES} rules.`)
  }

  const policies: DynamicPolicyRule[] = candidateRules.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new AppHttpError(403, `Policy rule #${idx + 1} is invalid.`)
    }

    const { workflow, branch, events, permissions } = item as Record<string, unknown>

    if (typeof workflow !== 'string' || !WORKFLOW_REGEX.test(workflow)) {
      throw new AppHttpError(403, `Invalid workflow filename in policy rule #${idx + 1}.`)
    }

    if (typeof branch !== 'string' || !isValidPolicyBranch(branch)) {
      throw new AppHttpError(403, `Invalid branch name in policy rule #${idx + 1}.`)
    }

    if (
      !Array.isArray(events) ||
      events.length === 0 ||
      events.length > MAX_EVENTS_PER_RULE ||
      !events.every((e) => typeof e === 'string' && EVENT_REGEX.test(e))
    ) {
      throw new AppHttpError(403, `Invalid events array in policy rule #${idx + 1}.`)
    }

    if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) {
      throw new AppHttpError(403, `Invalid permissions object in policy rule #${idx + 1}.`)
    }

    const validatedPerms: Record<string, 'read' | 'write'> = {}

    for (const [key, level] of Object.entries(permissions as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(key) || !ALLOWED_PERMISSIONS.has(key)) {
        throw new AppHttpError(403, `Permission '${key}' is not allowed by broker policy.`)
      }

      if (level !== 'read' && level !== 'write') {
        throw new AppHttpError(403, `Permission '${key}' must be 'read' or 'write'.`)
      }

      if (key === 'metadata' && level !== 'read') {
        throw new AppHttpError(403, "Permission 'metadata' only supports 'read'.")
      }

      validatedPerms[key] = level
    }

    if (Object.keys(validatedPerms).length === 0) {
      throw new AppHttpError(403, `Policy rule #${idx + 1} must request at least one permission.`)
    }

    return {
      workflow,
      branch,
      events: [...new Set(events as string[])],
      permissions: validatedPerms
    }
  })

  return { policies }
}

export function assertCandidateWorkflowRef(claims: VerifiedOidcClaims): void {
  const job = parseInRepoHeadsWorkflowRef(claims.repository, claims.jobWorkflowRef)
  if (!job) {
    throw new AppHttpError(
      403,
      `Workflow ref '${claims.jobWorkflowRef}' is not authorized by the repository policy.`
    )
  }

  const caller = parseInRepoHeadsWorkflowRef(claims.repository, claims.workflowRef)
  if (!caller || caller.branch !== job.branch) {
    throw new AppHttpError(
      403,
      `Caller workflow ref '${claims.workflowRef}' is not authorized for branch '${job.branch}'.`
    )
  }

  if (claims.ref !== `refs/heads/${job.branch}`) {
    throw new AppHttpError(
      403,
      `Git ref '${claims.ref}' is not authorized for branch '${job.branch}'.`
    )
  }
}

export function matchPolicy(claims: VerifiedOidcClaims, config: RepoPolicyConfig): DynamicPolicyRule {
  assertCandidateWorkflowRef(claims)

  let workflowMatched = false

  for (const rule of config.policies) {
    const expectedRef = `${claims.repository}/.github/workflows/${rule.workflow}@refs/heads/${rule.branch}`
    const expectedGitRef = `refs/heads/${rule.branch}`

    if (claims.jobWorkflowRef !== expectedRef || claims.ref !== expectedGitRef) continue

    workflowMatched = true

    if (rule.events.includes(claims.eventName)) {
      return rule
    }
  }

  if (workflowMatched) {
    throw new AppHttpError(
      403,
      `Event '${claims.eventName}' is not permitted for this workflow by the repository policy.`
    )
  }

  throw new AppHttpError(
    403,
    `Workflow ref '${claims.jobWorkflowRef}' is not authorized by the repository policy.`
  )
}
