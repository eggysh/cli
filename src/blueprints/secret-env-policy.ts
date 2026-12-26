/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Universal Always-Private Secret & Sensitive Environment Policy across all
 * 3rd-party providers (Vercel, GitHub Actions, Coolify v4, Cloudflare Workers/Pages,
 * Supabase, Expo EAS, Netlify, Docker/OCI, and SaaS API webhooks).
 *
 * Fail-closed rule: any env var not explicitly verified safe/public in
 * `PUBLIC_PLAIN_ENV_KEYS` or `isPublicClientEnvKey` defaults to private/secret.
 */

export type VercelEnvVarType = 'sensitive' | 'plain'

export type GitHubActionsEnvStorage = 'secret' | 'variable'

export type CloudflareEnvBindingType = 'secret_text' | 'plain_text'

export type ExpoEasEnvVisibility = 'secret' | 'plaintext'

export type NetlifyEnvScope = 'builds' | 'functions' | 'runtime' | 'post-processing'

export interface EnvClassification {
  readonly key: string
  readonly isSecret: boolean
  readonly vercelType: VercelEnvVarType
  readonly githubStorage: GitHubActionsEnvStorage
  readonly coolify: {
    readonly is_preview: boolean
    readonly is_build_time: boolean
    readonly is_literal: boolean
    readonly is_shown_once: boolean
  }
  readonly cloudflareType: CloudflareEnvBindingType
  readonly easVisibility: ExpoEasEnvVisibility
  readonly netlify: {
    readonly is_secret: boolean
    readonly scopes: readonly NetlifyEnvScope[]
  }
}

export interface EnvClassifyOptions {
  readonly value?: string
  readonly explicitPlainKeys?: ReadonlySet<string>
  readonly forcePlain?: boolean
}

export interface VercelEnvPayload {
  readonly key: string
  readonly value: string
  readonly type: VercelEnvVarType
  readonly target: string[]
  readonly gitBranch?: string
}

export interface UpsertVercelEnvPrivateParams {
  readonly fetchFn?: typeof fetch
  readonly apiBase?: string
  readonly token: string
  readonly projectRef: string
  readonly teamId?: string | null
  readonly teamSlug?: string | null
  readonly key: string
  readonly value: string
  readonly targets?: readonly string[]
  readonly gitBranch?: string
  readonly explicitPlainKeys?: ReadonlySet<string>
  readonly forcePlain?: boolean
  readonly timeoutMs?: number
  readonly reconcileExisting?: boolean
  readonly allowWriteOnlyTypeReplacement?: boolean
  readonly allowWriteOnlyTargetNarrowing?: boolean
}

export interface UpsertVercelEnvPrivateResult {
  readonly ok: boolean
  readonly status: number
  readonly envType: VercelEnvVarType
  readonly targetGroups: string[][]
  readonly reconciledDeletedIds: string[]
  readonly unrecoverableReplacedIds?: string[]
  readonly rollbackFailedIds?: string[]
}

/**
 * Explicit allowlist of non-secret configuration keys safe to store as plain env vars.
 * Server-side API keys (including `POSTHOG_PROJECT_API_KEY`), tokens, webhooks,
 * private keys, passwords, and database connection URLs are intentionally excluded.
 */
export const PUBLIC_PLAIN_ENV_KEYS: ReadonlySet<string> = new Set([
  'NODE_ENV',
  'APP_ENV',
  'APP_VERSION',
  'SEO_ALLOW_INDEXING',
  'APP_URL',
  'AUTH_BASE_URL',
  'RESEND_FROM_EMAIL',
  'RESEND_REPLY_TO_EMAIL',
  'SENTRY_ENVIRONMENT',
  'SENTRY_DSN',
  'OTEL_SERVICE_NAME',
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'BETTERSTACK_STATUS_PAGE_URL',
  'POSTHOG_HOST',
  'UPSTASH_REDIS_REST_URL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_OAUTH_REDIRECT_URI',
  'R2_ACCOUNT_ID',
  'R2_BUCKET_NAME',
  'SUPABASE_PROJECT_REF',
  'NEON_PROJECT_ID',
  'NEON_BRANCH_ID',
  'MONGODB_ATLAS_PROJECT_ID',
  'NESTJS_DEVTOOLS_ENABLED',
  'NESTJS_DEVTOOLS_PORT',
  'NESTJS_OBSERVE_ENABLED',
  'NESTJS_OBSERVE_SLOW_THRESHOLD_MS',
  'MAU_PROJECT_ENV',
  'GEMINI_MODEL',
  'ANTHROPIC_MODEL',
  'OPENAI_MODEL',
  'OPENAI_ORG_ID',
  'SLACK_DEFAULT_CHANNEL',
  'SLACK_DEFAULT_CHANNEL_ID',
  'SLACK_OWNER_USER_ID',
  'SLACK_CHANNEL_MAP_JSON',
  'DISCORD_PUBLIC_KEY',
  'DISCORD_APPLICATION_ID',
  'LINEAR_TEAM_KEY',
  'NOTION_DATABASE_ID',
  'CLICKUP_LIST_ID',
  'JIRA_SITE_URL',
  'JIRA_USER_EMAIL',
  'JIRA_PROJECT_KEY',
  'DOCKER_REGISTRY',
  'DOCKER_IMAGE_NAME',
  'PLAYWRIGHT_BASE_URL',
  'VERCEL_ENV',
  'EGGY_BACKOFFICE_VPN_MODE',
  'EGGY_BACKOFFICE_ALLOWED_CIDRS',
  'EGGY_BACKOFFICE_VPN_HEADER_NAME',
  'EGGY_BACKOFFICE_TAILSCALE_TAILNET',
  'EGGY_BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
  'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
  'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
  'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
  'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
])

const PUBLIC_CLIENT_PREFIX_RE = /^(?:NEXT_PUBLIC|VITE|EXPO_PUBLIC|NUXT_PUBLIC|PUBLIC)_/
const FORBIDDEN_CLIENT_SECRET_SUFFIX_RE =
  /(?:_SECRET|_SECRETS|_PRIVATE_KEY|_PASSWORD|_PASSWD|_PASSPHRASE|_TOKEN|_TOKENS|_API_KEY|_SERVICE_ROLE|_CREDENTIAL|_CREDENTIALS)$|(?:^|_)(?:SERVICE_ROLE|SECRET_KEY|PRIVATE_KEY|CLIENT_SECRET|SIGNING_KEY|MASTER_KEY|ENCRYPTION_KEY|WEBHOOK_SECRET|BOT_TOKEN|ACCESS_TOKEN|REFRESH_TOKEN|AUTH_TOKEN|API_SECRET)(?:_|$)/i

const SECRET_KEY_NAME_RE =
  /(?:SECRET|SECRETS|TOKEN|TOKENS|API_KEY|PRIVATE_KEY|ACCESS_KEY|CLIENT_SECRET|SIGNING_KEY|MASTER_KEY|ENCRYPTION_KEY|AUTH_KEY|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|CREDENTIALS|SERVICE_ROLE|DATABASE_URL|DIRECT_URL|POSTGRES_URL|POSTGRES_PRISMA_URL|REDIS_URL|MONGO_URI|MONGODB_URI|CONNECTION_STRING|P8_BASE64|KEY_BASE64|VAPID_PRIVATE_KEY|POSTHOG_PROJECT_API_KEY|TURNSTILE_SECRET_KEY)/i

// Value pattern matcher built without literal token prefixes that could trip static scanners.
const SECRET_VALUE_SHAPE_RE = new RegExp(
  [
    '-----BEGIN\\s+[A-Z0-9 ]*PRIVATE\\s+KEY-----',
    '\\bxox[baprs]-[A-Za-z0-9-]{8,}',
    '\\bgh[pousr]_[A-Za-z0-9]{20,}',
    '\\bgithub_pat_[A-Za-z0-9_]{20,}',
    '\\beggy_cli_[A-Za-z0-9_-]{16,}',
    '\\btskey-(?:auth|client)-[A-Za-z0-9_-]{8,}',
    '\\b(?:sk|rk)_live_[A-Za-z0-9]{16,}',
    '\\bwhsec_[A-Za-z0-9]{16,}',
    '\\bre_[A-Za-z0-9_]{16,}',
    '\\bsbp_[a-f0-9]{32,}',
    '\\bAKIA[0-9A-Z]{16}\\b',
    '\\bAIza[0-9A-Za-z_-]{35}\\b',
    '\\bnpm_[A-Za-z0-9]{24,}\\b',
    '\\bsk-(?:ant|proj|svcacct)-[A-Za-z0-9_-]{20,}',
    'postgres(?:ql)?:\\/\\/[^:\\s/]+:[^@\\s]+@',
    'rediss?:\\/\\/[^@\\s]*:[^@\\s]+@',
  ].join('|'),
  'i'
)

