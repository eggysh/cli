/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { spawnSync } from 'node:child_process'
import { randomBytes, randomUUID, scryptSync } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { isIP } from 'node:net'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  BACKOFFICE_PLAIN_ENV_KEYS,
  generateBackofficeBootstrapPassword,
  resolveTailscaleOAuthCredentialsFromEnv,
  verifyTailscaleControlPlaneAccess
} from '../blueprints/backoffice-scaffold.js'
import { stampEggyGeneratedFileHeader } from '../blueprints/generated-header.js'
import {
  assertNoClientExposedSecret,
  buildDeepsecInitCommandArgs,
  DEEPSEC_DEFAULT_MAX_COST_USD,
  DEEPSEC_DEFAULT_MAX_DURATION,
  DEEPSEC_GITIGNORE_ENTRY,
  isPublicClientEnvKey,
  isSecretOrSensitiveEnvKey,
  PUBLIC_PLAIN_ENV_KEYS,
  resolveVercelEnvType,
  upsertVercelEnvVarPrivate,
  validateSafeVercelApiBase,
  type DeepsecAgentBackend,
  type DeepsecDiffScope,
  type DeepsecModelAuthMode,
  type VercelEnvVarType
} from '../blueprints/secret-env-policy.js'
import {
  buildBackendMauDeployWorkflowYaml,
  buildBackendMauJsonContent,
  buildBackendVercelDeployWorkflowYaml,
  buildBackendVercelJsonContent,
  buildNestJsMauGuideMarkdown,
  buildStandardVercelGitDeploymentEnabled,
  buildVercelDeploymentGuideMarkdown,
  validateBackendConfiguration
} from '../backend-preset.js'
import { defaultExecRunner, type ExecRunner } from '../git.js'
import {
  assertPublicDnsResolution,
  createGitHubClient,
  inspectRemoteRepositoryProtection,
  isLoopbackHostname
} from '../github.js'
import { resolveFourStageCustomDomains } from '../eggy-preset-token.js'
import type { Prompter } from '../prompts.js'

const NATIVE_FETCH = globalThis.fetch
import {
  deriveRootDomain,
  isPlaceholderExampleDomain,
  isSslipOrMagicIpDomain,
  normalizeUserRootDomain,
  openCoolifyUrlInBrowser,
  validateCoolifyBranchName,
  validateCoolifyDomain,
  validateCoolifyRepoSlug
} from './coolify.js'
import { parseGitHubRepoFromRemoteUrl } from './push.js'

export const VERCEL_DB_PROVIDERS = ['supabase', 'neon', 'mongodb-atlas', 'none'] as const
export type VercelDatabaseProvider = (typeof VERCEL_DB_PROVIDERS)[number]

const PROJECT_NAME_RE = /^[a-z0-9](?:[a-z0-9._-]{0,98}[a-z0-9])?$/

export interface VercelThirdPartyReadiness {
  vercelApiVerified: boolean
  vercelAccountHandle: string | null
  vercelProjectCreatedOrLinked: boolean
  vercelProjectId: string | null
  vercelOrgId: string | null
  databaseProvider: VercelDatabaseProvider
  supabaseVerified: boolean
  neonVerified: boolean
  mongodbAtlasConfigured: boolean
  databaseConfigured: boolean
  nestjsDevtoolsEnabled: boolean
  nestjsObserveEnabled: boolean
  nestjsMauEnabled: boolean
  dockerVerified: boolean
  aiProvidersConfigured: string[]
  messagingProvidersConfigured: string[]
  pmProvidersConfigured: string[]
  upstashRedisVerified: boolean
  queueConfigured: boolean
  resendVerified: boolean
  sentryConfigured: boolean
  otelConfigured: boolean
  betterStackMonitorCreated: boolean
  turnstileConfigured: boolean
  r2Configured: boolean
  cloudflareDnsSynced: string[]
  analyticsConfigured: boolean
  billingConfigured: boolean
  oauthConfigured: boolean
  authSecretGenerated: boolean
  backofficeDetected: boolean
  backofficeTailscaleVerified: boolean
  backofficeTailscaleConnectedDevices: number
  backofficeOwnerBootstrapped: boolean
  backofficeOwnerEmailDelivered: boolean
  syncedVercelEnvKeys: string[]
  syncedGitHubSecrets: string[]
}

export interface VercelWorkflowOptions {
  cwd?: string
  repo?: string
  mainBranch?: string
  projectName?: string
  team?: string
  dbProvider?: string
  userDomain?: string
  appDomain?: string
  nestjsDevtools?: boolean
  nestjsObserve?: boolean
  nestjsMau?: boolean
  dedupeBuilds?: boolean
  backoffice?: boolean
  isolateProductionSecrets?: boolean
  scaffoldOnly?: boolean
  fallbackToScaffoldWhenNoToken?: boolean
  dryRun?: boolean
  openBrowser?: boolean
  yes?: boolean
  timeoutMs?: number
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  prompter?: Prompter
  fetchFn?: typeof fetch
  platform?: NodeJS.Platform
  log?: (line: string) => void
}

export interface VercelWorkflowResult {
  mode: 'dry-run' | 'scaffold-only' | 'provisioned'
  repository: string | null
  mainBranch: string
  projectName: string
  teamId: string | null
  domains: {
    userDomain: string | null
    appDomain: string
    devDomain: string
    stgDomain: string
    hotDomain: string
    deploymentUrl: string
    vercelDashboardUrl: string
    customDomainConfigured: boolean
    zeroDomainFallback: boolean
  }
  writtenFiles: string[]
  browserOpened: boolean
  browserOpenedUrl: string | null
  tokenSetupUrl?: string
  warnings: string[]
  thirdPartyReadiness: VercelThirdPartyReadiness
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
    'SUPABASE_ACCESS_TOKEN',
    'NEON_API_KEY',
    'RESEND_API_KEY',
    'CLOUDFLARE_API_TOKEN',
    'DIGITALOCEAN_ACCESS_TOKEN',
    'HCLOUD_TOKEN'
  ]) {
    delete clean[key]
  }
  return clean
}

/**
 * Validates `UPSTASH_REDIS_REST_URL` before sending `Authorization: Bearer <UPSTASH_REDIS_REST_TOKEN>`
 * so untrusted env values cannot trigger SSRF or exfiltrate bearer tokens to plaintext HTTP or
 * private/loopback/cloud-metadata IP ranges.
 */
const STRICT_UPSTASH_FQDN_RE =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

export function validateSafeUpstashRestUrl(raw: string): string {
  const rawTrimmed = String(raw ?? '').trim()
  let end = rawTrimmed.length
  while (end > 0 && rawTrimmed.charCodeAt(end - 1) === 47) end -= 1
  const trimmed = rawTrimmed.slice(0, end)
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new CliError(
      `Invalid UPSTASH_REDIS_REST_URL '${raw}'. Expected a valid HTTPS endpoint (e.g. 'https://<endpoint>.upstash.io').`
    )
  }
  if (parsed.protocol !== 'https:') {
    throw new CliError(
      `Insecure UPSTASH_REDIS_REST_URL '${raw}': HTTPS is strictly required before transmitting UPSTASH_REDIS_REST_TOKEN.`
    )
  }
  if (parsed.username || parsed.password) {
    throw new CliError('UPSTASH_REDIS_REST_URL must not embed URL credentials.')
  }
  if (parsed.search || parsed.hash) {
    throw new CliError('UPSTASH_REDIS_REST_URL must not contain query parameters or fragments.')
  }
  const bareHost = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (
    !bareHost ||
    isIP(bareHost) !== 0 ||
    !STRICT_UPSTASH_FQDN_RE.test(bareHost) ||
    bareHost === 'localhost' ||
    bareHost === 'metadata.google.internal' ||
    bareHost.endsWith('.localhost') ||
    bareHost.endsWith('.local') ||
    bareHost.endsWith('.internal') ||
    isSslipOrMagicIpDomain(bareHost)
  ) {
    throw new CliError(
      `Unsafe UPSTASH_REDIS_REST_URL host '${bareHost}': private, loopback, IP-literal, and metadata endpoints are forbidden.`
    )
  }
  const cleanPath = stripTrailingSlashes(parsed.pathname)
  return `${parsed.origin}${cleanPath}`
}

function stripTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1
  }
  return value.slice(0, end)
}

export function buildZeroDomainVercelEnvHost(baseProjectSlug: string, suffix: string): string {
  const cleanSuffix =
    String(suffix ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'env'
  const cleanBase =
    String(baseProjectSlug ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '') || 'my-app'
  const maxBaseLen = Math.max(1, 63 - cleanSuffix.length - 1)
  const clampedBase = cleanBase.slice(0, maxBaseLen).replace(/-+$/g, '') || 'app'
  return `${clampedBase}-${cleanSuffix}.vercel.app`
}

export function validateVercelProjectName(raw: string): string {
  const clean = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!clean || clean.includes('..') || !PROJECT_NAME_RE.test(clean)) {
    throw new CliError(
      `Invalid Vercel project name '${raw}'. Use 1-100 lowercase alphanumeric, '.', '_', or '-' characters.`
    )
  }
  return clean
}

function assertSafeVercelDbProvider(raw: string | undefined): VercelDatabaseProvider {
  if (!raw || !raw.trim()) return 'supabase'
  const clean = raw.trim().toLowerCase()
  if (
    clean === 'supabase' ||
    clean === 'neon' ||
    clean === 'mongodb-atlas' ||
    clean === 'none'
  ) {
    return clean
  }
  throw new CliError(
    `Invalid --db-provider '${raw}'. Supported values: ${VERCEL_DB_PROVIDERS.join(', ')}.`
  )
}

function isPathSymbolicLink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink()
  } catch {
    return false
  }
}