/**
 * Returns true when `key` is a public client-bundle variable (`NEXT_PUBLIC_*`, etc.)
 * that does not carry a secret suffix.
 */
export function isPublicClientEnvKey(key: string): boolean {
  const clean = String(key ?? '').trim()
  if (!PUBLIC_CLIENT_PREFIX_RE.test(clean)) return false
  return !FORBIDDEN_CLIENT_SECRET_SUFFIX_RE.test(clean)
}

/**
 * Returns true when an env variable is secret/sensitive by key name or value format.
 */
export function isSecretOrSensitiveEnvKey(key: string, value?: string): boolean {
  const cleanKey = String(key ?? '').trim()
  const cleanVal = String(value ?? '').trim()
  if (cleanVal && SECRET_VALUE_SHAPE_RE.test(cleanVal)) {
    return true
  }
  if (!cleanKey) return false
  if (FORBIDDEN_CLIENT_SECRET_SUFFIX_RE.test(cleanKey)) {
    return true
  }
  if (isPublicClientEnvKey(cleanKey)) {
    return false
  }
  if (PUBLIC_PLAIN_ENV_KEYS.has(cleanKey)) {
    return false
  }
  return SECRET_KEY_NAME_RE.test(cleanKey)
}

/**
 * Prevents accidentally publishing a secret under a client-exposed prefix
 * such as `NEXT_PUBLIC_*`, `VITE_*`, or `EXPO_PUBLIC_*`.
 */
export function assertNoClientExposedSecret(key: string, value?: string): void {
  const cleanKey = String(key ?? '').trim()
  if (!PUBLIC_CLIENT_PREFIX_RE.test(cleanKey)) return
  if (FORBIDDEN_CLIENT_SECRET_SUFFIX_RE.test(cleanKey)) {
    throw new Error(
      `Refusing to configure '${cleanKey}' with a client-exposed public prefix; move secrets to server-only env vars.`
    )
  }
  const cleanVal = String(value ?? '').trim()
  if (cleanVal && SECRET_VALUE_SHAPE_RE.test(cleanVal)) {
    throw new Error(
      `Refusing to store a secret-shaped value in client-exposed variable '${cleanKey}'.`
    )
  }
}

/**
 * Fail-closed classifier across all supported 3rd-party platforms.
 * Any unknown server-side key defaults to private/secret (`isSecret: true`).
 */
export function classifyEnvVariable(
  key: string,
  options?: EnvClassifyOptions
): EnvClassification {
  const cleanKey = String(key ?? '').trim()
  const secretDetected = isSecretOrSensitiveEnvKey(cleanKey, options?.value)
  const isAllowedPlain =
    !secretDetected &&
    (Boolean(options?.forcePlain) ||
      isPublicClientEnvKey(cleanKey) ||
      PUBLIC_PLAIN_ENV_KEYS.has(cleanKey) ||
      Boolean(options?.explicitPlainKeys?.has(cleanKey)))
  const isSecret = !isAllowedPlain

  return {
    key: cleanKey,
    isSecret,
    vercelType: isSecret ? 'sensitive' : 'plain',
    githubStorage: isSecret ? 'secret' : 'variable',
    coolify: {
      is_preview: false,
      is_build_time: isSecret ? false : isPublicClientEnvKey(cleanKey),
      is_literal: isSecret,
      is_shown_once: isSecret,
    },
    cloudflareType: isSecret ? 'secret_text' : 'plain_text',
    easVisibility: isSecret ? 'secret' : 'plaintext',
    netlify: {
      is_secret: isSecret,
      scopes: isSecret ? ['functions', 'runtime'] : ['builds', 'functions', 'runtime'],
    },
  }
}

/**
 * Resolves the Vercel REST API env `type` (`sensitive` vs `plain`).
 * Never emits `encrypted` for secrets; defaults fail-closed to `sensitive`.
 */
export function resolveVercelEnvType(
  key: string,
  options?: EnvClassifyOptions
): VercelEnvVarType {
  return classifyEnvVariable(key, options).vercelType
}

/**
 * Enforces Vercel's Production Sensitive isolation rule:
 * `sensitive` vars targeting `production` alongside other environments are split
 * into `[["production"], [...nonProductionTargets]]`.
 */
export function resolveVercelEnvTargetGroups(
  envType: VercelEnvVarType,
  targets: readonly string[] = ['production', 'preview']
): string[][] {
  const deduped: string[] = []
  const seen = new Set<string>()
  for (const raw of targets) {
    const t = String(raw ?? '').trim()
    if (t && !seen.has(t)) {
      seen.add(t)
      deduped.push(t)
    }
  }
  const list = deduped.length > 0 ? deduped : ['production', 'preview']
  if (envType === 'sensitive' && list.includes('production') && list.length > 1) {
    return [['production'], list.filter((t) => t !== 'production')]
  }
  return [list]
}

export function buildVercelEnvUpsertPayloads(params: {
  readonly key: string
  readonly value: string
  readonly targets?: readonly string[]
  readonly gitBranch?: string
  readonly explicitPlainKeys?: ReadonlySet<string>
  readonly forcePlain?: boolean
}): {
  readonly envType: VercelEnvVarType
  readonly targetGroups: string[][]
  readonly payloads: VercelEnvPayload[]
} {
  assertNoClientExposedSecret(params.key, params.value)
  const envType = resolveVercelEnvType(params.key, {
    value: params.value,
    explicitPlainKeys: params.explicitPlainKeys,
    forcePlain: params.forcePlain,
  })
  const targetGroups = resolveVercelEnvTargetGroups(envType, params.targets)
  const payloads = targetGroups.map((target) => ({
    key: params.key,
    value: params.value,
    type: envType,
    target,
    ...(params.gitBranch ? { gitBranch: params.gitBranch } : {}),
  }))
  return { envType, targetGroups, payloads }
}

function stripTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1
  }
  return value.slice(0, end)
}

function validateSafeVercelApiBase(rawBase?: string): string {
  const base = stripTrailingSlashes((rawBase || 'https://api.vercel.com').trim())
  const parsed = new URL(base)
  const host = parsed.hostname.toLowerCase()
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error(`Refusing insecure Vercel API base URL '${base}'.`)
  }
  return base
}

const vercelEnvKeyMutationLocks = new Map<string, Promise<void>>()

async function withVercelEnvKeyMutationLock<T>(
  lockKey: string,
  fn: () => Promise<T>
): Promise<T> {
  const prev = vercelEnvKeyMutationLocks.get(lockKey) ?? Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = prev.then(
    () => gate,
    () => gate
  )
  vercelEnvKeyMutationLocks.set(lockKey, tail)
  await prev.catch(() => undefined)
  try {
    return await fn()
  } finally {
    release()
    if (vercelEnvKeyMutationLocks.get(lockKey) === tail) {
      vercelEnvKeyMutationLocks.delete(lockKey)
    }
  }
}

/**
 * Upserts a Vercel env var while enforcing `sensitive` for secrets/unknown server keys,
 * isolating `production`, and reconciling legacy non-sensitive or combined-target conflicts.
 * Never includes `value` in errors or returned metadata.
 */
export async function upsertVercelEnvVarPrivate(
  params: UpsertVercelEnvPrivateParams
): Promise<UpsertVercelEnvPrivateResult> {
  const apiBase = validateSafeVercelApiBase(params.apiBase)
  const scopeKey = params.teamId ? `t:${params.teamId}` : params.teamSlug ? `s:${params.teamSlug}` : ''
  const lockKey = `${apiBase}::${scopeKey}::${params.projectRef}::${params.key}::${params.gitBranch || ''}`
  return withVercelEnvKeyMutationLock(lockKey, () => upsertVercelEnvVarPrivateLocked(params, apiBase))
}