export function writeSafeWorkspaceFile(rootDir: string, relPath: string, content: string): string {
  const resolvedRoot = resolve(rootDir)
  const fullPath = resolve(resolvedRoot, relPath)
  if (isPathSymbolicLink(resolvedRoot)) {
    throw new CliError(`Refusing to write inside symlinked workspace root: '${rootDir}'.`)
  }
  const lexRel = relative(resolvedRoot, fullPath)
  if (lexRel.startsWith('..') || isAbsolute(lexRel)) {
    throw new CliError(`Refusing to write outside workspace root: '${relPath}'.`)
  }
  const realRoot = existsSync(resolvedRoot) ? realpathSync(resolvedRoot) : resolvedRoot
  let cur = fullPath
  while (cur !== resolvedRoot) {
    if (isPathSymbolicLink(cur)) {
      throw new CliError(`Refusing to write '${relPath}' through a symlink outside workspace root.`)
    }
    const next = dirname(cur)
    if (next === cur) break
    cur = next
  }
  let probe = fullPath
  while (!existsSync(probe)) {
    const next = dirname(probe)
    if (next === probe) break
    probe = next
  }
  const existingReal = existsSync(probe) ? realpathSync(probe) : probe
  const existingRel = relative(realRoot, existingReal)
  if (existingRel.startsWith('..') || isAbsolute(existingRel)) {
    throw new CliError(`Refusing to write '${relPath}' through a symlink outside workspace root.`)
  }
  const parent = dirname(fullPath)
  mkdirSync(parent, { recursive: true })
  const realParent = realpathSync(parent)
  if (
    realParent !== realRoot &&
    !realParent.startsWith(`${realRoot}/`) &&
    !realParent.startsWith(`${realRoot}\\`)
  ) {
    throw new CliError(`Refusing to write '${relPath}' through a symlink outside workspace root.`)
  }
  let detectedLicense = 'MIT'
  try {
    const pkgPath = join(resolvedRoot, 'package.json')
    if (existsSync(pkgPath)) {
      const parsedPkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { license?: unknown }
      if (typeof parsedPkg.license === 'string' && parsedPkg.license.trim()) {
        detectedLicense = parsedPkg.license.trim()
      }
    }
  } catch {
    // Fallback to MIT if package.json is absent or invalid
  }
  const stamped = stampEggyGeneratedFileHeader(relPath, content, { license: detectedLicense })
  const tmpPath = `${fullPath}.eggy-tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  writeFileSync(tmpPath, stamped, 'utf8')
  renameSync(tmpPath, fullPath)
  return relPath
}

const VALID_SCRYPT_HASH_RE = /^scrypt\$\d+\$\d+\$\d+\$[0-9a-f]{16,}\$[0-9a-f]{64,}$/i

export function assertSafeWorkspaceSecretFile(workspaceRoot: string, targetPath: string): void {
  const absRoot = resolve(workspaceRoot)
  const absTarget = resolve(targetPath)
  if (isPathSymbolicLink(absRoot)) {
    throw new CliError(`Refusing to write secret file inside symlinked workspace '${workspaceRoot}'.`)
  }
  const lexRel = relative(absRoot, absTarget)
  if (lexRel.startsWith('..') || isAbsolute(lexRel)) {
    throw new CliError(`Secret file '${targetPath}' escapes workspace root '${workspaceRoot}'.`)
  }
  const rootReal = existsSync(absRoot) ? realpathSync(absRoot) : absRoot
  let cur = absTarget
  while (cur !== absRoot) {
    if (isPathSymbolicLink(cur)) {
      throw new CliError(`Refusing to write secret file through symbolic link '${cur}'.`)
    }
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  let probe = absTarget
  while (!existsSync(probe)) {
    const parent = dirname(probe)
    if (parent === probe) break
    probe = parent
  }
  const existingReal = existsSync(probe) ? realpathSync(probe) : probe
  const rel = relative(rootReal, existingReal)
  if (rel.startsWith('..') || isAbsolute(rel) || (rel !== '' && resolve(rootReal, rel) !== existingReal)) {
    throw new CliError(`Secret file '${targetPath}' escapes workspace root '${workspaceRoot}'.`)
  }
}

export function writeAtomicSecretFile0600(
  targetPath: string,
  content: string,
  workspaceRoot?: string
): void {
  const absTarget = resolve(targetPath)
  if (workspaceRoot) {
    assertSafeWorkspaceSecretFile(workspaceRoot, absTarget)
  } else {
    if (isPathSymbolicLink(absTarget) || isPathSymbolicLink(dirname(absTarget))) {
      throw new CliError(`Refusing to write secret file through symbolic link '${targetPath}'.`)
    }
    let probe = absTarget
    while (!existsSync(probe) || isPathSymbolicLink(probe)) {
      if (isPathSymbolicLink(probe)) {
        throw new CliError(`Refusing to write secret file through symbolic link '${probe}'.`)
      }
      const parent = dirname(probe)
      if (parent === probe) break
      probe = parent
    }
  }
  mkdirSync(dirname(absTarget), { recursive: true })
  if (isPathSymbolicLink(absTarget) || isPathSymbolicLink(dirname(absTarget))) {
    throw new CliError(`Refusing to write secret file through symbolic link '${targetPath}'.`)
  }
  const tmpPath = `${absTarget}.eggy-tmp-${process.pid}-${randomUUID().slice(0, 8)}`
  try {
    writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 })
    chmodSync(tmpPath, 0o600)
    renameSync(tmpPath, absTarget)
    chmodSync(absTarget, 0o600)
  } finally {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath)
    } catch {
      // Best-effort cleanup of temp file
    }
  }
}

function readExistingEggyJsonStageDomainOverrides(
  cwd: string,
  expectedProductionHost: string
): { staging?: string; hotfix?: string; development?: string } {
  const eggyJsonPath = join(cwd, '.github/eggy.json')
  if (!existsSync(eggyJsonPath)) return {}
  try {
    if (lstatSync(eggyJsonPath).isSymbolicLink()) return {}
    const raw = JSON.parse(readFileSync(eggyJsonPath, 'utf8')) as {
      domains?: {
        production?: unknown
        staging?: unknown
        hotfix?: unknown
        development?: unknown
      } | null
    }
    if (!raw?.domains || typeof raw.domains !== 'object' || Array.isArray(raw.domains)) {
      return {}
    }
    const existingProdRaw =
      typeof raw.domains.production === 'string' ? raw.domains.production.trim() : ''
    if (!existingProdRaw) return {}
    const existingProdResolved =
      resolveFourStageCustomDomains(existingProdRaw)?.production ||
      validateCoolifyDomain(existingProdRaw, 'existing production domain')
    if (existingProdResolved.toLowerCase() !== expectedProductionHost.toLowerCase()) {
      return {}
    }
    const safeValidate = (val: unknown, label: string): string | undefined => {
      if (typeof val !== 'string' || !val.trim()) return undefined
      try {
        return validateCoolifyDomain(val.trim(), label)
      } catch {
        return undefined
      }
    }
    return {
      staging: safeValidate(raw.domains.staging, 'existing staging domain'),
      hotfix: safeValidate(raw.domains.hotfix, 'existing hotfix domain'),
      development: safeValidate(raw.domains.development, 'existing development domain')
    }
  } catch {
    return {}
  }
}

function updateEggyJsonVercelDeploymentMetadata(params: {
  cwd: string
  projectName: string
  appDomain: string
  deploymentUrl: string
  customDomains?: {
    production: string
    staging: string
    hotfix: string
    development: string
  } | null
}): void {
  const eggyJsonPath = join(params.cwd, '.github/eggy.json')
  if (!existsSync(eggyJsonPath)) return
  try {
    if (lstatSync(eggyJsonPath).isSymbolicLink()) return
    const raw = JSON.parse(readFileSync(eggyJsonPath, 'utf8')) as Record<string, unknown>
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
    const nextBackend =
      raw.backend && typeof raw.backend === 'object' && !Array.isArray(raw.backend)
        ? { ...(raw.backend as Record<string, unknown>), deployment: 'vercel' }
        : raw.backend
    const updated: Record<string, unknown> = {
      ...raw,
      ...(nextBackend ? { backend: nextBackend } : {}),
      ...(params.customDomains ? { domains: params.customDomains } : {}),
      deployment: {
        provider: 'vercel',
        projectName: params.projectName,
        domain: params.appDomain,
        productionUrl: params.deploymentUrl
      }
    }
    writeSafeWorkspaceFile(params.cwd, '.github/eggy.json', `${JSON.stringify(updated, null, 2)}\n`)
  } catch {
    // Non-fatal if .github/eggy.json contains custom non-standard JSON
  }
}

function detectWorkspaceMetadata(
  cwd: string,
  exec: ExecRunner,
  env: NodeJS.ProcessEnv
): {
  repo: string | null
  mainBranch: string
  devBranch: string
  hotfixBranch: string | null
  monorepo: boolean
  hasBackendApi: boolean
  defaultProjectName: string
} {
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  let repo: string | null = null
  try {
    const remoteUrl = exec('git', ['remote', 'get-url', 'origin'], {
      cwd,
      env: localGitEnv
    }).trim()
    const parsed = parseGitHubRepoFromRemoteUrl(remoteUrl)
    if (parsed) {
      repo = `${parsed.owner}/${parsed.repo}`
    }
  } catch {
    repo = null
  }

  let mainBranch = 'main'
  let devBranch = 'dev'
  let hotfixBranch: string | null = 'hotfix/v*'
  let monorepo = existsSync(join(cwd, 'pnpm-workspace.yaml')) || existsSync(join(cwd, 'apps/api'))
  let hasBackendApi = true
  const eggyJsonPath = join(cwd, '.github/eggy.json')
  if (existsSync(eggyJsonPath)) {
    try {
      if (!lstatSync(eggyJsonPath).isSymbolicLink()) {
        const parsed = JSON.parse(readFileSync(eggyJsonPath, 'utf8')) as {
          mainBranch?: unknown
          devBranch?: unknown
          hotfixBranch?: unknown
          projectType?: unknown
          backend?: { monorepo?: unknown } | null
        }
        if (typeof parsed.mainBranch === 'string' && parsed.mainBranch.trim()) {
          mainBranch = validateCoolifyBranchName(parsed.mainBranch)
        }
        if (typeof parsed.devBranch === 'string' && parsed.devBranch.trim()) {
          devBranch = validateCoolifyBranchName(parsed.devBranch)
        }
        if (parsed.hotfixBranch === null) {
          hotfixBranch = null
        } else if (typeof parsed.hotfixBranch === 'string' && parsed.hotfixBranch.trim()) {
          hotfixBranch = parsed.hotfixBranch.trim()
        }
        if (typeof parsed.backend?.monorepo === 'boolean') {
          monorepo = parsed.backend.monorepo
        }
        if (
          typeof parsed.projectType === 'string' &&
          (parsed.projectType === 'web-frontend' || parsed.projectType === 'github-app') &&
          !parsed.backend &&
          !existsSync(join(cwd, 'apps/api')) &&
          !existsSync(join(cwd, 'nest-cli.json'))
        ) {
          hasBackendApi = false
        }
      }
    } catch {
      // Ignore malformed optional metadata and keep safe defaults
    }
  }

  const fallbackDirName =
    cwd
      .split(/[\\/]/)
      .filter(Boolean)
      .pop() || 'eggy-app'
  const rawBase = repo ? repo.split('/')[1] || fallbackDirName : fallbackDirName
  const defaultProjectName =
    (() => {
      const r = rawBase.toLowerCase().replace(/[^a-z0-9-]+/g, '-')
      let s = 0
      let e = r.length
      while (s < e && r.charCodeAt(s) === 45) s += 1
      while (e > s && r.charCodeAt(e - 1) === 45) e -= 1
      return r.slice(s, e)
    })() || 'eggy-app'

  return { repo, mainBranch, devBranch, hotfixBranch, monorepo, hasBackendApi, defaultProjectName }
}

async function fetchJsonSafe(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{
  reachable: boolean
  ok: boolean
  status: number
  data: Record<string, unknown>
}> {
  try {
    const res = await fetchFn(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs)
    })
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    return { reachable: true, ok: res.ok, status: res.status, data }
  } catch {
    return { reachable: false, ok: false, status: 0, data: {} }
  }
}

async function syncCloudflareVercelCname(params: {
  fetchFn: typeof fetch
  cfToken: string
  zoneIdHint?: string
  fqdn: string
  timeoutMs: number
}): Promise<boolean> {
  const { fetchFn, cfToken, fqdn, timeoutMs } = params
  const headers = {
    Authorization: `Bearer ${cfToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }
  let zoneId = params.zoneIdHint?.trim() || ''
  if (!zoneId) {
    const rootGuess = deriveRootDomain(fqdn)
    const zonesRes = await fetchJsonSafe(
      fetchFn,
      `https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(rootGuess)}&status=active`,
      { headers },
      timeoutMs
    )
    const list = Array.isArray(zonesRes.data.result)
      ? (zonesRes.data.result as Array<{ id?: string }>)
      : []
    zoneId = list[0]?.id || ''
  }
  if (!zoneId) return false

  const existing = await fetchJsonSafe(
    fetchFn,
    `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/dns_records?name=${encodeURIComponent(fqdn)}`,
    { headers },
    timeoutMs
  )
  const records = Array.isArray(existing.data.result)
    ? (existing.data.result as Array<{ id?: string; type?: string }>)
    : []
  const cnameMatch = records.find((r) => r.type === 'CNAME' && r.id)
  const payload = {
    type: 'CNAME',
    name: fqdn,
    content: 'cname.vercel-dns.com',
    ttl: 1,
    proxied: false
  }

  if (cnameMatch?.id) {
    const upd = await fetchJsonSafe(
      fetchFn,
      `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(cnameMatch.id)}`,
      { method: 'PUT', headers, body: JSON.stringify(payload) },
      timeoutMs
    )
    return upd.ok
  }

  const created = await fetchJsonSafe(
    fetchFn,
    `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/dns_records`,
    { method: 'POST', headers, body: JSON.stringify(payload) },
    timeoutMs
  )
  return created.ok
}

export async function runVercelWorkflow(
  options: VercelWorkflowOptions = {}
): Promise<VercelWorkflowResult> {
  const cwd = resolve(options.cwd ?? process.cwd())
  const env = options.env ?? process.env
  const exec = options.exec ?? defaultExecRunner
  const fetchFn = options.fetchFn ?? globalThis.fetch
  const timeoutMs = Math.min(30_000, Math.max(2_000, options.timeoutMs ?? 12_000))
  const log = options.log ?? (() => {})
  const yes = Boolean(options.yes)
  const prompter = options.prompter

  const detected = detectWorkspaceMetadata(cwd, exec, env)
  const repository = options.repo?.trim()
    ? validateCoolifyRepoSlug(options.repo)
    : detected.repo
  const mainBranch = options.mainBranch?.trim()
    ? validateCoolifyBranchName(options.mainBranch)
    : detected.mainBranch
  const devBranch = detected.devBranch
  const hotfixBranch = detected.hotfixBranch

  const repoDerivedName = repository
    ? (repository.split('/')[1] || '')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
    : ''
  let rawProjectName =
    options.projectName?.trim() || repoDerivedName || detected.defaultProjectName
  let dbProvider = assertSafeVercelDbProvider(options.dbProvider)
  let rawUserDomain = options.userDomain?.trim() || ''
  let rawAppDomain = options.appDomain?.trim() || ''
  let nestjsDevtools = options.nestjsDevtools ?? true
  let nestjsObserve = options.nestjsObserve ?? true
  let nestjsMau = Boolean(options.nestjsMau)

  if (!yes && prompter && !options.scaffoldOnly && !options.dryRun) {
    if (!options.projectName) {
      rawProjectName = await prompter.askText({
        label: 'Vercel project name',
        defaultValue: rawProjectName
      })
    }
    if (!options.dbProvider) {
      dbProvider = await prompter.askChoice({
        label: 'Serverless PostgreSQL provider for Vercel',
        choices: VERCEL_DB_PROVIDERS,
        defaultValue: dbProvider
      })
    }
    if (!options.userDomain && !options.appDomain) {
      rawUserDomain = await prompter.askText({
        label: 'Your custom domain (optional — leave blank for free <project>.vercel.app HTTPS)',
        defaultValue: ''
      })
    }
    if (options.nestjsObserve === undefined && options.nestjsDevtools === undefined) {
      const suiteAns = await prompter.askChoice({
        label: 'Enable Official NestJS Devtools & Observe diagnostics',
        choices: ['yes', 'no'] as const,
        defaultValue: 'yes'
      })
      nestjsDevtools = suiteAns === 'yes'
      nestjsObserve = suiteAns === 'yes'
    }
    if (options.nestjsMau === undefined) {
      const mauAns = await prompter.askChoice({
        label: 'Enable Official NestJS Mau Managed Cloud API deployment (.github/workflows/mau-deploy.yml)',
        choices: ['no', 'yes'] as const,
        defaultValue: 'no'
      })
      nestjsMau = mauAns === 'yes'
    }
  }

  const projectName = validateVercelProjectName(rawProjectName)
  const userDomain =
    rawUserDomain && !isPlaceholderExampleDomain(rawUserDomain)
      ? normalizeUserRootDomain(rawUserDomain)
      : null
  const rawCustomAppDomain =
    rawAppDomain && !isPlaceholderExampleDomain(rawAppDomain)
      ? validateCoolifyDomain(rawAppDomain, 'production app domain')
      : userDomain
        ? userDomain
        : null

  const customFourStage = rawCustomAppDomain
    ? resolveFourStageCustomDomains(rawCustomAppDomain)
    : null
  const customAppDomain = customFourStage ? customFourStage.production : rawCustomAppDomain
  const existingStageOverrides = customAppDomain
    ? readExistingEggyJsonStageDomainOverrides(cwd, customAppDomain)
    : {}
  let appDomain = customAppDomain || `${projectName}.vercel.app`
  let deploymentUrl = `https://${appDomain}`
  let resolvedStgDomain = customFourStage
    ? existingStageOverrides.staging || customFourStage.staging
    : buildZeroDomainVercelEnvHost(projectName, 'stg')
  let resolvedHotDomain = customFourStage
    ? existingStageOverrides.hotfix || customFourStage.hotfix
    : buildZeroDomainVercelEnvHost(projectName, 'hot')
  let resolvedDevDomain = customFourStage
    ? existingStageOverrides.development || customFourStage.development
    : buildZeroDomainVercelEnvHost(projectName, 'dev')
  const zeroDomainFallback = !customAppDomain
  const vercelDashboardUrl = `https://vercel.com/dashboard`

  const backendCfg = validateBackendConfiguration({
    monorepo: detected.monorepo,
    database:
      dbProvider === 'none'
        ? 'none'
        : dbProvider === 'mongodb-atlas'
          ? 'mongodb'
          : 'postgres',
    orm: dbProvider === 'none' ? 'none' : 'prisma',
    databaseProvider: dbProvider === 'none' ? 'none' : dbProvider,
    deployment: 'vercel',
    nestjsDevtools,
    nestjsObserve,
    nestjsMau
  })

  const readiness: VercelThirdPartyReadiness = {
    vercelApiVerified: false,
    vercelAccountHandle: null,
    vercelProjectCreatedOrLinked: false,
    vercelProjectId: (env.VERCEL_PROJECT_ID || '').trim() || null,
    vercelOrgId: (options.team || env.VERCEL_ORG_ID || '').trim() || null,
    databaseProvider: dbProvider,
    supabaseVerified: false,
    neonVerified: false,
    mongodbAtlasConfigured: false,
    databaseConfigured: false,
    nestjsDevtoolsEnabled: nestjsDevtools,
    nestjsObserveEnabled: nestjsObserve,
    nestjsMauEnabled: nestjsMau,
    dockerVerified: false,
    aiProvidersConfigured: [],
    messagingProvidersConfigured: [],
    pmProvidersConfigured: [],
    upstashRedisVerified: false,
    queueConfigured: false,
    resendVerified: false,
    sentryConfigured: false,
    otelConfigured: false,
    betterStackMonitorCreated: false,
    turnstileConfigured: false,
    r2Configured: false,
    cloudflareDnsSynced: [],
    analyticsConfigured: false,
    billingConfigured: false,
    oauthConfigured: false,
    authSecretGenerated: false,
    backofficeDetected: false,
    backofficeTailscaleVerified: false,
    backofficeTailscaleConnectedDevices: 0,
    backofficeOwnerBootstrapped: false,
    backofficeOwnerEmailDelivered: false,
    syncedVercelEnvKeys: [],
    syncedGitHubSecrets: []
  }

  const prefix = detected.monorepo ? 'apps/api/' : ''
  const nonBackendVercelJsonPath = detected.monorepo ? 'apps/web/vercel.json' : 'vercel.json'
  const plannedFiles: Array<[string, string]> = [
    ...(detected.hasBackendApi
      ? ([
          [
            `${prefix}vercel.json`,
            buildBackendVercelJsonContent(backendCfg, {
              mainBranch,
              devBranch,
              hotfixBranch,
              dedupeBuilds: Boolean(options.dedupeBuilds)
            })
          ]
        ] as Array<[string, string]>)
      : !existsSync(join(cwd, 'vercel.json')) && !existsSync(join(cwd, nonBackendVercelJsonPath))
        ? ([
            [
              nonBackendVercelJsonPath,
              `${JSON.stringify(
                {
                  $schema: 'https://openapi.vercel.sh/vercel.json',
                  version: 2,
                  git: {
                    deploymentEnabled: buildStandardVercelGitDeploymentEnabled({
                      mainBranch,
                      devBranch,
                      hotfixBranch,
                      dedupeBuilds: Boolean(options.dedupeBuilds)
                    })
                  }
                },
                null,
                2
              )}\n`
            ]
          ] as Array<[string, string]>)
        : []),
    [
      '.github/workflows/vercel-deploy.yml',
      buildBackendVercelDeployWorkflowYaml(mainBranch, devBranch)
    ],
    ['eggy/VERCEL_INTEGRATIONS.md', buildVercelDeploymentGuideMarkdown(projectName, mainBranch)]
  ]
  if (nestjsMau) {
    plannedFiles.push(
      [`${prefix}mau.json`, buildBackendMauJsonContent(backendCfg, projectName)],
      [
        '.github/workflows/mau-deploy.yml',
        buildBackendMauDeployWorkflowYaml(backendCfg, mainBranch)
      ],
      ['eggy/NESTJS_MAU_DEPLOYMENT.md', buildNestJsMauGuideMarkdown(projectName, mainBranch)]
    )
  }

  if (options.dryRun) {
    return {
      mode: 'dry-run',
      repository,
      mainBranch,
      projectName,
      teamId: readiness.vercelOrgId,
      domains: {
        userDomain,
        appDomain,
        devDomain: resolvedDevDomain,
        stgDomain: resolvedStgDomain,
        hotDomain: resolvedHotDomain,
        deploymentUrl,
        vercelDashboardUrl,
        customDomainConfigured: Boolean(customAppDomain),
        zeroDomainFallback
      },
      writtenFiles: plannedFiles.map(([rel]) => rel),
      browserOpened: false,
      browserOpenedUrl: null,
      warnings: [],
      thirdPartyReadiness: readiness
    }
  }

  const warnings: string[] = []
  const writtenFiles: string[] = []
  for (const [relPath, content] of plannedFiles) {
    writtenFiles.push(writeSafeWorkspaceFile(cwd, relPath, content))
  }
  updateEggyJsonVercelDeploymentMetadata({
    cwd,
    projectName,
    appDomain,
    deploymentUrl,
    customDomains: customAppDomain
      ? {
          production: appDomain,
          staging: resolvedStgDomain,
          hotfix: resolvedHotDomain,
          development: resolvedDevDomain
        }
      : null
  })
  log(`Scaffolded ${writtenFiles.length} Vercel & NestJS integration file(s).`)

  if (options.scaffoldOnly) {
    return {
      mode: 'scaffold-only',
      repository,
      mainBranch,
      projectName,
      teamId: readiness.vercelOrgId,
      domains: {
        userDomain,
        appDomain,
        devDomain: resolvedDevDomain,
        stgDomain: resolvedStgDomain,
        hotDomain: resolvedHotDomain,
        deploymentUrl,
        vercelDashboardUrl,
        customDomainConfigured: Boolean(customAppDomain),
        zeroDomainFallback
      },
      writtenFiles,
      browserOpened: false,
      browserOpenedUrl: null,
      tokenSetupUrl: 'https://vercel.com/account/tokens',
      warnings,
      thirdPartyReadiness: readiness
    }
  }

  // Collect & verify credentials from env (or interactive prompt when !yes)
  const askOptionalSecret = async (
    envKey: string,
    label: string,
    tokenUrl?: string
  ): Promise<string> => {
    const fromEnv = (env[envKey] || '').trim()
    if (fromEnv) return fromEnv
    if (!yes && prompter) {
      const urlHint = tokenUrl ? ` — get token: ${tokenUrl}` : ''
      return (
        await prompter.askText({
          label: `${label} (${envKey}${urlHint} — press Enter to skip)`,
          defaultValue: ''
        })
      ).trim()
    }
    return ''
  }

  const vercelToken = await askOptionalSecret(
    'VERCEL_TOKEN',
    'Vercel Access Token',
    'https://vercel.com/account/tokens'
  )
  if (!vercelToken) {
    if (options.fallbackToScaffoldWhenNoToken) {
      warnings.push(
        "VERCEL_TOKEN was not provided — generated Vercel Serverless & CI scaffolding locally. Create a token at https://vercel.com/account/tokens and run 'eggy vercel' anytime to link cloud APIs & GitHub Secrets."
      )
      return {
        mode: 'scaffold-only',
        repository,
        mainBranch,
        projectName,
        teamId: readiness.vercelOrgId,
        domains: {
          userDomain,
          appDomain,
          devDomain: resolvedDevDomain,
          stgDomain: resolvedStgDomain,
          hotDomain: resolvedHotDomain,
          deploymentUrl,
          vercelDashboardUrl,
          customDomainConfigured: Boolean(customAppDomain),
          zeroDomainFallback
        },
        writtenFiles,
        browserOpened: false,
        browserOpenedUrl: null,
        tokenSetupUrl: 'https://vercel.com/account/tokens',
        warnings,
        thirdPartyReadiness: readiness
      }
    }
    throw new CliError(
      "Missing VERCEL_TOKEN. Export VERCEL_TOKEN (from https://vercel.com/account/tokens) or run 'eggy vercel --scaffold-only'."
    )
  }

  // 1. Verify Vercel token & resolve user/team
  const userRes = await fetchJsonSafe(
    fetchFn,
    'https://api.vercel.com/v2/user',
    { headers: { Authorization: `Bearer ${vercelToken}`, Accept: 'application/json' } },
    timeoutMs
  )
  if (!userRes.reachable || !userRes.ok) {
    throw new CliError(
      userRes.reachable
        ? `Vercel REST API rejected VERCEL_TOKEN (HTTP ${userRes.status}).`
        : 'Unable to reach https://api.vercel.com. Verify your network connection.'
    )
  }
  const vercelUser = (userRes.data.user ?? {}) as {
    id?: string
    username?: string
    email?: string
  }
  readiness.vercelApiVerified = true
  readiness.vercelAccountHandle = vercelUser.username || vercelUser.email || 'verified'
  if (!readiness.vercelOrgId && vercelUser.id) {
    readiness.vercelOrgId = vercelUser.id
  }

  const teamParam = options.team?.trim() || (env.VERCEL_ORG_ID || '').trim()
  const teamOnlyQs = teamParam ? `?teamId=${encodeURIComponent(teamParam)}` : ''
  const teamAmpQs = teamParam ? `&teamId=${encodeURIComponent(teamParam)}` : ''

  // 2. Ensure Vercel Project exists
  const projLookup = await fetchJsonSafe(
    fetchFn,
    `https://api.vercel.com/v9/projects/${encodeURIComponent(projectName)}${teamOnlyQs}`,
    { headers: { Authorization: `Bearer ${vercelToken}`, Accept: 'application/json' } },
    timeoutMs
  )
  const projectPreExisted = projLookup.status !== 404
  if (projLookup.status === 404) {
    const createBody: Record<string, unknown> = {
      name: projectName,
      framework: 'nextjs'
    }
    if (repository) {
      createBody.gitRepository = {
        type: 'github',
        repo: repository
      }
    }
    let createProj = await fetchJsonSafe(
      fetchFn,
      `https://api.vercel.com/v10/projects${teamOnlyQs}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${vercelToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(createBody)
      },
      timeoutMs
    )
    // Fallback without gitRepository link if Vercel GitHub App is not installed on repo yet
    if (!createProj.ok && repository) {
      createProj = await fetchJsonSafe(
        fetchFn,
        `https://api.vercel.com/v10/projects${teamOnlyQs}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${vercelToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({ name: projectName, framework: 'nextjs' })
        },
        timeoutMs
      )
    }
    if (!createProj.ok) {
      throw new CliError(
        `Failed to create Vercel project '${projectName}' (HTTP ${createProj.status}).`
      )
    }
    readiness.vercelProjectId =
      typeof createProj.data.id === 'string' ? createProj.data.id : projectName
    readiness.vercelProjectCreatedOrLinked = true
  } else if (projLookup.ok) {
    readiness.vercelProjectId =
      typeof projLookup.data.id === 'string' ? projLookup.data.id : projectName
    readiness.vercelProjectCreatedOrLinked = true
  } else {
    throw new CliError(
      `Failed to query Vercel project '${projectName}' (HTTP ${projLookup.status}).`
    )
  }

  // 3. Build runtime environment variables map across all 3rd-party integrations
  const runtimeEnv = new Map<string, string>()
  runtimeEnv.set('APP_URL', deploymentUrl)
  runtimeEnv.set('NEXT_PUBLIC_APP_URL', deploymentUrl)
  runtimeEnv.set('AUTH_BASE_URL', deploymentUrl)

  const existingAuthSecret = (env.AUTH_SECRET || '').trim()
  if (existingAuthSecret.length >= 32) {
    runtimeEnv.set('AUTH_SECRET', existingAuthSecret)
  } else {
    runtimeEnv.set('AUTH_SECRET', randomBytes(32).toString('base64url'))
    readiness.authSecretGenerated = true
  }

  // Database: Supabase vs Neon
  let databaseUrl = (env.DATABASE_URL || '').trim()
  let directUrl = (env.DIRECT_URL || '').trim()

  if (dbProvider === 'supabase') {
    const supaToken = await askOptionalSecret(
      'SUPABASE_ACCESS_TOKEN',
      'Supabase Personal Access Token',
      'https://supabase.com/dashboard/account/tokens'
    )
    if (supaToken) {
      const supaRes = await fetchJsonSafe(
        fetchFn,
        'https://api.supabase.com/v1/projects',
        { headers: { Authorization: `Bearer ${supaToken}`, Accept: 'application/json' } },
        timeoutMs
      )
      if (supaRes.ok) {
        readiness.supabaseVerified = true
        const list = Array.isArray(supaRes.data)
          ? (supaRes.data as Array<{ id?: string; name?: string }>)
          : []
        const matched =
          list.find((p) => p.id === env.SUPABASE_PROJECT_REF || p.name === projectName) || list[0]
        if (matched?.id) {
          runtimeEnv.set('SUPABASE_PROJECT_REF', matched.id)
          if (!env.NEXT_PUBLIC_SUPABASE_URL) {
            runtimeEnv.set('NEXT_PUBLIC_SUPABASE_URL', `https://${matched.id}.supabase.co`)
          }
        }
      }
    }
    if (!databaseUrl) {
      databaseUrl = await askOptionalSecret('DATABASE_URL', 'Supabase Pooled DATABASE_URL (:6543)')
    }
    if (!directUrl && databaseUrl) {
      directUrl = await askOptionalSecret('DIRECT_URL', 'Supabase Direct DIRECT_URL (:5432)')
    }
    for (const supaKey of [
      'SUPABASE_PROJECT_REF',
      'NEXT_PUBLIC_SUPABASE_URL',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY'
    ]) {
      const val = (env[supaKey] || '').trim()
      if (val) runtimeEnv.set(supaKey, val)
    }
  } else if (dbProvider === 'neon') {
    const neonKey = await askOptionalSecret(
      'NEON_API_KEY',
      'Neon API Key',
      'https://console.neon.tech/app/settings/api-keys'
    )
    let neonProjectId = (env.NEON_PROJECT_ID || '').trim()
    if (neonKey) {
      const neonList = await fetchJsonSafe(
        fetchFn,
        'https://console.neon.tech/api/v2/projects',
        { headers: { Authorization: `Bearer ${neonKey}`, Accept: 'application/json' } },
        timeoutMs
      )
      if (neonList.ok) {
        readiness.neonVerified = true
        const projects = Array.isArray(neonList.data.projects)
          ? (neonList.data.projects as Array<{ id?: string; name?: string }>)
          : []
        let targetProj =
          projects.find((p) => p.id === neonProjectId || p.name === projectName) || projects[0]
        if (!targetProj) {
          const createdNeon = await fetchJsonSafe(
            fetchFn,
            'https://console.neon.tech/api/v2/projects',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${neonKey}`,
                'Content-Type': 'application/json',
                Accept: 'application/json'
              },
              body: JSON.stringify({ project: { name: projectName } })
            },
            timeoutMs
          )
          if (createdNeon.ok) {
            const projObj = (createdNeon.data.project ?? {}) as { id?: string }
            if (projObj.id) targetProj = { id: projObj.id, name: projectName }
            const uris = Array.isArray(createdNeon.data.connection_uris)
              ? (createdNeon.data.connection_uris as Array<{
                  connection_uri?: string
                  pooler_connection_uri?: string
                }>)
              : []
            if (!databaseUrl && (uris[0]?.pooler_connection_uri || uris[0]?.connection_uri)) {
              databaseUrl = uris[0]!.pooler_connection_uri || uris[0]!.connection_uri || ''
            }
            if (!directUrl && uris[0]?.connection_uri) {
              directUrl = uris[0]!.connection_uri || ''
            }
          }
        }
        if (targetProj?.id) {
          neonProjectId = targetProj.id
          runtimeEnv.set('NEON_PROJECT_ID', neonProjectId)
          if (!databaseUrl) {
            const pooledUriRes = await fetchJsonSafe(
              fetchFn,
              `https://console.neon.tech/api/v2/projects/${encodeURIComponent(neonProjectId)}/connection_uri?database_name=neondb&role_name=neondb_owner&pooled=true`,
              { headers: { Authorization: `Bearer ${neonKey}`, Accept: 'application/json' } },
              timeoutMs
            )
            if (pooledUriRes.ok && typeof pooledUriRes.data.uri === 'string') {
              databaseUrl = pooledUriRes.data.uri
            }
            const directUriRes = await fetchJsonSafe(
              fetchFn,
              `https://console.neon.tech/api/v2/projects/${encodeURIComponent(neonProjectId)}/connection_uri?database_name=neondb&role_name=neondb_owner&pooled=false`,
              { headers: { Authorization: `Bearer ${neonKey}`, Accept: 'application/json' } },
              timeoutMs
            )
            if (directUriRes.ok && typeof directUriRes.data.uri === 'string') {
              directUrl = directUriRes.data.uri
            }
          }
        }
      }
    }
    if (!databaseUrl) {
      databaseUrl = await askOptionalSecret('DATABASE_URL', 'Neon Pooled DATABASE_URL (-pooler)')
    }
    if (!directUrl && databaseUrl) {
      directUrl = databaseUrl.replace('-pooler.', '.')
    }
  } else if (dbProvider === 'mongodb-atlas') {
    if (!databaseUrl) {
      databaseUrl = await askOptionalSecret(
        'DATABASE_URL',
        'MongoDB Atlas SRV DATABASE_URL (mongodb+srv://...)'
      )
    }
    if (env.MONGODB_ATLAS_PROJECT_ID?.trim()) {
      runtimeEnv.set('MONGODB_ATLAS_PROJECT_ID', env.MONGODB_ATLAS_PROJECT_ID.trim())
    }
    if (databaseUrl && /^mongodb(?:\+srv)?:\/\//i.test(databaseUrl) && !databaseUrl.includes('[CLUSTER]')) {
      readiness.mongodbAtlasConfigured = true
    }
  }

  if (
    databaseUrl &&
    !databaseUrl.includes('[PROJECT-REF]') &&
    !databaseUrl.includes('[ENDPOINT]') &&
    !databaseUrl.includes('[CLUSTER]')
  ) {
    runtimeEnv.set('DATABASE_URL', databaseUrl)
    if (
      directUrl &&
      !directUrl.includes('[PROJECT-REF]') &&
      !directUrl.includes('[ENDPOINT]') &&
      !directUrl.includes('[CLUSTER]')
    ) {
      runtimeEnv.set('DIRECT_URL', directUrl)
    }
    readiness.databaseConfigured = true
  }

  // Official NestJS Ecosystem: Devtools, Observe & Mau
  if (nestjsDevtools) {
    runtimeEnv.set('NESTJS_DEVTOOLS_ENABLED', 'true')
    runtimeEnv.set('NESTJS_DEVTOOLS_PORT', (env.NESTJS_DEVTOOLS_PORT || '8000').trim() || '8000')
  }
  if (nestjsObserve) {
    runtimeEnv.set('NESTJS_OBSERVE_ENABLED', 'true')
    runtimeEnv.set(
      'NESTJS_OBSERVE_SLOW_THRESHOLD_MS',
      (env.NESTJS_OBSERVE_SLOW_THRESHOLD_MS || '250').trim() || '250'
    )
  }
  const nestDevtoolsApiKey = (env.NESTJS_DEVTOOLS_API_KEY || '').trim()
  if (nestDevtoolsApiKey) {
    runtimeEnv.set('NESTJS_DEVTOOLS_API_KEY', nestDevtoolsApiKey)
  }
  const mauApiKey = nestjsMau ? await askOptionalSecret('MAU_API_KEY', 'NestJS Mau API Key') : (env.MAU_API_KEY || '').trim()

  // Upstash Redis (strict HTTPS + non-private-IP SSRF guard before sending Bearer token)
  const rawUpstashUrl = (env.UPSTASH_REDIS_REST_URL || '').trim()
  const upstashToken = (env.UPSTASH_REDIS_REST_TOKEN || '').trim()
  if (rawUpstashUrl && upstashToken) {
    const upstashUrl = validateSafeUpstashRestUrl(rawUpstashUrl)
    const upstashHost = new URL(upstashUrl).hostname
    if (!isLoopbackHostname(upstashHost) && !options.fetchFn && fetchFn === NATIVE_FETCH) {
      await assertPublicDnsResolution(upstashHost, 'UPSTASH_REDIS_REST_URL')
    }
    runtimeEnv.set('UPSTASH_REDIS_REST_URL', upstashUrl)
    runtimeEnv.set('UPSTASH_REDIS_REST_TOKEN', upstashToken)
    const pingRes = await fetchJsonSafe(
      fetchFn,
      `${upstashUrl}/ping`,
      { headers: { Authorization: `Bearer ${upstashToken}` } },
      timeoutMs
    )
    readiness.upstashRedisVerified = pingRes.ok
  }

  // Queues: QStash / Inngest / Trigger.dev
  for (const qKey of [
    'QSTASH_TOKEN',
    'QSTASH_CURRENT_SIGNING_KEY',
    'QSTASH_NEXT_SIGNING_KEY',
    'INNGEST_EVENT_KEY',
    'INNGEST_SIGNING_KEY',
    'TRIGGER_SECRET_KEY'
  ]) {
    const val = (env[qKey] || '').trim()
    if (val) {
      runtimeEnv.set(qKey, val)
      readiness.queueConfigured = true
    }
  }

  // Resend + Svix
  const resendKey = await askOptionalSecret(
    'RESEND_API_KEY',
    'Resend API Key',
    'https://resend.com/api-keys'
  )
  if (resendKey) {
    runtimeEnv.set('RESEND_API_KEY', resendKey)
    let domainVerifiedInResend = false
    const domRes = await fetchJsonSafe(
      fetchFn,
      'https://api.resend.com/domains',
      { headers: { Authorization: `Bearer ${resendKey}`, Accept: 'application/json' } },
      timeoutMs
    )
    if (domRes.ok) {
      readiness.resendVerified = true
      const list = Array.isArray(domRes.data.data)
        ? (domRes.data.data as Array<{ name?: string; status?: string }>)
        : []
      if (
        customAppDomain &&
        list.some(
          (d) =>
            d.status === 'verified' &&
            d.name &&
            (customAppDomain === d.name || customAppDomain.endsWith(`.${d.name}`))
        )
      ) {
        domainVerifiedInResend = true
      }
    }
    const explicitFrom = (env.RESEND_FROM_EMAIL || '').trim()
    runtimeEnv.set(
      'RESEND_FROM_EMAIL',
      explicitFrom ||
        (domainVerifiedInResend && customAppDomain
          ? `${projectName} <noreply@${customAppDomain}>`
          : `${projectName} <onboarding@resend.dev>`)
    )
    if (env.RESEND_WEBHOOK_SECRET?.trim()) {
      runtimeEnv.set('RESEND_WEBHOOK_SECRET', env.RESEND_WEBHOOK_SECRET.trim())
    }
  }

  // Sentry + OpenTelemetry
  if (env.SENTRY_DSN?.trim()) {
    runtimeEnv.set('SENTRY_DSN', env.SENTRY_DSN.trim())
    runtimeEnv.set(
      'NEXT_PUBLIC_SENTRY_DSN',
      (env.NEXT_PUBLIC_SENTRY_DSN || env.SENTRY_DSN).trim()
    )
    runtimeEnv.set('SENTRY_ENVIRONMENT', 'production')
    readiness.sentryConfigured = true
  }
  if (env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()) {
    runtimeEnv.set('OTEL_EXPORTER_OTLP_ENDPOINT', env.OTEL_EXPORTER_OTLP_ENDPOINT.trim())
    runtimeEnv.set('OTEL_SERVICE_NAME', (env.OTEL_SERVICE_NAME || projectName).trim())
    if (env.OTEL_EXPORTER_OTLP_HEADERS?.trim()) {
      runtimeEnv.set('OTEL_EXPORTER_OTLP_HEADERS', env.OTEL_EXPORTER_OTLP_HEADERS.trim())
    }
    readiness.otelConfigured = true
  }

  // Better Stack Uptime monitor auto-provisioning + Checkly
  const betterStackKey = (env.BETTERSTACK_API_KEY || '').trim()
  if (betterStackKey) {
    const monRes = await fetchJsonSafe(
      fetchFn,
      'https://uptime.betterstack.com/api/v2/monitors',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${betterStackKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          monitor_type: 'status',
          url: `${deploymentUrl}/api/health`,
          pronounceable_name: `${projectName} (Vercel Production)`,
          check_frequency: 180
        })
      },
      timeoutMs
    )
    readiness.betterStackMonitorCreated = monRes.ok || monRes.status === 422
  }
  if (env.BETTERSTACK_STATUS_PAGE_URL?.trim()) {
    runtimeEnv.set('BETTERSTACK_STATUS_PAGE_URL', env.BETTERSTACK_STATUS_PAGE_URL.trim())
  }

  // Turnstile, Cloudflare R2, UploadThing & Cloudflare DNS
  if (env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() && env.TURNSTILE_SECRET_KEY?.trim()) {
    runtimeEnv.set('NEXT_PUBLIC_TURNSTILE_SITE_KEY', env.NEXT_PUBLIC_TURNSTILE_SITE_KEY.trim())
    runtimeEnv.set('TURNSTILE_SECRET_KEY', env.TURNSTILE_SECRET_KEY.trim())
    readiness.turnstileConfigured = true
  }
  if (
    env.R2_ACCOUNT_ID?.trim() &&
    env.R2_ACCESS_KEY_ID?.trim() &&
    env.R2_SECRET_ACCESS_KEY?.trim() &&
    env.R2_BUCKET_NAME?.trim()
  ) {
    runtimeEnv.set('R2_ACCOUNT_ID', env.R2_ACCOUNT_ID.trim())
    runtimeEnv.set('R2_ACCESS_KEY_ID', env.R2_ACCESS_KEY_ID.trim())
    runtimeEnv.set('R2_SECRET_ACCESS_KEY', env.R2_SECRET_ACCESS_KEY.trim())
    runtimeEnv.set('R2_BUCKET_NAME', env.R2_BUCKET_NAME.trim())
    readiness.r2Configured = true
  }
  if (env.UPLOADTHING_TOKEN?.trim()) {
    runtimeEnv.set('UPLOADTHING_TOKEN', env.UPLOADTHING_TOKEN.trim())
  }

  // Analytics: PostHog / Plausible / Vercel Analytics
  if (env.POSTHOG_PROJECT_API_KEY?.trim()) {
    const phHost = (env.POSTHOG_HOST || 'https://us.i.posthog.com').trim()
    runtimeEnv.set('POSTHOG_PROJECT_API_KEY', env.POSTHOG_PROJECT_API_KEY.trim())
    runtimeEnv.set('POSTHOG_HOST', phHost)
    runtimeEnv.set(
      'NEXT_PUBLIC_POSTHOG_KEY',
      (env.NEXT_PUBLIC_POSTHOG_KEY || env.POSTHOG_PROJECT_API_KEY).trim()
    )
    runtimeEnv.set('NEXT_PUBLIC_POSTHOG_HOST', phHost)
    readiness.analyticsConfigured = true
  } else if (env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN?.trim()) {
    runtimeEnv.set('NEXT_PUBLIC_PLAUSIBLE_DOMAIN', env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN.trim())
    readiness.analyticsConfigured = true
  } else {
    runtimeEnv.set('NEXT_PUBLIC_VERCEL_ANALYTICS_ENABLED', 'true')
    readiness.analyticsConfigured = true
  }

  // Billing: Polar.sh / Stripe / Lemon Squeezy
  for (const billKey of [
    'POLAR_ACCESS_TOKEN',
    'POLAR_WEBHOOK_SECRET',
    'POLAR_PRO_PRODUCT_ID',
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
    'STRIPE_PRO_PRICE_ID',
    'LEMONSQUEEZY_API_KEY',
    'LEMONSQUEEZY_WEBHOOK_SECRET',
    'LEMONSQUEEZY_STORE_ID'
  ]) {
    const val = (env[billKey] || '').trim()
    if (val) {
      runtimeEnv.set(billKey, val)
      readiness.billingConfigured = true
    }
  }

  // OAuth (GitHub / Google) & Playwright
  for (const authKey of [
    'GITHUB_CLIENT_ID',
    'GITHUB_CLIENT_SECRET',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET'
  ]) {
    const val = (env[authKey] || '').trim()
    if (val) {
      runtimeEnv.set(authKey, val)
      readiness.oauthConfigured = true
    }
  }

  // AI & Foundation Models: Google Gemini (gemini-4-hydrogen), Anthropic Claude, OpenAI ChatGPT
  const geminiKey = (env.GEMINI_API_KEY || '').trim()
  if (geminiKey) {
    const geminiModel = (env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen'
    if (/^gemini-(?:1\.0|1\.5|2\.0|2\.5)\b/i.test(geminiModel)) {
      throw new CliError(
        `GEMINI_MODEL '${geminiModel}' is deprecated. Use 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-4-argon', or 'gemini-3.5-flash-lite'.`
      )
    }
    await fetchJsonSafe(
      fetchFn,
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
      { headers: { 'x-goog-api-key': geminiKey, Accept: 'application/json' } },
      timeoutMs
    )
    runtimeEnv.set('GEMINI_API_KEY', geminiKey)
    runtimeEnv.set('GEMINI_MODEL', geminiModel)
    readiness.aiProvidersConfigured.push('gemini')
  }

  const claudeKey = (env.ANTHROPIC_API_KEY || '').trim()
  if (claudeKey) {
    await fetchJsonSafe(
      fetchFn,
      'https://api.anthropic.com/v1/models',
      {
        headers: {
          'x-api-key': claudeKey,
          'anthropic-version': '2023-06-01',
          Accept: 'application/json'
        }
      },
      timeoutMs
    )
    runtimeEnv.set('ANTHROPIC_API_KEY', claudeKey)
    runtimeEnv.set(
      'ANTHROPIC_MODEL',
      (env.ANTHROPIC_MODEL || 'claude-sonnet-4-6').trim() || 'claude-sonnet-4-6'
    )
    readiness.aiProvidersConfigured.push('claude')
  }

  const openaiKey = (env.OPENAI_API_KEY || '').trim()
  if (openaiKey) {
    await fetchJsonSafe(
      fetchFn,
      'https://api.openai.com/v1/models',
      { headers: { Authorization: `Bearer ${openaiKey}`, Accept: 'application/json' } },
      timeoutMs
    )
    runtimeEnv.set('OPENAI_API_KEY', openaiKey)
    runtimeEnv.set(
      'OPENAI_MODEL',
      (env.OPENAI_MODEL || 'gpt-4.1-mini').trim() || 'gpt-4.1-mini'
    )
    if (env.OPENAI_ORG_ID?.trim()) {
      runtimeEnv.set('OPENAI_ORG_ID', env.OPENAI_ORG_ID.trim())
    }
    readiness.aiProvidersConfigured.push('chatgpt')
  }

  // Team ChatOps: Slack & Discord
  const slackBotToken = (env.SLACK_BOT_TOKEN || '').trim()
  const slackWebhookUrl = (env.SLACK_WEBHOOK_URL || '').trim()
  if (slackBotToken || slackWebhookUrl) {
    if (slackBotToken) {
      await fetchJsonSafe(
        fetchFn,
        'https://slack.com/api/auth.test',
        { method: 'POST', headers: { Authorization: `Bearer ${slackBotToken}` } },
        timeoutMs
      )
      runtimeEnv.set('SLACK_BOT_TOKEN', slackBotToken)
    }
    if (slackWebhookUrl) runtimeEnv.set('SLACK_WEBHOOK_URL', slackWebhookUrl)
    if (env.SLACK_SIGNING_SECRET?.trim()) {
      runtimeEnv.set('SLACK_SIGNING_SECRET', env.SLACK_SIGNING_SECRET.trim())
    }
    if (env.SLACK_DEFAULT_CHANNEL?.trim()) {
      runtimeEnv.set('SLACK_DEFAULT_CHANNEL', env.SLACK_DEFAULT_CHANNEL.trim())
    }
    if (env.SLACK_OWNER_USER_ID?.trim()) {
      runtimeEnv.set('SLACK_OWNER_USER_ID', env.SLACK_OWNER_USER_ID.trim())
    }
    if (env.SLACK_DEFAULT_CHANNEL_ID?.trim()) {
      runtimeEnv.set('SLACK_DEFAULT_CHANNEL_ID', env.SLACK_DEFAULT_CHANNEL_ID.trim())
    }
    const rawChannelMap = (env.SLACK_CHANNEL_MAP_JSON || '').trim()
    if (rawChannelMap) {
      let normalizedMap = rawChannelMap
      if (normalizedMap.startsWith("'") && normalizedMap.endsWith("'") && normalizedMap.length >= 2) {
        normalizedMap = normalizedMap.slice(1, -1).trim()
      }
      try {
        let parsed: unknown = JSON.parse(normalizedMap)
        if (typeof parsed === 'string') parsed = JSON.parse(parsed)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          runtimeEnv.set('SLACK_CHANNEL_MAP_JSON', JSON.stringify(parsed))
        }
      } catch {
        if (normalizedMap.includes('\\"')) {
          let unwrapped = normalizedMap
          if (unwrapped.startsWith('"') && unwrapped.endsWith('"') && unwrapped.length >= 2) {
            unwrapped = unwrapped.slice(1, -1)
          }
          try {
            const recovered: unknown = JSON.parse(
              unwrapped.replace(/\\"/g, '"').replace(/\\\\/g, '\\')
            )
            if (recovered && typeof recovered === 'object' && !Array.isArray(recovered)) {
              runtimeEnv.set('SLACK_CHANNEL_MAP_JSON', JSON.stringify(recovered))
            }
          } catch {
            // Skip malformed SLACK_CHANNEL_MAP_JSON
          }
        }
      }
    }
    for (const secretKey of [
      'VERCEL_WEBHOOK_SECRET',
      'SENTRY_WEBHOOK_SECRET',
      'BETTERSTACK_WEBHOOK_SECRET',
      'EGGY_SLACK_BRIDGE_SECRET',
    ] as const) {
      const secretVal = (env[secretKey] || '').trim()
      if (secretVal) {
        runtimeEnv.set(secretKey, secretVal)
      }
    }
    readiness.messagingProvidersConfigured.push('slack')
  }

  const discordBotToken = (env.DISCORD_BOT_TOKEN || '').trim()
  const discordWebhookUrl = (env.DISCORD_WEBHOOK_URL || '').trim()
  if (discordBotToken || discordWebhookUrl) {
    if (discordBotToken) runtimeEnv.set('DISCORD_BOT_TOKEN', discordBotToken)
    if (discordWebhookUrl) runtimeEnv.set('DISCORD_WEBHOOK_URL', discordWebhookUrl)
    if (env.DISCORD_PUBLIC_KEY?.trim()) {
      runtimeEnv.set('DISCORD_PUBLIC_KEY', env.DISCORD_PUBLIC_KEY.trim())
    }
    if (env.DISCORD_APPLICATION_ID?.trim()) {
      runtimeEnv.set('DISCORD_APPLICATION_ID', env.DISCORD_APPLICATION_ID.trim())
    }
    readiness.messagingProvidersConfigured.push('discord')
  }

  // Project Management: Linear, Notion, ClickUp, Jira Cloud
  if (env.LINEAR_API_KEY?.trim()) {
    runtimeEnv.set('LINEAR_API_KEY', env.LINEAR_API_KEY.trim())
    if (env.LINEAR_TEAM_KEY?.trim()) runtimeEnv.set('LINEAR_TEAM_KEY', env.LINEAR_TEAM_KEY.trim())
    if (env.LINEAR_WEBHOOK_SECRET?.trim()) {
      runtimeEnv.set('LINEAR_WEBHOOK_SECRET', env.LINEAR_WEBHOOK_SECRET.trim())
    }
    readiness.pmProvidersConfigured.push('linear')
  }
  if (env.NOTION_API_KEY?.trim()) {
    runtimeEnv.set('NOTION_API_KEY', env.NOTION_API_KEY.trim())
    if (env.NOTION_DATABASE_ID?.trim()) {
      runtimeEnv.set('NOTION_DATABASE_ID', env.NOTION_DATABASE_ID.trim())
    }
    readiness.pmProvidersConfigured.push('notion')
  }
  if (env.CLICKUP_API_TOKEN?.trim()) {
    runtimeEnv.set('CLICKUP_API_TOKEN', env.CLICKUP_API_TOKEN.trim())
    if (env.CLICKUP_LIST_ID?.trim()) runtimeEnv.set('CLICKUP_LIST_ID', env.CLICKUP_LIST_ID.trim())
    if (env.CLICKUP_WEBHOOK_SECRET?.trim()) {
      runtimeEnv.set('CLICKUP_WEBHOOK_SECRET', env.CLICKUP_WEBHOOK_SECRET.trim())
    }
    readiness.pmProvidersConfigured.push('clickup')
  }
  if (
    env.JIRA_SITE_URL?.trim() &&
    env.JIRA_USER_EMAIL?.trim() &&
    env.JIRA_API_TOKEN?.trim()
  ) {
    runtimeEnv.set('JIRA_SITE_URL', env.JIRA_SITE_URL.trim())
    runtimeEnv.set('JIRA_USER_EMAIL', env.JIRA_USER_EMAIL.trim())
    runtimeEnv.set('JIRA_API_TOKEN', env.JIRA_API_TOKEN.trim())
    if (env.JIRA_PROJECT_KEY?.trim()) {
      runtimeEnv.set('JIRA_PROJECT_KEY', env.JIRA_PROJECT_KEY.trim())
    }
    readiness.pmProvidersConfigured.push('jira')
  }

  // Docker Hub Container Registry (CI/CD secret sync + live Hub v2 login check)
  const dockerUsername = (env.DOCKERHUB_USERNAME || '').trim()
  const dockerToken = (env.DOCKERHUB_TOKEN || '').trim()
  if (dockerUsername && dockerToken) {
    const dockerLogin = await fetchJsonSafe(
      fetchFn,
      'https://hub.docker.com/v2/users/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username: dockerUsername, password: dockerToken })
      },
      timeoutMs
    )
    readiness.dockerVerified = dockerLogin.ok
  }

  // Backoffice Zero-Trust VPN + $0 Serverless Tailscale Control-Plane + First-Time Owner Bootstrap
  const hasBackofficeWorkspace = existsSync(join(cwd, 'apps', 'backoffice'))
  const resolvedTailscale = (() => {
    try {
      return resolveTailscaleOAuthCredentialsFromEnv(env)
    } catch (err) {
      throw new CliError(err instanceof Error ? err.message : String(err))
    }
  })()
  const backofficeActive =
    options.backoffice !== false &&
    (options.backoffice === true ||
      hasBackofficeWorkspace ||
      resolvedTailscale.authMode !== 'none')

  const backofficeCustomDomain =
    backofficeActive && userDomain ? `backoffice.${userDomain}` : null
  const backofficeUrl = backofficeCustomDomain
    ? `https://${backofficeCustomDomain}`
    : (env.NEXT_PUBLIC_BACKOFFICE_URL || '').trim() || deploymentUrl

  if (backofficeActive) {
    readiness.backofficeDetected = true
    if (resolvedTailscale.authMode !== 'none') {
      const tsCheck = await verifyTailscaleControlPlaneAccess({
        fetchFn,
        tailnet: resolvedTailscale.tailnet,
        oauthClientId: resolvedTailscale.oauthClientId,
        oauthClientSecret: resolvedTailscale.oauthClientSecret,
        apiKey: resolvedTailscale.apiKey,
        timeoutMs
      })
      if (!tsCheck.ok) {
        throw new CliError(
          tsCheck.error ||
            `Tailscale Control-Plane verification failed (HTTP ${tsCheck.status}).`
        )
      }
      readiness.backofficeTailscaleVerified = true
      readiness.backofficeTailscaleConnectedDevices = tsCheck.connectedDevices
      if (tsCheck.connectedDevices === 0) {
        const msg =
          'Tailscale OAuth/API verified, but 0 connected devices are currently online. Open the Tailscale app and click Connect before signing in to Backoffice.'
        warnings.push(msg)
        log(`⚠️  ${msg}`)
      }
      runtimeEnv.set('BACKOFFICE_TAILSCALE_TAILNET', resolvedTailscale.tailnet)
      runtimeEnv.set('BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS', '1')
      if (resolvedTailscale.oauthClientId) {
        runtimeEnv.set('BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID', resolvedTailscale.oauthClientId)
      }
      if (resolvedTailscale.oauthClientSecret) {
        runtimeEnv.set(
          'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
          resolvedTailscale.oauthClientSecret
        )
      }
      if (resolvedTailscale.apiKey) {
        runtimeEnv.set('BACKOFFICE_TAILSCALE_API_KEY', resolvedTailscale.apiKey)
      }
      if (env.BACKOFFICE_TAILSCALE_ALLOWED_USERS?.trim()) {
        runtimeEnv.set(
          'BACKOFFICE_TAILSCALE_ALLOWED_USERS',
          env.BACKOFFICE_TAILSCALE_ALLOWED_USERS.trim()
        )
      }
      if (env.BACKOFFICE_TAILSCALE_ALLOWED_TAGS?.trim()) {
        runtimeEnv.set(
          'BACKOFFICE_TAILSCALE_ALLOWED_TAGS',
          env.BACKOFFICE_TAILSCALE_ALLOWED_TAGS.trim()
        )
      }
      const allowCgnatAsn = (
        env.BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN ||
        env.EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN ||
        ''
      ).trim()
      if (allowCgnatAsn) {
        runtimeEnv.set('BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN', allowCgnatAsn)
      }
      if (env.BACKOFFICE_TAILSCALE_STRICT_EXACT_IP?.trim()) {
        runtimeEnv.set(
          'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
          env.BACKOFFICE_TAILSCALE_STRICT_EXACT_IP.trim()
        )
      }
    }

    const existingVpnSecret = (env.BACKOFFICE_VPN_HEADER_SECRET || '').trim()
    const vpnHeaderSecret =
      existingVpnSecret.length >= 32 ? existingVpnSecret : randomBytes(32).toString('hex')
    const vpnHeaderName =
      (env.BACKOFFICE_VPN_HEADER_NAME || '').trim().toLowerCase() || 'x-backoffice-vpn-token'
    runtimeEnv.set('NEXT_PUBLIC_BACKOFFICE_URL', backofficeUrl)
    runtimeEnv.set('BACKOFFICE_REQUIRE_VPN', (env.BACKOFFICE_REQUIRE_VPN || '1').trim() || '1')
    runtimeEnv.set('BACKOFFICE_VPN_HEADER_NAME', vpnHeaderName)
    runtimeEnv.set('BACKOFFICE_VPN_HEADER_SECRET', vpnHeaderSecret)

    const ownerEmail = (
      env.BACKOFFICE_OWNER_EMAIL ||
      (env.BACKOFFICE_SUPERADMIN_EMAILS || '').split(',')[0] ||
      env.RESEND_INBOUND_FORWARD_TO ||
      ''
    )
      .trim()
      .toLowerCase()

    if (ownerEmail && ownerEmail.includes('@')) {
      runtimeEnv.set('BACKOFFICE_OWNER_EMAIL', ownerEmail)
      const mergedSuperadmins = [
        ...new Set(
          [...(env.BACKOFFICE_SUPERADMIN_EMAILS || '').split(','), ownerEmail]
            .map((entry) => entry.trim().toLowerCase())
            .filter((entry) => entry.includes('@'))
        )
      ]
      runtimeEnv.set('BACKOFFICE_SUPERADMIN_EMAILS', mergedSuperadmins.join(','))
      const decodeBackofficeEnvScalar = (raw: string | undefined): string => {
        const t = String(raw ?? '').trim()
        if (!t) return ''
        if (t.startsWith("'")) {
          const s = t.replace(/'\\''/g, "'")
          const close = s.lastIndexOf("'")
          return (close > 0 ? s.slice(1, close) : s.slice(1)).trim().replace(/\\\$/g, '$')
        }
        if (t.startsWith('"')) {
          let end = -1
          for (let i = 1; i < t.length; i += 1) {
            if (t[i] === '\\') { i += 1; continue }
            if (t[i] === '"') { end = i; break }
          }
          return (end > 0 ? t.slice(1, end) : t.slice(1)).trim().replace(/\\\$/g, '$')
        }
        for (let i = 1; i < t.length; i += 1) {
          if (t[i] === '#' && /\s/.test(t[i - 1]!)) return t.slice(0, i - 1).trim().replace(/\\\$/g, '$')
        }
        return t.replace(/\\\$/g, '$')
      }
      const ownerEnvPath = join(cwd, '.env.backoffice-owner.local')
      assertSafeWorkspaceSecretFile(cwd, ownerEnvPath)
      const rawEnvInput = (env.BACKOFFICE_OWNER_PASSWORD_HASH || '').trim()
      const rawEnvHash = decodeBackofficeEnvScalar(rawEnvInput)
      if (rawEnvInput && !VALID_SCRYPT_HASH_RE.test(rawEnvHash)) {
        throw new CliError("Invalid BACKOFFICE_OWNER_PASSWORD_HASH format. Expected 'scrypt$N$r$p$<hex-salt>$<hex-hash>' (wrap in single quotes in .env files so '$' is not expanded).")
      }
      let existingHash = rawEnvHash
      let existingTotpHex = decodeBackofficeEnvScalar(env.BACKOFFICE_OWNER_TOTP_SECRET_HEX)
      if (!existingHash && existsSync(ownerEnvPath)) {
        let prev = ''
        try { prev = readFileSync(ownerEnvPath, 'utf8') } catch {
          throw new CliError("Existing '.env.backoffice-owner.local' is unreadable. Repair or remove it before provisioning.")
        }
        const hashValues: string[] = []
        const totpValues: string[] = []
        for (const line of prev.split(/\r?\n/)) {
          const trimmed = line.trim()
          if (!trimmed || trimmed.startsWith('#')) continue
          const eq = trimmed.indexOf('=')
          if (eq <= 0) continue
          const key = trimmed.slice(0, eq).trim().replace(/^export\s+/, '')
          const val = trimmed.slice(eq + 1)
          if (key === 'BACKOFFICE_OWNER_PASSWORD_HASH') hashValues.push(val)
          else if (key === 'BACKOFFICE_OWNER_TOTP_SECRET_HEX') totpValues.push(val)
        }
        if (hashValues.length > 1 || totpValues.length > 1) {
          throw new CliError("Duplicate credential assignment in '.env.backoffice-owner.local'. Keep a single valid assignment per key before provisioning.")
        }
        if (hashValues.length === 1) {
          const candidateHash = decodeBackofficeEnvScalar(hashValues[0])
          if (!VALID_SCRYPT_HASH_RE.test(candidateHash)) {
            throw new CliError("Invalid stored BACKOFFICE_OWNER_PASSWORD_HASH in '.env.backoffice-owner.local'. Refusing to overwrite existing Backoffice owner credentials.")
          }
          existingHash = candidateHash
        }
        if (totpValues.length === 1 && decodeBackofficeEnvScalar(totpValues[0])) {
          existingTotpHex = decodeBackofficeEnvScalar(totpValues[0])
        }
      }

      if (!existingHash) {
        const tempPassword = generateBackofficeBootstrapPassword(24)
        const saltBuf = randomBytes(16)
        const derived = scryptSync(tempPassword, saltBuf, 64, {
          N: 16384,
          r: 8,
          p: 1,
          maxmem: 32 * 1024 * 1024
        }).toString('hex')
        existingHash = `scrypt$16384$8$1$${saltBuf.toString('hex')}$${derived}`
        existingTotpHex = existingTotpHex || randomBytes(20).toString('hex')
        const totpIssuer = `${projectName} Backoffice`

        const staffStorePath = join(cwd, '.eggy-backoffice-staff.json')
        assertSafeWorkspaceSecretFile(cwd, staffStorePath)
        let existingStaff: Array<Record<string, unknown>> = []
        let existingRemovedIds: string[] = []
        let existingRevokedBefore: Record<string, number> = {}
        let existingRevokedSids: string[] = []
        if (existsSync(staffStorePath)) {
          try {
            const parsed = JSON.parse(readFileSync(staffStorePath, 'utf8')) as
              | Record<string, unknown>
              | Array<Record<string, unknown>>
            let rawStaff: Array<Record<string, unknown>> = []
            if (Array.isArray(parsed)) {
              rawStaff = parsed.filter((item) => Boolean(item && typeof item === 'object'))
            } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.staff)) {
              rawStaff = (parsed.staff as Array<Record<string, unknown>>).filter((item) =>
                Boolean(item && typeof item === 'object')
              )
              if (Array.isArray(parsed.removedStaffIds)) {
                existingRemovedIds = parsed.removedStaffIds.filter(
                  (id): id is string => typeof id === 'string' && id.length > 0
                )
              }
              if (parsed.revokedStaffBefore && typeof parsed.revokedStaffBefore === 'object') {
                existingRevokedBefore = parsed.revokedStaffBefore as Record<string, number>
              }
              if (Array.isArray(parsed.revokedSessionIds)) {
                existingRevokedSids = parsed.revokedSessionIds.filter(
                  (sid): sid is string => typeof sid === 'string' && sid.length > 0
                )
              }
            } else if (parsed && typeof parsed === 'object' && typeof parsed.email === 'string') {
              rawStaff = [parsed]
            }
            const usedStaffIds = new Set(
              rawStaff
                .filter((item) => typeof item.id === 'string' && item.id.trim().length > 0)
                .map((item) => String(item.id).trim())
            )
            let nextGeneratedStaffNum = 1
            existingStaff = rawStaff.map((item) => {
              if (typeof item.id === 'string' && item.id.trim().length > 0) return item
              let id = `bo_staff_${nextGeneratedStaffNum}`
              while (usedStaffIds.has(id)) {
                nextGeneratedStaffNum += 1
                id = `bo_staff_${nextGeneratedStaffNum}`
              }
              nextGeneratedStaffNum += 1
              usedStaffIds.add(id)
              return { ...item, id }
            })
          } catch {
            throw new Error(
              'Existing staff store is unreadable. Repair or move .eggy-backoffice-staff.json before provisioning.'
            )
          }
        }
        const emailIdx = existingStaff.findIndex(
          (item) => String(item.email || '').toLowerCase() === ownerEmail
        )
        const ownerIdx =
          emailIdx >= 0
            ? emailIdx
            : existingStaff.findIndex((item) => item.id === 'bo_owner_01')
        const resolvedOwnerId =
          ownerIdx >= 0 &&
          typeof existingStaff[ownerIdx]?.id === 'string' &&
          String(existingStaff[ownerIdx]!.id).trim()
            ? String(existingStaff[ownerIdx]!.id)
            : 'bo_owner_01'
        const staffRecord = {
          id: resolvedOwnerId,
          name: 'Project Owner',
          username: 'owner',
          email: ownerEmail,
          role: 'superadmin',
          passwordHash: existingHash,
          mustChangePassword: true,
          totpEnabled: false,
          totpIssuer,
          totpSecretHex: existingTotpHex,
          recoveryCodeHashes: [],
          passkeys: [],
          phoneE164: '',
          verifiedPhoneChannels: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
        const nextStaff = [...existingStaff]
        if (ownerIdx >= 0) nextStaff[ownerIdx] = staffRecord
        else nextStaff.unshift(staffRecord)
        const nextSnapshot = {
          staff: nextStaff,
          removedStaffIds: existingRemovedIds.filter((id) => id !== staffRecord.id),
          revokedStaffBefore: existingRevokedBefore,
          revokedSessionIds: existingRevokedSids
        }
        writeAtomicSecretFile0600(staffStorePath, `${JSON.stringify(nextSnapshot, null, 2)}\n`, cwd)
        chmodSync(staffStorePath, 0o600)

        const ownerPayload = [
          '# Generated by Eggy CLI Backoffice Provisioner (chmod 0600, gitignored)',
          '# Delete this file after completing your 4-step Backoffice security onboarding.',
          `BACKOFFICE_URL=${backofficeUrl}`,
          `BACKOFFICE_OWNER_EMAIL=${ownerEmail}`,
          `BACKOFFICE_OWNER_TEMP_PASSWORD=${tempPassword}`,
          `BACKOFFICE_OWNER_PASSWORD_HASH='${existingHash}'`,
          `BACKOFFICE_OWNER_TOTP_SECRET_HEX=${existingTotpHex}`,
          `BACKOFFICE_TOTP_ISSUER=${totpIssuer}`,
          `BACKOFFICE_VPN_HEADER_SECRET=${vpnHeaderSecret}`,
          ''
        ].join('\n')
        writeAtomicSecretFile0600(ownerEnvPath, ownerPayload, cwd)
        readiness.backofficeOwnerBootstrapped = true

        const resendApiKeyForOwner = (env.RESEND_API_KEY || '').trim()
        const resendFromForOwner =
          (env.RESEND_FROM_EMAIL || env.AUTH_EMAIL_FROM || '').trim() ||
          runtimeEnv.get('RESEND_FROM_EMAIL') ||
          ''
        if (resendApiKeyForOwner && resendFromForOwner && !ownerEmail.endsWith('.example')) {
          const emailRes = await fetchJsonSafe(
            fetchFn,
            'https://api.resend.com/emails',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${resendApiKeyForOwner}`,
                'Content-Type': 'application/json',
                Accept: 'application/json'
              },
              body: JSON.stringify({
                from: resendFromForOwner,
                to: [ownerEmail],
                subject: `[Action Required] ${totpIssuer} — First-Time Owner Access & 4-Step Security Setup`,
                headers: {
                  Importance: 'high',
                  Priority: 'urgent',
                  'X-Priority': '1 (Highest)',
                  'X-MSMail-Priority': 'High',
                  'X-Entity-Ref-ID': randomUUID()
                },
                text: [
                  `${totpIssuer} — First-Time Owner Access`,
                  `Login URL (VPN Required): ${stripTrailingSlashes(backofficeUrl)}/login`,
                  `Owner Email             : ${ownerEmail}`,
                  'One-Time Bootstrap Pass : Stored locally in .env.backoffice-owner.local (chmod 0600 on your provisioning workstation; never transmitted via email).',
                  'Connect Tailscale before signing in, then complete the 4-step security setup (Change Password -> 3-Channel Phone OTP -> 2FA TOTP -> Passkey).'
                ].join('\n')
              })
            },
            timeoutMs
          ).catch(() => null)
          readiness.backofficeOwnerEmailDelivered = Boolean(emailRes?.ok)
        }
      } else {
        readiness.backofficeOwnerBootstrapped = true
      }

      if (existingHash.startsWith('scrypt$')) {
        runtimeEnv.set('BACKOFFICE_OWNER_PASSWORD_HASH', existingHash)
      }
      if (existingTotpHex) {
        runtimeEnv.set('BACKOFFICE_OWNER_TOTP_SECRET_HEX', existingTotpHex)
      }
    }
  }

  // 4. Push all runtime env vars to Vercel REST API v10 (never hardcode static baseline 0.0.1 APP_VERSION; version auto-resolves from Git/Vercel metadata)
  const explicitAppVer = (env.APP_VERSION || '').trim()
  if (explicitAppVer && explicitAppVer !== '0.0.1' && explicitAppVer !== 'v0.0.1' && !runtimeEnv.has('APP_VERSION')) {
    runtimeEnv.set('APP_VERSION', explicitAppVer)
  }
  const explicitPublicAppVer = (env.NEXT_PUBLIC_APP_VERSION || '').trim()
  if (
    explicitPublicAppVer &&
    explicitPublicAppVer !== '0.0.1' &&
    explicitPublicAppVer !== 'v0.0.1' &&
    !runtimeEnv.has('NEXT_PUBLIC_APP_VERSION')
  ) {
    runtimeEnv.set('NEXT_PUBLIC_APP_VERSION', explicitPublicAppVer)
  }
  const targetProjectRef = readiness.vercelProjectId || projectName
  const mergedExplicitPlainKeys = new Set<string>([
    ...PUBLIC_PLAIN_ENV_KEYS,
    ...BACKOFFICE_PLAIN_ENV_KEYS
  ])
  const OWNER_PRODUCTION_ONLY_SECRET_KEYS = new Set<string>([
    'BACKOFFICE_OWNER_PASSWORD_HASH',
    'BACKOFFICE_OWNER_TOTP_SECRET_HEX',
    'BACKOFFICE_VPN_HEADER_SECRET',
    'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
    'BACKOFFICE_TAILSCALE_API_KEY'
  ])
  const orderedRuntimeEntries = [
    ...[...runtimeEnv.entries()].filter(([k]) => !OWNER_PRODUCTION_ONLY_SECRET_KEYS.has(k)),
    ...[...runtimeEnv.entries()].filter(([k]) => OWNER_PRODUCTION_ONLY_SECRET_KEYS.has(k))
  ]
  const isolatedProdSecretKeys = new Set<string>()
  for (const [key, value] of orderedRuntimeEntries) {
    const isOwnerProdOnly = OWNER_PRODUCTION_ONLY_SECRET_KEYS.has(key)
    const isIsolatedProdSecret =
      isOwnerProdOnly ||
      (Boolean(options.isolateProductionSecrets) &&
        resolveVercelEnvType(key, {
          value,
          explicitPlainKeys: mergedExplicitPlainKeys
        }) === 'sensitive')
    if (isIsolatedProdSecret) {
      isolatedProdSecretKeys.add(key)
    }
    const upsertRes = await upsertVercelEnvVarPrivate({
      fetchFn,
      token: vercelToken,
      projectRef: targetProjectRef,
      teamId: readiness.vercelOrgId || teamParam || undefined,
      key,
      value,
      targets: isIsolatedProdSecret ? ['production'] : ['production', 'preview'],
      explicitPlainKeys: mergedExplicitPlainKeys,
      timeoutMs
    })
    if (!upsertRes.ok) {
      throw new CliError(
        `Failed to sync '${key}' to Vercel project '${projectName}' (HTTP ${upsertRes.status}).`
      )
    }
    readiness.syncedVercelEnvKeys.push(key)
  }

  if (
    isolatedProdSecretKeys.size > 0 &&
    (projectPreExisted || Boolean(options.isolateProductionSecrets))
  ) {
    type ExistingVercelEnvEntry = {
      id?: unknown
      key?: unknown
      target?: unknown
      gitBranch?: unknown
      customEnvironmentIds?: unknown
    }
    const encProj = encodeURIComponent(targetProjectRef)
    const authHeaders = {
      Authorization: `Bearer ${vercelToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    }
    const listCompleteProjectEnvEntries = async (): Promise<ExistingVercelEnvEntry[]> => {
      const collected: ExistingVercelEnvEntry[] = []
      const seenUntilCursors = new Set<string>()
      let untilCursor: string | null = null
      let listingComplete = false
      for (let page = 0; page < 15; page += 1) {
        const pageQs = untilCursor
          ? `${teamOnlyQs ? `${teamOnlyQs}&` : '?'}until=${encodeURIComponent(untilCursor)}`
          : teamOnlyQs
        const listRes = await fetchJsonSafe(
          fetchFn,
          `https://api.vercel.com/v9/projects/${encProj}/env${pageQs}`,
          { headers: authHeaders },
          timeoutMs
        )
        if (!listRes.ok) {
          throw new CliError(
            `Failed to inspect existing non-production environment entries on Vercel project '${projectName}' (HTTP ${listRes.status}) for '--isolate-production-secrets' (${[...isolatedProdSecretKeys].sort().join(', ')}).`
          )
        }
        const dataObj = listRes.data as
          | ExistingVercelEnvEntry[]
          | { envs?: ExistingVercelEnvEntry[]; pagination?: { next?: unknown } | null }
          | null
        if (!Array.isArray(dataObj) && !Array.isArray(dataObj?.envs)) {
          throw new CliError(
            `Unexpected response while listing environment entries on Vercel project '${projectName}' for '--isolate-production-secrets'.`
          )
        }
        const pageEntries = Array.isArray(dataObj) ? dataObj : dataObj.envs!
        collected.push(...pageEntries)
        const rawNext = !Array.isArray(dataObj) ? dataObj?.pagination?.next : null
        if (rawNext === null || rawNext === undefined || rawNext === '') {
          listingComplete = true
          break
        }
        const nextStr = String(rawNext).trim()
        if (!nextStr || seenUntilCursors.has(nextStr)) {
          throw new CliError(
            `Incomplete environment listing on Vercel project '${projectName}' (repeated or empty pagination cursor) for '--isolate-production-secrets'.`
          )
        }
        seenUntilCursors.add(nextStr)
        untilCursor = nextStr
      }
      if (!listingComplete) {
        throw new CliError(
          `Incomplete environment listing on Vercel project '${projectName}' after 15 pages for '--isolate-production-secrets'.`
        )
      }
      return collected
    }

    const isPureProductionEntry = (row: ExistingVercelEnvEntry): boolean => {
      const targets = Array.isArray(row.target)
        ? row.target.filter((t): t is string => typeof t === 'string')
        : typeof row.target === 'string' && row.target
          ? [row.target]
          : []
      const hasBranch = typeof row.gitBranch === 'string' && row.gitBranch.trim().length > 0
      const hasCustomEnv =
        Array.isArray(row.customEnvironmentIds) && row.customEnvironmentIds.length > 0
      return targets.length === 1 && targets[0] === 'production' && !hasBranch && !hasCustomEnv
    }

    const allEnvEntries = await listCompleteProjectEnvEntries()
    const pureProdCountByKey = new Map<string, number>()
    for (const row of allEnvEntries) {
      const k = typeof row?.key === 'string' ? row.key : ''
      if (!isolatedProdSecretKeys.has(k)) continue
      if (isPureProductionEntry(row)) {
        pureProdCountByKey.set(k, (pureProdCountByKey.get(k) ?? 0) + 1)
      }
    }

    const failedCleanupKeys = new Set<string>()
    for (const row of allEnvEntries) {
      const k = typeof row?.key === 'string' ? row.key : ''
      if (!isolatedProdSecretKeys.has(k)) continue
      const targets = Array.isArray(row.target)
        ? row.target.filter((t): t is string => typeof t === 'string')
        : typeof row.target === 'string' && row.target
          ? [row.target]
          : []
      const hasBranch = typeof row.gitBranch === 'string' && row.gitBranch.trim().length > 0
      const hasCustomEnv =
        Array.isArray(row.customEnvironmentIds) && row.customEnvironmentIds.length > 0
      const hasNonProdTarget =
        targets.some((t) => t !== 'production') || hasBranch || hasCustomEnv
      if (!hasNonProdTarget) continue
      const rowId = typeof row.id === 'string' ? row.id.trim() : ''
      if (!rowId) {
        failedCleanupKeys.add(k)
        continue
      }
      const shouldDeleteEntry =
        !targets.includes('production') || hasBranch || (pureProdCountByKey.get(k) ?? 0) > 0
      if (shouldDeleteEntry) {
        const delRes = await fetchJsonSafe(
          fetchFn,
          `https://api.vercel.com/v9/projects/${encProj}/env/${encodeURIComponent(rowId)}${teamOnlyQs}`,
          { method: 'DELETE', headers: authHeaders },
          timeoutMs
        )
        if (!delRes.ok && delRes.status !== 404) {
          failedCleanupKeys.add(k)
        }
      } else {
        const patchRes = await fetchJsonSafe(
          fetchFn,
          `https://api.vercel.com/v9/projects/${encProj}/env/${encodeURIComponent(rowId)}${teamOnlyQs}`,
          {
            method: 'PATCH',
            headers: authHeaders,
            body: JSON.stringify({ target: ['production'] })
          },
          timeoutMs
        )
        if (!patchRes.ok) {
          failedCleanupKeys.add(k)
        } else {
          const refreshedEntries = await listCompleteProjectEnvEntries()
          const refreshedRow = refreshedEntries.find(
            (r) => typeof r?.id === 'string' && r.id.trim() === rowId
          )
          if (!refreshedRow || !isPureProductionEntry(refreshedRow)) {
            failedCleanupKeys.add(k)
          } else {
            pureProdCountByKey.set(k, (pureProdCountByKey.get(k) ?? 0) + 1)
          }
        }
      }
    }

    if (failedCleanupKeys.size > 0) {
      throw new CliError(
        `Failed to remove non-production ('preview'/'development') targets for isolated secret(s) [${[...failedCleanupKeys].sort().join(', ')}] on Vercel project '${projectName}'. Remove remaining preview/development entries and rotate any exposed secrets.`
      )
    }
  }

  // 5. Attach domains on Vercel (custom `<domain>`, `dev.<domain>`, `stg.<domain>`, `hot.<domain>` OR zero-domain `<slug>-dev.vercel.app`, `<slug>-stg.vercel.app`, `<slug>-hot.vercel.app`) + optional Cloudflare DNS CNAME
  let customDomainConfigured = false
  if (customAppDomain) {
    // Best-effort attach `stg.<domain>`, `hot.<domain>`, & `dev.<domain>` on the Vercel project for 4-environment routing first
    for (const extraEnvDomain of [resolvedStgDomain, resolvedHotDomain, resolvedDevDomain]) {
      const isDevDom = extraEnvDomain === resolvedDevDomain
      const attachExtra = await fetchJsonSafe(
        fetchFn,
        `https://api.vercel.com/v10/projects/${encodeURIComponent(targetProjectRef)}/domains${teamOnlyQs}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${vercelToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify(
            isDevDom ? { name: extraEnvDomain, gitBranch: devBranch } : { name: extraEnvDomain }
          )
        },
        timeoutMs
      ).catch(() => null)
      if (isDevDom && attachExtra && !attachExtra.ok && attachExtra.status !== 409) {
        await fetchJsonSafe(
          fetchFn,
          `https://api.vercel.com/v10/projects/${encodeURIComponent(targetProjectRef)}/domains${teamOnlyQs}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${vercelToken}`,
              'Content-Type': 'application/json',
              Accept: 'application/json'
            },
            body: JSON.stringify({ name: extraEnvDomain })
          },
          timeoutMs
        ).catch(() => undefined)
      }
    }

    const domAttach = await fetchJsonSafe(
      fetchFn,
      `https://api.vercel.com/v10/projects/${encodeURIComponent(targetProjectRef)}/domains${teamOnlyQs}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${vercelToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ name: customAppDomain })
      },
      timeoutMs
    )
    customDomainConfigured = domAttach.ok || domAttach.status === 409

    const cfToken = (env.CLOUDFLARE_API_TOKEN || '').trim()
    if (backofficeCustomDomain) {
      await fetchJsonSafe(
        fetchFn,
        `https://api.vercel.com/v10/projects/${encodeURIComponent(targetProjectRef)}/domains${teamOnlyQs}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${vercelToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({ name: backofficeCustomDomain })
        },
        timeoutMs
      ).catch(() => undefined)
    }
    if (cfToken) {
      const dnsTargets = [
        customAppDomain,
        resolvedStgDomain,
        resolvedHotDomain,
        resolvedDevDomain,
        ...(backofficeCustomDomain ? [backofficeCustomDomain] : [])
      ]
      for (const fqdn of dnsTargets) {
        const synced = await syncCloudflareVercelCname({
          fetchFn,
          cfToken,
          zoneIdHint: env.CLOUDFLARE_ZONE_ID,
          fqdn,
          timeoutMs
        })
        if (synced) {
          readiness.cloudflareDnsSynced.push(fqdn)
        }
      }
    }
  } else {
    // Zero-Domain Best Practice on Vercel: attach deterministic `<slug>-stg.vercel.app`, `<slug>-hot.vercel.app`, & `<slug>-dev.vercel.app`
    // (with automatic collision fallback to `<slug>-<owner>` if another Vercel account globally owns `<slug>-*.vercel.app`) and NEVER call Cloudflare DNS!
    let collidedOnZeroDomainVercel = false
    for (const extraEnvDomain of [resolvedStgDomain, resolvedHotDomain, resolvedDevDomain]) {
      const isDevDom = extraEnvDomain === resolvedDevDomain
      const attachRes = await fetchJsonSafe(
        fetchFn,
        `https://api.vercel.com/v10/projects/${encodeURIComponent(targetProjectRef)}/domains${teamOnlyQs}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${vercelToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify(
            isDevDom ? { name: extraEnvDomain, gitBranch: devBranch } : { name: extraEnvDomain }
          )
        },
        timeoutMs
      )
      if (attachRes.status === 403) {
        collidedOnZeroDomainVercel = true
        break
      }
      if (isDevDom && !attachRes.ok && attachRes.status !== 409) {
        await fetchJsonSafe(
          fetchFn,
          `https://api.vercel.com/v10/projects/${encodeURIComponent(targetProjectRef)}/domains${teamOnlyQs}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${vercelToken}`,
              'Content-Type': 'application/json',
              Accept: 'application/json'
            },
            body: JSON.stringify({ name: extraEnvDomain })
          },
          timeoutMs
        ).catch(() => undefined)
      }
    }

    if (collidedOnZeroDomainVercel) {
      const ownerSuffix =
        (readiness.vercelAccountHandle || repository?.split('/')[0] || 'app')
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'app'
      const namespacedSlug = `${projectName.slice(0, 40)}-${ownerSuffix.slice(0, 16)}`.replace(
        /-+/g,
        '-'
      )
      appDomain = `${namespacedSlug}.vercel.app`
      deploymentUrl = `https://${appDomain}`
      resolvedStgDomain = buildZeroDomainVercelEnvHost(namespacedSlug, 'stg')
      resolvedHotDomain = buildZeroDomainVercelEnvHost(namespacedSlug, 'hot')
      resolvedDevDomain = buildZeroDomainVercelEnvHost(namespacedSlug, 'dev')
      for (const dom of [appDomain, resolvedStgDomain, resolvedHotDomain, resolvedDevDomain]) {
        const isDevDom = dom === resolvedDevDomain
        await fetchJsonSafe(
          fetchFn,
          `https://api.vercel.com/v10/projects/${encodeURIComponent(targetProjectRef)}/domains${teamOnlyQs}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${vercelToken}`,
              'Content-Type': 'application/json',
              Accept: 'application/json'
            },
            body: JSON.stringify(isDevDom ? { name: dom, gitBranch: devBranch } : { name: dom })
          },
          timeoutMs
        ).catch(() => undefined)
      }
      for (const urlKey of ['APP_URL', 'NEXT_PUBLIC_APP_URL', 'AUTH_BASE_URL'] as const) {
        await fetchJsonSafe(
          fetchFn,
          `https://api.vercel.com/v10/projects/${encodeURIComponent(targetProjectRef)}/env?upsert=true${teamAmpQs}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${vercelToken}`,
              'Content-Type': 'application/json',
              Accept: 'application/json'
            },
            body: JSON.stringify({
              key: urlKey,
              value: deploymentUrl,
              type: 'plain',
              target: ['production', 'preview']
            })
          },
          timeoutMs
        ).catch(() => undefined)
      }
    }
  }

  // 6. Sync GitHub Actions Secrets via `gh secret set` over stdin (zero secrets in argv)
  if (repository) {
    const ghSecrets: Array<[string, string]> = [
      ['VERCEL_TOKEN', vercelToken],
      ...(readiness.vercelOrgId ? [['VERCEL_ORG_ID', readiness.vercelOrgId] as [string, string]] : []),
      ...(readiness.vercelProjectId
        ? [['VERCEL_PROJECT_ID', readiness.vercelProjectId] as [string, string]]
        : []),
      ['VERCEL_HEALTHCHECK_URL', `${deploymentUrl}/api/health`],
      ...(resolvedStgDomain ? [['VERCEL_STG_DOMAIN', resolvedStgDomain] as [string, string]] : []),
      ...(resolvedHotDomain ? [['VERCEL_HOT_DOMAIN', resolvedHotDomain] as [string, string]] : []),
      ...(resolvedDevDomain ? [['VERCEL_DEV_DOMAIN', resolvedDevDomain] as [string, string]] : []),
      ...(mauApiKey ? [['MAU_API_KEY', mauApiKey] as [string, string]] : []),
      ...(nestDevtoolsApiKey
        ? [['NESTJS_DEVTOOLS_API_KEY', nestDevtoolsApiKey] as [string, string]]
        : []),
      ...(dockerUsername && dockerToken
        ? [
            ['DOCKERHUB_USERNAME', dockerUsername] as [string, string],
            ['DOCKERHUB_TOKEN', dockerToken] as [string, string]
          ]
        : [])
    ]
    for (const [secretName, secretVal] of ghSecrets) {
      try {
        exec('gh', ['secret', 'set', secretName, '--repo', repository], {
          cwd,
          env,
          input: secretVal
        })
        readiness.syncedGitHubSecrets.push(secretName)
      } catch {
        // Non-fatal if `gh` is not authenticated to remote secrets yet
      }
    }
  }

  // Best-effort remote branch protection warning on live Vercel provisioning
  if (repository) {
    const [repoOwner, repoName] = repository.split('/')
    if (repoOwner && repoName) {
      try {
        const ghTokenForProtectionCheck = resolveGitHubToken({ env }).token
        const ghClient = createGitHubClient({
          token: ghTokenForProtectionCheck,
          apiUrl: env.GITHUB_API_URL,
          graphqlUrl: env.GITHUB_GRAPHQL_URL,
          fetch: fetchFn
        })
        const prot = await inspectRemoteRepositoryProtection(ghClient, {
          owner: repoOwner,
          repo: repoName,
          mainBranch,
          devBranch
        })
        if (prot.warning) {
          warnings.push(prot.warning)
          log(`⚠️  ${prot.warning}`)
        }
      } catch {
        // Non-fatal: deployment provisioning always proceeds
      }
    }
  }

  // 7. Auto-open live deployment URL in a new browser tab
  let browserOpened = false
  let browserOpenedUrl: string | null = null
  if (options.openBrowser !== false) {
    browserOpened = openCoolifyUrlInBrowser(
      deploymentUrl,
      exec,
      options.platform ?? process.platform
    )
    if (browserOpened) {
      browserOpenedUrl = deploymentUrl
    }
  }

  return {
    mode: 'provisioned',
    repository,
    mainBranch,
    projectName,
    teamId: readiness.vercelOrgId,
    domains: {
      userDomain,
      appDomain,
      devDomain: resolvedDevDomain,
      stgDomain: resolvedStgDomain,
      hotDomain: resolvedHotDomain,
      deploymentUrl,
      vercelDashboardUrl,
      customDomainConfigured,
      zeroDomainFallback
    },
    writtenFiles,
    browserOpened,
    browserOpenedUrl,
    warnings,
    thirdPartyReadiness: readiness
  }
}