async function upsertVercelEnvVarPrivateLocked(
  params: UpsertVercelEnvPrivateParams,
  apiBase: string
): Promise<UpsertVercelEnvPrivateResult> {
  const fetchImpl = params.fetchFn ?? globalThis.fetch
  const timeoutMs = params.timeoutMs ?? 15_000
  const scopeParam = params.teamId
    ? `teamId=${encodeURIComponent(params.teamId)}`
    : params.teamSlug
      ? `slug=${encodeURIComponent(params.teamSlug)}`
      : ''
  const teamQs = scopeParam ? `?${scopeParam}` : ''
  const teamAmpQs = scopeParam ? `&${scopeParam}` : ''
  const projPath = encodeURIComponent(params.projectRef)

  const { envType, targetGroups, payloads } = buildVercelEnvUpsertPayloads({
    key: params.key,
    value: params.value,
    targets: params.targets,
    gitBranch: params.gitBranch,
    explicitPlainKeys: params.explicitPlainKeys,
    forcePlain: params.forcePlain,
  })

  const headers: Record<string, string> = {
    Authorization: `Bearer ${params.token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }

  const reconciledDeletedIds: string[] = []
  const unrecoverableReplacedIds: string[] = []
  const writeOnlyDeletedIds: string[] = []
  const rollbackFailedIds = new Set<string>()
  const succeededTargets = new Set<string>()
  const patchedBackups: Array<{
    id: string
    key: string
    originalValue: string | null
    type: string
    strippedTargets: string[]
    gitBranch?: string
    comment?: string
  }> = []
  const deletedBackups: Array<{
    id: string
    key: string
    value: string
    type: string
    target: string[]
    gitBranch?: string
    customEnvironmentIds?: string[]
    comment?: string
    revisionConfirmed: boolean
  }> = []
  const inPlaceReplacedBackups: Array<{
    id: string
    originalValue: string
    originalType: string
    originalTargets: string[]
    appliedUpdatedAt: number | null
    comment?: string
  }> = []
  const inPlaceSatisfiedTargets = new Set<string>()
  let preservedComment = ''
  let reconcileAttempted = false

  const readRestorableEntrySnapshot = async (entry: {
    id?: string
    value?: string
    type?: string
    updatedAt?: number
  }): Promise<{ value: string | null; updatedAt: number | null; conflictDetected: boolean }> => {
    const listUpdatedAt = typeof entry.updatedAt === 'number' ? entry.updatedAt : null
    if (entry.type === 'plain' && typeof entry.value === 'string') {
      return { value: entry.value, updatedAt: listUpdatedAt, conflictDetected: false }
    }
    if (!entry.id || entry.type === 'sensitive') {
      return { value: null, updatedAt: listUpdatedAt, conflictDetected: false }
    }
    const detailRes = await fetchImpl(
      `${apiBase}/v1/projects/${projPath}/env/${encodeURIComponent(entry.id)}${teamQs}`,
      {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      }
    ).catch(() => null)
    if (!detailRes?.ok) {
      return { value: null, updatedAt: listUpdatedAt, conflictDetected: false }
    }
    const detailBody = (await detailRes.json().catch(() => null)) as {
      value?: unknown
      updatedAt?: unknown
    } | null
    const detailUpdatedAt =
      typeof detailBody?.updatedAt === 'number' ? detailBody.updatedAt : null
    if (
      listUpdatedAt !== null &&
      detailUpdatedAt !== null &&
      listUpdatedAt !== detailUpdatedAt
    ) {
      return { value: null, updatedAt: detailUpdatedAt, conflictDetected: true }
    }
    return {
      value: typeof detailBody?.value === 'string' ? detailBody.value : null,
      updatedAt: detailUpdatedAt ?? listUpdatedAt,
      conflictDetected: false,
    }
  }

  const isAcceptedVercelPostResponse = async (
    resp: Response | null
  ): Promise<{ accepted: boolean; status: number }> => {
    if (!resp) return { accepted: false, status: 502 }
    if (!resp.ok) return { accepted: false, status: resp.status }
    const bodyJson = (await resp.json().catch(() => null)) as {
      failed?: unknown
    } | null
    if (Array.isArray(bodyJson?.failed) && bodyJson.failed.length > 0) {
      return { accepted: false, status: 422 }
    }
    return { accepted: true, status: resp.status }
  }

  const reconcileConflictingEntries = async (): Promise<{ ok: boolean; status: number }> => {
    reconcileAttempted = true
    const listRes = await fetchImpl(`${apiBase}/v9/projects/${projPath}/env${teamQs}`, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => null)
    if (!listRes?.ok) {
      return { ok: false, status: listRes?.status ?? 502 }
    }
    const listBodyRaw = await listRes.json().catch(() => null)
    if (!listBodyRaw || typeof listBodyRaw !== 'object') {
      return { ok: false, status: 502 }
    }
    const listBody = listBodyRaw as {
      envs?: Array<{
        id?: string
        key?: string
        value?: string
        type?: string
        target?: string[]
        gitBranch?: string
        customEnvironmentIds?: string[]
        comment?: string
        updatedAt?: number
      }>
    }
    const existing = Array.isArray(listBody.envs) ? listBody.envs : []
    const wantedBranch = params.gitBranch || null

    const wantedTargetSet = new Set(targetGroups.flat())
    for (const entry of existing) {
      if (!entry?.id || entry.key !== params.key) continue
      if ((entry.gitBranch || null) !== wantedBranch) continue
      const entryTargets = Array.isArray(entry.target) ? entry.target : []
      const entryCustomIds = Array.isArray(entry.customEnvironmentIds)
        ? entry.customEnvironmentIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          )
        : []
      const overlapsWanted = targetGroups.some((group) =>
        group.some((t) => entryTargets.includes(t))
      )
      if (!overlapsWanted) continue
      const exactGroupMatch = targetGroups.some(
        (group) =>
          group.length === entryTargets.length && group.every((t) => entryTargets.includes(t))
      )
      if (entry.type !== envType || !exactGroupMatch) {
        const unrequestedTargets = entryTargets.filter((t) => !wantedTargetSet.has(t))
        if (unrequestedTargets.length > 0 || entryCustomIds.length > 0) {
          const priorSnap = await readRestorableEntrySnapshot(entry)
          const priorValue = priorSnap.value
          if (
            priorSnap.conflictDetected ||
            (priorValue === null &&
              (entry.type !== 'sensitive' ||
                unrequestedTargets.length === 0 ||
                entryTargets.includes('production') ||
                params.allowWriteOnlyTargetNarrowing !== true))
          ) {
            await rollbackReconciledChanges(succeededTargets)
            return { ok: false, status: 409 }
          }
          const entryComment = typeof entry.comment === 'string' ? entry.comment : ''
          const patchPayload: Record<string, unknown> = { target: unrequestedTargets }
          if (entryCustomIds.length > 0) {
            patchPayload.customEnvironmentIds = entryCustomIds
          }
          const strippedTargets = entryTargets.filter((t) => !unrequestedTargets.includes(t))
          const backupItem: {
            id: string
            key: string
            originalValue: string | null
            type: string
            strippedTargets: string[]
            gitBranch?: string
            comment?: string
          } = {
            id: entry.id,
            key: entry.key,
            originalValue: priorValue,
            type: entry.type || 'encrypted',
            strippedTargets,
            ...(entry.gitBranch ? { gitBranch: entry.gitBranch } : {}),
            ...(entryComment ? { comment: entryComment } : {}),
          }
          patchedBackups.push(backupItem)
          const patchRes = await fetchImpl(
            `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(entry.id)}${teamQs}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify(patchPayload),
              redirect: 'error',
              signal: AbortSignal.timeout(timeoutMs),
            }
          ).catch(() => null)
          if (!patchRes?.ok) {
            await rollbackReconciledChanges(succeededTargets)
            return { ok: false, status: patchRes?.status ?? 502 }
          }
          continue
        }
        if (
          entry.type === 'sensitive' &&
          envType === 'sensitive' &&
          entryCustomIds.length === 0 &&
          entryTargets.length > 0 &&
          targetGroups.some((group) => entryTargets.every((t) => group.includes(t)))
        ) {
          continue
        }
        const entryComment = typeof entry.comment === 'string' ? entry.comment : ''
        const backupSnap = await readRestorableEntrySnapshot(entry)
        if (backupSnap.conflictDetected) {
          await rollbackReconciledChanges(succeededTargets)
          return { ok: false, status: 409 }
        }
        const backupValue = backupSnap.value
        if (backupValue === null) {
          if (
            params.allowWriteOnlyTypeReplacement === true &&
            entry.type === 'sensitive' &&
            envType === 'plain'
          ) {
            if (entryComment && !preservedComment) {
              preservedComment = entryComment
            }
            writeOnlyDeletedIds.push(entry.id)
            reconciledDeletedIds.push(entry.id)
            unrecoverableReplacedIds.push(entry.id)
            const writeOnlyDelRes = await fetchImpl(
              `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(entry.id)}${teamQs}`,
              {
                method: 'DELETE',
                headers,
                redirect: 'error',
                signal: AbortSignal.timeout(timeoutMs),
              }
            ).catch(() => null)
            if (!writeOnlyDelRes?.ok) {
              await rollbackReconciledChanges(succeededTargets)
              return { ok: false, status: writeOnlyDelRes?.status ?? 502 }
            }
            continue
          }
          await rollbackReconciledChanges(succeededTargets)
          return { ok: false, status: 409 }
        }
        if (entryComment && !preservedComment) {
          preservedComment = entryComment
        }
        const singleGroup =
          entryCustomIds.length === 0 && entryTargets.length > 0
            ? targetGroups.find(
                (group) =>
                  entryTargets.every((t) => group.includes(t)) &&
                  existing.filter(
                    (other) =>
                      Boolean(other?.id) &&
                      other.key === params.key &&
                      (other.gitBranch || null) === wantedBranch &&
                      Array.isArray(other.target) &&
                      other.target.some((t) => group.includes(t))
                  ).length === 1
              )
            : undefined
        let verifiedBackupValue = backupValue
        let verifiedBackupUpdatedAt = backupSnap.updatedAt
        if (singleGroup) {
          const inPlacePatchRes = await fetchImpl(
            `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(entry.id)}${teamQs}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({
                value: params.value,
                type: envType,
                target: singleGroup,
                ...(entryComment || preservedComment
                  ? { comment: entryComment || preservedComment }
                  : {}),
              }),
              redirect: 'error',
              signal: AbortSignal.timeout(timeoutMs),
            }
          ).catch(() => null)
          const inPlaceBody = inPlacePatchRes?.ok
            ? ((await inPlacePatchRes.json().catch(() => null)) as {
                failed?: unknown
                updatedAt?: unknown
              } | null)
            : null
          const inPlaceAccepted =
            Boolean(inPlacePatchRes?.ok) &&
            !(Array.isArray(inPlaceBody?.failed) && inPlaceBody.failed.length > 0)
          if (inPlaceAccepted) {
            inPlaceReplacedBackups.push({
              id: entry.id,
              originalValue: backupValue,
              originalType: entry.type || 'encrypted',
              originalTargets: [...entryTargets],
              appliedUpdatedAt:
                typeof inPlaceBody?.updatedAt === 'number' ? inPlaceBody.updatedAt : null,
              ...(entryComment ? { comment: entryComment } : {}),
            })
            for (const t of singleGroup) {
              inPlaceSatisfiedTargets.add(t)
              succeededTargets.add(t)
            }
            continue
          }
          const verifyListRes = await fetchImpl(`${apiBase}/v9/projects/${projPath}/env${teamQs}`, {
            method: 'GET',
            headers,
            redirect: 'error',
            signal: AbortSignal.timeout(timeoutMs),
          }).catch(() => null)
          const verifyListBody = verifyListRes?.ok
            ? ((await verifyListRes.json().catch(() => null)) as {
                envs?: Array<{
                  id?: string
                  key?: string
                  value?: string
                  type?: string
                  target?: string[]
                  gitBranch?: string
                  customEnvironmentIds?: string[]
                  comment?: string
                  updatedAt?: number
                }>
              } | null)
            : null
          if (!verifyListRes?.ok || !Array.isArray(verifyListBody?.envs)) {
            rollbackFailedIds.add(entry.id)
            if (!unrecoverableReplacedIds.includes(entry.id)) {
              unrecoverableReplacedIds.push(entry.id)
            }
            await rollbackReconciledChanges(succeededTargets)
            return { ok: false, status: inPlacePatchRes?.status ?? 502 }
          }
          const liveAfterPatch = verifyListBody.envs.find((item) => item?.id === entry.id)
          if (!liveAfterPatch) {
            await rollbackReconciledChanges(succeededTargets)
            return { ok: false, status: 409 }
          }
          const postPatchSnap = await readRestorableEntrySnapshot(liveAfterPatch)
          const liveTargets = Array.isArray(liveAfterPatch.target) ? liveAfterPatch.target : []
          const sameTargets =
            liveTargets.length === entryTargets.length &&
            entryTargets.every((t) => liveTargets.includes(t))
          const sameType = (liveAfterPatch.type || 'encrypted') === (entry.type || 'encrypted')
          const sameRev =
            backupSnap.updatedAt === null ||
            (postPatchSnap.updatedAt !== null && postPatchSnap.updatedAt === backupSnap.updatedAt)
          const sameVal =
            !postPatchSnap.conflictDetected &&
            postPatchSnap.value !== null &&
            postPatchSnap.value === backupValue
          if (sameType && sameTargets && sameRev && sameVal) {
            if (!inPlacePatchRes || inPlacePatchRes.status < 400 || inPlacePatchRes.status >= 500) {
              await rollbackReconciledChanges(succeededTargets)
              return { ok: false, status: inPlacePatchRes?.status ?? 502 }
            }
            verifiedBackupValue = postPatchSnap.value!
            verifiedBackupUpdatedAt = postPatchSnap.updatedAt
          } else {
            const matchesSingleGroup =
              liveTargets.length === singleGroup.length &&
              singleGroup.every((t) => liveTargets.includes(t))
            if (
              (!inPlacePatchRes || inPlacePatchRes.status >= 500) &&
              (liveAfterPatch.type || '') === envType &&
              matchesSingleGroup
            ) {
              inPlaceReplacedBackups.push({
                id: entry.id,
                originalValue: backupValue,
                originalType: entry.type || 'encrypted',
                originalTargets: [...entryTargets],
                appliedUpdatedAt:
                  typeof liveAfterPatch.updatedAt === 'number' ? liveAfterPatch.updatedAt : null,
                ...(entryComment ? { comment: entryComment } : {}),
              })
              await rollbackReconciledChanges(succeededTargets)
              return { ok: false, status: inPlacePatchRes?.status ?? 502 }
            }
            await rollbackReconciledChanges(succeededTargets)
            return { ok: false, status: 409 }
          }
        }
        reconciledDeletedIds.push(entry.id)
        const backupIndex = deletedBackups.length
        deletedBackups.push({
          id: entry.id,
          key: entry.key,
          value: verifiedBackupValue,
          type: entry.type || 'encrypted',
          target: entryTargets,
          ...(entry.gitBranch ? { gitBranch: entry.gitBranch } : {}),
          ...(entryCustomIds.length > 0 ? { customEnvironmentIds: entryCustomIds } : {}),
          ...(entryComment ? { comment: entryComment } : {}),
          revisionConfirmed: false,
        })
        const delRes = await fetchImpl(
          `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(entry.id)}${teamQs}`,
          {
            method: 'DELETE',
            headers,
            redirect: 'error',
            signal: AbortSignal.timeout(timeoutMs),
          }
        ).catch(() => null)
        if (!delRes?.ok) {
          await rollbackReconciledChanges(succeededTargets)
          return { ok: false, status: delRes?.status ?? 502 }
        }
        type DeletedEnvRecord = { id?: unknown; updatedAt?: unknown; value?: unknown }
        const delBodyRaw = await delRes.json().catch(() => null)
        let delRecord: DeletedEnvRecord | null = null
        if (Array.isArray(delBodyRaw)) {
          delRecord =
            delBodyRaw.find(
              (x): x is DeletedEnvRecord =>
                Boolean(x) && typeof x === 'object' && (x as DeletedEnvRecord).id === entry.id
            ) ??
            (delBodyRaw.length === 1 && delBodyRaw[0] && typeof delBodyRaw[0] === 'object'
              ? (delBodyRaw[0] as DeletedEnvRecord)
              : null)
        } else if (
          delBodyRaw &&
          typeof delBodyRaw === 'object' &&
          Array.isArray((delBodyRaw as { envs?: unknown }).envs)
        ) {
          const envArr = (delBodyRaw as { envs: unknown[] }).envs
          delRecord =
            envArr.find(
              (x): x is DeletedEnvRecord =>
                Boolean(x) && typeof x === 'object' && (x as DeletedEnvRecord).id === entry.id
            ) ??
            (envArr.length === 1 && envArr[0] && typeof envArr[0] === 'object'
              ? (envArr[0] as DeletedEnvRecord)
              : null)
        } else if (delBodyRaw && typeof delBodyRaw === 'object') {
          delRecord = delBodyRaw as DeletedEnvRecord
        }
        const delIdMatches =
          delRecord !== null &&
          (typeof delRecord.id !== 'string' || delRecord.id === entry.id)
        const delUpdatedAtMatches =
          delRecord !== null &&
          verifiedBackupUpdatedAt !== null &&
          typeof delRecord.updatedAt === 'number' &&
          delRecord.updatedAt === verifiedBackupUpdatedAt
        const delRawValueMatches =
          delRecord !== null &&
          (typeof entry.value !== 'string' ||
            typeof delRecord.value !== 'string' ||
            delRecord.value === entry.value)
        if (delIdMatches && delUpdatedAtMatches && delRawValueMatches && deletedBackups[backupIndex]) {
          deletedBackups[backupIndex] = {
            ...deletedBackups[backupIndex]!,
            revisionConfirmed: true,
          }
        }
      }
    }
    return { ok: true, status: 200 }
  }

  const rollbackReconciledChanges = async (
    succeededTargets: ReadonlySet<string>
  ): Promise<void> => {
    if (
      patchedBackups.length === 0 &&
      deletedBackups.length === 0 &&
      writeOnlyDeletedIds.length === 0 &&
      inPlaceReplacedBackups.length === 0
    ) {
      return
    }
    const recordPendingRollbackFailures = (): void => {
      for (const p of patchedBackups) {
        if (p.strippedTargets.some((t) => !succeededTargets.has(t))) {
          rollbackFailedIds.add(p.id)
          if (p.originalValue === null && !unrecoverableReplacedIds.includes(p.id)) {
            unrecoverableReplacedIds.push(p.id)
          }
        }
      }
      for (const b of deletedBackups) {
        if (b.target.some((t) => !succeededTargets.has(t)) || (b.customEnvironmentIds?.length ?? 0) > 0) {
          rollbackFailedIds.add(b.id)
        }
      }
      for (const u of inPlaceReplacedBackups) {
        rollbackFailedIds.add(u.id)
      }
      for (const wid of writeOnlyDeletedIds) {
        rollbackFailedIds.add(wid)
      }
    }
    const liveRes = await fetchImpl(`${apiBase}/v9/projects/${projPath}/env${teamQs}`, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => null)
    if (!liveRes?.ok) {
      recordPendingRollbackFailures()
      return
    }
    const liveBodyRaw = (await liveRes.json().catch(() => null)) as {
      envs?: Array<{
        id?: string
        key?: string
        target?: string[]
        gitBranch?: string
        customEnvironmentIds?: string[]
        updatedAt?: number
      }>
    } | null
    if (!liveBodyRaw || !Array.isArray(liveBodyRaw.envs)) {
      recordPendingRollbackFailures()
      return
    }
    const liveEnvs = liveBodyRaw.envs
    const wantedBranch = params.gitBranch || null
    const sameKeyBranchLive = liveEnvs.filter(
      (e) => Boolean(e?.id) && e?.key === params.key && (e?.gitBranch || null) === wantedBranch
    )
    const liveIds = new Set<string>(sameKeyBranchLive.map((e) => String(e.id)))
    for (let i = reconciledDeletedIds.length - 1; i >= 0; i -= 1) {
      if (liveIds.has(reconciledDeletedIds[i]!)) {
        reconciledDeletedIds.splice(i, 1)
      }
    }
    for (let i = unrecoverableReplacedIds.length - 1; i >= 0; i -= 1) {
      if (liveIds.has(unrecoverableReplacedIds[i]!)) {
        unrecoverableReplacedIds.splice(i, 1)
      }
    }
    for (const wid of writeOnlyDeletedIds) {
      if (!liveIds.has(wid)) {
        rollbackFailedIds.add(wid)
      }
    }
    for (const u of inPlaceReplacedBackups) {
      const liveEntry = sameKeyBranchLive.find((item) => item.id === u.id)
      if (
        !liveEntry ||
        (u.appliedUpdatedAt !== null &&
          typeof liveEntry.updatedAt === 'number' &&
          liveEntry.updatedAt !== u.appliedUpdatedAt)
      ) {
        rollbackFailedIds.add(u.id)
        if (!unrecoverableReplacedIds.includes(u.id)) {
          unrecoverableReplacedIds.push(u.id)
        }
        continue
      }
      const restoreInPlaceRes = await fetchImpl(
        `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(u.id)}${teamQs}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            value: u.originalValue,
            type: u.originalType,
            target: u.originalTargets,
            ...(u.comment ? { comment: u.comment } : {}),
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        }
      ).catch(() => null)
      const restoreInPlaceVerdict = await isAcceptedVercelPostResponse(restoreInPlaceRes)
      if (!restoreInPlaceVerdict.accepted) {
        rollbackFailedIds.add(u.id)
      }
    }
    const allOccupiedTargets = new Set<string>()
    const allOccupiedCustomIds = new Set<string>()
    for (const item of sameKeyBranchLive) {
      for (const t of Array.isArray(item.target) ? item.target : []) allOccupiedTargets.add(t)
      if (Array.isArray(item.customEnvironmentIds)) {
        for (const cid of item.customEnvironmentIds) {
          if (typeof cid === 'string' && cid) allOccupiedCustomIds.add(cid)
        }
      }
    }

    for (const p of patchedBackups) {
      const remainingStripped = p.strippedTargets.filter(
        (t) => !succeededTargets.has(t) && !allOccupiedTargets.has(t)
      )
      if (remainingStripped.length === 0) continue
      if (p.originalValue === null) {
        // Vercel v9 PATCH does not support conditional If-Match/version CAS on write-only sensitive entries;
        // report rollback failure rather than non-atomically widening an entry that may have changed since read.
        rollbackFailedIds.add(p.id)
        if (!unrecoverableReplacedIds.includes(p.id)) {
          unrecoverableReplacedIds.push(p.id)
        }
        continue
      }
      const liveNarrowedEntry = sameKeyBranchLive.find((item) => item.id === p.id)
      const liveNarrowedSnap = liveNarrowedEntry
        ? await readRestorableEntrySnapshot(liveNarrowedEntry)
        : null
      if (!liveNarrowedSnap || liveNarrowedSnap.value !== p.originalValue) {
        // Surviving entry was concurrently rotated, deleted, or changed to write-only since backup;
        // never recreate stripped targets with an obsolete pre-rotation value.
        rollbackFailedIds.add(p.id)
        if (!unrecoverableReplacedIds.includes(p.id)) {
          unrecoverableReplacedIds.push(p.id)
        }
        continue
      }
      const restoreStrippedRes = await fetchImpl(
        `${apiBase}/v10/projects/${projPath}/env${teamQs}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            key: p.key,
            value: p.originalValue,
            type: p.type,
            target: remainingStripped,
            ...(p.gitBranch ? { gitBranch: p.gitBranch } : {}),
            ...(p.comment ? { comment: p.comment } : {}),
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        }
      ).catch(() => null)
      const strippedVerdict = await isAcceptedVercelPostResponse(restoreStrippedRes)
      if (strippedVerdict.accepted) {
        for (const t of remainingStripped) allOccupiedTargets.add(t)
      } else {
        rollbackFailedIds.add(p.id)
      }
    }
    for (const b of deletedBackups) {
      if (liveIds.has(b.id)) continue
      const remainingTargets = b.target.filter(
        (t) => !succeededTargets.has(t) && !allOccupiedTargets.has(t)
      )
      const remainingCustomIds = (b.customEnvironmentIds ?? []).filter(
        (cid) => !allOccupiedCustomIds.has(cid)
      )
      if (b.customEnvironmentIds?.length) {
        if (remainingCustomIds.length === 0) continue
      } else if (remainingTargets.length === 0) {
        continue
      }
      if (!b.revisionConfirmed) {
        rollbackFailedIds.add(b.id)
        if (!unrecoverableReplacedIds.includes(b.id)) {
          unrecoverableReplacedIds.push(b.id)
        }
        continue
      }
      const restoreRes = await fetchImpl(
        `${apiBase}/v10/projects/${projPath}/env${teamQs}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            key: b.key,
            value: b.value,
            type: b.type,
            ...(remainingCustomIds.length > 0
              ? {
                  customEnvironmentIds: remainingCustomIds,
                  ...(remainingTargets.length > 0 ? { target: remainingTargets } : {}),
                }
              : { target: remainingTargets }),
            ...(b.gitBranch ? { gitBranch: b.gitBranch } : {}),
            ...(b.comment ? { comment: b.comment } : {}),
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        }
      ).catch(() => null)
      const restoreVerdict = await isAcceptedVercelPostResponse(restoreRes)
      if (restoreVerdict.accepted && remainingTargets.length === b.target.length) {
        const idx = reconciledDeletedIds.indexOf(b.id)
        if (idx >= 0) reconciledDeletedIds.splice(idx, 1)
      } else if (!restoreVerdict.accepted) {
        rollbackFailedIds.add(b.id)
      }
    }
  }

  const buildResult = (ok: boolean, status: number): UpsertVercelEnvPrivateResult => ({
    ok,
    status,
    envType,
    targetGroups,
    reconciledDeletedIds,
    ...(unrecoverableReplacedIds.length > 0
      ? { unrecoverableReplacedIds }
      : {}),
    ...(rollbackFailedIds.size > 0
      ? { rollbackFailedIds: Array.from(rollbackFailedIds) }
      : {}),
  })

  if (params.reconcileExisting) {
    const snap = await reconcileConflictingEntries()
    if (!snap.ok) {
      return buildResult(false, snap.status)
    }
  }

  let lastStatus = 200
  for (const body of payloads) {
    if (body.target.length > 0 && body.target.every((t) => inPlaceSatisfiedTargets.has(t))) {
      continue
    }
    const url = `${apiBase}/v10/projects/${projPath}/env?upsert=true${teamAmpQs}`
    const buildPostBody = () =>
      JSON.stringify(preservedComment ? { ...body, comment: preservedComment } : body)
    const res = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: buildPostBody(),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => null)
    let verdict = await isAcceptedVercelPostResponse(res)
    if (
      !verdict.accepted &&
      (verdict.status === 400 || verdict.status === 409 || verdict.status === 422) &&
      !reconcileAttempted
    ) {
      const snap = await reconcileConflictingEntries()
      if (!snap.ok) {
        return buildResult(false, snap.status)
      }
      const retryRes = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: buildPostBody(),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      }).catch(() => null)
      verdict = await isAcceptedVercelPostResponse(retryRes)
    }
    if (
      !verdict.accepted &&
      (verdict.status === 400 || verdict.status === 409 || verdict.status === 422)
    ) {
      const subsetListRes = await fetchImpl(`${apiBase}/v9/projects/${projPath}/env${teamQs}`, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      }).catch(() => null)
      if (subsetListRes?.ok) {
        const subsetBody = (await subsetListRes.json().catch(() => null)) as {
          envs?: Array<{
            id?: string
            key?: string
            type?: string
            target?: string[]
            gitBranch?: string
            customEnvironmentIds?: string[]
          }>
        } | null
        const wantedBranch = params.gitBranch || null
        const overlapping = (Array.isArray(subsetBody?.envs) ? subsetBody.envs : []).filter(
          (e) =>
            Boolean(e?.id) &&
            e?.key === params.key &&
            (e?.gitBranch || null) === wantedBranch &&
            Array.isArray(e?.target) &&
            e.target.some((t) => body.target.includes(t))
        )
        const soleSubset =
          overlapping.length === 1 &&
          overlapping[0]?.type === envType &&
          (!Array.isArray(overlapping[0]?.customEnvironmentIds) ||
            overlapping[0].customEnvironmentIds.length === 0) &&
          Array.isArray(overlapping[0]?.target) &&
          overlapping[0].target.length > 0 &&
          overlapping[0].target.every((t) => body.target.includes(t))
            ? overlapping[0]
            : null
        if (soleSubset?.id) {
          const expandPatchRes = await fetchImpl(
            `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(soleSubset.id)}${teamQs}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({
                value: params.value,
                target: body.target,
                ...(preservedComment ? { comment: preservedComment } : {}),
              }),
              redirect: 'error',
              signal: AbortSignal.timeout(timeoutMs),
            }
          ).catch(() => null)
          verdict = await isAcceptedVercelPostResponse(expandPatchRes)
        }
      }
    }
    lastStatus = verdict.status
    if (!verdict.accepted) {
      if (reconcileAttempted) {
        await rollbackReconciledChanges(succeededTargets)
      }
      return buildResult(false, lastStatus)
    }
    for (const t of body.target) {
      succeededTargets.add(t)
    }
  }

  return buildResult(true, lastStatus)
}

/**
 * Builds a Coolify v4 environment variable payload obeying Coolify's secret best practices:
 * secrets are write-only (`is_shown_once`), runtime-only (`is_build_time: false`),
 * literal (`is_literal: true`), and excluded from PR previews (`is_preview: false`).
 */
export function buildCoolifyEnvVarPayload(
  key: string,
  value: string,
  options?: { readonly isPreview?: boolean; readonly explicitPlainKeys?: ReadonlySet<string> }
): {
  readonly key: string
  readonly value: string
  readonly is_preview: boolean
  readonly is_build_time: boolean
  readonly is_literal: boolean
  readonly is_shown_once: boolean
} {
  assertNoClientExposedSecret(key, value)
  const cls = classifyEnvVariable(key, {
    value,
    explicitPlainKeys: options?.explicitPlainKeys,
  })
  return {
    key: cls.key,
    value,
    is_preview: cls.isSecret ? false : Boolean(options?.isPreview),
    is_build_time: cls.coolify.is_build_time,
    is_literal: cls.coolify.is_literal,
    is_shown_once: cls.coolify.is_shown_once,
  }
}

/**
 * Maps reserved `GITHUB_*` secret names to `GH_*` because GitHub Actions
 * rejects custom secrets starting with `GITHUB_`.
 */
export function resolveGitHubActionsSecretName(key: string): string {
  const clean = String(key ?? '').trim().toUpperCase()
  return clean.startsWith('GITHUB_') ? `GH_${clean.slice('GITHUB_'.length)}` : clean
}

/**
 * Builds non-interactive `gh` CLI arguments storing secrets via `gh secret set` (stdin only)
 * and plain non-secret configuration via `gh variable set`.
 */
export function buildGitHubActionsEnvCommandArgs(
  key: string,
  options?: {
    readonly repo?: string
    readonly environment?: string
    readonly value?: string
    readonly explicitPlainKeys?: ReadonlySet<string>
  }
): {
  readonly storage: GitHubActionsEnvStorage
  readonly secretName: string
  readonly args: string[]
} {
  const cls = classifyEnvVariable(key, {
    value: options?.value,
    explicitPlainKeys: options?.explicitPlainKeys,
  })
  const name =
    cls.githubStorage === 'secret' ? resolveGitHubActionsSecretName(cls.key) : cls.key
  const args = [cls.githubStorage, 'set', name]
  if (options?.repo) args.push('--repo', options.repo)
  if (options?.environment) args.push('--env', options.environment)
  return {
    storage: cls.githubStorage,
    secretName: name,
    args,
  }
}

/**
 * Builds a Cloudflare Workers / Pages environment binding (`secret_text` vs `plain_text`).
 */
export function buildCloudflareEnvVarBinding(
  key: string,
  value: string,
  options?: { readonly explicitPlainKeys?: ReadonlySet<string> }
): {
  readonly name: string
  readonly text: string
  readonly type: CloudflareEnvBindingType
} {
  assertNoClientExposedSecret(key, value)
  const cls = classifyEnvVariable(key, {
    value,
    explicitPlainKeys: options?.explicitPlainKeys,
  })
  return {
    name: cls.key,
    text: value,
    type: cls.cloudflareType,
  }
}

/**
 * Builds Expo EAS `eas env:create` arguments enforcing `--visibility secret`
 * and per-environment isolation without passing secret values in CLI argv.
 */
export function buildExpoEasEnvCreateArgs(
  key: string,
  options: {
    readonly environment: 'production' | 'preview' | 'development'
    readonly value?: string
    readonly explicitPlainKeys?: ReadonlySet<string>
  }
): string[] {
  assertNoClientExposedSecret(key, options.value)
  const cls = classifyEnvVariable(key, {
    value: options.value,
    explicitPlainKeys: options.explicitPlainKeys,
  })
  return [
    'env:create',
    '--name',
    cls.key,
    '--environment',
    options.environment,
    '--visibility',
    cls.easVisibility,
    '--non-interactive',
  ]
}

/**
 * Builds a Netlify Environment Variables API payload enforcing `is_secret: true`
 * and restricting secrets to `['functions', 'runtime']` (never client `builds`).
 */
export function buildNetlifyEnvVarPayload(
  key: string,
  value: string,
  options?: {
    readonly context?: 'production' | 'deploy-preview' | 'branch-deploy' | 'dev'
    readonly explicitPlainKeys?: ReadonlySet<string>
  }
): {
  readonly key: string
  readonly is_secret: boolean
  readonly scopes: readonly NetlifyEnvScope[]
  readonly values: Array<{ readonly value: string; readonly context: string }>
} {
  assertNoClientExposedSecret(key, value)
  const cls = classifyEnvVariable(key, {
    value,
    explicitPlainKeys: options?.explicitPlainKeys,
  })
  return {
    key: cls.key,
    is_secret: cls.netlify.is_secret,
    scopes: cls.netlify.scopes,
    values: [{ value, context: options?.context ?? 'production' }],
  }
}

/**
 * Renders the canonical `eggy/SECRET_ENV_POLICY.md` governance specification.
 */
export function buildEggySecretEnvPolicyMarkdown(options?: { readonly repoName?: string }): string {
  const scope = options?.repoName ? ` (\`${options.repoName}\`)` : ''
  return `# Eggy Universal Private Secret & Sensitive Environment Policy${scope} (\`eggy/SECRET_ENV_POLICY.md\`)

> **NON-NEGOTIABLE SECURITY POLICY:** Every secret, API key, token, webhook secret, private key, password, or database connection string MUST **ALWAYS** be stored as **private / Sensitive / Secret** across **every** 3rd-party platform and local store, strictly following each provider's official security best practices so provider security scanners emit **zero** warnings.

## 1. Fail-Closed Default-Private Rule

1. **Allowlist-Only Plaintext (\`PUBLIC_PLAIN_ENV_KEYS\`):** Only explicitly verified non-secret configuration keys (URLs, feature flags, model names, public IDs) and safe client-prefixed variables (\`NEXT_PUBLIC_*\`, \`VITE_*\`, \`EXPO_PUBLIC_*\`, \`PUBLIC_*\` without secret suffixes) may be stored as plain environment variables.
2. **Everything Else Defaults to Private:** Any key matching secret patterns (including \`POSTHOG_PROJECT_API_KEY\`, \`SLACK_BOT_TOKEN\`, \`*_WEBHOOK_SECRET\`, \`*_CLIENT_SECRET\`, \`*_API_KEY\`, \`DATABASE_URL\`, \`DIRECT_URL\`) or any unrecognized server-side environment variable **MUST** default to private/secret.
3. **Zero Secrets in Client Prefixes:** NEVER place secrets in \`NEXT_PUBLIC_*\`, \`VITE_*\`, \`EXPO_PUBLIC_*\`, \`NUXT_PUBLIC_*\`, or \`PUBLIC_*\` (enforced by \`assertNoClientExposedSecret\`, preventing client bundle exposure and Vercel \`env-vars-exposed-web-app-fwk\` alerts).

---

## 2. Multi-Provider Best-Practice Matrix

| 3rd-Party Provider | Secret Storage Mode | Mandatory Isolation & Security Best Practices |
| --- | --- | --- |
| **Vercel** | \`type: "sensitive"\` (NEVER \`encrypted\` or \`plain\` for secrets) | Split \`["production"]\` into its own env group (\`[["production"], ["preview", "development"]]\`); reconcile legacy combined entries before upsert; audit with \`vercel security check env-vars-non-sensitive\` & \`eggy vercel harden-secrets --all\`. |
| **Vercel Labs Deepsec (\`.deepsec/\`)** | Local gitignored \`.deepsec/\` + Vercel AI Gateway / private LLM keys | NEVER commit \`.deepsec/\` (contains vulnerability findings, scan logs, & AI Gateway links); run opt-in pre-release audits with budget caps (\`pnpm security:deepsec\` / \`eggy vercel deepsec --max-cost-usd 10 --max-duration 30m\`), NEVER in per-commit hooks or unbudgeted CI. |
| **GitHub Actions** | \`gh secret set\` over \`stdin\` (Libsodium encrypted Secrets) | NEVER use \`gh variable set\` or CLI flags for secrets; scope per environment (\`--env production\`); rewrite reserved \`GITHUB_*\` -> \`GH_*\`; pass secrets via \`env:\` rather than inline \`\${{ secrets.* }}\` in shell \`run:\`. |
| **Coolify v4 (Self-Hosted)** | \`is_shown_once: true\`, \`is_build_time: false\`, \`is_literal: true\`, \`is_preview: false\` | Keep secrets write-only in the UI, inject at runtime only (never baked into Docker build layers), preserve \`$\` literals, and isolate production secrets from PR preview deployments. |
| **Cloudflare Workers / Pages** | \`wrangler secret put\` (\`stdin\`) / \`type: "secret_text"\` | NEVER store secrets in \`wrangler.toml [vars]\` or \`plain_text\`; keep local secrets in gitignored \`0600\` \`.dev.vars\`. |
| **Supabase (DB & Edge Functions)** | \`supabase secrets set\` / Management Secrets API | Separate public RLS-protected \`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY\` from server-only \`SUPABASE_SERVICE_ROLE_KEY\`, \`SUPABASE_SECRET_KEY\`, \`DATABASE_URL\`, and \`DIRECT_URL\`. |
| **Expo EAS (Mobile)** | \`eas env:create --visibility secret\` | Always isolate per environment (\`production\` separate from \`preview\`/\`development\`); pass values via stdin/env, never CLI argv. |
| **Docker / OCI Builds** | BuildKit \`--secret\` + \`RUN --mount=type=secret\` | NEVER pass secrets via \`ARG\`, \`--build-arg\`, or \`ENV\` in \`Dockerfile\` (prevents image history/layer leaks). |
| **Netlify / Fly.io / Render** | Provider Secret Vault (\`is_secret: true\` / \`fly secrets set\` / \`sync: false\`) | Restrict Netlify secrets to \`["functions", "runtime"]\` (exclude client \`builds\`) and isolate \`production\` context. |
| **Local Disk & CLI** | POSIX \`0600\` \`.env*\` & \`~/.config/*\` (gitignored) | NEVER pass secrets via CLI flags (\`--value\`, \`--token\`, \`--secret\`); enforce \`.githooks/pre-commit\` + \`scripts/verify-security.mjs\`. |

---

## 3. Automated CLI & Scaffolding Enforcement

- \`eggy vercel env set <KEY>\` — sets Vercel env vars via stdin/env/prompt, blocks \`--plain\` or \`NEXT_PUBLIC_*\` on secrets, and enforces \`type: "sensitive"\` + isolated \`["production"]\`.
- \`eggy vercel harden-secrets [--project <name> | --all]\` — scans Vercel projects and converts any \`readable-secret\` or non-\`sensitive\` secret to \`type: "sensitive"\` strictly in memory without exposing values or triggering deployments.
- \`eggy vercel deepsec [--max-cost-usd 10] [--max-duration 30m]\` & \`pnpm security:deepsec\` — guarantees \`.deepsec/\` is in \`.gitignore\` before running opt-in Vercel Labs Deepsec AI security audits with strict budget and duration caps.
- \`eggy vercel\`, \`eggy slack\`, and \`eggy coolify\` — consume \`eggy/scaffolding/secret-env-policy.ts\` (\`@eggysh/core/blueprints\`) so every provisioned environment variable obeys this specification automatically.
`
}

/**
 * Generates the standalone zero-dependency `eggy/scaffolding/secret-env-policy.ts`
 * helper embedded inside scaffolded repositories.
 */
export function buildSecretEnvPolicyScaffoldTs(): string {
  return `/**
 * Eggy Scaffolding Helper — Universal Private Secret Env Policy
 * Reference: eggy/SECRET_ENV_POLICY.md
 */

export type VercelEnvVarType = 'sensitive' | 'plain'

export const PUBLIC_PLAIN_ENV_KEYS: ReadonlySet<string> = new Set([
${Array.from(PUBLIC_PLAIN_ENV_KEYS)
  .map((k) => `  '${k}',`)
  .join('\n')}
])

const PUBLIC_CLIENT_PREFIX_RE = /^(?:NEXT_PUBLIC|VITE|EXPO_PUBLIC|NUXT_PUBLIC|PUBLIC)_/
const FORBIDDEN_CLIENT_SECRET_SUFFIX_RE =
  /(?:_SECRET|_SECRETS|_PRIVATE_KEY|_PASSWORD|_PASSWD|_PASSPHRASE|_TOKEN|_TOKENS|_API_KEY|_SERVICE_ROLE|_CREDENTIAL|_CREDENTIALS)$|(?:^|_)(?:SERVICE_ROLE|SECRET_KEY|PRIVATE_KEY|CLIENT_SECRET|SIGNING_KEY|MASTER_KEY|ENCRYPTION_KEY|WEBHOOK_SECRET|BOT_TOKEN|ACCESS_TOKEN|REFRESH_TOKEN|AUTH_TOKEN|API_SECRET)(?:_|$)/i
const SECRET_KEY_NAME_RE =
  /(?:SECRET|SECRETS|TOKEN|TOKENS|API_KEY|PRIVATE_KEY|ACCESS_KEY|CLIENT_SECRET|SIGNING_KEY|MASTER_KEY|ENCRYPTION_KEY|AUTH_KEY|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|CREDENTIALS|SERVICE_ROLE|DATABASE_URL|DIRECT_URL|POSTGRES_URL|POSTGRES_PRISMA_URL|REDIS_URL|MONGO_URI|MONGODB_URI|CONNECTION_STRING|P8_BASE64|KEY_BASE64|VAPID_PRIVATE_KEY|POSTHOG_PROJECT_API_KEY|TURNSTILE_SECRET_KEY)/i
const SECRET_VALUE_SHAPE_RE = new RegExp(
  [
    '-----BEGIN\\\\s+[A-Z0-9 ]*PRIVATE\\\\s+KEY-----',
    '\\\\bxox[baprs]-[A-Za-z0-9-]{8,}',
    '\\\\bgh[pousr]_[A-Za-z0-9]{20,}',
    '\\\\bgithub_pat_[A-Za-z0-9_]{20,}',
    '\\\\beggy_cli_[A-Za-z0-9_-]{16,}',
    '\\\\btskey-(?:auth|client)-[A-Za-z0-9_-]{8,}',
    '\\\\b(?:sk|rk)_live_[A-Za-z0-9]{16,}',
    '\\\\bwhsec_[A-Za-z0-9]{16,}',
    '\\\\bre_[A-Za-z0-9_]{16,}',
    '\\\\bsbp_[a-f0-9]{32,}',
    '\\\\bAKIA[0-9A-Z]{16}\\\\b',
    '\\\\bAIza[0-9A-Za-z_-]{35}\\\\b',
    '\\\\bnpm_[A-Za-z0-9]{24,}\\\\b',
    '\\\\bsk-(?:ant|proj|svcacct)-[A-Za-z0-9_-]{20,}',
    'postgres(?:ql)?:\\\\/\\\\/[^:\\\\s/]+:[^@\\\\s]+@',
    'rediss?:\\\\/\\\\/[^@\\\\s]*:[^@\\\\s]+@',
  ].join('|'),
  'i'
)

export function isPublicClientEnvKey(key: string): boolean {
  const clean = String(key ?? '').trim()
  return PUBLIC_CLIENT_PREFIX_RE.test(clean) && !FORBIDDEN_CLIENT_SECRET_SUFFIX_RE.test(clean)
}

export function assertNoClientExposedSecret(key: string, value?: string): void {
  const cleanKey = String(key ?? '').trim()
  if (!PUBLIC_CLIENT_PREFIX_RE.test(cleanKey)) return
  if (FORBIDDEN_CLIENT_SECRET_SUFFIX_RE.test(cleanKey)) {
    throw new Error(
      \`Refusing to configure '\${cleanKey}' with a client-exposed public prefix; move secrets to server-only env vars.\`
    )
  }
  const cleanVal = String(value ?? '').trim()
  if (cleanVal && SECRET_VALUE_SHAPE_RE.test(cleanVal)) {
    throw new Error(
      \`Refusing to store a secret-shaped value in client-exposed variable '\${cleanKey}'.\`
    )
  }
}

export function isSecretOrSensitiveEnvKey(key: string, value?: string): boolean {
  const cleanVal = String(value ?? '').trim()
  if (cleanVal && SECRET_VALUE_SHAPE_RE.test(cleanVal)) return true
  const cleanKey = String(key ?? '').trim()
  if (!cleanKey) return false
  if (FORBIDDEN_CLIENT_SECRET_SUFFIX_RE.test(cleanKey)) return true
  if (isPublicClientEnvKey(cleanKey)) return false
  if (PUBLIC_PLAIN_ENV_KEYS.has(cleanKey)) return false
  return SECRET_KEY_NAME_RE.test(cleanKey)
}

export function resolveVercelEnvType(
  key: string,
  options?: {
    readonly value?: string
    readonly explicitPlainKeys?: ReadonlySet<string>
    readonly forcePlain?: boolean
  }
): VercelEnvVarType {
  const cleanKey = String(key ?? '').trim()
  if (isSecretOrSensitiveEnvKey(cleanKey, options?.value)) return 'sensitive'
  if (
    options?.forcePlain ||
    isPublicClientEnvKey(cleanKey) ||
    PUBLIC_PLAIN_ENV_KEYS.has(cleanKey) ||
    options?.explicitPlainKeys?.has(cleanKey)
  ) {
    return 'plain'
  }
  return 'sensitive'
}

export function resolveVercelEnvTargetGroups(
  envType: VercelEnvVarType,
  targets: readonly string[] = ['production', 'preview']
): string[][] {
  const list = Array.from(new Set(targets.map((t) => String(t).trim()).filter(Boolean)))
  const effective = list.length > 0 ? list : ['production', 'preview']
  if (envType === 'sensitive' && effective.includes('production') && effective.length > 1) {
    return [['production'], effective.filter((t) => t !== 'production')]
  }
  return [effective]
}

export function buildCoolifyEnvVarPayload(key: string, value: string, isPreview = false) {
  assertNoClientExposedSecret(key, value)
  const isSecret = resolveVercelEnvType(key, { value }) === 'sensitive'
  return {
    key,
    value,
    is_preview: isSecret ? false : isPreview,
    is_build_time: isSecret ? false : isPublicClientEnvKey(key),
    is_literal: isSecret,
    is_shown_once: isSecret,
  }
}

export function buildCloudflareEnvVarBinding(key: string, value: string) {
  assertNoClientExposedSecret(key, value)
  const isSecret = resolveVercelEnvType(key, { value }) === 'sensitive'
  return {
    name: key,
    text: value,
    type: isSecret ? ('secret_text' as const) : ('plain_text' as const),
  }
}

export function buildNetlifyEnvVarPayload(
  key: string,
  value: string,
  context: 'production' | 'deploy-preview' | 'branch-deploy' | 'dev' = 'production'
) {
  assertNoClientExposedSecret(key, value)
  const isSecret = resolveVercelEnvType(key, { value }) === 'sensitive'
  return {
    key,
    is_secret: isSecret,
    scopes: isSecret ? (['functions', 'runtime'] as const) : (['builds', 'functions', 'runtime'] as const),
    values: [{ value, context }],
  }
}
`
}

export const DEEPSEC_GITIGNORE_ENTRY = '.deepsec/'
export const DEEPSEC_DEFAULT_MAX_COST_USD = 10
export const DEEPSEC_DEFAULT_MAX_DURATION = '30m'
export const DEEPSEC_RECOMMENDED_SCRIPT =
  'pnpm dlx deepsec init --max-cost-usd 10 --max-duration 30m'

export type DeepsecAgentBackend = 'claude' | 'codex'
export type DeepsecModelAuthMode = 'gateway' | 'direct' | 'local'
export type DeepsecDiffScope = 'working' | 'staged' | 'branch'

export interface DeepsecInitCommandOptions {
  readonly packageManager?: 'pnpm' | 'npm'
  readonly maxCostUsd?: number
  readonly maxDuration?: string
  readonly agent?: DeepsecAgentBackend
  readonly modelAuth?: DeepsecModelAuthMode
  readonly diff?: DeepsecDiffScope
  readonly headless?: boolean
}

const DEEPSEC_DURATION_RE = /^[1-9]\d{0,3}[mh]$/
const DEEPSEC_AGENTS: ReadonlySet<string> = new Set(['claude', 'codex'])
const DEEPSEC_MODEL_AUTHS: ReadonlySet<string> = new Set(['gateway', 'direct', 'local'])
const DEEPSEC_DIFF_FLAGS: Readonly<Record<DeepsecDiffScope, string>> = {
  working: '--diff-working',
  staged: '--diff-staged',
  branch: '--diff',
}

export interface DeepsecInitCommandResult {
  readonly command: 'pnpm' | 'npx'
  readonly args: string[]
}

/**
 * Builds validated, shell-free argv for invoking Vercel Labs Deepsec (`deepsec init`)
 * with mandatory cost and duration guardrails.
 */
export function buildDeepsecInitCommandArgs(
  options: DeepsecInitCommandOptions = {}
): DeepsecInitCommandResult {
  const pm = options.packageManager ?? 'pnpm'
  if (pm !== 'pnpm' && pm !== 'npm') {
    throw new Error(`Unsupported packageManager '${String(pm)}' for deepsec; expected 'pnpm' or 'npm'.`)
  }
  const maxCostUsd = options.maxCostUsd ?? DEEPSEC_DEFAULT_MAX_COST_USD
  if (typeof maxCostUsd !== 'number' || !Number.isFinite(maxCostUsd) || maxCostUsd <= 0 || maxCostUsd > 1000) {
    throw new Error(
      `Invalid Deepsec --max-cost-usd '${String(maxCostUsd)}': must be a finite number > 0 and <= 1000.`
    )
  }
  const maxDuration = String(options.maxDuration ?? DEEPSEC_DEFAULT_MAX_DURATION).trim()
  if (!DEEPSEC_DURATION_RE.test(maxDuration)) {
    throw new Error(
      `Invalid Deepsec --max-duration '${maxDuration}': expected format like '30m' or '2h'.`
    )
  }
  if (options.agent !== undefined && !DEEPSEC_AGENTS.has(options.agent)) {
    throw new Error(`Invalid Deepsec --agent '${String(options.agent)}': expected 'claude' or 'codex'.`)
  }
  if (options.modelAuth !== undefined && !DEEPSEC_MODEL_AUTHS.has(options.modelAuth)) {
    throw new Error(
      `Invalid Deepsec --model-auth '${String(options.modelAuth)}': expected 'gateway', 'direct', or 'local'.`
    )
  }
  if (options.diff !== undefined && !(options.diff in DEEPSEC_DIFF_FLAGS)) {
    throw new Error(
      `Invalid Deepsec diff scope '${String(options.diff)}': expected 'working', 'staged', or 'branch'.`
    )
  }

  const command: 'pnpm' | 'npx' = pm === 'npm' ? 'npx' : 'pnpm'
  const args: string[] = [
    ...(pm === 'npm' ? ['deepsec', 'init'] : ['dlx', 'deepsec', 'init']),
    '--max-cost-usd',
    String(maxCostUsd),
    '--max-duration',
    maxDuration,
  ]
  if (options.agent) {
    args.push('--agent', options.agent)
  }
  if (options.modelAuth) {
    args.push('--model-auth', options.modelAuth)
  }
  if (options.diff) {
    args.push(DEEPSEC_DIFF_FLAGS[options.diff])
  }
  if (options.headless) {
    args.push('--headless')
  }
  return { command, args }
}