export interface VercelEnvSetOptions {
  key: string
  value?: string
  stdinText?: string
  fromEnv?: boolean
  projectName?: string
  team?: string
  targets?: string[]
  gitBranch?: string
  plain?: boolean
  dryRun?: boolean
  timeoutMs?: number
  env?: NodeJS.ProcessEnv
  prompter?: Prompter
  fetchFn?: typeof fetch
  apiBase?: string
}

export interface VercelEnvSetResult {
  mode: 'dry-run' | 'updated'
  projectRef: string
  teamId: string | null
  key: string
  envType: VercelEnvVarType
  targetGroups: string[][]
  reconciledDeletedIds: string[]
}

const ENV_KEY_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * Sets a Vercel environment variable while enforcing Always-Private `sensitive`
 * storage for secrets & unknown server keys, isolating `production`, and
 * refusing `--plain` or client-exposed prefixes on secret keys/values.
 */
export async function runVercelEnvSetWorkflow(
  options: VercelEnvSetOptions
): Promise<VercelEnvSetResult> {
  const key = String(options.key ?? '').trim()
  if (!ENV_KEY_NAME_RE.test(key)) {
    throw new CliError(
      `Invalid environment variable name '${key}'. Expected letters, digits, and underscores.`
    )
  }

  const env = options.env ?? process.env
  const timeoutMs = options.timeoutMs ?? 15_000
  const fetchFn = options.fetchFn ?? NATIVE_FETCH
  const apiBase = validateSafeVercelApiBase(options.apiBase || env.VERCEL_API_BASE)

  if (options.fromEnv && (env[key] === undefined || env[key] === '')) {
    throw new CliError(
      `Flag '--from-env' requested for '${key}', but process environment variable '${key}' is not set or is empty.`
    )
  }

  let resolvedValue =
    options.value !== undefined
      ? String(options.value)
      : options.fromEnv
        ? String(env[key] ?? '')
        : options.stdinText !== undefined
          ? options.stdinText.replace(/\r?\n$/, '')
          : env[key] !== undefined
            ? String(env[key])
            : undefined

  if (resolvedValue === undefined && options.prompter) {
    resolvedValue = await options.prompter.askText({
      label: `Enter value for ${key}`,
      required: !options.dryRun
    })
  }

  if (resolvedValue === undefined || resolvedValue === '') {
    if (!options.dryRun) {
      throw new CliError(
        `Missing value for '${key}'. Pipe value via stdin, set env ${key}, or enter interactively (never pass secrets via CLI flags).`
      )
    }
    resolvedValue = ''
  }

  assertNoClientExposedSecret(key, resolvedValue)
  if (options.plain && isSecretOrSensitiveEnvKey(key, resolvedValue)) {
    throw new CliError(
      `Refusing --plain for secret/sensitive key '${key}'. Secrets MUST be stored as type 'sensitive' (see eggy/SECRET_ENV_POLICY.md).`
    )
  }

  const envType = resolveVercelEnvType(key, {
    value: resolvedValue,
    explicitPlainKeys: PUBLIC_PLAIN_ENV_KEYS,
    forcePlain: Boolean(options.plain)
  })
  const targets =
    options.targets && options.targets.length > 0
      ? options.targets
      : ['production', 'preview', 'development']
  const targetGroups =
    envType === 'sensitive' && targets.includes('production') && targets.length > 1
      ? [['production'], targets.filter((t) => t !== 'production')]
      : [targets]

  const projectRef = (options.projectName || env.VERCEL_PROJECT_ID || '').trim()
  if (!projectRef) {
    throw new CliError(
      "Missing Vercel project name or ID. Pass '--project <name>' or set VERCEL_PROJECT_ID."
    )
  }
  const teamId = (options.team || env.VERCEL_ORG_ID || '').trim() || null

  if (options.dryRun) {
    return {
      mode: 'dry-run',
      projectRef,
      teamId,
      key,
      envType,
      targetGroups,
      reconciledDeletedIds: []
    }
  }

  const vercelToken = (env.VERCEL_TOKEN || '').trim()
  if (!vercelToken) {
    throw new CliError(
      'Missing VERCEL_TOKEN. Export VERCEL_TOKEN (from https://vercel.com/account/tokens) to update Vercel environment variables.'
    )
  }

  const res = await upsertVercelEnvVarPrivate({
    fetchFn,
    apiBase,
    token: vercelToken,
    projectRef,
    teamId,
    key,
    value: resolvedValue,
    targets,
    gitBranch: options.gitBranch,
    explicitPlainKeys: PUBLIC_PLAIN_ENV_KEYS,
    forcePlain: Boolean(options.plain),
    timeoutMs,
    reconcileExisting: true
  })

  if (!res.ok) {
    throw new CliError(
      `Failed to set '${key}' on Vercel project '${projectRef}' (HTTP ${res.status}).`
    )
  }

  return {
    mode: 'updated',
    projectRef,
    teamId,
    key,
    envType: res.envType,
    targetGroups: res.targetGroups,
    reconciledDeletedIds: res.reconciledDeletedIds
  }
}

export interface VercelHardenSecretsOptions {
  projectName?: string
  allProjects?: boolean
  team?: string
  dryRun?: boolean
  timeoutMs?: number
  env?: NodeJS.ProcessEnv
  fetchFn?: typeof fetch
  apiBase?: string
}

export interface VercelHardenedEnvItem {
  project: string
  key: string
  id: string
  action: 'planned' | 'split-sensitive' | 'patched-sensitive'
  targetGroups: string[][]
}

export interface VercelHardenSecretsResult {
  mode: 'dry-run' | 'hardened'
  teamId: string | null
  scannedProjects: string[]
  hardenedCount: number
  items: VercelHardenedEnvItem[]
}

/**
 * Audits Vercel projects for `readable-secret` issues or non-`sensitive`
 * secret/sensitive env vars and upgrades them to `type: "sensitive"` in memory
 * with strict `production` isolation and zero deployment triggers.
 */
export async function runVercelHardenSecretsWorkflow(
  options: VercelHardenSecretsOptions = {}
): Promise<VercelHardenSecretsResult> {
  const env = options.env ?? process.env
  const timeoutMs = options.timeoutMs ?? 15_000
  const fetchFn = options.fetchFn ?? NATIVE_FETCH
  const apiBase = validateSafeVercelApiBase(options.apiBase || env.VERCEL_API_BASE)
  const vercelToken = (env.VERCEL_TOKEN || '').trim()
  if (!vercelToken) {
    throw new CliError(
      'Missing VERCEL_TOKEN. Export VERCEL_TOKEN (from https://vercel.com/account/tokens) to audit or harden Vercel secrets.'
    )
  }

  const teamId = (options.team || env.VERCEL_ORG_ID || '').trim() || null
  const teamQs = teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''
  const teamAmpQs = teamId ? `&teamId=${encodeURIComponent(teamId)}` : ''
  const headers: Record<string, string> = {
    Authorization: `Bearer ${vercelToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }

  const projects: string[] = []
  if (options.projectName && !options.allProjects) {
    projects.push(options.projectName.trim())
  } else {
    const listUrl = `${apiBase}/v9/projects?limit=100${teamAmpQs}`
    const listRes = await fetchJsonSafe(fetchFn, listUrl, { method: 'GET', headers }, timeoutMs)
    if (!listRes.ok) {
      throw new CliError(`Failed to list Vercel projects (HTTP ${listRes.status}).`)
    }
    const body = listRes.data as { projects?: Array<{ name?: string }> } | null
    for (const p of body?.projects ?? []) {
      if (p?.name) projects.push(p.name)
    }
  }

  const items: VercelHardenedEnvItem[] = []
  for (const projName of projects) {
    const projPath = encodeURIComponent(projName)
    const envRes = await fetchJsonSafe(
      fetchFn,
      `${apiBase}/v10/projects/${projPath}/env${teamQs}`,
      { method: 'GET', headers },
      timeoutMs
    )
    if (!envRes.ok) {
      throw new CliError(`Failed to list env vars for '${projName}' (HTTP ${envRes.status}).`)
    }
    const envs =
      ((envRes.data as { envs?: Array<Record<string, unknown>> } | null)?.envs as Array<{
        id?: string
        key?: string
        type?: string
        target?: string[]
        gitBranch?: string
        securityIssues?: string[]
      }>) ?? []

    const flagged = envs.filter((e) => {
      if (!e?.id || !e?.key) return false
      if (Array.isArray(e.securityIssues) && e.securityIssues.includes('readable-secret')) {
        return true
      }
      if (e.type !== 'sensitive' && !isPublicClientEnvKey(e.key) && isSecretOrSensitiveEnvKey(e.key)) {
        return true
      }
      return false
    })

    for (const entry of flagged) {
      const id = String(entry.id)
      const key = String(entry.key)
      const targets = Array.isArray(entry.target) ? entry.target : ['production', 'preview']
      const hasProd = targets.includes('production')
      const nonProd = targets.filter((t) => t !== 'production')
      const targetGroups =
        hasProd && nonProd.length > 0 ? [['production'], nonProd] : [targets]

      if (options.dryRun) {
        items.push({
          project: projName,
          key,
          id,
          action: 'planned',
          targetGroups
        })
        continue
      }

      const detailRes = await fetchJsonSafe(
        fetchFn,
        `${apiBase}/v1/projects/${projPath}/env/${encodeURIComponent(id)}${teamQs}`,
        { method: 'GET', headers },
        timeoutMs
      )
      const rawVal = (detailRes.data as { value?: unknown } | null)?.value
      if (!detailRes.ok || typeof rawVal !== 'string') {
        throw new CliError(
          `Failed to read decrypted value for '${key}' on '${projName}' (HTTP ${detailRes.status}).`
        )
      }

      if (hasProd && nonProd.length > 0) {
        const sameKeyOthers = envs.filter(
          (other) =>
            other.id &&
            other.id !== id &&
            other.key === key &&
            (other.gitBranch || null) === (entry.gitBranch || null)
        )
        const patchRes = await fetchJsonSafe(
          fetchFn,
          `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(id)}${teamQs}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ type: 'sensitive', target: ['production'] })
          },
          timeoutMs
        )
        if (!patchRes.ok) {
          throw new CliError(
            `Failed to patch '${key}' production target on '${projName}' (HTTP ${patchRes.status}).`
          )
        }
        const reusableNonProd = sameKeyOthers.find((other) => {
          const otherTargets = Array.isArray(other.target) ? other.target : []
          return !otherTargets.includes('production') && otherTargets.some((t) => nonProd.includes(t))
        })
        if (reusableNonProd?.id) {
          const nonProdPatchRes = await fetchJsonSafe(
            fetchFn,
            `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(String(reusableNonProd.id))}${teamQs}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ value: rawVal, type: 'sensitive', target: nonProd })
            },
            timeoutMs
          )
          if (!nonProdPatchRes.ok) {
            throw new CliError(
              `Failed to patch split non-production sensitive env '${key}' on '${projName}' (HTTP ${nonProdPatchRes.status}).`
            )
          }
        } else {
          const postPayload: Record<string, unknown> = {
            key,
            value: rawVal,
            type: 'sensitive',
            target: nonProd
          }
          if (entry.gitBranch) postPayload.gitBranch = entry.gitBranch
          const postRes = await fetchJsonSafe(
            fetchFn,
            `${apiBase}/v10/projects/${projPath}/env?upsert=true${teamAmpQs}`,
            {
              method: 'POST',
              headers,
              body: JSON.stringify(postPayload)
            },
            timeoutMs
          )
          const postFailed = (postRes.data as { failed?: unknown[] } | null)?.failed
          if (!postRes.ok || (Array.isArray(postFailed) && postFailed.length > 0)) {
            throw new CliError(
              `Failed to create split non-production sensitive env '${key}' on '${projName}' (HTTP ${postRes.status}).`
            )
          }
        }
        for (const other of sameKeyOthers) {
          if (reusableNonProd?.id && other.id === reusableNonProd.id) continue
          const otherTargets = Array.isArray(other.target) ? other.target : []
          if (otherTargets.includes('production') || otherTargets.some((t) => nonProd.includes(t))) {
            await fetchJsonSafe(
              fetchFn,
              `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(String(other.id))}${teamQs}`,
              { method: 'DELETE', headers },
              timeoutMs
            )
          }
        }
        items.push({
          project: projName,
          key,
          id,
          action: 'split-sensitive',
          targetGroups
        })
      } else {
        const patchRes = await fetchJsonSafe(
          fetchFn,
          `${apiBase}/v9/projects/${projPath}/env/${encodeURIComponent(id)}${teamQs}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ type: 'sensitive' })
          },
          timeoutMs
        )
        if (!patchRes.ok) {
          throw new CliError(
            `Failed to patch '${key}' to sensitive on '${projName}' (HTTP ${patchRes.status}).`
          )
        }
        items.push({
          project: projName,
          key,
          id,
          action: 'patched-sensitive',
          targetGroups
        })
      }
    }
  }

  return {
    mode: options.dryRun ? 'dry-run' : 'hardened',
    teamId,
    scannedProjects: projects,
    hardenedCount: items.length,
    items
  }
}

export interface VercelDeepsecOptions {
  cwd?: string
  packageManager?: 'pnpm' | 'npm'
  maxCostUsd?: number
  maxDuration?: string
  agent?: DeepsecAgentBackend
  modelAuth?: DeepsecModelAuthMode
  diff?: DeepsecDiffScope
  headless?: boolean
  dryRun?: boolean
  spawnRunner?: (
    command: string,
    args: readonly string[],
    cwd: string
  ) => { status: number | null; error?: Error }
}

export interface VercelDeepsecResult {
  mode: 'dry-run' | 'completed'
  cwd: string
  command: 'pnpm' | 'npx'
  args: string[]
  gitignoreHasDeepsec: boolean
  gitignoreUpdated: boolean
  maxCostUsd: number
  maxDuration: string
  exitCode: number
}

const DEEPSEC_GITIGNORE_LINE_RE = /(?:^|\r?\n)\s*\.deepsec\/?\s*(?:\r?\n|$)/

export async function runVercelDeepsecWorkflow(
  options: VercelDeepsecOptions = {}
): Promise<VercelDeepsecResult> {
  const cwd = resolve(options.cwd || process.cwd())
  const maxCostUsd = options.maxCostUsd ?? DEEPSEC_DEFAULT_MAX_COST_USD
  const maxDuration = (options.maxDuration ?? DEEPSEC_DEFAULT_MAX_DURATION).trim()
  const detectedPm: 'pnpm' | 'npm' =
    options.packageManager ??
    (existsSync(join(cwd, 'pnpm-lock.yaml')) || !existsSync(join(cwd, 'package-lock.json'))
      ? 'pnpm'
      : 'npm')

  let built: { readonly command: 'pnpm' | 'npx'; readonly args: string[] }
  try {
    built = buildDeepsecInitCommandArgs({
      packageManager: detectedPm,
      maxCostUsd,
      maxDuration,
      agent: options.agent,
      modelAuth: options.modelAuth,
      diff: options.diff,
      headless: options.headless
    })
  } catch (err) {
    throw new CliError(err instanceof Error ? err.message : String(err))
  }

  const gitignorePath = join(cwd, '.gitignore')
  const gitignoreIsSymlink = isPathSymbolicLink(cwd) || isPathSymbolicLink(gitignorePath)
  const gitignoreText =
    !gitignoreIsSymlink && existsSync(gitignorePath) ? readFileSync(gitignorePath, 'utf8') : ''
  const gitignoreHasDeepsec = DEEPSEC_GITIGNORE_LINE_RE.test(gitignoreText)
  let gitignoreUpdated = false

  if (!gitignoreHasDeepsec && !options.dryRun) {
    if (gitignoreIsSymlink) {
      throw new CliError(`Refusing to modify symlinked .gitignore at '${gitignorePath}'.`)
    }
    assertSafeWorkspaceSecretFile(cwd, gitignorePath)
    const prefix = gitignoreText.length > 0 && !gitignoreText.endsWith('\n') ? '\n' : ''
    const addition = `${prefix}\n# Vercel Labs Deepsec local audit workspace & vulnerability findings\n${DEEPSEC_GITIGNORE_ENTRY}\n`
    const tmpGitignore = `${gitignorePath}.eggy-tmp-${process.pid}-${randomBytes(6).toString('hex')}`
    try {
      writeFileSync(tmpGitignore, `${gitignoreText}${addition}`, 'utf8')
      renameSync(tmpGitignore, gitignorePath)
    } finally {
      try {
        if (existsSync(tmpGitignore)) unlinkSync(tmpGitignore)
      } catch {
        // Best-effort cleanup of temp file
      }
    }
    gitignoreUpdated = true
  }

  if (options.dryRun) {
    return {
      mode: 'dry-run',
      cwd,
      command: built.command,
      args: built.args,
      gitignoreHasDeepsec,
      gitignoreUpdated: false,
      maxCostUsd,
      maxDuration,
      exitCode: 0
    }
  }

  const runner =
    options.spawnRunner ??
    ((command: string, args: readonly string[], runCwd: string) =>
      spawnSync(command, [...args], { cwd: runCwd, stdio: 'inherit', shell: false }))
  const proc = runner(built.command, built.args, cwd)
  if (proc.error) {
    throw new CliError(`Failed to run Deepsec ('${built.command}'): ${proc.error.message}`)
  }
  const exitCode = typeof proc.status === 'number' ? proc.status : 1
  if (exitCode !== 0) {
    throw new CliError(`Deepsec exited with code ${exitCode}.`)
  }

  return {
    mode: 'completed',
    cwd,
    command: built.command,
    args: built.args,
    gitignoreHasDeepsec: true,
    gitignoreUpdated,
    maxCostUsd,
    maxDuration,
    exitCode: 0
  }
}
