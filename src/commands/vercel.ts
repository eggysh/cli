/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { isIP } from 'node:net'
import { hostname } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  BACKOFFICE_PLAIN_ENV_KEYS,
  buildBackofficeOwnerSetupLoginUrl,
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

function stripHyphens(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && value.charCodeAt(start) === 45) start += 1
  while (end > start && value.charCodeAt(end - 1) === 45) end -= 1
  return value.slice(start, end)
}

function stripTrailingHyphens(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 45) end -= 1
  return value.slice(0, end)
}

export function buildZeroDomainVercelEnvHost(baseProjectSlug: string, suffix: string): string {
  const cleanSuffix =
    stripHyphens(
      String(suffix ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
    ).slice(0, 24) || 'env'
  const cleanBase =
    stripHyphens(
      String(baseProjectSlug ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-+/g, '-')
    ) || 'my-app'
  const maxBaseLen = Math.max(1, 63 - cleanSuffix.length - 1)
  const clampedBase = stripTrailingHyphens(cleanBase.slice(0, maxBaseLen)) || 'app'
  return `${clampedBase}-${cleanSuffix}.vercel.app`
}

export function validateVercelProjectName(raw: string): string {
  const clean = stripHyphens(
    String(raw ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
  )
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

function writeSafeWorkspaceFile(rootDir: string, relPath: string, content: string): string {
  const resolvedRoot = resolve(rootDir)
  const fullPath = resolve(resolvedRoot, relPath)
  const relCheck = fullPath.slice(resolvedRoot.length)
  if (
    (fullPath !== resolvedRoot &&
      !fullPath.startsWith(`${resolvedRoot}/`) &&
      !fullPath.startsWith(`${resolvedRoot}\\`)) ||
    relCheck.includes('..')
  ) {
    throw new CliError(`Refusing to write outside workspace root: '${relPath}'.`)
  }
  let existingLst: ReturnType<typeof lstatSync> | null = null
  try {
    existingLst = lstatSync(fullPath)
  } catch {
    existingLst = null
  }
  if (existingLst?.isSymbolicLink()) {
    throw new CliError(`Refusing to overwrite symlink at '${relPath}'.`)
  }
  const parent = dirname(fullPath)
  mkdirSync(parent, { recursive: true })
  const realRoot = existsSync(resolvedRoot) ? realpathSync(resolvedRoot) : resolvedRoot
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
  const rawCwd = resolve(options.cwd ?? process.cwd())
  const cwd =
    basename(rawCwd) === 'backoffice' && basename(dirname(rawCwd)) === 'apps'
      ? resolve(rawCwd, '..', '..')
      : rawCwd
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
    ? stripHyphens(
        (repository.split('/')[1] || '')
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
      )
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
  const backofficeRoot = cwd
  const hasBackofficeWorkspace = existsSync(join(backofficeRoot, 'apps', 'backoffice'))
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

  const targetProjectRef = readiness.vercelProjectId || projectName
  let backofficeProvisionLock: { release: () => void; assertHeld: () => void } | null = null
  let backofficeOwnerEnvFileLock: { release: () => void; assertHeld: () => void } | null = null
  let assertBackofficeOwnerGenerationUnchanged: (() => void) | null = null
  let hasAuthoritativeUpstash = false
  let upstashUrlFromExplicitProdDotEnv = false
  let upstashTokenFromExplicitProdDotEnv = false
  let pendingOwnerWelcomeEmail: {
    ownerEmail: string
    backofficeUrl: string
    tempPassword: string
    ownerEnvPath: string
    totpIssuer: string
    finalizeUpstashPending: boolean
    finalizeLocalWelcomePending: boolean
    upstashTargetId: string
    expectedHash: string
  } | null = null
  try {
  if (backofficeActive) {
    readiness.backofficeDetected = true
    const existingVpnSecret = (env.BACKOFFICE_VPN_HEADER_SECRET || '').trim()
    let vpnHeaderSecret =
      existingVpnSecret.length >= 32 ? existingVpnSecret : randomBytes(32).toString('hex')
    const vpnHeaderName =
      (env.BACKOFFICE_VPN_HEADER_NAME || '').trim().toLowerCase() || 'x-backoffice-vpn-token'
    runtimeEnv.set('NEXT_PUBLIC_BACKOFFICE_URL', backofficeUrl)
    runtimeEnv.set('BACKOFFICE_REQUIRE_VPN', (env.BACKOFFICE_REQUIRE_VPN || '1').trim() || '1')
    runtimeEnv.set('BACKOFFICE_VPN_HEADER_NAME', vpnHeaderName)
    runtimeEnv.set('BACKOFFICE_VPN_HEADER_SECRET', vpnHeaderSecret)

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
      // Restrictive Tailscale filters first, then credentials, then permissive opt-in flags last
      runtimeEnv.set('BACKOFFICE_TAILSCALE_TAILNET', resolvedTailscale.tailnet)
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
      const rawCanonicalStrict = (env.BACKOFFICE_TAILSCALE_STRICT_EXACT_IP ?? '').trim()
      const strictExactIp =
        rawCanonicalStrict || (env.EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP ?? '').trim()
      if (strictExactIp) {
        runtimeEnv.set('BACKOFFICE_TAILSCALE_STRICT_EXACT_IP', strictExactIp)
      }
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
      runtimeEnv.set('BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS', '1')
      const rawCanonicalCgnat = (env.BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN ?? '').trim()
      const allowCgnatAsn =
        rawCanonicalCgnat || (env.EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN ?? '').trim()
      if (allowCgnatAsn) {
        runtimeEnv.set('BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN', allowCgnatAsn)
      }
    }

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
      runtimeEnv.set(
        'BACKOFFICE_SUPERADMIN_EMAILS',
        (env.BACKOFFICE_SUPERADMIN_EMAILS || ownerEmail).trim()
      )
      const parseEnvScalarValue = (raw: string | undefined): string => {
        const trimmed = String(raw || '').trim()
        if (!trimmed) return ''
        const quote = trimmed[0]
        if (quote === '"' || quote === "'") {
          let end = -1
          for (let i = 1; i < trimmed.length; i += 1) {
            if (quote === '"' && trimmed[i] === '\\') {
              i += 1
              continue
            }
            if (trimmed[i] === quote) {
              end = i
              break
            }
          }
          if (end > 0) {
            const rest = trimmed.slice(end + 1).trim()
            if (!rest || rest.startsWith('#')) {
              return trimmed.slice(1, end).trim()
            }
          }
          return trimmed.replace(/^['"]|['"]$/g, '').trim()
        }
        const hashIdx = trimmed.indexOf('#')
        return hashIdx >= 0 ? trimmed.slice(0, hashIdx).trim() : trimmed
      }
      const readDotEnvKeyOptional = (filePath: string, key: string): string | undefined => {
        if (!existsSync(filePath)) return undefined
        try {
          let found: string | undefined
          for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
            const trimmed = line.trim()
            if (!trimmed || trimmed.startsWith('#')) continue
            const eq = trimmed.indexOf('=')
            if (eq <= 0) continue
            const rawKey = trimmed.slice(0, eq).trim().replace(/^export\s+/, '')
            if (rawKey === key) {
              found = parseEnvScalarValue(trimmed.slice(eq + 1))
            }
          }
          return found
        } catch {
          return undefined
        }
      }
      const readDotEnvRawKeyOptional = (filePath: string, key: string): string | undefined => {
        if (!existsSync(filePath)) return undefined
        try {
          let found: string | undefined
          for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
            const trimmed = line.trim()
            if (!trimmed || trimmed.startsWith('#')) continue
            const eq = trimmed.indexOf('=')
            if (eq <= 0) continue
            const rawKey = trimmed.slice(0, eq).trim().replace(/^export\s+/, '')
            if (rawKey === key) {
              found = trimmed.slice(eq + 1)
            }
          }
          return found
        } catch {
          return undefined
        }
      }
      const readDotEnvKey = (filePath: string, key: string): string =>
        readDotEnvKeyOptional(filePath, key) ?? ''
      const deploymentDotEnvEntries: Array<{ path: string; explicitProd: boolean }> = [
        { path: join(backofficeRoot, 'apps', 'backoffice', '.env.production.local'), explicitProd: true },
        { path: join(backofficeRoot, '.env.production.local'), explicitProd: true },
        { path: join(backofficeRoot, 'apps', 'backoffice', '.env.production'), explicitProd: true },
        { path: join(backofficeRoot, '.env.production'), explicitProd: true },
        { path: join(backofficeRoot, 'apps', 'backoffice', '.env.local'), explicitProd: false },
        { path: join(backofficeRoot, '.env.local'), explicitProd: false },
        { path: join(backofficeRoot, 'apps', 'backoffice', '.env'), explicitProd: false },
        { path: join(backofficeRoot, '.env'), explicitProd: false }
      ]
      const resolveDeploymentDotEnvKey = (
        key: string
      ): { value: string | undefined; explicitProd: boolean } => {
        for (const candidate of deploymentDotEnvEntries) {
          const val = readDotEnvKeyOptional(candidate.path, key)
          if (val !== undefined) {
            return { value: val.trim(), explicitProd: candidate.explicitProd }
          }
        }
        return { value: undefined, explicitProd: false }
      }
      const normalizeDotEnvStorePathOrThrow = (rawVal: string | undefined): string => {
        const trimmed = String(rawVal ?? '').trim()
        if (!trimmed) return ''
        if (trimmed[0] === '`') {
          throw new CliError(
            'BACKOFFICE_STAFF_STORE_PATH in .env* must not use backtick quotes; configure a plain, single-quoted, or double-quoted literal path.'
          )
        }
        if (trimmed[0] === '"') {
          let end = -1
          for (let i = 1; i < trimmed.length; i += 1) {
            if (trimmed[i] === '\\') {
              i += 1
              continue
            }
            if (trimmed[i] === '"') {
              end = i
              break
            }
          }
          if (end > 0) {
            const rest = trimmed.slice(end + 1).trim()
            if (!rest || rest.startsWith('#')) {
              const inner = trimmed.slice(1, end)
              let out = ''
              for (let i = 0; i < inner.length; i += 1) {
                if (inner[i] === '$') {
                  throw new CliError(
                    "BACKOFFICE_STAFF_STORE_PATH in .env* must not contain unescaped '$' variable expansion; configure a literal path or escape '\\$'."
                  )
                }
                if (inner[i] === '\\' && i + 1 < inner.length) {
                  const nxt = inner[i + 1]
                  if (nxt === '$') {
                    out += '$'
                    i += 1
                    continue
                  }
                  if (nxt === 'n' || nxt === 'r') {
                    throw new CliError(
                      'BACKOFFICE_STAFF_STORE_PATH must not contain newline or carriage-return characters.'
                    )
                  }
                  out += `\\${nxt}`
                  i += 1
                  continue
                }
                out += inner[i]
              }
              return out.trim()
            }
          }
        }
        const s = parseEnvScalarValue(rawVal)
        if (!s) return ''
        let out = ''
        for (let i = 0; i < s.length; i += 1) {
          if (s[i] === '$') {
            let bs = 0
            while (i - 1 - bs >= 0 && s[i - 1 - bs] === '\\') bs += 1
            if (bs % 2 === 0) {
              throw new CliError(
                "BACKOFFICE_STAFF_STORE_PATH in .env* must not contain unescaped '$' variable expansion; configure a literal path or escape '\\$'."
              )
            }
            out = `${out.slice(0, -1)}$`
            continue
          }
          out += s[i]
        }
        return out
      }
      const staffStoreDotEnvPaths: string[] = [
        join(backofficeRoot, 'apps', 'backoffice', '.env.production.local'),
        join(backofficeRoot, '.env.production.local'),
        join(backofficeRoot, 'apps', 'backoffice', '.env.local'),
        join(backofficeRoot, '.env.local'),
        join(backofficeRoot, 'apps', 'backoffice', '.env.production'),
        join(backofficeRoot, '.env.production'),
        join(backofficeRoot, 'apps', 'backoffice', '.env'),
        join(backofficeRoot, '.env')
      ]
      let rawDotEnvStaffStoreVal: string | undefined
      for (const candidatePath of staffStoreDotEnvPaths) {
        const val = readDotEnvRawKeyOptional(candidatePath, 'BACKOFFICE_STAFF_STORE_PATH')
        if (val !== undefined) {
          rawDotEnvStaffStoreVal = val
          break
        }
      }
      const dotEnvStaffStorePath = normalizeDotEnvStorePathOrThrow(rawDotEnvStaffStoreVal)
      const configuredStaffStorePath =
        (env.BACKOFFICE_STAFF_STORE_PATH ?? '').trim() ||
        dotEnvStaffStorePath ||
        '.eggy-backoffice-staff.json'
      const dotEnvUpstashUrlRes = resolveDeploymentDotEnvKey('UPSTASH_REDIS_REST_URL')
      const dotEnvUpstashTokenRes = resolveDeploymentDotEnvKey('UPSTASH_REDIS_REST_TOKEN')
      upstashUrlFromExplicitProdDotEnv =
        env.UPSTASH_REDIS_REST_URL === undefined && dotEnvUpstashUrlRes.explicitProd
      upstashTokenFromExplicitProdDotEnv =
        env.UPSTASH_REDIS_REST_TOKEN === undefined && dotEnvUpstashTokenRes.explicitProd
      const hasExplicitProcessUpstash =
        env.UPSTASH_REDIS_REST_URL !== undefined && env.UPSTASH_REDIS_REST_TOKEN !== undefined
      const hasExplicitProductionUpstashSource =
        hasExplicitProcessUpstash ||
        ((env.UPSTASH_REDIS_REST_URL !== undefined || dotEnvUpstashUrlRes.explicitProd) &&
          (env.UPSTASH_REDIS_REST_TOKEN !== undefined || dotEnvUpstashTokenRes.explicitProd))
      let effectiveUpstashRawUrl =
        env.UPSTASH_REDIS_REST_URL !== undefined
          ? env.UPSTASH_REDIS_REST_URL.trim()
          : (dotEnvUpstashUrlRes.value ?? '')
      let effectiveUpstashToken =
        env.UPSTASH_REDIS_REST_TOKEN !== undefined
          ? env.UPSTASH_REDIS_REST_TOKEN.trim()
          : (dotEnvUpstashTokenRes.value ?? '')
      let effectiveUpstashUrl = ''
      const staffStorePath = resolve(backofficeRoot, configuredStaffStorePath)
      const resolveRealWithTail = (targetPath: string): string => {
        let cur = resolve(targetPath)
        const tail: string[] = []
        while (!existsSync(cur)) {
          const parent = dirname(cur)
          if (parent === cur) break
          tail.unshift(basename(cur))
          cur = parent
        }
        const realBase = existsSync(cur) ? realpathSync(cur) : cur
        return tail.length > 0 ? join(realBase, ...tail) : realBase
      }
      const hasInRepoSymlinkComponent = (rootDir: string, targetPath: string): boolean => {
        const absRoot = resolve(rootDir)
        const absTarget = resolve(targetPath)
        const normSep = (p: string) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p)
        const lexRel = normSep(relative(absRoot, absTarget))
        if (!lexRel || lexRel === '.' || lexRel === '..' || lexRel.startsWith('../') || isAbsolute(lexRel)) {
          return false
        }
        let cur = absRoot
        for (const seg of lexRel.split('/')) {
          if (!seg || seg === '.') continue
          cur = join(cur, seg)
          try {
            if (lstatSync(cur).isSymbolicLink()) return true
          } catch {
            break
          }
        }
        return false
      }
      const assertStaffStoreExcludedFromDockerContext = (rootDir: string, storePath: string): void => {
        const hasPathEntry = (p: string): boolean => {
          if (existsSync(p)) return true
          try {
            lstatSync(p)
            return true
          } catch {
            return false
          }
        }
        const dockerfilePath = join(rootDir, 'Dockerfile')
        const overrideDockerignorePath = join(rootDir, 'Dockerfile.dockerignore')
        const rootDockerignorePath = join(rootDir, '.dockerignore')
        const useOverrideIgnore = hasPathEntry(overrideDockerignorePath)
        const dockerignorePath = useOverrideIgnore ? overrideDockerignorePath : rootDockerignorePath
        const dockerignoreLabel = useOverrideIgnore ? 'Dockerfile.dockerignore' : '.dockerignore'
        if (!hasPathEntry(dockerfilePath) && !useOverrideIgnore && !hasPathEntry(rootDockerignorePath)) return
        const realRoot = resolveRealWithTail(rootDir)
        const realParent = resolveRealWithTail(dirname(storePath))
        const writeDest = join(realParent, basename(storePath))
        const normSep = (p: string) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p)
        const rel = normSep(relative(realRoot, writeDest))
        if (rel === '' || rel === '.') {
          throw new CliError('BACKOFFICE_STAFF_STORE_PATH must not resolve to the repository root.')
        }
        let leafIsSymlink = false
        try {
          leafIsSymlink = lstatSync(storePath).isSymbolicLink()
        } catch {
          leafIsSymlink = false
        }
        const isInsideContext = rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel)
        if ((isInsideContext && leafIsSymlink) || hasInRepoSymlinkComponent(rootDir, storePath)) {
          throw new CliError(
            'BACKOFFICE_STAFF_STORE_PATH must not traverse or target a symbolic link inside the Docker build context; configure the real path directly.'
          )
        }
        if (!isInsideContext) return
        if (!existsSync(dockerignorePath)) {
          throw new CliError(
            `Refusing to write Backoffice staff store inside Docker build context ('${rel}') without a ${dockerignoreLabel} excluding '${rel}' and '${rel}.*'.`
          )
        }
        if (/[\r\n*?[\]\\^]/.test(rel) || rel.startsWith('!') || rel.startsWith('#') || rel.trim() !== rel) {
          throw new CliError(
            `Refusing to write Backoffice staff store inside Docker build context ('${rel}') because the path cannot be safely excluded in ${dockerignoreLabel}.`
          )
        }
        const rules = readFileSync(dockerignorePath, 'utf8')
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line.length > 0 && !line.startsWith('#'))
        const buildGlobDp = (
          p: string,
          s: string
        ): { dp: boolean[][]; pChars: string[]; sChars: string[] } => {
          const pChars = Array.from(p)
          const sChars = Array.from(s)
          const dp: boolean[][] = Array.from({ length: pChars.length + 1 }, () =>
            new Array<boolean>(sChars.length + 1).fill(false)
          )
          dp[0]![0] = true
          for (let i = 1; i <= pChars.length; i += 1) {
            if (pChars[i - 1] === '*') dp[i]![0] = dp[i - 1]![0]!
          }
          for (let i = 1; i <= pChars.length; i += 1) {
            for (let j = 1; j <= sChars.length; j += 1) {
              if (pChars[i - 1] === '*') {
                dp[i]![j] = dp[i - 1]![j]! || dp[i]![j - 1]!
              } else if (pChars[i - 1] === '?' || pChars[i - 1] === sChars[j - 1]) {
                dp[i]![j] = dp[i - 1]![j - 1]!
              }
            }
          }
          return { dp, pChars, sChars }
        }
        const matchSegExact = (p: string, s: string): boolean => {
          const { dp, pChars, sChars } = buildGlobDp(p, s)
          return dp[pChars.length]![sChars.length]!
        }
        const matchSegAnySidecar = (p: string, prefix: string): boolean => {
          const { dp, pChars, sChars } = buildGlobDp(p, prefix)
          for (let k = 0; k < pChars.length; k += 1) {
            if (dp[k]![sChars.length]) return true
          }
          return Boolean(dp[pChars.length]![sChars.length] && pChars[pChars.length - 1] === '*')
        }
        const matchSegAllSidecars = (p: string, prefix: string): boolean => {
          const { dp, pChars, sChars } = buildGlobDp(p, prefix)
          for (let k = 1; k <= pChars.length; k += 1) {
            if (pChars[k - 1] === '*' && dp[k]![sChars.length]) {
              let restAllStars = true
              for (let r = k; r < pChars.length; r += 1) {
                if (pChars[r] !== '*') {
                  restAllStars = false
                  break
                }
              }
              if (restAllStars) return true
            }
          }
          return false
        }
        const parseDockerignoreRuleSegments = (
          rawPat: string
        ): { status: 'empty' | 'unsupported' | 'ok'; patSegs: string[] } => {
          if (!rawPat) return { status: 'empty', patSegs: [] }
          if (rawPat.includes('[') || rawPat.includes(']') || rawPat.includes('\\') || rawPat.includes('^')) {
            return { status: 'unsupported', patSegs: [] }
          }
          const patSegs: string[] = []
          for (const seg of rawPat.replace(/^\/+|\/+$/g, '').split('/')) {
            if (!seg || seg === '.') continue
            if (seg === '..') {
              if (patSegs.length === 0) return { status: 'unsupported', patSegs: [] }
              patSegs.pop()
              continue
            }
            patSegs.push(seg)
          }
          if (patSegs.length === 0) return { status: 'unsupported', patSegs: [] }
          if (patSegs.some((seg) => seg.includes('**') && seg !== '**')) {
            return { status: 'unsupported', patSegs: [] }
          }
          return { status: 'ok', patSegs }
        }
        const buildSegDp = (patSegs: string[], relSegs: string[]): boolean[][] => {
          const pLen = patSegs.length
          const m = relSegs.length
          const segDp: boolean[][] = Array.from({ length: pLen + 1 }, () =>
            new Array<boolean>(m + 1).fill(false)
          )
          segDp[0]![0] = true
          for (let a = 1; a <= pLen; a += 1) {
            for (let b = 0; b <= m; b += 1) {
              if (patSegs[a - 1] === '**') {
                segDp[a]![b] = segDp[a - 1]![b]! || (b > 0 && segDp[a]![b - 1]!)
              } else if (b > 0 && segDp[a - 1]![b - 1]) {
                segDp[a]![b] = matchSegExact(patSegs[a - 1]!, relSegs[b - 1]!)
              }
            }
          }
          return segDp
        }
        const relSegs = rel.split('/').filter(Boolean)
        const m = relSegs.length
        let storeExcluded = false
        let sidecarsExcluded = false
        for (const rawRule of rules) {
          let invert = false
          let body = rawRule.trim()
          if (body.startsWith('!')) {
            invert = true
            body = body.slice(1).trim()
          }
          if (!body) continue
          const preParsed = parseDockerignoreRuleSegments(body)
          if (preParsed.status === 'empty') continue
          if (preParsed.status === 'unsupported') {
            if (invert || body.includes('!')) {
              storeExcluded = false
              sidecarsExcluded = false
            }
            continue
          }
          const effectiveRule = invert ? `!${preParsed.patSegs.join('/')}` : preParsed.patSegs.join('/')
          if (effectiveRule.startsWith('!')) {
            const parsed = parseDockerignoreRuleSegments(effectiveRule.slice(1).trim())
            if (parsed.status === 'empty') continue
            if (parsed.status === 'unsupported') {
              storeExcluded = false
              sidecarsExcluded = false
              continue
            }
            const { patSegs } = parsed
            const pLen = patSegs.length
            const segDp = buildSegDp(patSegs, relSegs)
            let matchesException = false
            for (let b = 1; b <= m; b += 1) {
              if (segDp[pLen]![b]) {
                matchesException = true
                break
              }
            }
            if (!matchesException) {
              const lastPat = patSegs[pLen - 1]!
              if (lastPat !== '**' && segDp[pLen - 1]![m - 1] && matchSegAnySidecar(lastPat, `${relSegs[m - 1]!}.`)) {
                matchesException = true
              }
            }
            if (matchesException) {
              storeExcluded = false
              sidecarsExcluded = false
            }
            continue
          }
          const { patSegs } = preParsed
          const pLen = patSegs.length
          const segDp = buildSegDp(patSegs, relSegs)
          const lastPat = patSegs[pLen - 1]!
          const isTrailingGlobstar = lastPat === '**'
          let matchesAncestorDir = false
          if (isTrailingGlobstar) {
            if (pLen === 1) {
              matchesAncestorDir = true
            } else {
              for (let b = 1; b < m; b += 1) {
                if (segDp[pLen - 1]![b]) {
                  matchesAncestorDir = true
                  break
                }
              }
            }
          } else {
            for (let b = 1; b < m; b += 1) {
              if (segDp[pLen]![b]) {
                matchesAncestorDir = true
                break
              }
            }
          }
          const coversStore = matchesAncestorDir || (!isTrailingGlobstar && Boolean(segDp[pLen]![m]))
          const coversAllSidecars =
            matchesAncestorDir ||
            (!isTrailingGlobstar && Boolean(segDp[pLen - 1]![m - 1]) && matchSegAllSidecars(lastPat, `${relSegs[m - 1]!}.`))
          if (coversStore) storeExcluded = true
          if (coversAllSidecars) sidecarsExcluded = true
        }
        const covered = m > 0 && storeExcluded && sidecarsExcluded
        if (!covered) {
          throw new CliError(
            `Refusing to write Backoffice staff store inside Docker build context ('${rel}') because ${dockerignoreLabel} does not exclude '${rel}' and '${rel}.*'.`
          )
        }
      }
      assertStaffStoreExcludedFromDockerContext(backofficeRoot, staffStorePath)
      mkdirSync(dirname(staffStorePath), { recursive: true })
      const readCliLockHostBootId = (): string => {
        let baseId = ''
        try {
          baseId = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8')
            .trim()
            .replace(/[:~\s]/g, '_')
        } catch {
          // Non-Linux or inaccessible /proc
        }
        if (!baseId) {
          baseId = (hostname() || 'host').replace(/[:~\s]/g, '_')
        }
        try {
          const pidNs = readlinkSync('/proc/self/ns/pid').trim().replace(/[:~[\]\s]/g, '_')
          if (pidNs) return `${baseId}~${pidNs}`
        } catch {
          // Non-Linux or inaccessible /proc/self/ns/pid
        }
        return baseId
      }
      const readCliLockProcStartTicks = (pid: number): string => {
        if (!Number.isInteger(pid) || pid <= 0) return 'na'
        try {
          const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
          const closeIdx = stat.lastIndexOf(') ')
          if (closeIdx < 0) return 'na'
          const fields = stat.slice(closeIdx + 2).trim().split(/\s+/)
          const startTicks = fields[19]
          return startTicks && /^\d+$/.test(startTicks) ? startTicks : 'na'
        } catch {
          return 'na'
        }
      }
      const isCliLockTokenStale = (
        raw: string,
        fallbackMtimeMs: number,
        defaultLeaseMs: number,
        currentBootId: string
      ): boolean => {
        const parts = String(raw || '').trim().split(':')
        let ownerPid = Number.NaN
        let createdMs = Number.NaN
        let ownerLeaseMs = defaultLeaseMs
        let ownerBootId = ''
        let ownerProcStart = 'na'
        if (parts[2] === 'v2' && parts.length >= 7) {
          ownerPid = Number.parseInt(parts[0] || '', 10)
          createdMs = Number.parseInt(parts[1] || '', 10)
          const parsedLease = Number.parseInt(parts[3] || '', 10)
          if (Number.isFinite(parsedLease) && parsedLease > 0) ownerLeaseMs = parsedLease
          ownerBootId = parts[4] || ''
          ownerProcStart = parts[5] || 'na'
        } else if (parts[0] === 'v2' && parts.length >= 7) {
          ownerPid = Number.parseInt(parts[1] || '', 10)
          createdMs = Number.parseInt(parts[2] || '', 10)
          const parsedLease = Number.parseInt(parts[3] || '', 10)
          if (Number.isFinite(parsedLease) && parsedLease > 0) ownerLeaseMs = parsedLease
          ownerBootId = parts[4] || ''
          ownerProcStart = parts[5] || 'na'
        } else {
          ownerPid = Number.parseInt(parts[0] || '', 10)
          createdMs = Number.parseInt(parts[1] || '', 10)
        }
        const ageMs =
          Number.isFinite(createdMs) && createdMs > 0
            ? Date.now() - createdMs
            : Date.now() - fallbackMtimeMs
        if (ownerBootId && currentBootId && ownerBootId !== currentBootId) {
          const [ownerHost, ownerNs = ''] = ownerBootId.split('~')
          const [curHost, curNs = ''] = currentBootId.split('~')
          if (ownerHost && curHost && ownerHost === curHost && ownerNs && curNs && ownerNs !== curNs) {
            throw new CliError(
              'Refusing concurrent access to file-backed BACKOFFICE_STAFF_STORE_PATH across multiple containers/PID namespaces. File-backed Backoffice state requires a single-host, single-PID-namespace deployment; configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for multi-container deployments.'
            )
          }
          return ageMs > ownerLeaseMs
        }
        const hasValidOwnerPid = Number.isInteger(ownerPid) && ownerPid > 0
        if (!hasValidOwnerPid) return ageMs > ownerLeaseMs
        let pidDead = false
        try {
          process.kill(ownerPid, 0)
        } catch (killErr) {
          pidDead = (killErr as NodeJS.ErrnoException | null)?.code === 'ESRCH'
        }
        if (pidDead) return true
        if (ownerProcStart !== 'na') {
          const liveProcStart = readCliLockProcStartTicks(ownerPid)
          if (liveProcStart !== 'na' && liveProcStart !== ownerProcStart) return true
        }
        return false
      }
      const reapStaleCliLockIfMatch = (
        lockPath: string,
        expectedIno: number,
        expectedRaw: string,
        currentBootId: string,
        selfProcStart: string
      ): void => {
        const reapPath = `${lockPath}.reap`
        const reapToken = `${process.pid}:${Date.now()}:v2:5000:${currentBootId}:${selfProcStart}:${randomUUID().slice(0, 8)}`
        let reapAcquired = false
        try {
          const rfd = openSync(reapPath, 'wx', 0o600)
          try {
            writeFileSync(rfd, reapToken, 'utf8')
          } finally {
            closeSync(rfd)
          }
          reapAcquired = true
        } catch (reapErr) {
          if ((reapErr as NodeJS.ErrnoException | null)?.code === 'EEXIST') {
            try {
              const rst = statSync(reapPath)
              const rraw = readFileSync(reapPath, 'utf8').trim()
              if (isCliLockTokenStale(rraw, rst.mtimeMs, 5_000, currentBootId)) {
                const rstNow = statSync(reapPath)
                if (rstNow.ino === rst.ino && readFileSync(reapPath, 'utf8').trim() === rraw) {
                  unlinkSync(reapPath)
                }
              }
            } catch {
              // Concurrent reaper release
            }
          }
        }
        if (reapAcquired) {
          try {
            const stNow = statSync(lockPath)
            const rawNow = readFileSync(lockPath, 'utf8').trim()
            if (stNow.ino === expectedIno && rawNow === expectedRaw) {
              unlinkSync(lockPath)
            }
          } catch {
            // Concurrent unlock
          } finally {
            try {
              if (readFileSync(reapPath, 'utf8').trim() === reapToken) unlinkSync(reapPath)
            } catch {
              // Reaper lock already cleaned up
            }
          }
        }
      }
      const acquireBackofficeProvisionLockAsync = async (
        lockPath: string,
        maxWaitMs: number
      ): Promise<{ release: () => void; assertHeld: () => void }> => {
        const leaseMs = 180_000
        const currentBootId = readCliLockHostBootId()
        const selfProcStart = readCliLockProcStartTicks(process.pid)
        const deadline = Date.now() + maxWaitMs
        let acquired = false
        let acquiredAtMs = 0
        let lockToken = ''
        while (!acquired) {
          acquiredAtMs = Date.now()
          lockToken = `${process.pid}:${acquiredAtMs}:v2:${leaseMs}:${currentBootId}:${selfProcStart}:${randomUUID().slice(0, 8)}`
          try {
            const fd = openSync(lockPath, 'wx', 0o600)
            try {
              writeFileSync(fd, lockToken, 'utf8')
            } finally {
              closeSync(fd)
            }
            acquired = true
          } catch (lockErr) {
            if ((lockErr as NodeJS.ErrnoException | null)?.code === 'EEXIST') {
              try {
                const st = statSync(lockPath)
                const raw = readFileSync(lockPath, 'utf8').trim()
                if (isCliLockTokenStale(raw, st.mtimeMs, leaseMs, currentBootId)) {
                  reapStaleCliLockIfMatch(lockPath, st.ino, raw, currentBootId, selfProcStart)
                }
              } catch {
                // Concurrent unlock
              }
              if (Date.now() >= deadline) {
                throw new CliError(`Timed out waiting for Backoffice provisioning lock (${lockPath}).`)
              }
              await new Promise((resolveWait) => setTimeout(resolveWait, 15))
              continue
            }
            throw lockErr
          }
        }
        return {
          assertHeld: () => {
            if (!existsSync(lockPath) || readFileSync(lockPath, 'utf8') !== lockToken) {
              throw new CliError(`Lost Backoffice provisioning lock ownership (${lockPath}).`)
            }
          },
          release: () => {
            try {
              if (readFileSync(lockPath, 'utf8') === lockToken) unlinkSync(lockPath)
            } catch {
              // Already cleaned up
            }
          }
        }
      }
      const ownerEnvPath = join(backofficeRoot, '.env.backoffice-owner.local')
      backofficeProvisionLock = await acquireBackofficeProvisionLockAsync(
        `${ownerEnvPath}.provision.lock`,
        Math.max(15_000, timeoutMs * 4)
      )

      const rawExplicitEnvHash = (env.BACKOFFICE_OWNER_PASSWORD_HASH || '').trim()
      const explicitEnvHash = rawExplicitEnvHash.startsWith('scrypt$') ? rawExplicitEnvHash : ''
      const explicitEnvTotpHex = (env.BACKOFFICE_OWNER_TOTP_SECRET_HEX || '').trim()
      const explicitEnvOwnerId = (env.BACKOFFICE_OWNER_ID || '').trim()
      let existingHash = ''
      let existingTotpHex = ''
      let existingOwnerId = ''
      let ownerEnvFileEmail = ''
      let ownerEnvFileHash = ''
      let ownerEnvFileTotpHex = ''
      let ownerEnvFileId = ''
      let ownerEnvFileTempPassword = ''
      let ownerEnvFileVpnSecret = ''
      let ownerEnvRawContent = ''
      let ownerEnvPendingUpstash = false
      let ownerEnvPendingWelcomeEmail = false
      let ownerEnvUpstashTarget = ''
      let ownerEnvIsUpstashFile = false
      if (existsSync(ownerEnvPath)) {
        try {
          ownerEnvRawContent = readFileSync(ownerEnvPath, 'utf8')
          ownerEnvPendingUpstash =
            /^#\s*eggy-upstash-bootstrap-state:\s*pending\s*$/m.test(ownerEnvRawContent)
          ownerEnvPendingWelcomeEmail =
            /^#\s*eggy-owner-welcome-email:\s*pending\s*$/m.test(ownerEnvRawContent)
          ownerEnvUpstashTarget =
            /^#\s*eggy-upstash-bootstrap-target:\s*([a-f0-9]{16,64})\s*$/m.exec(ownerEnvRawContent)?.[1] ||
            ''
          ownerEnvIsUpstashFile =
            /Upstash Redis authoritative store/i.test(ownerEnvRawContent) ||
            Boolean(ownerEnvUpstashTarget)
          ownerEnvFileEmail = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_EMAIL').toLowerCase()
          if (!ownerEnvFileEmail || ownerEnvFileEmail === ownerEmail) {
            const hm = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_PASSWORD_HASH')
            const tm = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_TOTP_SECRET_HEX')
            const im = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_ID')
            const pm = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_TEMP_PASSWORD')
            const vm = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_VPN_HEADER_SECRET').trim()
            if (hm.startsWith('scrypt$')) ownerEnvFileHash = hm
            if (tm) ownerEnvFileTotpHex = tm
            if (/^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/.test(im)) ownerEnvFileId = im
            if (pm) ownerEnvFileTempPassword = pm
            if (vm.length >= 32) {
              ownerEnvFileVpnSecret = vm
              if (existingVpnSecret.length < 32) {
                vpnHeaderSecret = vm
                runtimeEnv.set('BACKOFFICE_VPN_HEADER_SECRET', vpnHeaderSecret)
              }
            }
          }
        } catch {
          // Best-effort read of existing bootstrap file
        }
      }

      const earlyProjectRef = targetProjectRef
      type RemoteVercelEnvEntry = {
        id?: unknown
        key?: unknown
        value?: unknown
        type?: unknown
        target?: unknown
        gitBranch?: unknown
        customEnvironmentIds?: unknown
      }
      const remoteEnvEntries: RemoteVercelEnvEntry[] = []
      {
        const seenEarlyCursors = new Set<string>()
        let nextEarlyCursor: string | null = null
        for (let page = 0; page < 10; page += 1) {
          const qsParts: string[] = []
          if (teamParam) qsParts.push(`teamId=${encodeURIComponent(teamParam)}`)
          if (nextEarlyCursor) qsParts.push(`until=${encodeURIComponent(nextEarlyCursor)}`)
          const earlyQs = qsParts.length > 0 ? `?${qsParts.join('&')}` : teamOnlyQs
          const remoteProjectEnvRes = await fetchJsonSafe(
            fetchFn,
            `https://api.vercel.com/v10/projects/${encodeURIComponent(earlyProjectRef)}/env${earlyQs}`,
            {
              headers: {
                Authorization: `Bearer ${vercelToken}`,
                Accept: 'application/json'
              }
            },
            timeoutMs
          )
          if (!remoteProjectEnvRes.ok) {
            throw new CliError(
              `Unable to inspect existing Vercel environment variables on '${projectName}' before Backoffice owner provisioning (HTTP ${remoteProjectEnvRes.status}).`
            )
          }
          let pageEntries: RemoteVercelEnvEntry[]
          let rawEarlyNext: unknown = null
          if (Array.isArray(remoteProjectEnvRes.data)) {
            pageEntries = remoteProjectEnvRes.data as RemoteVercelEnvEntry[]
          } else if (
            remoteProjectEnvRes.data &&
            typeof remoteProjectEnvRes.data === 'object' &&
            Array.isArray((remoteProjectEnvRes.data as { envs?: unknown }).envs)
          ) {
            pageEntries = (remoteProjectEnvRes.data as { envs: RemoteVercelEnvEntry[] }).envs
            const pag = (remoteProjectEnvRes.data as { pagination?: { next?: unknown } | null })
              .pagination
            rawEarlyNext = pag && typeof pag === 'object' ? pag.next : null
          } else {
            throw new CliError(
              `Received an unrecognized environment-variable response format from Vercel project '${projectName}' before Backoffice owner provisioning.`
            )
          }
          if (
            pageEntries.some(
              (entry) => !entry || typeof entry !== 'object' || Array.isArray(entry)
            )
          ) {
            throw new CliError(
              `Received malformed environment-variable entries from Vercel project '${projectName}' before Backoffice owner provisioning.`
            )
          }
          remoteEnvEntries.push(...pageEntries)
          if (rawEarlyNext === null || rawEarlyNext === undefined || rawEarlyNext === '') {
            nextEarlyCursor = null
            break
          }
          const curStr = String(rawEarlyNext).trim()
          if (!curStr || seenEarlyCursors.has(curStr)) {
            throw new CliError(
              `Could not complete paginated environment-variable inspection on Vercel project '${projectName}' before Backoffice owner provisioning.`
            )
          }
          seenEarlyCursors.add(curStr)
          nextEarlyCursor = curStr
        }
        if (nextEarlyCursor !== null) {
          throw new CliError(
            `Incomplete paginated environment-variable listing on Vercel project '${projectName}' before Backoffice owner provisioning.`
          )
        }
      }
      const EARLY_OWNER_SECRET_KEYS = new Set<string>([
        'BACKOFFICE_OWNER_PASSWORD_HASH',
        'BACKOFFICE_OWNER_TOTP_SECRET_HEX',
        'BACKOFFICE_OWNER_ID'
      ])
      const earlyPreloadedOwnerRows: Array<{
        id: string
        key: string
        targets: string[]
        gitBranch: string
        customIds: string[]
        readableValue: string | null
      }> = []
      for (const entry of remoteEnvEntries) {
        const k = typeof entry.key === 'string' ? entry.key : ''
        if (!EARLY_OWNER_SECRET_KEYS.has(k)) continue
        const rowId = typeof entry.id === 'string' ? entry.id.trim() : ''
        const rowType = typeof entry.type === 'string' ? entry.type.trim().toLowerCase() : ''
        const rowBranch = typeof entry.gitBranch === 'string' ? entry.gitBranch.trim() : ''
        const rowTargets = Array.isArray(entry.target)
          ? entry.target.filter((t): t is string => typeof t === 'string')
          : typeof entry.target === 'string' && entry.target.trim() !== ''
            ? [entry.target.trim()]
            : []
        const rowCustomIds = Array.isArray(entry.customEnvironmentIds)
          ? entry.customEnvironmentIds.filter(
              (cid): cid is string => typeof cid === 'string' && cid.trim().length > 0
            )
          : []
        let readableValue: string | null = null
        if (rowType === 'sensitive') {
          readableValue = null
        } else if (rowType === 'plain' && typeof entry.value === 'string') {
          readableValue = entry.value
        } else if (rowId) {
          const detailRes = await fetchJsonSafe(
            fetchFn,
            `https://api.vercel.com/v1/projects/${encodeURIComponent(earlyProjectRef)}/env/${encodeURIComponent(rowId)}${teamOnlyQs}`,
            {
              headers: {
                Authorization: `Bearer ${vercelToken}`,
                Accept: 'application/json'
              }
            },
            timeoutMs
          ).catch(() => null)
          if (
            detailRes?.ok &&
            detailRes.data &&
            typeof detailRes.data === 'object' &&
            typeof (detailRes.data as { value?: unknown }).value === 'string'
          ) {
            readableValue = (detailRes.data as { value: string }).value
          } else if (typeof entry.value === 'string') {
            readableValue = entry.value
          }
        }
        earlyPreloadedOwnerRows.push({
          id: rowId,
          key: k,
          targets: rowTargets,
          gitBranch: rowBranch,
          customIds: rowCustomIds,
          readableValue
        })
      }
      const assertPreloadedOwnerNonProdIsolation = (
        proposedByKey: ReadonlyMap<string, string>
      ): void => {
        for (const k of EARLY_OWNER_SECRET_KEYS) {
          const proposedVal = proposedByKey.get(k) ?? ''
          if (!proposedVal) continue
          let preProdVal: string | null = null
          const preSharedIds = new Set<string>()
          for (const row of earlyPreloadedOwnerRows) {
            if (row.key !== k) continue
            if (row.targets.includes('production') && !row.gitBranch) {
              if (row.readableValue !== null && preProdVal === null) {
                preProdVal = row.readableValue
              }
              if (
                row.id &&
                (row.targets.some((t) => t !== 'production') || row.customIds.length > 0)
              ) {
                preSharedIds.add(row.id)
              }
            }
          }
          for (const row of earlyPreloadedOwnerRows) {
            if (row.key !== k) continue
            const hasNonProd =
              row.targets.some((t) => t !== 'production') ||
              row.customIds.length > 0 ||
              row.gitBranch.length > 0
            if (!hasNonProd) continue
            if (!row.id) {
              throw new CliError(
                `Found non-production copy of '${k}' without an entry ID on Vercel project '${projectName}'; remove non-production targeting before retrying.`
              )
            }
            if (
              row.customIds.length > 0 ||
              (row.gitBranch.length > 0 && row.targets.includes('production'))
            ) {
              throw new CliError(
                `Refusing to leave or overwrite custom/branch-scoped '${k}' entry (${row.id}) on Vercel project '${projectName}'; remove non-production targeting manually.`
              )
            }
            const isVerified =
              row.readableValue !== null &&
              (row.readableValue === proposedVal ||
                (preProdVal !== null && row.readableValue === preProdVal) ||
                preSharedIds.has(row.id))
            if (!isVerified) {
              throw new CliError(
                `Refusing to overwrite or leave unverified non-production '${k}' entry (${row.id}${row.gitBranch ? `, gitBranch=${row.gitBranch}` : ''}) on Vercel project '${projectName}'; remove non-production copies of Backoffice owner credentials first.`
              )
            }
          }
        }
      }
      const hasScopedRemoteUpstashPair = (scope: 'production' | 'preview'): boolean => {
        const matchesProvisionedScope = (entry: RemoteVercelEnvEntry): boolean => {
          if (typeof entry.gitBranch === 'string' && entry.gitBranch.trim() !== '') {
            return false
          }
          if (Array.isArray(entry.target)) {
            return entry.target.includes(scope)
          }
          if (typeof entry.target === 'string' && entry.target.trim() !== '') {
            return entry.target.trim() === scope
          }
          if (Array.isArray(entry.customEnvironmentIds) && entry.customEnvironmentIds.length > 0) {
            return false
          }
          return true
        }
        return (
          remoteEnvEntries.some(
            (entry) => entry?.key === 'UPSTASH_REDIS_REST_URL' && matchesProvisionedScope(entry)
          ) &&
          remoteEnvEntries.some(
            (entry) => entry?.key === 'UPSTASH_REDIS_REST_TOKEN' && matchesProvisionedScope(entry)
          )
        )
      }
      const remoteHasProdUpstash = hasScopedRemoteUpstashPair('production')
      const remoteVercelHasUpstash =
        remoteHasProdUpstash || hasScopedRemoteUpstashPair('preview')
      if (!hasExplicitProductionUpstashSource) {
        let canRecoverPendingUpstash = false
        if (
          remoteHasProdUpstash &&
          ownerEnvPendingUpstash &&
          ownerEnvUpstashTarget &&
          effectiveUpstashRawUrl &&
          effectiveUpstashToken
        ) {
          const computeTargetDigest = (rawU: string): string => {
            try {
              const safeU = validateSafeUpstashRestUrl(rawU)
              const parsedU = new URL(safeU)
              return createHash('sha256')
                .update(`${parsedU.origin}${stripTrailingSlashes(parsedU.pathname)}`)
                .digest('hex')
                .slice(0, 32)
            } catch {
              return ''
            }
          }
          const localCandidateTarget = computeTargetDigest(effectiveUpstashRawUrl)
          if (localCandidateTarget === ownerEnvUpstashTarget) {
            const prodUrlEntry = remoteEnvEntries.find((entry) => {
              if (entry?.key !== 'UPSTASH_REDIS_REST_URL') return false
              if (typeof entry.gitBranch === 'string' && entry.gitBranch.trim() !== '') return false
              if (Array.isArray(entry.target)) return entry.target.includes('production')
              if (typeof entry.target === 'string' && entry.target.trim() !== '') {
                return entry.target.trim() === 'production'
              }
              return !(
                Array.isArray(entry.customEnvironmentIds) && entry.customEnvironmentIds.length > 0
              )
            }) as (RemoteVercelEnvEntry & { id?: unknown; value?: unknown }) | undefined
            let remoteProdUrlVal =
              typeof prodUrlEntry?.value === 'string' ? prodUrlEntry.value.trim() : ''
            if (!remoteProdUrlVal && typeof prodUrlEntry?.id === 'string' && prodUrlEntry.id) {
              const detailRes = await fetchJsonSafe(
                fetchFn,
                `https://api.vercel.com/v1/projects/${encodeURIComponent(earlyProjectRef)}/env/${encodeURIComponent(prodUrlEntry.id)}${teamOnlyQs}`,
                {
                  headers: {
                    Authorization: `Bearer ${vercelToken}`,
                    Accept: 'application/json'
                  }
                },
                timeoutMs
              ).catch(() => null)
              const detailObj =
                detailRes?.ok && detailRes.data && typeof detailRes.data === 'object'
                  ? (detailRes.data as { value?: unknown })
                  : null
              if (typeof detailObj?.value === 'string') {
                remoteProdUrlVal = detailObj.value.trim()
              }
            }
            if (remoteProdUrlVal && computeTargetDigest(remoteProdUrlVal) === ownerEnvUpstashTarget) {
              canRecoverPendingUpstash = true
              upstashUrlFromExplicitProdDotEnv = true
              upstashTokenFromExplicitProdDotEnv = true
            }
          }
        }
        if (!canRecoverPendingUpstash) {
          effectiveUpstashRawUrl = ''
          effectiveUpstashToken = ''
        }
      }
      if (effectiveUpstashRawUrl && effectiveUpstashToken) {
        effectiveUpstashUrl =
          runtimeEnv.get('UPSTASH_REDIS_REST_URL') ||
          validateSafeUpstashRestUrl(effectiveUpstashRawUrl)
        if (!runtimeEnv.has('UPSTASH_REDIS_REST_URL')) {
          const dotEnvUpstashHost = new URL(effectiveUpstashUrl).hostname
          if (!isLoopbackHostname(dotEnvUpstashHost) && !options.fetchFn && fetchFn === NATIVE_FETCH) {
            await assertPublicDnsResolution(dotEnvUpstashHost, 'UPSTASH_REDIS_REST_URL')
          }
          runtimeEnv.set('UPSTASH_REDIS_REST_URL', effectiveUpstashUrl)
        }
        if (!runtimeEnv.has('UPSTASH_REDIS_REST_TOKEN')) {
          runtimeEnv.set('UPSTASH_REDIS_REST_TOKEN', effectiveUpstashToken)
        }
        for (const entry of remoteEnvEntries) {
          if (
            !entry ||
            (entry.key !== 'UPSTASH_REDIS_REST_TOKEN' && entry.key !== 'UPSTASH_REDIS_REST_URL')
          ) {
            continue
          }
          const eType = typeof entry.type === 'string' ? entry.type.trim().toLowerCase() : ''
          if (eType !== 'sensitive') continue
          const eTargets = Array.isArray(entry.target)
            ? entry.target.filter((t): t is string => typeof t === 'string')
            : typeof entry.target === 'string' && entry.target.trim() !== ''
              ? [entry.target.trim()]
              : []
          const eBranch = typeof entry.gitBranch === 'string' ? entry.gitBranch.trim() : ''
          const eCustomIds = Array.isArray(entry.customEnvironmentIds)
            ? entry.customEnvironmentIds.filter(
                (cid): cid is string => typeof cid === 'string' && cid.trim().length > 0
              )
            : []
          const overlapsProd = eTargets.includes('production')
          const overlapsNonProd =
            eTargets.some((t) => t !== 'production') || eCustomIds.length > 0 || eBranch.length > 0
          if (overlapsProd && overlapsNonProd) {
            const eid =
              typeof (entry as { id?: unknown }).id === 'string'
                ? String((entry as { id: string }).id)
                : 'unknown'
            throw new CliError(
              `Refusing to narrow shared write-only '${entry.key}' entry (${eid}) to Production on Vercel project '${projectName}' without a separate non-production Upstash binding; configure distinct Preview/Development Upstash credentials first.`
            )
          }
        }
      }

      const webauthnSidecarPath = `${staffStorePath}.webauthn.json`
      const mfaSidecarPath = `${staffStorePath}.mfa.json`
      const commitMarkerPath = `${staffStorePath}.commit.json`
      const writeAtomic0600 = (targetPath: string, data: string): void => {
        const tmpPath = `${targetPath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`
        try {
          writeFileSync(tmpPath, data, { mode: 0o600 })
          chmodSync(tmpPath, 0o600)
          renameSync(tmpPath, targetPath)
          chmodSync(targetPath, 0o600)
        } catch (err) {
          try {
            if (existsSync(tmpPath)) unlinkSync(tmpPath)
          } catch {
            // ignore cleanup errors
          }
          throw err
        }
      }
      const restoreAtomic0600 = (targetPath: string, prevContent: string | null): void => {
        if (prevContent !== null) {
          writeAtomic0600(targetPath, prevContent)
        } else if (existsSync(targetPath)) {
          unlinkSync(targetPath)
        }
      }
      const precomputedTempPassword = generateBackofficeBootstrapPassword(24)
      const precomputedHash = (() => {
        const saltBuf = randomBytes(16)
        const derived = scryptSync(precomputedTempPassword, saltBuf, 64, {
          N: 16384,
          r: 8,
          p: 1,
          maxmem: 32 * 1024 * 1024
        }).toString('hex')
        return `scrypt$16384$8$1$${saltBuf.toString('hex')}$${derived}`
      })()
      const precomputedTotpHex = randomBytes(20).toString('hex')
      const totpIssuer = `${projectName} Backoffice`
      let tempPassword = ''
      let ownerBootstrappedNow = false

      let skipLocalFileBootstrap = false
      let skipOwnerEnvSync = false
      let shouldFinalizeUpstashOwnerEnv = false
      let shouldFinalizeLocalWelcomeEmail = false
      let activeUpstashTargetId = ''
      const acquireStaffLockSync = (
        lockPath: string
      ): { release: () => void; assertHeld: () => void } => {
        mkdirSync(dirname(lockPath), { recursive: true })
        const waitBuf = new Int32Array(new SharedArrayBuffer(4))
        const leaseMs = Math.max(30_000, timeoutMs * 4)
        const currentBootId = readCliLockHostBootId()
        const selfProcStart = readCliLockProcStartTicks(process.pid)
        const deadline = Date.now() + 5_000
        let acquired = false
        let acquiredAtMs = 0
        let lockToken = ''
        while (!acquired) {
          acquiredAtMs = Date.now()
          lockToken = `${process.pid}:${acquiredAtMs}:v2:${leaseMs}:${currentBootId}:${selfProcStart}:${randomUUID().slice(0, 8)}`
          try {
            const fd = openSync(lockPath, 'wx', 0o600)
            try {
              writeFileSync(fd, lockToken, 'utf8')
            } finally {
              closeSync(fd)
            }
            acquired = true
          } catch (lockErr) {
            if ((lockErr as NodeJS.ErrnoException | null)?.code === 'EEXIST') {
              try {
                const st = statSync(lockPath)
                const raw = readFileSync(lockPath, 'utf8').trim()
                if (isCliLockTokenStale(raw, st.mtimeMs, leaseMs, currentBootId)) {
                  reapStaleCliLockIfMatch(lockPath, st.ino, raw, currentBootId, selfProcStart)
                }
              } catch {
                // Concurrent unlock
              }
              if (Date.now() >= deadline) {
                throw new Error(`Timed out waiting for exclusive lock on ${lockPath}`, {
                  cause: lockErr
                })
              }
              Atomics.wait(waitBuf, 0, 0, 10)
              continue
            }
            throw lockErr
          }
        }
        return {
          assertHeld: () => {
            if (!existsSync(lockPath) || readFileSync(lockPath, 'utf8') !== lockToken) {
              throw new Error(`Lost exclusive lock ownership on ${lockPath}`)
            }
          },
          release: () => {
            try {
              if (readFileSync(lockPath, 'utf8') === lockToken) unlinkSync(lockPath)
            } catch {
              // Lock already cleaned up
            }
          }
        }
      }
      const acquireOwnerEnvLockOrdered = (): void => {
        if (backofficeOwnerEnvFileLock) return
        const sLock = acquireStaffLockSync(`${staffStorePath}.lock`)
        let wLock: { release: () => void; assertHeld: () => void } | null = null
        try {
          wLock = acquireStaffLockSync(`${webauthnSidecarPath}.lock`)
          backofficeOwnerEnvFileLock = acquireStaffLockSync(`${ownerEnvPath}.lock`)
        } finally {
          try {
            wLock?.release()
          } catch {
            // ignore
          }
          try {
            sLock.release()
          } catch {
            // ignore
          }
        }
      }

      hasAuthoritativeUpstash = Boolean(
        (effectiveUpstashUrl && effectiveUpstashToken) || remoteVercelHasUpstash
      )
      if (!hasAuthoritativeUpstash && ownerEnvPendingUpstash) {
        throw new CliError(
          `Cannot overwrite '.env.backoffice-owner.local' while an unfinished production Upstash Backoffice owner bootstrap is still pending; complete production Upstash onboarding first.`
        )
      }
      if (effectiveUpstashUrl && effectiveUpstashToken) {
        activeUpstashTargetId = (() => {
          const safeU = validateSafeUpstashRestUrl(effectiveUpstashUrl)
          const u = new URL(safeU)
          return createHash('sha256')
            .update(`${u.origin}${stripTrailingSlashes(u.pathname)}`)
            .digest('hex')
            .slice(0, 32)
        })()
        if (
          ownerEnvPendingUpstash &&
          (!ownerEnvUpstashTarget || ownerEnvUpstashTarget !== activeUpstashTargetId)
        ) {
          throw new CliError(
            `Cannot run Upstash Backoffice owner provisioning while an unfinished pending bootstrap (.env.backoffice-owner.local) targets a different Upstash Redis endpoint; complete or remove the pending setup file before provisioning another deployment.`
          )
        }
        if (
          (ownerEnvUpstashTarget && ownerEnvUpstashTarget !== activeUpstashTargetId) ||
          !ownerEnvIsUpstashFile
        ) {
          ownerEnvFileHash = ''
          ownerEnvFileTotpHex = ''
          ownerEnvFileId = ''
          ownerEnvFileTempPassword = ''
          if (ownerEnvFileVpnSecret && existingVpnSecret.length < 32) {
            ownerEnvFileVpnSecret = ''
            vpnHeaderSecret = randomBytes(32).toString('hex')
            runtimeEnv.set('BACKOFFICE_VPN_HEADER_SECRET', vpnHeaderSecret)
          }
          ownerEnvFileVpnSecret = ''
        }
        const upstashPipeRes = await fetchJsonSafe(
          fetchFn,
          `${effectiveUpstashUrl}/pipeline`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${effectiveUpstashToken}`,
              'Content-Type': 'application/json',
              Accept: 'application/json'
            },
            body: JSON.stringify([
              ['HGETALL', 'bo:staff:accounts'],
              ['SMEMBERS', 'bo:staff:removed_ids'],
              ['HGETALL', 'bo:staff:revoked_before'],
              ['GET', 'bo:staff_state'],
              ['HGETALL', 'bo:staff:webauthn_passkeys']
            ])
          },
          timeoutMs
        )
        if (!upstashPipeRes.ok || !Array.isArray(upstashPipeRes.data)) {
          throw new CliError(
            `Unable to verify authoritative Upstash Redis Backoffice staff state before owner provisioning (HTTP ${upstashPipeRes.status}).`
          )
        }
        const pipeSlots = upstashPipeRes.data as Array<{ result?: unknown; error?: unknown }>
        const isValidRedisHashResult = (val: unknown): boolean =>
          (Array.isArray(val) && val.length % 2 === 0 && val.every((v) => typeof v === 'string')) ||
          (val !== null && typeof val === 'object' && !Array.isArray(val))
        const isValidRedisSetResult = (val: unknown): boolean =>
          Array.isArray(val) && val.every((v) => typeof v === 'string')
        const isValidRedisGetResult = (val: unknown): boolean =>
          val === null || typeof val === 'string'
        const hasValidPipeSlotResult = (
          idx: number,
          validator: (val: unknown) => boolean
        ): boolean => {
          const slot = pipeSlots[idx]
          return Boolean(
            slot &&
              typeof slot === 'object' &&
              !slot.error &&
              Object.prototype.hasOwnProperty.call(slot, 'result') &&
              validator(slot.result)
          )
        }
        if (
          pipeSlots.length < 5 ||
          !hasValidPipeSlotResult(0, isValidRedisHashResult) ||
          !hasValidPipeSlotResult(1, isValidRedisSetResult) ||
          !hasValidPipeSlotResult(2, isValidRedisHashResult) ||
          !hasValidPipeSlotResult(3, isValidRedisGetResult) ||
          !hasValidPipeSlotResult(4, isValidRedisHashResult)
        ) {
          throw new CliError(
            'Unable to verify authoritative Upstash Redis Backoffice staff state before owner provisioning.'
          )
        }
        const parseRedisHash = (raw: unknown): Record<string, string> => {
          const out: Record<string, string> = {}
          if (Array.isArray(raw)) {
            for (let i = 0; i + 1 < raw.length; i += 2) {
              const k = String(raw[i] ?? '').trim()
              if (k) out[k] = String(raw[i + 1] ?? '')
            }
          } else if (raw && typeof raw === 'object') {
            for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
              if (k.trim()) out[k.trim()] = String(v ?? '')
            }
          }
          return out
        }
        const upstashAccountsMap = parseRedisHash(pipeSlots[0]?.result)
        const upstashRemovedIds = new Set(
          Array.isArray(pipeSlots[1]?.result)
            ? (pipeSlots[1]!.result as unknown[]).map((v) => String(v || '').trim()).filter(Boolean)
            : []
        )
        const upstashRevokedBefore = parseRedisHash(pipeSlots[2]?.result)
        const upstashLegacyRaw =
          typeof pipeSlots[3]?.result === 'string' && pipeSlots[3]!.result.trim()
            ? pipeSlots[3]!.result
            : null
        const upstashWebauthnMap = parseRedisHash(pipeSlots[4]?.result)
        const upstashPopulated =
          Object.keys(upstashAccountsMap).length > 0 ||
          upstashRemovedIds.size > 0 ||
          Object.keys(upstashRevokedBefore).length > 0 ||
          Boolean(upstashLegacyRaw) ||
          Object.keys(upstashWebauthnMap).length > 0

        if (upstashPopulated) {
          let parsedLegacySnapshot: {
            staff?: Array<Record<string, unknown>>
            removedStaffIds?: unknown[]
          } | null = null
          if (upstashLegacyRaw) {
            try {
              parsedLegacySnapshot = JSON.parse(upstashLegacyRaw) as {
                staff?: Array<Record<string, unknown>>
                removedStaffIds?: unknown[]
              }
              if (Array.isArray(parsedLegacySnapshot?.removedStaffIds)) {
                for (const rid of parsedLegacySnapshot.removedStaffIds) {
                  const cleanRid = typeof rid === 'string' ? rid.trim() : ''
                  if (cleanRid) upstashRemovedIds.add(cleanRid)
                }
              }
            } catch {
              throw new CliError(
                'Authoritative Upstash Redis legacy Backoffice staff snapshot is unreadable; reconcile Upstash state before running owner provisioning.'
              )
            }
          }
          const upstashStaff: Array<Record<string, unknown>> = []
          const upstashAllIds = new Set<string>(upstashRemovedIds)
          for (const [id, rawJson] of Object.entries(upstashAccountsMap)) {
            upstashAllIds.add(id)
            if (upstashRemovedIds.has(id)) continue
            try {
              const parsedRec = JSON.parse(rawJson) as Record<string, unknown>
              if (!parsedRec || typeof parsedRec !== 'object' || Array.isArray(parsedRec)) {
                throw new Error('Invalid account record')
              }
              upstashStaff.push({ ...parsedRec, id })
            } catch {
              throw new CliError(
                'Authoritative Upstash Redis Backoffice staff store contains unreadable records; reconcile Upstash state before running owner provisioning.'
              )
            }
          }
          const seenUpstashIds = new Set<string>(Object.keys(upstashAccountsMap))
          if (parsedLegacySnapshot && Array.isArray(parsedLegacySnapshot.staff)) {
            parsedLegacySnapshot.staff.forEach((item, idx) => {
              if (!item || typeof item !== 'object') return
              const id =
                typeof item.id === 'string' && item.id.trim()
                  ? item.id.trim()
                  : `bo_staff_${idx + 1}`
              upstashAllIds.add(id)
              if (!upstashRemovedIds.has(id) && !seenUpstashIds.has(id)) {
                seenUpstashIds.add(id)
                upstashStaff.push({ ...item, id })
              }
            })
          }
          const invitedUuidRe = /^bo_[0-9a-f]{8}-[0-9a-f]$/i
          const validOwnerIdCheckRe = /^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/
          const activeUpstashIds = new Set(
            upstashStaff.map((rec) => String(rec.id || '').trim()).filter(Boolean)
          )
          const rawKnownUpstashOwnerId = (
            (validOwnerIdCheckRe.test(explicitEnvOwnerId) ? explicitEnvOwnerId : '') ||
            (validOwnerIdCheckRe.test(ownerEnvFileId) ? ownerEnvFileId : '')
          ).trim()
          const knownUpstashOwnerId =
            rawKnownUpstashOwnerId && activeUpstashIds.has(rawKnownUpstashOwnerId)
              ? rawKnownUpstashOwnerId
              : ''
          const anyUpstashOwnerId = Array.from(activeUpstashIds).some((id) =>
            /^bo_owner_\d+$/.test(id)
          )
          const ambiguousUpstashSuperadmins =
            !knownUpstashOwnerId && !anyUpstashOwnerId
              ? upstashStaff.filter(
                  (rec) =>
                    !invitedUuidRe.test(String(rec.id || '').trim()) && rec.role === 'superadmin'
                )
              : []
          if (!knownUpstashOwnerId && !anyUpstashOwnerId && ambiguousUpstashSuperadmins.length > 1) {
            throw new CliError(
              'Ambiguous Backoffice owner identity in Upstash Redis: multiple custom-ID superadmin accounts exist without BACKOFFICE_OWNER_ID. Set BACKOFFICE_OWNER_ID explicitly before running owner provisioning.'
            )
          }
          const isUpstashOwnerSlot = (rec: Record<string, unknown> | undefined): boolean => {
            if (!rec) return false
            const id = String(rec.id || '').trim()
            if (knownUpstashOwnerId) {
              return id === knownUpstashOwnerId || /^bo_owner_\d+$/.test(id)
            }
            if (/^bo_owner_\d+$/.test(id)) return true
            if (anyUpstashOwnerId) return false
            if (invitedUuidRe.test(id)) return false
            return rec.role === 'superadmin'
          }
          const upstashEmailRec = upstashStaff.find(
            (rec) => String(rec.email || '').trim().toLowerCase() === ownerEmail
          )
          const upstashHasOtherOwner = upstashStaff.some(
            (rec) =>
              isUpstashOwnerSlot(rec) &&
              String(rec.email || '').trim().toLowerCase() !== ownerEmail
          )
          const upstashEmailIsOwner = isUpstashOwnerSlot(upstashEmailRec)
          const upstashOwnerHash =
            upstashEmailIsOwner && typeof upstashEmailRec?.passwordHash === 'string'
              ? upstashEmailRec.passwordHash.trim()
              : ''
          const upstashOwnerTotp =
            upstashEmailIsOwner && typeof upstashEmailRec?.totpSecretHex === 'string'
              ? upstashEmailRec.totpSecretHex.trim()
              : ''
          const upstashOwnerId =
            upstashEmailIsOwner && typeof upstashEmailRec?.id === 'string'
              ? upstashEmailRec.id.trim()
              : ''
          const localOwnerMismatch = Boolean(ownerEnvFileEmail && ownerEnvFileEmail !== ownerEmail)
          if (
            upstashHasOtherOwner ||
            !upstashEmailIsOwner ||
            !upstashOwnerHash.startsWith('scrypt$') ||
            localOwnerMismatch
          ) {
            throw new CliError(
              `Cannot replace or retire Backoffice owner via 'eggy vercel' while the deployment's Upstash Redis store is already populated with prior staff state. Manage or rotate staff accounts inside the Backoffice Security console (or reset the authoritative Upstash store explicitly) before re-running 'eggy vercel'.`
            )
          }
          existingHash = upstashOwnerHash
          existingTotpHex = upstashOwnerTotp || explicitEnvTotpHex || ownerEnvFileTotpHex
          existingOwnerId = /^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/.test(upstashOwnerId) ? upstashOwnerId : ''
          readiness.backofficeOwnerBootstrapped = true
          skipLocalFileBootstrap = true
          if (
            ownerEnvPendingUpstash &&
            ownerEnvUpstashTarget === activeUpstashTargetId &&
            (!ownerEnvFileEmail || ownerEnvFileEmail === ownerEmail)
          ) {
            if (
              ownerEnvFileHash === upstashOwnerHash &&
              ownerEnvFileTempPassword &&
              upstashEmailRec?.mustChangePassword !== false
            ) {
              tempPassword = ownerEnvFileTempPassword
              shouldFinalizeUpstashOwnerEnv = true
            } else if (existsSync(ownerEnvPath)) {
              backofficeProvisionLock?.assertHeld()
              const clearedPending = readFileSync(ownerEnvPath, 'utf8')
                .split(/\r?\n/)
                .filter((ln) => !/^#\s*eggy-upstash-bootstrap-state:\s*pending\s*$/.test(ln))
                .join('\n')
              writeAtomic0600(ownerEnvPath, clearedPending)
              ownerEnvPendingUpstash = false
            }
          }
        } else if (
          existsSync(staffStorePath) ||
          existsSync(`${staffStorePath}.webauthn.json`) ||
          existsSync(`${staffStorePath}.mfa.json`) ||
          existsSync(`${staffStorePath}.commit.json`)
        ) {
          throw new CliError(
            `Cannot switch Backoffice to an empty Upstash Redis store while local file-backed staff or MFA state already exists; migrate or remove local Backoffice store files explicitly before provisioning an empty Upstash store.`
          )
        } else {
          if (ownerEnvFileEmail && ownerEnvFileEmail !== ownerEmail) {
            throw new CliError(
              `Cannot replace or retire Backoffice owner via 'eggy vercel' while Upstash Redis is configured; manage staff accounts in the Backoffice Security console.`
            )
          }
          skipLocalFileBootstrap = true
          const buildCliUpstashOwnerPayload = (pending: boolean): string =>
            [
              '# Generated by Eggy Backoffice Owner Bootstrap (Upstash Redis authoritative store, chmod 0600, gitignored)',
              '# Delete this file after completing your 4-step Backoffice security onboarding.',
              ...(pending ? ['# eggy-upstash-bootstrap-state: pending'] : []),
              ...(activeUpstashTargetId
                ? [`# eggy-upstash-bootstrap-target: ${activeUpstashTargetId}`]
                : []),
              `BACKOFFICE_URL=${backofficeUrl}`,
              `BACKOFFICE_OWNER_EMAIL=${ownerEmail}`,
              `BACKOFFICE_OWNER_ID=${existingOwnerId}`,
              `BACKOFFICE_OWNER_TEMP_PASSWORD=${tempPassword}`,
              `BACKOFFICE_OWNER_PASSWORD_HASH=${existingHash}`,
              `BACKOFFICE_OWNER_TOTP_SECRET_HEX=${existingTotpHex}`,
              `BACKOFFICE_TOTP_ISSUER=${totpIssuer}`,
              `BACKOFFICE_VPN_HEADER_SECRET=${vpnHeaderSecret}`,
              ''
            ].join('\n')
          if (
            !explicitEnvHash &&
            ownerEnvPendingUpstash &&
            ownerEnvUpstashTarget === activeUpstashTargetId &&
            ownerEnvFileHash &&
            ownerEnvFileTempPassword
          ) {
            tempPassword = ownerEnvFileTempPassword
            existingHash = ownerEnvFileHash
            existingTotpHex = ownerEnvFileTotpHex || precomputedTotpHex
            existingOwnerId = ownerEnvFileId || 'bo_owner_01'
            readiness.backofficeOwnerBootstrapped = true
            ownerBootstrappedNow = true
            shouldFinalizeUpstashOwnerEnv = true
          } else if (explicitEnvHash || ownerEnvFileHash) {
            existingHash = explicitEnvHash || ownerEnvFileHash
            existingTotpHex = explicitEnvTotpHex || ownerEnvFileTotpHex || precomputedTotpHex
            existingOwnerId =
              (/^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/.test(explicitEnvOwnerId)
                ? explicitEnvOwnerId
                : ownerEnvFileId) || 'bo_owner_01'
            readiness.backofficeOwnerBootstrapped = true
          } else {
            tempPassword = precomputedTempPassword
            existingHash = precomputedHash
            existingTotpHex = precomputedTotpHex
            existingOwnerId = 'bo_owner_01'
            assertPreloadedOwnerNonProdIsolation(
              new Map([
                ['BACKOFFICE_OWNER_PASSWORD_HASH', existingHash],
                ['BACKOFFICE_OWNER_TOTP_SECRET_HEX', existingTotpHex],
                ['BACKOFFICE_OWNER_ID', existingOwnerId]
              ])
            )
            acquireOwnerEnvLockOrdered()
            backofficeProvisionLock?.assertHeld()
            const activeOwnerEnvLock = backofficeOwnerEnvFileLock as {
              assertHeld: () => void
            } | null
            activeOwnerEnvLock?.assertHeld()
            writeAtomic0600(ownerEnvPath, buildCliUpstashOwnerPayload(true))
            readiness.backofficeOwnerBootstrapped = true
            ownerBootstrappedNow = true
            shouldFinalizeUpstashOwnerEnv = true
          }
        }
      } else if (remoteVercelHasUpstash) {
        hasAuthoritativeUpstash = true
        const explicitOwnerRequested = Boolean(
          env.BACKOFFICE_OWNER_EMAIL?.trim() ||
            env.BACKOFFICE_SUPERADMIN_EMAILS?.trim() ||
            (ownerEnvFileEmail && ownerEnvFileEmail !== ownerEmail)
        )
        if (explicitOwnerRequested) {
          throw new CliError(
            `Cannot verify or replace the Backoffice owner because Vercel project '${projectName}' already has UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN configured, but local Upstash credentials were not provided. Provide UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN so 'eggy vercel' can verify authoritative Upstash state.`
          )
        }
        warnings.push(
          `Skipped local Backoffice owner bootstrap because Vercel project '${projectName}' already uses Upstash Redis and local Upstash credentials were not provided.`
        )
        skipLocalFileBootstrap = true
        skipOwnerEnvSync = true
        runtimeEnv.delete('BACKOFFICE_OWNER_EMAIL')
        runtimeEnv.delete('BACKOFFICE_OWNER_ID')
        runtimeEnv.delete('BACKOFFICE_SUPERADMIN_EMAILS')
      }

      if (skipLocalFileBootstrap && !skipOwnerEnvSync) {
        acquireOwnerEnvLockOrdered()
      }

      if (!skipLocalFileBootstrap) {
        mkdirSync(dirname(staffStorePath), { recursive: true })
        const staffLock = acquireStaffLockSync(`${staffStorePath}.lock`)
        let webauthnLock: { release: () => void; assertHeld: () => void } | null = null
        try {
          webauthnLock = acquireStaffLockSync(`${webauthnSidecarPath}.lock`)
          if (!backofficeOwnerEnvFileLock) {
            backofficeOwnerEnvFileLock = acquireStaffLockSync(`${ownerEnvPath}.lock`)
          }
        const assertLocksHeld = (): void => {
          staffLock.assertHeld()
          webauthnLock!.assertHeld()
          backofficeOwnerEnvFileLock!.assertHeld()
        }

        if (existsSync(commitMarkerPath)) {
          type CommitMarkerPayload = {
            staffRaw: string
            mfaRaw: string
            ownerEnvRaw: string
            webauthnRaw: string | null
            prunedStaffIds: string[]
            prevStaffRaw: string | null
            prevMfaRaw: string | null
            prevOwnerEnvRaw: string | null
            prevWebauthnRaw: string | null
          }
          let marker: CommitMarkerPayload | null = null
          try {
            const parsedMarker = JSON.parse(readFileSync(commitMarkerPath, 'utf8')) as Record<
              string,
              unknown
            >
            if (
              parsedMarker &&
              typeof parsedMarker === 'object' &&
              !Array.isArray(parsedMarker) &&
              typeof parsedMarker.staffRaw === 'string' &&
              typeof parsedMarker.mfaRaw === 'string' &&
              typeof parsedMarker.ownerEnvRaw === 'string' &&
              (parsedMarker.webauthnRaw === null || typeof parsedMarker.webauthnRaw === 'string') &&
              (parsedMarker.prevStaffRaw === null || typeof parsedMarker.prevStaffRaw === 'string') &&
              (parsedMarker.prevMfaRaw === null || typeof parsedMarker.prevMfaRaw === 'string') &&
              (parsedMarker.prevOwnerEnvRaw === null ||
                typeof parsedMarker.prevOwnerEnvRaw === 'string') &&
              (parsedMarker.prevWebauthnRaw === null ||
                typeof parsedMarker.prevWebauthnRaw === 'string')
            ) {
              marker = {
                staffRaw: parsedMarker.staffRaw,
                mfaRaw: parsedMarker.mfaRaw,
                ownerEnvRaw: parsedMarker.ownerEnvRaw,
                webauthnRaw: parsedMarker.webauthnRaw,
                prunedStaffIds: Array.isArray(parsedMarker.prunedStaffIds)
                  ? parsedMarker.prunedStaffIds.filter(
                      (id): id is string => typeof id === 'string' && id.length > 0
                    )
                  : [],
                prevStaffRaw: parsedMarker.prevStaffRaw,
                prevMfaRaw: parsedMarker.prevMfaRaw,
                prevOwnerEnvRaw: parsedMarker.prevOwnerEnvRaw,
                prevWebauthnRaw: parsedMarker.prevWebauthnRaw
              }
            }
          } catch {
            marker = null
          }
          if (!marker) {
            throw new Error(
              `Incomplete owner bootstrap commit marker (${commitMarkerPath}) is unreadable; reconcile ${staffStorePath} and sidecars before retrying.`
            )
          }
          const parsePlainObjectOrThrow = (
            raw: string,
            label: string
          ): Record<string, unknown> => {
            let parsed: unknown
            try {
              parsed = JSON.parse(raw)
            } catch (parseErr) {
              throw new Error(
                `Sidecar file (${label}) is unreadable during bootstrap commit recovery; reconcile manually before retrying.`,
                { cause: parseErr }
              )
            }
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              throw new Error(
                `Sidecar file (${label}) has invalid JSON structure during bootstrap commit recovery; reconcile manually before retrying.`
              )
            }
            return parsed as Record<string, unknown>
          }
          const mergeNumericMapsMax = (
            baseObj: unknown,
            liveObj: unknown
          ): Record<string, number> => {
            const out: Record<string, number> = {}
            for (const src of [baseObj, liveObj]) {
              if (!src || typeof src !== 'object' || Array.isArray(src)) continue
              for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
                if (typeof v === 'number' && v > (Number(out[k]) || 0)) out[k] = v
              }
            }
            return out
          }
          const prunedSet = new Set(marker.prunedStaffIds)
          const diskStaffRaw = existsSync(staffStorePath)
            ? readFileSync(staffStorePath, 'utf8')
            : null
          const diskMfaRaw = existsSync(mfaSidecarPath)
            ? readFileSync(mfaSidecarPath, 'utf8')
            : null
          const diskWebauthnRaw = existsSync(webauthnSidecarPath)
            ? readFileSync(webauthnSidecarPath, 'utf8')
            : null
          const diskOwnerEnvRaw = existsSync(ownerEnvPath)
            ? readFileSync(ownerEnvPath, 'utf8')
            : null
          if (diskStaffRaw === marker.staffRaw) {
            if (diskMfaRaw === marker.mfaRaw) {
              // Already committed and unchanged
            } else if (diskMfaRaw === marker.prevMfaRaw) {
              assertLocksHeld()
              writeAtomic0600(mfaSidecarPath, marker.mfaRaw)
            } else {
              const targetMfa = parsePlainObjectOrThrow(marker.mfaRaw, mfaSidecarPath)
              const liveMfa =
                diskMfaRaw !== null ? parsePlainObjectOrThrow(diskMfaRaw, mfaSidecarPath) : {}
              const mergedReceipts: Record<string, unknown> = {}
              for (const src of [
                targetMfa.consumedRecoveryReceipts,
                liveMfa.consumedRecoveryReceipts
              ]) {
                if (!src || typeof src !== 'object' || Array.isArray(src)) continue
                for (const [chalId, rec] of Object.entries(src as Record<string, unknown>)) {
                  if (!rec || typeof rec !== 'object') continue
                  if (prunedSet.has(String((rec as { staffId?: unknown }).staffId || ''))) continue
                  mergedReceipts[chalId] = rec
                }
              }
              const mergedMfa = {
                consumedMfaChallenges: mergeNumericMapsMax(
                  targetMfa.consumedMfaChallenges,
                  liveMfa.consumedMfaChallenges
                ),
                consumedRecoveryReceipts: mergedReceipts,
                usedPasswordResetJtis: mergeNumericMapsMax(
                  targetMfa.usedPasswordResetJtis,
                  liveMfa.usedPasswordResetJtis
                )
              }
              assertLocksHeld()
              writeAtomic0600(mfaSidecarPath, `${JSON.stringify(mergedMfa, null, 2)}\n`)
            }
            const expectedPostWa =
              marker.webauthnRaw !== null ? marker.webauthnRaw : marker.prevWebauthnRaw
            if (diskWebauthnRaw === expectedPostWa) {
              // Already committed and unchanged
            } else if (diskWebauthnRaw === marker.prevWebauthnRaw) {
              if (marker.webauthnRaw !== null) {
                assertLocksHeld()
                writeAtomic0600(webauthnSidecarPath, marker.webauthnRaw)
              }
            } else if (diskWebauthnRaw === null) {
              if (expectedPostWa !== null) {
                assertLocksHeld()
                writeAtomic0600(webauthnSidecarPath, expectedPostWa)
              }
            } else {
              const liveWa = parsePlainObjectOrThrow(diskWebauthnRaw, webauthnSidecarPath)
              let waChanged = false
              for (const id of marker.prunedStaffIds) {
                if (id in liveWa) {
                  delete liveWa[id]
                  waChanged = true
                }
              }
              if (waChanged) {
                assertLocksHeld()
                writeAtomic0600(webauthnSidecarPath, `${JSON.stringify(liveWa, null, 2)}\n`)
              }
            }
            if (diskOwnerEnvRaw !== marker.ownerEnvRaw) {
              assertLocksHeld()
              writeAtomic0600(ownerEnvPath, marker.ownerEnvRaw)
            }
            assertLocksHeld()
            unlinkSync(commitMarkerPath)
            if (existsSync(ownerEnvPath)) {
              ownerEnvFileEmail = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_EMAIL').toLowerCase()
              ownerEnvFileHash = ''
              ownerEnvFileTotpHex = ''
              ownerEnvFileId = ''
              if (!ownerEnvFileEmail || ownerEnvFileEmail === ownerEmail) {
                const hm = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_PASSWORD_HASH')
                const tm = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_TOTP_SECRET_HEX')
                const im = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_ID')
                const tp = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_TEMP_PASSWORD')
                if (hm.startsWith('scrypt$')) ownerEnvFileHash = hm
                if (tm) ownerEnvFileTotpHex = tm
                if (/^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/.test(im)) ownerEnvFileId = im
                if (tp) {
                  tempPassword = tp
                  ownerBootstrappedNow = true
                  readiness.backofficeOwnerBootstrapped = true
                }
              }
              const recoveredVpn = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_VPN_HEADER_SECRET').trim()
              if (existingVpnSecret.length >= 32) {
                vpnHeaderSecret = existingVpnSecret
                ownerEnvFileVpnSecret = existingVpnSecret
                runtimeEnv.set('BACKOFFICE_VPN_HEADER_SECRET', vpnHeaderSecret)
                if (recoveredVpn && recoveredVpn !== existingVpnSecret) {
                  assertLocksHeld()
                  const alignedOwnerRaw = readFileSync(ownerEnvPath, 'utf8')
                    .split(/\r?\n/)
                    .map((ln) =>
                      /^\s*BACKOFFICE_VPN_HEADER_SECRET\s*=/.test(ln)
                        ? `BACKOFFICE_VPN_HEADER_SECRET=${existingVpnSecret}`
                        : ln
                    )
                    .join('\n')
                  writeAtomic0600(ownerEnvPath, alignedOwnerRaw)
                }
              } else if (recoveredVpn.length >= 32) {
                vpnHeaderSecret = recoveredVpn
                ownerEnvFileVpnSecret = recoveredVpn
                runtimeEnv.set('BACKOFFICE_VPN_HEADER_SECRET', vpnHeaderSecret)
              }
            }
          } else if (diskStaffRaw === marker.prevStaffRaw) {
            if (diskOwnerEnvRaw !== marker.prevOwnerEnvRaw) {
              assertLocksHeld()
              restoreAtomic0600(ownerEnvPath, marker.prevOwnerEnvRaw)
            }
            if (diskWebauthnRaw === marker.prevWebauthnRaw) {
              // Untouched pre-commit sidecar
            } else if (marker.webauthnRaw !== null && diskWebauthnRaw === marker.webauthnRaw) {
              assertLocksHeld()
              restoreAtomic0600(webauthnSidecarPath, marker.prevWebauthnRaw)
            } else if (diskWebauthnRaw === null) {
              if (marker.prevWebauthnRaw !== null) {
                throw new Error(
                  `Sidecar file (${webauthnSidecarPath}) is missing during bootstrap commit rollback; reconcile manually before retrying.`
                )
              }
            } else {
              const liveWa = parsePlainObjectOrThrow(diskWebauthnRaw, webauthnSidecarPath)
              if (marker.prevWebauthnRaw !== null && marker.prunedStaffIds.length > 0) {
                const prevWa = parsePlainObjectOrThrow(marker.prevWebauthnRaw, webauthnSidecarPath)
                let restored = false
                for (const id of marker.prunedStaffIds) {
                  if (id in prevWa && !(id in liveWa)) {
                    liveWa[id] = prevWa[id]
                    restored = true
                  }
                }
                if (restored) {
                  assertLocksHeld()
                  writeAtomic0600(webauthnSidecarPath, `${JSON.stringify(liveWa, null, 2)}\n`)
                }
              }
            }
            if (diskMfaRaw === marker.prevMfaRaw) {
              // Untouched pre-commit MFA sidecar
            } else if (diskMfaRaw === marker.mfaRaw) {
              assertLocksHeld()
              restoreAtomic0600(mfaSidecarPath, marker.prevMfaRaw)
            } else {
              const liveMfa = parsePlainObjectOrThrow(diskMfaRaw ?? '', mfaSidecarPath)
              if (marker.prevMfaRaw !== null) {
                const prevMfa = parsePlainObjectOrThrow(marker.prevMfaRaw, mfaSidecarPath)
                const mergedReceipts: Record<string, unknown> = {}
                for (const src of [
                  prevMfa.consumedRecoveryReceipts,
                  liveMfa.consumedRecoveryReceipts
                ]) {
                  if (!src || typeof src !== 'object' || Array.isArray(src)) continue
                  for (const [chalId, rec] of Object.entries(src as Record<string, unknown>)) {
                    if (rec && typeof rec === 'object') mergedReceipts[chalId] = rec
                  }
                }
                const mergedMfa = {
                  consumedMfaChallenges: mergeNumericMapsMax(
                    prevMfa.consumedMfaChallenges,
                    liveMfa.consumedMfaChallenges
                  ),
                  consumedRecoveryReceipts: mergedReceipts,
                  usedPasswordResetJtis: mergeNumericMapsMax(
                    prevMfa.usedPasswordResetJtis,
                    liveMfa.usedPasswordResetJtis
                  )
                }
                assertLocksHeld()
                writeAtomic0600(mfaSidecarPath, `${JSON.stringify(mergedMfa, null, 2)}\n`)
              }
            }
            assertLocksHeld()
            unlinkSync(commitMarkerPath)
            ownerEnvFileEmail = ''
            ownerEnvFileHash = ''
            ownerEnvFileTotpHex = ''
            ownerEnvFileVpnSecret = ''
            if (existsSync(ownerEnvPath)) {
              ownerEnvFileEmail = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_EMAIL').toLowerCase()
              if (!ownerEnvFileEmail || ownerEnvFileEmail === ownerEmail) {
                const hm = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_PASSWORD_HASH')
                const tm = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_OWNER_TOTP_SECRET_HEX')
                if (hm.startsWith('scrypt$')) ownerEnvFileHash = hm
                if (tm) ownerEnvFileTotpHex = tm
              }
              const rolledBackVpn = readDotEnvKey(ownerEnvPath, 'BACKOFFICE_VPN_HEADER_SECRET').trim()
              if (existingVpnSecret.length >= 32) {
                vpnHeaderSecret = existingVpnSecret
                ownerEnvFileVpnSecret = existingVpnSecret
                runtimeEnv.set('BACKOFFICE_VPN_HEADER_SECRET', vpnHeaderSecret)
                if (rolledBackVpn && rolledBackVpn !== existingVpnSecret) {
                  assertLocksHeld()
                  const alignedOwnerRaw = readFileSync(ownerEnvPath, 'utf8')
                    .split(/\r?\n/)
                    .map((ln) =>
                      /^\s*BACKOFFICE_VPN_HEADER_SECRET\s*=/.test(ln)
                        ? `BACKOFFICE_VPN_HEADER_SECRET=${existingVpnSecret}`
                        : ln
                    )
                    .join('\n')
                  writeAtomic0600(ownerEnvPath, alignedOwnerRaw)
                }
              } else if (rolledBackVpn.length >= 32) {
                vpnHeaderSecret = rolledBackVpn
                ownerEnvFileVpnSecret = rolledBackVpn
                runtimeEnv.set('BACKOFFICE_VPN_HEADER_SECRET', vpnHeaderSecret)
              }
            }
          } else {
            throw new Error(
              `Detected incomplete owner bootstrap commit marker (${commitMarkerPath}) whose staff store no longer matches pre-commit or post-commit state; reconcile files manually before retrying.`
            )
          }
        }

        let existingStaff: Array<Record<string, unknown>> = []
        let existingRemovedIds: string[] = []
        let existingRevokedBefore: Record<string, number> = {}
        let existingRevokedSids: string[] = []
        let existingConsumedMfaChallenges: Record<string, unknown> = {}
        let existingConsumedRecoveryReceipts: Record<string, unknown> = {}
        let existingUsedPasswordResetJtis: Record<string, unknown> = {}
        const usedStaffIds = new Set<string>()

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
                existingRevokedBefore = {
                  ...(parsed.revokedStaffBefore as Record<string, number>)
                }
              }
              if (Array.isArray(parsed.revokedSessionIds)) {
                existingRevokedSids = parsed.revokedSessionIds.filter(
                  (sid): sid is string => typeof sid === 'string' && sid.length > 0
                )
              }
              if (
                parsed.consumedMfaChallenges &&
                typeof parsed.consumedMfaChallenges === 'object'
              ) {
                existingConsumedMfaChallenges = {
                  ...(parsed.consumedMfaChallenges as Record<string, unknown>)
                }
              }
              if (
                parsed.consumedRecoveryReceipts &&
                typeof parsed.consumedRecoveryReceipts === 'object'
              ) {
                existingConsumedRecoveryReceipts = {
                  ...(parsed.consumedRecoveryReceipts as Record<string, unknown>)
                }
              }
              if (
                parsed.usedPasswordResetJtis &&
                typeof parsed.usedPasswordResetJtis === 'object'
              ) {
                existingUsedPasswordResetJtis = {
                  ...(parsed.usedPasswordResetJtis as Record<string, unknown>)
                }
              }
            } else if (parsed && typeof parsed === 'object' && typeof parsed.email === 'string') {
              rawStaff = [parsed]
            }
            for (const item of rawStaff) {
              if (typeof item.id === 'string' && item.id.trim().length > 0) {
                usedStaffIds.add(String(item.id).trim())
              }
            }
            for (const id of existingRemovedIds) {
              if (id.trim()) usedStaffIds.add(id.trim())
            }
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

        if (existsSync(mfaSidecarPath)) {
          try {
            const parsedMfa = JSON.parse(readFileSync(mfaSidecarPath, 'utf8')) as Record<
              string,
              unknown
            >
            if (parsedMfa && typeof parsedMfa === 'object' && !Array.isArray(parsedMfa)) {
              const rawMfa = parsedMfa.consumedMfaChallenges as Record<string, unknown> | undefined
              if (rawMfa && typeof rawMfa === 'object') {
                for (const [k, v] of Object.entries(rawMfa)) {
                  if (typeof v === 'number' && v > (Number(existingConsumedMfaChallenges[k]) || 0)) {
                    existingConsumedMfaChallenges[k] = v
                  }
                }
              }
              const rawRec = parsedMfa.consumedRecoveryReceipts as
                | Record<string, unknown>
                | undefined
              if (rawRec && typeof rawRec === 'object') {
                for (const [k, v] of Object.entries(rawRec)) {
                  if (v && typeof v === 'object' && !(k in existingConsumedRecoveryReceipts)) {
                    existingConsumedRecoveryReceipts[k] = v
                  }
                }
              }
              const rawJti = parsedMfa.usedPasswordResetJtis as Record<string, unknown> | undefined
              if (rawJti && typeof rawJti === 'object') {
                for (const [k, v] of Object.entries(rawJti)) {
                  if (typeof v === 'number' && v > (Number(existingUsedPasswordResetJtis[k]) || 0)) {
                    existingUsedPasswordResetJtis[k] = v
                  }
                }
              }
            }
          } catch (mfaErr) {
            throw new Error(`Existing MFA replay store (${mfaSidecarPath}) is unreadable.`, {
              cause: mfaErr
            })
          }
        }

        const emailIdx = existingStaff.findIndex(
          (item) => String(item.email || '').trim().toLowerCase() === ownerEmail
        )
        const invitedStaffUuidRe = /^bo_[0-9a-f]{8}-[0-9a-f]$/i
        const validLocalOwnerIdRe = /^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/
        const activeLocalStaffIds = new Set(
          existingStaff.map((item) => String(item.id || '').trim()).filter(Boolean)
        )
        const rawKnownLocalOwnerId = (
          (validLocalOwnerIdRe.test(explicitEnvOwnerId) ? explicitEnvOwnerId : '') ||
          (validLocalOwnerIdRe.test(ownerEnvFileId) ? ownerEnvFileId : '')
        ).trim()
        const knownLocalOwnerId =
          rawKnownLocalOwnerId && activeLocalStaffIds.has(rawKnownLocalOwnerId)
            ? rawKnownLocalOwnerId
            : ''
        const anyBootstrappedOwnerIdExists = Array.from(activeLocalStaffIds).some((id) =>
          /^bo_owner_\d+$/.test(id)
        )
        const ambiguousLocalSuperadmins =
          !knownLocalOwnerId && !anyBootstrappedOwnerIdExists
            ? existingStaff.filter(
                (item) =>
                  !invitedStaffUuidRe.test(String(item.id || '').trim()) &&
                  item.role === 'superadmin'
              )
            : []
        if (
          !knownLocalOwnerId &&
          !anyBootstrappedOwnerIdExists &&
          ambiguousLocalSuperadmins.length > 1
        ) {
          throw new CliError(
            'Ambiguous Backoffice owner identity: multiple custom-ID superadmin accounts exist without BACKOFFICE_OWNER_ID. Set BACKOFFICE_OWNER_ID explicitly before running owner provisioning.'
          )
        }
        const isBootstrappedOwnerSlot = (item: Record<string, unknown> | undefined): boolean => {
          if (!item) return false
          const itemId = String(item.id || '').trim()
          if (knownLocalOwnerId) {
            return itemId === knownLocalOwnerId || /^bo_owner_\d+$/.test(itemId)
          }
          if (/^bo_owner_\d+$/.test(itemId)) return true
          if (anyBootstrappedOwnerIdExists) return false
          if (invitedStaffUuidRe.test(itemId)) return false
          return item.role === 'superadmin'
        }
        const hasOtherBootstrappedOwner = existingStaff.some((item) => {
          const itemEmail = String(item.email || '').trim().toLowerCase()
          return isBootstrappedOwnerSlot(item) && itemEmail !== ownerEmail
        })
        const matchedEmailRec = emailIdx >= 0 ? existingStaff[emailIdx] : undefined
        const matchedEmailIsBootstrappedOwner = isBootstrappedOwnerSlot(matchedEmailRec)
        const isOwnerEmailRotation = Boolean(
          hasOtherBootstrappedOwner ||
            (ownerEnvFileEmail && ownerEnvFileEmail !== ownerEmail) ||
            (matchedEmailRec && !matchedEmailIsBootstrappedOwner)
        )
        if (isOwnerEmailRotation) {
          existingHash = ''
          existingTotpHex = ''
          existingOwnerId = ''
        } else {
          const rawStoredHash =
            typeof matchedEmailRec?.passwordHash === 'string'
              ? String(matchedEmailRec.passwordHash).trim()
              : ''
          const storedHash = rawStoredHash.startsWith('scrypt$') ? rawStoredHash : ''
          const storedTotpHex =
            typeof matchedEmailRec?.totpSecretHex === 'string'
              ? String(matchedEmailRec.totpSecretHex).trim()
              : ''
          const storedOwnerId =
            typeof matchedEmailRec?.id === 'string' &&
            /^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/.test(String(matchedEmailRec.id).trim())
              ? String(matchedEmailRec.id).trim()
              : ''
          const hasExistingDurableStaffState =
            existsSync(staffStorePath) || existingRemovedIds.length > 0
          const canUseOwnerEnvFallback = Boolean(matchedEmailRec) || !hasExistingDurableStaffState
          if (storedHash) {
            if (
              explicitEnvHash &&
              explicitEnvHash !== storedHash &&
              explicitEnvHash !== ownerEnvFileHash
            ) {
              throw new CliError(
                'Cannot override BACKOFFICE_OWNER_PASSWORD_HASH via environment variable while an existing Backoffice owner record with a different password hash is present in the local staff store; update the password in the Backoffice Security console or remove the stale override.'
              )
            }
            existingHash = storedHash
          } else {
            existingHash =
              explicitEnvHash || (canUseOwnerEnvFallback ? ownerEnvFileHash : '')
          }
          if (matchedEmailRec?.totpEnabled === true && storedTotpHex) {
            existingTotpHex = storedTotpHex
          } else {
            existingTotpHex =
              explicitEnvTotpHex ||
              storedTotpHex ||
              (canUseOwnerEnvFallback ? ownerEnvFileTotpHex : '')
          }
          existingOwnerId =
            storedOwnerId ||
            (/^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/.test(explicitEnvOwnerId) ? explicitEnvOwnerId : '') ||
            (canUseOwnerEnvFallback ? ownerEnvFileId : '')
          if (
            storedHash &&
            ownerEnvPendingWelcomeEmail &&
            (!ownerEnvFileEmail || ownerEnvFileEmail === ownerEmail) &&
            ownerEnvFileHash === storedHash &&
            ownerEnvFileTempPassword &&
            matchedEmailRec?.mustChangePassword !== false
          ) {
            tempPassword = ownerEnvFileTempPassword
            shouldFinalizeLocalWelcomeEmail = true
          }
        }

        const needsLocalStaffWrite =
          !existingHash || Boolean(matchedEmailRec && !isOwnerEmailRotation && !matchedEmailRec.passwordHash)
        if (needsLocalStaffWrite) {
          if (!existingHash) {
            tempPassword = precomputedTempPassword
            existingHash = precomputedHash
          }
          existingTotpHex = existingTotpHex || precomputedTotpHex

          const ownerSlotIdx = existingStaff.findIndex((item) => isBootstrappedOwnerSlot(item))
          const ownerIdx = emailIdx >= 0 ? emailIdx : ownerSlotIdx
          const prevOwnerRec = ownerIdx >= 0 ? existingStaff[ownerIdx] : undefined
          const prevOwnerEmail = String(prevOwnerRec?.email || '').trim().toLowerCase()
          const prevIsBootstrappedOwner = isBootstrappedOwnerSlot(prevOwnerRec)
          const preserveSameOwnerSecurity = Boolean(
            prevOwnerRec &&
              prevIsBootstrappedOwner &&
              prevOwnerEmail === ownerEmail &&
              !isOwnerEmailRotation
          )
          const replacedOwnerId =
            !preserveSameOwnerSecurity &&
            ownerIdx >= 0 &&
            typeof prevOwnerRec?.id === 'string' &&
            prevOwnerRec.id.trim()
              ? prevOwnerRec.id.trim()
              : ''
          const priorOwnerIds = !preserveSameOwnerSecurity
            ? existingStaff
                .filter(
                  (item, idx) =>
                    idx !== ownerIdx &&
                    (isBootstrappedOwnerSlot(item) ||
                      String(item.email || '').trim().toLowerCase() === ownerEmail)
                )
                .map((item) => String(item.id || '').trim())
                .filter(Boolean)
            : []

          let resolvedOwnerId: string
          if (
            preserveSameOwnerSecurity &&
            typeof prevOwnerRec?.id === 'string' &&
            prevOwnerRec.id.trim()
          ) {
            resolvedOwnerId = prevOwnerRec.id.trim()
          } else if (!usedStaffIds.has('bo_owner_01') && !usedStaffIds.has('bo_owner_1')) {
            resolvedOwnerId = 'bo_owner_01'
          } else {
            let nextOwnerNum = 2
            resolvedOwnerId = `bo_owner_${String(nextOwnerNum).padStart(2, '0')}`
            while (
              usedStaffIds.has(resolvedOwnerId) ||
              usedStaffIds.has(`bo_owner_${nextOwnerNum}`)
            ) {
              nextOwnerNum += 1
              resolvedOwnerId = `bo_owner_${String(nextOwnerNum).padStart(2, '0')}`
            }
          }
          if (
            preserveSameOwnerSecurity &&
            typeof prevOwnerRec?.totpSecretHex === 'string' &&
            prevOwnerRec.totpSecretHex.trim()
          ) {
            existingTotpHex = prevOwnerRec.totpSecretHex.trim()
          }
          const staffRecord: Record<string, unknown> = {
            id: resolvedOwnerId,
            name:
              preserveSameOwnerSecurity &&
              typeof prevOwnerRec?.name === 'string' &&
              prevOwnerRec.name.trim()
                ? prevOwnerRec.name.trim()
                : 'Project Owner',
            username:
              preserveSameOwnerSecurity &&
              typeof prevOwnerRec?.username === 'string' &&
              prevOwnerRec.username.trim()
                ? prevOwnerRec.username.trim()
                : 'owner',
            email: ownerEmail,
            role: 'superadmin',
            passwordHash: existingHash,
            mustChangePassword: true,
            totpEnabled: preserveSameOwnerSecurity ? Boolean(prevOwnerRec?.totpEnabled) : false,
            totpIssuer,
            totpSecretHex: existingTotpHex,
            recoveryCodeHashes:
              preserveSameOwnerSecurity && Array.isArray(prevOwnerRec?.recoveryCodeHashes)
                ? prevOwnerRec.recoveryCodeHashes
                : [],
            passkeys:
              preserveSameOwnerSecurity && Array.isArray(prevOwnerRec?.passkeys)
                ? prevOwnerRec.passkeys
                : [],
            phoneE164:
              preserveSameOwnerSecurity && typeof prevOwnerRec?.phoneE164 === 'string'
                ? prevOwnerRec.phoneE164
                : '',
            verifiedPhoneChannels:
              preserveSameOwnerSecurity && Array.isArray(prevOwnerRec?.verifiedPhoneChannels)
                ? prevOwnerRec.verifiedPhoneChannels
                : [],
            createdAt:
              preserveSameOwnerSecurity &&
              typeof prevOwnerRec?.createdAt === 'string' &&
              prevOwnerRec.createdAt.trim()
                ? prevOwnerRec.createdAt
                : new Date().toISOString(),
            updatedAt: new Date().toISOString()
          }
          const retiredOwnerIds = Array.from(
            new Set(
              [...(replacedOwnerId ? [replacedOwnerId] : []), ...priorOwnerIds].filter(
                (id) => id !== String(staffRecord.id)
              )
            )
          )
          if (
            hasAuthoritativeUpstash &&
            (isOwnerEmailRotation || retiredOwnerIds.length > 0 || existingRemovedIds.length > 0)
          ) {
            throw new CliError(
              `Cannot complete local-file Backoffice owner replacement while Upstash Redis is configured, because local retirement and session revocation records are not authoritative in Upstash Redis.`
            )
          }
          const nowCutoff = Date.now()
          for (const retiredId of retiredOwnerIds) {
            existingRevokedBefore = {
              ...existingRevokedBefore,
              [retiredId]: Math.max(Number(existingRevokedBefore[retiredId]) || 0, nowCutoff)
            }
          }
          existingOwnerId = resolvedOwnerId
          assertPreloadedOwnerNonProdIsolation(
            new Map([
              ['BACKOFFICE_OWNER_PASSWORD_HASH', existingHash],
              ['BACKOFFICE_OWNER_TOTP_SECRET_HEX', existingTotpHex],
              ['BACKOFFICE_OWNER_ID', existingOwnerId]
            ])
          )
          const ownerPayload = [
            '# Generated by Eggy CLI Backoffice Provisioner (chmod 0600, gitignored)',
            '# Delete this file after completing your 4-step Backoffice security onboarding.',
            ...(tempPassword ? ['# eggy-owner-welcome-email: pending'] : []),
            `BACKOFFICE_URL=${backofficeUrl}`,
            `BACKOFFICE_OWNER_EMAIL=${ownerEmail}`,
            `BACKOFFICE_OWNER_ID=${resolvedOwnerId}`,
            ...(tempPassword ? [`BACKOFFICE_OWNER_TEMP_PASSWORD=${tempPassword}`] : []),
            `BACKOFFICE_OWNER_PASSWORD_HASH=${existingHash}`,
            `BACKOFFICE_OWNER_TOTP_SECRET_HEX=${existingTotpHex}`,
            `BACKOFFICE_TOTP_ISSUER=${totpIssuer}`,
            `BACKOFFICE_VPN_HEADER_SECRET=${vpnHeaderSecret}`,
            ''
          ].join('\n')

          const ownerEnvTmpPath = `${ownerEnvPath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`
          const staffTmpPath = `${staffStorePath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`
          const mfaTmpPath = `${mfaSidecarPath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`
          const webauthnTmpPath = `${webauthnSidecarPath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`
          let preparedWebauthnTmp = false
          let preparedOwnerEnvTmp = false
          let preparedStaffTmp = false
          let preparedMfaTmp = false
          const cleanupStagedTmps = (): void => {
            if (preparedOwnerEnvTmp) {
              try {
                if (existsSync(ownerEnvTmpPath)) unlinkSync(ownerEnvTmpPath)
              } catch {
                // ignore cleanup errors
              }
              preparedOwnerEnvTmp = false
            }
            if (preparedStaffTmp) {
              try {
                if (existsSync(staffTmpPath)) unlinkSync(staffTmpPath)
              } catch {
                // ignore cleanup errors
              }
              preparedStaffTmp = false
            }
            if (preparedMfaTmp) {
              try {
                if (existsSync(mfaTmpPath)) unlinkSync(mfaTmpPath)
              } catch {
                // ignore cleanup errors
              }
              preparedMfaTmp = false
            }
            if (preparedWebauthnTmp) {
              try {
                if (existsSync(webauthnTmpPath)) unlinkSync(webauthnTmpPath)
              } catch {
                // ignore cleanup errors
              }
              preparedWebauthnTmp = false
            }
          }

          const prevOwnerEnvContent = existsSync(ownerEnvPath)
            ? readFileSync(ownerEnvPath, 'utf8')
            : null
          const prevStaffContent = existsSync(staffStorePath)
            ? readFileSync(staffStorePath, 'utf8')
            : null
          const prevMfaContent = existsSync(mfaSidecarPath)
            ? readFileSync(mfaSidecarPath, 'utf8')
            : null
          const prevWebauthnContent = existsSync(webauthnSidecarPath)
            ? readFileSync(webauthnSidecarPath, 'utf8')
            : null
          let wroteCommitMarker = false
          let wroteOwnerEnv = false
          let wroteStaff = false
          let wroteMfa = false
          let wroteWebauthn = false

          try {
            const retiredSet = new Set(retiredOwnerIds)
            const nextStaff = [...existingStaff]
            if (ownerIdx >= 0) {
              nextStaff[ownerIdx] = staffRecord
            } else {
              nextStaff.unshift(staffRecord)
            }
            const filteredNextStaff = nextStaff.filter(
              (item) => !retiredSet.has(String(item.id || ''))
            )
            const nextRemovedIds = existingRemovedIds.filter((id) => id !== String(staffRecord.id))
            for (const retiredId of retiredOwnerIds) {
              if (!nextRemovedIds.includes(retiredId)) {
                nextRemovedIds.push(retiredId)
              }
            }
            const nextReceipts: Record<string, unknown> = {}
            for (const [chalId, rec] of Object.entries(existingConsumedRecoveryReceipts)) {
              if (!rec || typeof rec !== 'object') continue
              const recStaffId = String((rec as { staffId?: unknown }).staffId || '')
              if (retiredSet.has(recStaffId)) continue
              if (!preserveSameOwnerSecurity && recStaffId === String(staffRecord.id)) continue
              nextReceipts[chalId] = rec
            }
            const nextSnapshot = {
              staff: filteredNextStaff,
              removedStaffIds: nextRemovedIds,
              revokedStaffBefore: existingRevokedBefore,
              revokedSessionIds: existingRevokedSids,
              consumedMfaChallenges: existingConsumedMfaChallenges,
              consumedRecoveryReceipts: nextReceipts,
              usedPasswordResetJtis: existingUsedPasswordResetJtis
            }
            const nextMfaSnapshot = {
              consumedMfaChallenges: existingConsumedMfaChallenges,
              consumedRecoveryReceipts: nextReceipts,
              usedPasswordResetJtis: existingUsedPasswordResetJtis
            }
            const staffJsonPayload = `${JSON.stringify(nextSnapshot, null, 2)}\n`
            const mfaJsonPayload = `${JSON.stringify(nextMfaSnapshot, null, 2)}\n`
            let nextWebauthnPayload: string | null = null

            if (!preserveSameOwnerSecurity && existsSync(webauthnSidecarPath)) {
              const parsedWa = JSON.parse(readFileSync(webauthnSidecarPath, 'utf8')) as Record<
                string,
                unknown
              >
              if (!parsedWa || typeof parsedWa !== 'object' || Array.isArray(parsedWa)) {
                throw new Error(`Invalid WebAuthn sidecar format in ${webauthnSidecarPath}`)
              }
              let waChanged = false
              if (String(staffRecord.id) in parsedWa) {
                delete parsedWa[String(staffRecord.id)]
                waChanged = true
              }
              for (const retiredId of retiredOwnerIds) {
                if (retiredId in parsedWa) {
                  delete parsedWa[retiredId]
                  waChanged = true
                }
              }
              if (waChanged) {
                nextWebauthnPayload = `${JSON.stringify(parsedWa, null, 2)}\n`
                writeFileSync(webauthnTmpPath, nextWebauthnPayload, {
                  mode: 0o600
                })
                chmodSync(webauthnTmpPath, 0o600)
                preparedWebauthnTmp = true
              }
            }
            writeFileSync(staffTmpPath, staffJsonPayload, {
              mode: 0o600
            })
            chmodSync(staffTmpPath, 0o600)
            preparedStaffTmp = true
            writeFileSync(mfaTmpPath, mfaJsonPayload, {
              mode: 0o600
            })
            chmodSync(mfaTmpPath, 0o600)
            preparedMfaTmp = true
            writeFileSync(ownerEnvTmpPath, ownerPayload, { mode: 0o600 })
            chmodSync(ownerEnvTmpPath, 0o600)
            preparedOwnerEnvTmp = true

            assertLocksHeld()
            writeAtomic0600(
              commitMarkerPath,
              `${JSON.stringify(
                {
                  staffRaw: staffJsonPayload,
                  mfaRaw: mfaJsonPayload,
                  ownerEnvRaw: ownerPayload,
                  webauthnRaw: nextWebauthnPayload,
                  prunedStaffIds: !preserveSameOwnerSecurity
                    ? Array.from(new Set([String(staffRecord.id), ...retiredOwnerIds]))
                    : [],
                  prevStaffRaw: prevStaffContent,
                  prevMfaRaw: prevMfaContent,
                  prevOwnerEnvRaw: prevOwnerEnvContent,
                  prevWebauthnRaw: prevWebauthnContent
                },
                null,
                2
              )}\n`
            )
            wroteCommitMarker = true

            assertLocksHeld()
            renameSync(staffTmpPath, staffStorePath)
            preparedStaffTmp = false
            wroteStaff = true
            chmodSync(staffStorePath, 0o600)

            assertLocksHeld()
            renameSync(mfaTmpPath, mfaSidecarPath)
            preparedMfaTmp = false
            wroteMfa = true
            chmodSync(mfaSidecarPath, 0o600)

            if (preparedWebauthnTmp) {
              assertLocksHeld()
              renameSync(webauthnTmpPath, webauthnSidecarPath)
              preparedWebauthnTmp = false
              wroteWebauthn = true
              chmodSync(webauthnSidecarPath, 0o600)
            }

            assertLocksHeld()
            renameSync(ownerEnvTmpPath, ownerEnvPath)
            preparedOwnerEnvTmp = false
            wroteOwnerEnv = true
            chmodSync(ownerEnvPath, 0o600)

            assertLocksHeld()
            if (existsSync(commitMarkerPath)) unlinkSync(commitMarkerPath)
            wroteCommitMarker = false
          } catch (err) {
            cleanupStagedTmps()
            let canRollbackSafely = false
            try {
              assertLocksHeld()
              canRollbackSafely = true
            } catch {
              canRollbackSafely = false
            }
            if (canRollbackSafely) {
              let rollbackComplete = true
              if (wroteOwnerEnv) {
                try {
                  assertLocksHeld()
                  restoreAtomic0600(ownerEnvPath, prevOwnerEnvContent)
                } catch {
                  rollbackComplete = false
                }
              }
              if (wroteWebauthn) {
                try {
                  assertLocksHeld()
                  restoreAtomic0600(webauthnSidecarPath, prevWebauthnContent)
                } catch {
                  rollbackComplete = false
                }
              }
              if (wroteMfa) {
                try {
                  assertLocksHeld()
                  restoreAtomic0600(mfaSidecarPath, prevMfaContent)
                } catch {
                  rollbackComplete = false
                }
              }
              if (wroteStaff) {
                try {
                  assertLocksHeld()
                  restoreAtomic0600(staffStorePath, prevStaffContent)
                } catch {
                  rollbackComplete = false
                }
              }
              if (rollbackComplete && wroteCommitMarker) {
                try {
                  assertLocksHeld()
                  if (existsSync(commitMarkerPath)) unlinkSync(commitMarkerPath)
                } catch {
                  // best-effort marker cleanup
                }
              }
            }
            throw err
          } finally {
            cleanupStagedTmps()
          }
          readiness.backofficeOwnerBootstrapped = true
          ownerBootstrappedNow = true
          if (tempPassword) shouldFinalizeLocalWelcomeEmail = true
        }
        } finally {
          try {
            if (webauthnLock) webauthnLock.release()
          } catch {
            // ignore
          }
          try {
            staffLock.release()
          } catch {
            // ignore
          }
        }
      }

      if (
        (ownerBootstrappedNow ||
          shouldFinalizeLocalWelcomeEmail ||
          shouldFinalizeUpstashOwnerEnv) &&
        tempPassword
      ) {
        pendingOwnerWelcomeEmail = {
          ownerEmail,
          backofficeUrl,
          tempPassword,
          ownerEnvPath,
          totpIssuer,
          finalizeUpstashPending: shouldFinalizeUpstashOwnerEnv,
          finalizeLocalWelcomePending: shouldFinalizeLocalWelcomeEmail,
          upstashTargetId: activeUpstashTargetId,
          expectedHash: existingHash
        }
      }
      if (!ownerBootstrappedNow && !skipOwnerEnvSync) {
        readiness.backofficeOwnerBootstrapped = existingHash.startsWith('scrypt$')
        if (
          existingVpnSecret.length >= 32 &&
          ownerEnvFileVpnSecret &&
          ownerEnvFileVpnSecret !== vpnHeaderSecret &&
          existsSync(ownerEnvPath) &&
          (!ownerEnvFileEmail || ownerEnvFileEmail === ownerEmail) &&
          (!ownerEnvUpstashTarget || ownerEnvUpstashTarget === activeUpstashTargetId)
        ) {
          backofficeProvisionLock?.assertHeld()
          const curOwnerRaw = readFileSync(ownerEnvPath, 'utf8')
          const alignedRaw = curOwnerRaw
            .split(/\r?\n/)
            .map((ln) =>
              /^\s*BACKOFFICE_VPN_HEADER_SECRET\s*=/.test(ln)
                ? `BACKOFFICE_VPN_HEADER_SECRET=${vpnHeaderSecret}`
                : ln
            )
            .join('\n')
          writeAtomic0600(ownerEnvPath, alignedRaw)
        }
      }

      if (!skipOwnerEnvSync) {
        const expectedOwnerHashSnapshot = existingHash
        const expectedOwnerEmailSnapshot = ownerEmail
        const expectedOwnerIdSnapshot = existingOwnerId
        const baselineOwnerEnvRaw = existsSync(ownerEnvPath)
          ? readFileSync(ownerEnvPath, 'utf8')
          : null
        assertBackofficeOwnerGenerationUnchanged = (): void => {
          backofficeProvisionLock?.assertHeld()
          backofficeOwnerEnvFileLock?.assertHeld()
          const liveOwnerEnvRaw = existsSync(ownerEnvPath)
            ? readFileSync(ownerEnvPath, 'utf8')
            : null
          if (liveOwnerEnvRaw !== baselineOwnerEnvRaw) {
            throw new CliError(
              'Backoffice owner setup file was superseded by a concurrent bootstrap; aborting stale provisioning.'
            )
          }
          if (!skipLocalFileBootstrap && expectedOwnerHashSnapshot && existsSync(staffStorePath)) {
            const parsedStore = JSON.parse(readFileSync(staffStorePath, 'utf8')) as
              | { staff?: Array<Record<string, unknown>>; email?: unknown }
              | Array<Record<string, unknown>>
            const staffArr = Array.isArray(parsedStore)
              ? parsedStore
              : Array.isArray(parsedStore?.staff)
                ? parsedStore.staff
                : parsedStore &&
                    typeof parsedStore === 'object' &&
                    typeof parsedStore.email === 'string'
                  ? [parsedStore as Record<string, unknown>]
                  : []
            const liveOwner = staffArr.find((item) => {
              if (!item || typeof item !== 'object') return false
              const idStr = String(item.id || '').trim()
              const emStr = String(item.email || '').trim().toLowerCase()
              return (
                (expectedOwnerIdSnapshot && idStr === expectedOwnerIdSnapshot) ||
                emStr === expectedOwnerEmailSnapshot
              )
            })
            if (
              !liveOwner ||
              String(liveOwner.email || '').trim().toLowerCase() !== expectedOwnerEmailSnapshot ||
              String(liveOwner.passwordHash || '').trim() !== expectedOwnerHashSnapshot
            ) {
              throw new CliError(
                'Backoffice local staff store owner generation changed concurrently; aborting stale provisioning.'
              )
            }
          }
        }
      }

      if (!skipOwnerEnvSync && existingHash.startsWith('scrypt$')) {
        runtimeEnv.set('BACKOFFICE_OWNER_PASSWORD_HASH', existingHash)
      }
      if (!skipOwnerEnvSync && /^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/.test(existingOwnerId)) {
        runtimeEnv.set('BACKOFFICE_OWNER_ID', existingOwnerId)
      }
      if (!skipOwnerEnvSync && existingTotpHex) {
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
  const mergedExplicitPlainKeys = new Set<string>([
    ...PUBLIC_PLAIN_ENV_KEYS,
    ...BACKOFFICE_PLAIN_ENV_KEYS
  ])
  const upstashPairFromExplicitProdDotEnv =
    upstashUrlFromExplicitProdDotEnv || upstashTokenFromExplicitProdDotEnv
  const OWNER_PRODUCTION_ONLY_SECRET_KEYS = new Set<string>([
    'BACKOFFICE_OWNER_PASSWORD_HASH',
    'BACKOFFICE_OWNER_TOTP_SECRET_HEX',
    'BACKOFFICE_OWNER_ID'
  ])
  type OwnerEnvRow = {
    id?: unknown
    key?: unknown
    value?: unknown
    type?: unknown
    target?: unknown
    gitBranch?: unknown
    customEnvironmentIds?: unknown
    comment?: unknown
  }
  const effectiveTeamIdForSync = (readiness.vercelOrgId || teamParam || '').trim()
  const effectiveTeamQsForSync = effectiveTeamIdForSync
    ? `?teamId=${encodeURIComponent(effectiveTeamIdForSync)}`
    : ''
  const projPathEncForSync = encodeURIComponent(targetProjectRef)
  const listCompleteProjectEnvRows = async (contextKey: string): Promise<OwnerEnvRow[]> => {
    const collected: OwnerEnvRow[] = []
    const seenCursors = new Set<string>()
    let nextCursor: string | null = null
    for (let page = 0; page < 10; page += 1) {
      const qsParts: string[] = []
      if (effectiveTeamIdForSync) qsParts.push(`teamId=${encodeURIComponent(effectiveTeamIdForSync)}`)
      if (nextCursor) qsParts.push(`until=${encodeURIComponent(nextCursor)}`)
      const qs = qsParts.length > 0 ? `?${qsParts.join('&')}` : ''
      const listRes = await fetchJsonSafe(
        fetchFn,
        `https://api.vercel.com/v10/projects/${projPathEncForSync}/env${qs}`,
        {
          headers: {
            Authorization: `Bearer ${vercelToken}`,
            Accept: 'application/json'
          }
        },
        timeoutMs
      )
      if (!listRes.ok) {
        throw new CliError(
          `Failed to verify production-only isolation for '${contextKey}' on Vercel project '${projectName}' (HTTP ${listRes.status}).`
        )
      }
      let pageRows: OwnerEnvRow[]
      let rawNext: unknown = null
      if (Array.isArray(listRes.data)) {
        pageRows = listRes.data as OwnerEnvRow[]
      } else if (
        listRes.data &&
        typeof listRes.data === 'object' &&
        Array.isArray((listRes.data as { envs?: unknown }).envs)
      ) {
        pageRows = (listRes.data as { envs: OwnerEnvRow[] }).envs
        const pag = (listRes.data as { pagination?: { next?: unknown } | null }).pagination
        rawNext = pag && typeof pag === 'object' ? pag.next : null
      } else {
        throw new CliError(
          `Received an unrecognized environment-variable response format from Vercel project '${projectName}' while verifying '${contextKey}'.`
        )
      }
      if (pageRows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) {
        throw new CliError(
          `Received malformed environment-variable entries from Vercel project '${projectName}' while verifying '${contextKey}'.`
        )
      }
      collected.push(...pageRows)
      if (rawNext === null || rawNext === undefined || rawNext === '') {
        nextCursor = null
        break
      }
      const cursorStr = String(rawNext).trim()
      if (!cursorStr || seenCursors.has(cursorStr)) {
        throw new CliError(
          `Could not complete paginated environment-variable inspection for '${contextKey}' on Vercel project '${projectName}'.`
        )
      }
      seenCursors.add(cursorStr)
      nextCursor = cursorStr
    }
    if (nextCursor !== null) {
      throw new CliError(
        `Incomplete paginated environment-variable listing while verifying production-only isolation for '${contextKey}' on Vercel project '${projectName}'.`
      )
    }
    return collected
  }
  const readReadableRowPlainValue = async (row: OwnerEnvRow): Promise<string | null> => {
    const rowType = typeof row.type === 'string' ? row.type.trim().toLowerCase() : ''
    if (rowType === 'sensitive') {
      return null
    }
    if (rowType === 'plain' && typeof row.value === 'string') {
      return row.value
    }
    const rowId = typeof row.id === 'string' ? row.id.trim() : ''
    if (!rowId) return null
    const detailRes = await fetchJsonSafe(
      fetchFn,
      `https://api.vercel.com/v1/projects/${projPathEncForSync}/env/${encodeURIComponent(rowId)}${effectiveTeamQsForSync}`,
      {
        headers: {
          Authorization: `Bearer ${vercelToken}`,
          Accept: 'application/json'
        }
      },
      timeoutMs
    ).catch(() => null)
    if (
      detailRes?.ok &&
      detailRes.data &&
      typeof detailRes.data === 'object' &&
      typeof (detailRes.data as { value?: unknown }).value === 'string'
    ) {
      return (detailRes.data as { value: string }).value
    }
    return typeof row.value === 'string' ? row.value : null
  }
  const preUpsertProdValueByKey = new Map<string, string | null>()
  const preUpsertSharedRowIdsByKey = new Map<string, Set<string>>()
  {
    const ownerKeysToSync = Array.from(OWNER_PRODUCTION_ONLY_SECRET_KEYS).filter((k) =>
      runtimeEnv.has(k)
    )
    const prodOnlyUpstashSync =
      (backofficeActive || upstashPairFromExplicitProdDotEnv) &&
      (runtimeEnv.has('UPSTASH_REDIS_REST_URL') || runtimeEnv.has('UPSTASH_REDIS_REST_TOKEN'))
    if (ownerKeysToSync.length > 0 || prodOnlyUpstashSync) {
      if (ownerKeysToSync.length > 0) {
        assertBackofficeOwnerGenerationUnchanged?.()
      }
      const preRows = await listCompleteProjectEnvRows('backoffice-owner-preflight')
      if (prodOnlyUpstashSync) {
        for (const row of preRows) {
          if (row.key !== 'UPSTASH_REDIS_REST_TOKEN' && row.key !== 'UPSTASH_REDIS_REST_URL') {
            continue
          }
          const rowId = typeof row.id === 'string' ? row.id.trim() || 'unknown' : 'unknown'
          const rowBranch = typeof row.gitBranch === 'string' ? row.gitBranch.trim() : ''
          const rowTargets = Array.isArray(row.target)
            ? row.target.filter((t): t is string => typeof t === 'string')
            : typeof row.target === 'string' && row.target.trim() !== ''
              ? [row.target.trim()]
              : []
          const rowCustomIds = Array.isArray(row.customEnvironmentIds)
            ? row.customEnvironmentIds.filter(
                (cid): cid is string => typeof cid === 'string' && cid.trim().length > 0
              )
            : []
          const overlapsProd = rowTargets.includes('production')
          const overlapsNonProd =
            rowTargets.some((t) => t !== 'production') ||
            rowCustomIds.length > 0 ||
            rowBranch.length > 0
          if (overlapsProd && overlapsNonProd) {
            const readableVal = await readReadableRowPlainValue(row)
            if (readableVal === null) {
              throw new CliError(
                `Refusing to narrow shared write-only '${row.key}' entry (${rowId}) to Production on Vercel project '${projectName}' without a separate non-production Upstash binding; configure distinct Preview/Development Upstash credentials first.`
              )
            }
          }
        }
      }
      for (const k of ownerKeysToSync) {
        const targetVal = runtimeEnv.get(k) || ''
        let preUpsertProdValue: string | null = null
        const preUpsertSharedRowIds = new Set<string>()
        for (const row of preRows) {
          if (row.key !== k) continue
          const rowId = typeof row.id === 'string' ? row.id.trim() : ''
          const rowTargets = Array.isArray(row.target)
            ? row.target.filter((t): t is string => typeof t === 'string')
            : typeof row.target === 'string' && row.target.trim() !== ''
              ? [row.target.trim()]
              : []
          const hasBranch = typeof row.gitBranch === 'string' && row.gitBranch.trim() !== ''
          const rowCustomIds = Array.isArray(row.customEnvironmentIds)
            ? row.customEnvironmentIds.filter(
                (cid): cid is string => typeof cid === 'string' && cid.trim().length > 0
              )
            : []
          if (rowTargets.includes('production') && !hasBranch) {
            const pv = await readReadableRowPlainValue(row)
            if (pv !== null && preUpsertProdValue === null) {
              preUpsertProdValue = pv
            }
            if (rowId && (rowTargets.some((t) => t !== 'production') || rowCustomIds.length > 0)) {
              preUpsertSharedRowIds.add(rowId)
            }
          }
        }
        preUpsertProdValueByKey.set(k, preUpsertProdValue)
        preUpsertSharedRowIdsByKey.set(k, preUpsertSharedRowIds)
        for (const row of preRows) {
          if (row.key !== k) continue
          const rowId = typeof row.id === 'string' ? row.id.trim() : ''
          const rowBranch = typeof row.gitBranch === 'string' ? row.gitBranch.trim() : ''
          const rowTargets = Array.isArray(row.target)
            ? row.target.filter((t): t is string => typeof t === 'string')
            : typeof row.target === 'string' && row.target.trim() !== ''
              ? [row.target.trim()]
              : []
          const rowCustomIds = Array.isArray(row.customEnvironmentIds)
            ? row.customEnvironmentIds.filter(
                (cid): cid is string => typeof cid === 'string' && cid.trim().length > 0
              )
            : []
          const hasNonProdTarget =
            rowTargets.some((t) => t !== 'production') ||
            rowCustomIds.length > 0 ||
            rowBranch.length > 0
          if (!hasNonProdTarget) continue
          if (!rowId) {
            throw new CliError(
              `Found non-production copy of '${k}' without an entry ID on Vercel project '${projectName}'; remove non-production targeting before retrying.`
            )
          }
          if (rowCustomIds.length > 0 || (rowBranch.length > 0 && rowTargets.includes('production'))) {
            throw new CliError(
              `Refusing to leave or overwrite custom/branch-scoped '${k}' entry (${rowId}) on Vercel project '${projectName}'; remove non-production targeting manually.`
            )
          }
          const readableVal = await readReadableRowPlainValue(row)
          const isVerifiedSharedCopy =
            readableVal !== null &&
            (readableVal === targetVal ||
              (preUpsertProdValue !== null && readableVal === preUpsertProdValue) ||
              preUpsertSharedRowIds.has(rowId))
          if (!isVerifiedSharedCopy) {
            throw new CliError(
              `Refusing to overwrite or leave unverified non-production '${k}' entry (${rowId}${rowBranch ? `, gitBranch=${rowBranch}` : ''}) on Vercel project '${projectName}'; remove non-production copies of Backoffice owner credentials first.`
            )
          }
        }
      }
    }
  }
  const needsVercelUpstashDestLease =
    (backofficeActive || upstashPairFromExplicitProdDotEnv) &&
    (runtimeEnv.has('UPSTASH_REDIS_REST_URL') || runtimeEnv.has('UPSTASH_REDIS_REST_TOKEN'))
  const deferredUpstashRuntimeEntries: Array<[string, string]> = []
  for (const [key, value] of runtimeEnv.entries()) {
    if (
      needsVercelUpstashDestLease &&
      (key === 'UPSTASH_REDIS_REST_URL' || key === 'UPSTASH_REDIS_REST_TOKEN')
    ) {
      deferredUpstashRuntimeEntries.push([key, value])
      continue
    }
    backofficeProvisionLock?.assertHeld()
    const isOwnerSecretKey = OWNER_PRODUCTION_ONLY_SECRET_KEYS.has(key)
    if (isOwnerSecretKey) {
      assertBackofficeOwnerGenerationUnchanged?.()
    }
    const isProductionOnlySecret = isOwnerSecretKey
    const preUpsertProdValue = preUpsertProdValueByKey.get(key) ?? null
    const preUpsertSharedRowIds = preUpsertSharedRowIdsByKey.get(key) ?? new Set<string>()
    const upsertRes = await upsertVercelEnvVarPrivate({
      fetchFn,
      token: vercelToken,
      projectRef: targetProjectRef,
      teamId: readiness.vercelOrgId || teamParam || undefined,
      key,
      value,
      targets: isProductionOnlySecret ? ['production'] : ['production', 'preview'],
      explicitPlainKeys: mergedExplicitPlainKeys,
      allowWriteOnlyTypeReplacement: false,
      allowProductionOnlyWriteOnlyNarrowing: isOwnerSecretKey,
      timeoutMs
    })
    if (!upsertRes.ok) {
      const unrecoveredIds = [
        ...(upsertRes.unrecoverableReplacedIds ?? []),
        ...(upsertRes.rollbackFailedIds ?? [])
      ]
      const lostDetail = unrecoveredIds.length
        ? `; previous entry ID(s) could not be restored: ${unrecoveredIds.join(', ')}`
        : ''
      throw new CliError(
        `Failed to sync '${key}' to Vercel project '${projectName}' (HTTP ${upsertRes.status})${lostDetail}.`
      )
    }
    if (isOwnerSecretKey) {
      const envRows = await listCompleteProjectEnvRows(key)
      for (const row of envRows) {
        if (row.key !== key) continue
        const rowId = typeof row.id === 'string' ? row.id.trim() : ''
        const rowBranch = typeof row.gitBranch === 'string' ? row.gitBranch.trim() : ''
        const rowTargets = Array.isArray(row.target)
          ? row.target.filter((t): t is string => typeof t === 'string')
          : typeof row.target === 'string' && row.target.trim() !== ''
            ? [row.target.trim()]
            : []
        const rowCustomIds = Array.isArray(row.customEnvironmentIds)
          ? row.customEnvironmentIds.filter(
              (cid): cid is string => typeof cid === 'string' && cid.trim().length > 0
            )
          : []
        const hasNonProdTarget =
          rowTargets.some((t) => t !== 'production') ||
          rowCustomIds.length > 0 ||
          rowBranch.length > 0
        if (!hasNonProdTarget) continue
        if (!rowId) {
          throw new CliError(
            `Found non-production copy of '${key}' without an entry ID on Vercel project '${projectName}'; remove non-production targeting before retrying.`
          )
        }
        if (rowCustomIds.length > 0 || (rowBranch.length > 0 && rowTargets.includes('production'))) {
          throw new CliError(
            `Refusing to leave or overwrite custom/branch-scoped '${key}' entry (${rowId}) on Vercel project '${projectName}'; remove non-production targeting manually.`
          )
        }
        const readableVal = await readReadableRowPlainValue(row)
        const isVerifiedSharedCopy =
          readableVal !== null &&
          (readableVal === value ||
            (preUpsertProdValue !== null && readableVal === preUpsertProdValue) ||
            preUpsertSharedRowIds.has(rowId))
        if (!isVerifiedSharedCopy) {
          throw new CliError(
            `Refusing to overwrite or leave unverified non-production '${key}' entry (${rowId}${rowBranch ? `, gitBranch=${rowBranch}` : ''}) on Vercel project '${projectName}'; remove non-production copies of Backoffice owner credentials first.`
          )
        }
        if (rowTargets.includes('production')) {
          const narrowRes = await fetchJsonSafe(
            fetchFn,
            `https://api.vercel.com/v9/projects/${projPathEncForSync}/env/${encodeURIComponent(rowId)}${effectiveTeamQsForSync}`,
            {
              method: 'PATCH',
              headers: {
                Authorization: `Bearer ${vercelToken}`,
                'Content-Type': 'application/json',
                Accept: 'application/json'
              },
              body: JSON.stringify({
                value,
                target: ['production']
              })
            },
            timeoutMs
          )
          if (!narrowRes.ok) {
            throw new CliError(
              `Failed to narrow legacy non-production targets from '${key}' (${rowId}) on Vercel project '${projectName}' (HTTP ${narrowRes.status}).`
            )
          }
        } else {
          const delPreviewRes = await fetchJsonSafe(
            fetchFn,
            `https://api.vercel.com/v9/projects/${projPathEncForSync}/env/${encodeURIComponent(rowId)}${effectiveTeamQsForSync}`,
            {
              method: 'DELETE',
              headers: {
                Authorization: `Bearer ${vercelToken}`,
                Accept: 'application/json'
              }
            },
            timeoutMs
          )
          if (!delPreviewRes.ok && delPreviewRes.status !== 404) {
            throw new CliError(
              `Failed to remove legacy non-production copy of '${key}' (${rowId}) on Vercel project '${projectName}' (HTTP ${delPreviewRes.status}).`
            )
          }
        }
      }
    }
    readiness.syncedVercelEnvKeys.push(key)
  }

  if (deferredUpstashRuntimeEntries.length > 0) {
    // Sort URL before TOKEN deterministically and protect ONLY the paired Upstash writes under an immutable 5-minute lease (never renewed in-place via PATCH)
    deferredUpstashRuntimeEntries.sort(([a], [b]) =>
      a === b ? 0 : a === 'UPSTASH_REDIS_REST_URL' ? -1 : 1
    )
    const vercelUpstashLeaseKey = 'EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE'
    const vercelUpstashLeaseTargets = ['production']
    const vercelUpstashLeaseTtlMs = 300_000
    const vercelUpstashDrainMarginMs = 60_000
    const vercelUpstashReclaimGraceMs = 30_000
    const boundedReqStepMs = Math.min(30_000, Math.max(2_000, timeoutMs))
    const vercelUpstashLeaseNonce = `${process.pid}-${Date.now()}-${randomBytes(12).toString('hex')}`
    let vercelUpstashDestLeaseId = ''
    let vercelUpstashDestLeaseValue = ''
    let vercelUpstashDestLeaseExpiresAt = 0
    let vercelUpstashDestLeaseLost = false
    const leaseDeadline = Date.now() + Math.min(8_000, Math.max(1_000, timeoutMs))
    while (!vercelUpstashDestLeaseId) {
      const expiresAtMs = Date.now() + vercelUpstashLeaseTtlMs
      const candidateValue = `${vercelUpstashLeaseNonce}:${expiresAtMs}`
      const createRes = await fetchJsonSafe(
        fetchFn,
        `https://api.vercel.com/v10/projects/${projPathEncForSync}/env${effectiveTeamQsForSync}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${vercelToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({
            key: vercelUpstashLeaseKey,
            value: candidateValue,
            type: 'plain',
            target: vercelUpstashLeaseTargets
          })
        },
        timeoutMs
      ).catch(() => null)
      const bodyObj =
        createRes?.data && typeof createRes.data === 'object'
          ? (createRes.data as Record<string, unknown>)
          : null
      const failedArr = bodyObj && Array.isArray(bodyObj.failed) ? bodyObj.failed : []
      if (createRes?.ok && failedArr.length === 0) {
        let createdId = bodyObj && typeof bodyObj.id === 'string' ? bodyObj.id.trim() : ''
        const createdVal = bodyObj ? bodyObj.created : null
        if (!createdId && createdVal && typeof createdVal === 'object') {
          const arr = Array.isArray(createdVal) ? createdVal : [createdVal]
          for (const item of arr) {
            if (
              item &&
              typeof item === 'object' &&
              typeof (item as { id?: unknown }).id === 'string' &&
              (item as { id: string }).id.trim()
            ) {
              createdId = (item as { id: string }).id.trim()
              break
            }
          }
        }
        if (!createdId) {
          const postRows = await listCompleteProjectEnvRows('upstash-sync-lease').catch(() => null)
          if (Array.isArray(postRows)) {
            for (const r of postRows) {
              if (r.key !== vercelUpstashLeaseKey) continue
              const rowId = typeof r.id === 'string' ? r.id.trim() : ''
              if (!rowId) continue
              const rowPlain = await readReadableRowPlainValue(r)
              if (rowPlain === candidateValue) {
                createdId = rowId
                break
              }
            }
          }
        }
        if (!createdId) {
          throw new CliError(
            `Unable to confirm Vercel destination Upstash sync lease ID on project '${projectName}'; aborting before runtime writes.`
          )
        }
        vercelUpstashDestLeaseId = createdId
        vercelUpstashDestLeaseValue = candidateValue
        vercelUpstashDestLeaseExpiresAt = expiresAtMs
        break
      }
      const errRawText = JSON.stringify(createRes?.data ?? '')
      const hasExplicitPermDeny =
        createRes?.status === 403 &&
        /\b(forbidden|not_authorized|unauthorized|insufficient[_ -]?permissions?|missing[_ -]?scope)\b/i.test(
          errRawText
        ) &&
        !/\b(already[_ -]?exists|env_already_exists|env_conflict|duplicate)\b/i.test(errRawText)
      const hasExplicitDupSignal =
        createRes?.status === 403 &&
        /\b(already[_ -]?exists|env_already_exists|env_conflict|duplicate)\b/i.test(errRawText)
      const isDuplicateConflict =
        createRes !== null &&
        !hasExplicitPermDeny &&
        (createRes.status === 409 ||
          createRes.status === 422 ||
          createRes.status === 403 ||
          createRes.ok)
      if (!isDuplicateConflict) {
        throw new CliError(
          `Unable to acquire Vercel destination Upstash sync lease on project '${projectName}' (HTTP ${createRes?.status ?? 'network'}).`
        )
      }
      const liveLeaseRows = await listCompleteProjectEnvRows('upstash-sync-lease').catch(() => null)
      const matchingLeaseRows = Array.isArray(liveLeaseRows)
        ? liveLeaseRows.filter((row) => {
            if (row.key !== vercelUpstashLeaseKey) return false
            const rowId = typeof row.id === 'string' ? row.id.trim() : ''
            if (!rowId) return false
            const rowTargets = Array.isArray(row.target)
              ? row.target.filter((t): t is string => typeof t === 'string')
              : typeof row.target === 'string' && row.target.trim() !== ''
                ? [row.target.trim()]
                : []
            return rowTargets.includes('production')
          })
        : []
      if (
        createRes.status === 403 &&
        !hasExplicitDupSignal &&
        (!liveLeaseRows || matchingLeaseRows.length === 0)
      ) {
        throw new CliError(
          `Unable to acquire Vercel destination Upstash sync lease on project '${projectName}' (HTTP 403).`
        )
      }
      for (const row of matchingLeaseRows) {
        const rowId = typeof row.id === 'string' ? row.id.trim() : ''
        const rawLeaseVal = await readReadableRowPlainValue(row)
        const expPart =
          typeof rawLeaseVal === 'string'
            ? Number.parseInt(rawLeaseVal.split(':')[1] || '', 10)
            : Number.NaN
        if (Number.isFinite(expPart) && Date.now() > expPart + vercelUpstashReclaimGraceMs) {
          const delLeaseRes = await fetchJsonSafe(
            fetchFn,
            `https://api.vercel.com/v9/projects/${projPathEncForSync}/env/${encodeURIComponent(rowId)}${effectiveTeamQsForSync}`,
            {
              method: 'DELETE',
              headers: {
                Authorization: `Bearer ${vercelToken}`,
                Accept: 'application/json'
              }
            },
            timeoutMs
          ).catch(() => null)
          if (delLeaseRes?.status === 403) {
            throw new CliError(
              `Unable to acquire Vercel destination Upstash sync lease on project '${projectName}' (HTTP 403).`
            )
          }
        }
      }
      if (Date.now() >= leaseDeadline) {
        throw new CliError(
          `Another Backoffice provisioner currently holds the Vercel destination Upstash sync lease on project '${projectName}'; retry after it completes.`
        )
      }
      await new Promise((r) => setTimeout(r, 80))
    }

    const writerHardCutoffMs = vercelUpstashDestLeaseExpiresAt - vercelUpstashDrainMarginMs
    const hasUpstashWriteBudget = (remainingRequests = 1): boolean =>
      Date.now() + Math.max(1, remainingRequests) * boundedReqStepMs <= writerHardCutoffMs

    type ListedProjectEnvRow = Awaited<ReturnType<typeof listCompleteProjectEnvRows>>[number]
    const inspectLeaseAndRows = async (): Promise<{
      state: 'owned' | 'taken' | 'indeterminate'
      rows: ListedProjectEnvRow[] | null
    }> => {
      if (!hasUpstashWriteBudget(1)) {
        return { state: 'taken', rows: null }
      }
      let liveRows = await listCompleteProjectEnvRows('upstash-sync-lease-verify').catch(() => null)
      if (!liveRows && hasUpstashWriteBudget(2)) {
        await new Promise((r) => setTimeout(r, 60))
        liveRows = await listCompleteProjectEnvRows('upstash-sync-lease-verify-retry').catch(
          () => null
        )
      }
      if (!Array.isArray(liveRows)) {
        return { state: 'indeterminate', rows: null }
      }
      const heldRow = liveRows.find(
        (r) =>
          r.key === vercelUpstashLeaseKey &&
          typeof r.id === 'string' &&
          r.id.trim() === vercelUpstashDestLeaseId
      )
      const heldVal = heldRow ? await readReadableRowPlainValue(heldRow) : null
      const heldExp =
        typeof heldVal === 'string' ? Number.parseInt(heldVal.split(':')[1] || '', 10) : Number.NaN
      if (
        !heldRow ||
        heldVal !== vercelUpstashDestLeaseValue ||
        !Number.isFinite(heldExp) ||
        Date.now() >= heldExp ||
        !hasUpstashWriteBudget(1)
      ) {
        return { state: 'taken', rows: liveRows }
      }
      return { state: 'owned', rows: liveRows }
    }

    const findProdOnlyRow = (rows: ListedProjectEnvRow[], k: string): ListedProjectEnvRow | null =>
      rows.find((r) => {
        if (r.key !== k) return false
        const hasBranch = typeof r.gitBranch === 'string' && r.gitBranch.trim().length > 0
        if (hasBranch) return false
        const rTargets = Array.isArray(r.target)
          ? r.target.filter((t): t is string => typeof t === 'string')
          : typeof r.target === 'string' && r.target.trim() !== ''
            ? [r.target.trim()]
            : []
        return rTargets.length === 1 && rTargets[0] === 'production'
      }) ?? null

    try {
      const prePairCheck = await inspectLeaseAndRows()
      if (prePairCheck.state !== 'owned' || !Array.isArray(prePairCheck.rows)) {
        if (prePairCheck.state === 'taken') {
          vercelUpstashDestLeaseLost = true
        }
        throw new CliError(
          `Unable to verify Vercel destination Upstash sync lease and existing bindings on project '${projectName}' before paired Upstash sync.`
        )
      }
      const snapRows = prePairCheck.rows
      const priorProdUrlRow = findProdOnlyRow(snapRows, 'UPSTASH_REDIS_REST_URL')
      const priorProdUrlHadRow = Boolean(priorProdUrlRow)
      const priorProdUrlReadableVal = priorProdUrlRow
        ? await readReadableRowPlainValue(priorProdUrlRow)
        : null
      const priorProdTokRow = findProdOnlyRow(snapRows, 'UPSTASH_REDIS_REST_TOKEN')
      const priorProdTokHadRow = Boolean(priorProdTokRow)
      const priorProdTokId =
        priorProdTokRow && typeof priorProdTokRow.id === 'string'
          ? priorProdTokRow.id.trim()
          : ''
      const priorProdTokUpdatedAt =
        priorProdTokRow &&
        typeof (priorProdTokRow as { updatedAt?: unknown }).updatedAt === 'number'
          ? (priorProdTokRow as { updatedAt: number }).updatedAt
          : null
      const priorProdTokReadableVal = priorProdTokRow
        ? await readReadableRowPlainValue(priorProdTokRow)
        : null

      let wroteNewProdUrl = false
      let attemptedProdTokenWrite = false
      const restorePriorProdUrlUnderVerifiedLease = async (): Promise<boolean> => {
        if (!wroteNewProdUrl) return true
        const recCheck = await inspectLeaseAndRows()
        if (recCheck.state !== 'owned' || !recCheck.rows) {
          vercelUpstashDestLeaseLost = true
          return false
        }
        const liveTok = findProdOnlyRow(recCheck.rows, 'UPSTASH_REDIS_REST_TOKEN')
        const liveTokId = liveTok && typeof liveTok.id === 'string' ? liveTok.id.trim() : ''
        const liveTokUpdatedAt =
          liveTok && typeof (liveTok as { updatedAt?: unknown }).updatedAt === 'number'
            ? (liveTok as { updatedAt: number }).updatedAt
            : null
        const liveTokReadableVal = liveTok ? await readReadableRowPlainValue(liveTok) : null
        const tokKnownUnchanged = !priorProdTokHadRow
          ? !liveTok
          : Boolean(
              liveTok &&
                liveTokId === priorProdTokId &&
                (priorProdTokReadableVal !== null
                  ? liveTokReadableVal === priorProdTokReadableVal
                  : priorProdTokUpdatedAt !== null
                    ? liveTokUpdatedAt !== null && liveTokUpdatedAt === priorProdTokUpdatedAt
                    : !attemptedProdTokenWrite)
            )
        if (!tokKnownUnchanged) return false
        if (!priorProdUrlHadRow) {
          const liveUrl = findProdOnlyRow(recCheck.rows, 'UPSTASH_REDIS_REST_URL')
          const liveUrlId = liveUrl && typeof liveUrl.id === 'string' ? liveUrl.id.trim() : ''
          if (!liveUrlId) return true
          const delRes = await fetchJsonSafe(
            fetchFn,
            `https://api.vercel.com/v9/projects/${projPathEncForSync}/env/${encodeURIComponent(liveUrlId)}${effectiveTeamQsForSync}`,
            {
              method: 'DELETE',
              headers: {
                Authorization: `Bearer ${vercelToken}`,
                Accept: 'application/json'
              }
            },
            timeoutMs
          ).catch(() => null)
          return Boolean(delRes?.ok || delRes?.status === 404)
        }
        if (priorProdUrlReadableVal !== null) {
          const restRes = await upsertVercelEnvVarPrivate({
            fetchFn,
            token: vercelToken,
            projectRef: targetProjectRef,
            teamId: readiness.vercelOrgId || teamParam || undefined,
            key: 'UPSTASH_REDIS_REST_URL',
            value: priorProdUrlReadableVal,
            targets: ['production'],
            explicitPlainKeys: mergedExplicitPlainKeys,
            allowWriteOnlyTypeReplacement: false,
            allowProductionOnlyWriteOnlyNarrowing: false,
            timeoutMs
          })
          return restRes.ok
        }
        return false
      }

      for (let idx = 0; idx < deferredUpstashRuntimeEntries.length; idx += 1) {
        const [key, value] = deferredUpstashRuntimeEntries[idx]!
        backofficeProvisionLock?.assertHeld()
        const remainingWrites = deferredUpstashRuntimeEntries.length - idx
        if (!hasUpstashWriteBudget(remainingWrites)) {
          const recovered = await restorePriorProdUrlUnderVerifiedLease()
          vercelUpstashDestLeaseLost = true
          throw new CliError(
            `Exhausted Vercel destination Upstash sync lease write budget on project '${projectName}' before syncing '${key}'${recovered ? '' : '; reconcile UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN together before deploying'}.`
          )
        }
        if (idx > 0) {
          const midCheck = await inspectLeaseAndRows()
          if (midCheck.state === 'taken') {
            vercelUpstashDestLeaseLost = true
            throw new CliError(
              `Lost Vercel destination Upstash sync lease ownership on project '${projectName}' before completing runtime sync; retry after verifying Upstash settings.`
            )
          }
          if (midCheck.state === 'indeterminate') {
            const recovered = await restorePriorProdUrlUnderVerifiedLease()
            throw new CliError(
              `Interrupted while verifying Vercel destination Upstash sync lease ownership on project '${projectName}' before syncing '${key}'${recovered ? ' (restored previous UPSTASH_REDIS_REST_URL under verified lease)' : '; withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are reconciled together'}.`
            )
          }
        }
        if (key === 'UPSTASH_REDIS_REST_TOKEN') {
          attemptedProdTokenWrite = true
        }
        const upsertRes = await upsertVercelEnvVarPrivate({
          fetchFn,
          token: vercelToken,
          projectRef: targetProjectRef,
          teamId: readiness.vercelOrgId || teamParam || undefined,
          key,
          value,
          targets: ['production'],
          explicitPlainKeys: mergedExplicitPlainKeys,
          allowWriteOnlyTypeReplacement: false,
          allowProductionOnlyWriteOnlyNarrowing: false,
          timeoutMs
        })
        if (!upsertRes.ok) {
          const recovered =
            key === 'UPSTASH_REDIS_REST_TOKEN'
              ? await restorePriorProdUrlUnderVerifiedLease()
              : true
          const unrecoveredIds = [
            ...(upsertRes.unrecoverableReplacedIds ?? []),
            ...(upsertRes.rollbackFailedIds ?? [])
          ]
          const lostDetail = unrecoveredIds.length
            ? `; previous entry ID(s) could not be restored: ${unrecoveredIds.join(', ')}`
            : ''
          const pairDetail =
            key === 'UPSTASH_REDIS_REST_TOKEN'
              ? recovered
                ? ' (restored previous UPSTASH_REDIS_REST_URL under verified lease)'
                : '; withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are reconciled together'
              : ''
          throw new CliError(
            `Failed to sync '${key}' to Vercel project '${projectName}' (HTTP ${upsertRes.status})${lostDetail}${pairDetail}.`
          )
        }
        if (key === 'UPSTASH_REDIS_REST_URL') {
          wroteNewProdUrl = true
        }
        readiness.syncedVercelEnvKeys.push(key)
      }
    } finally {
      if (vercelUpstashDestLeaseId && !vercelUpstashDestLeaseLost) {
        await fetchJsonSafe(
          fetchFn,
          `https://api.vercel.com/v9/projects/${projPathEncForSync}/env/${encodeURIComponent(vercelUpstashDestLeaseId)}${effectiveTeamQsForSync}`,
          {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${vercelToken}`,
              Accept: 'application/json'
            }
          },
          timeoutMs
        ).catch(() => null)
      }
    }
  }

  if (pendingOwnerWelcomeEmail) {
    assertBackofficeOwnerGenerationUnchanged?.()
    const resendApiKeyForOwner = (
      (env.RESEND_API_KEY || '').trim() ||
      resendKey ||
      runtimeEnv.get('RESEND_API_KEY') ||
      ''
    ).trim()
    const resendFromForOwner =
      (env.RESEND_FROM_EMAIL || env.AUTH_EMAIL_FROM || '').trim() ||
      runtimeEnv.get('RESEND_FROM_EMAIL') ||
      ''
    const canSendEmail = Boolean(
      resendApiKeyForOwner &&
        resendFromForOwner &&
        !pendingOwnerWelcomeEmail.ownerEmail.endsWith('.example')
    )
    if (canSendEmail) {
      const setupUrl = buildBackofficeOwnerSetupLoginUrl(
        pendingOwnerWelcomeEmail.backofficeUrl,
        pendingOwnerWelcomeEmail.ownerEmail,
        pendingOwnerWelcomeEmail.tempPassword
      )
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
            to: [pendingOwnerWelcomeEmail.ownerEmail],
            subject: `[Action Required] ${pendingOwnerWelcomeEmail.totpIssuer} — First-Time Owner Access & 4-Step Security Setup`,
            headers: {
              Importance: 'high',
              Priority: 'urgent',
              'X-Priority': '1 (Highest)',
              'X-MSMail-Priority': 'High',
              'X-Entity-Ref-ID': randomUUID()
            },
            text: [
              `${pendingOwnerWelcomeEmail.totpIssuer} — First-Time Owner Access`,
              `Login URL (VPN Required): ${stripTrailingSlashes(pendingOwnerWelcomeEmail.backofficeUrl)}/login`,
              `1-Click Auto-Fill Login : ${setupUrl}`,
              `Owner Email             : ${pendingOwnerWelcomeEmail.ownerEmail}`,
              `Temporary Password      : ${pendingOwnerWelcomeEmail.tempPassword}`,
              'Connect Tailscale before signing in, then complete the 4-step security setup (Change Password -> 3-Channel Phone OTP -> 2FA TOTP -> Passkey).'
            ].join('\n')
          })
        },
        timeoutMs
      ).catch(() => null)
      readiness.backofficeOwnerEmailDelivered = Boolean(emailRes?.ok)
    }
    if (
      (pendingOwnerWelcomeEmail.finalizeUpstashPending ||
        pendingOwnerWelcomeEmail.finalizeLocalWelcomePending) &&
      (!canSendEmail || readiness.backofficeOwnerEmailDelivered) &&
      existsSync(pendingOwnerWelcomeEmail.ownerEnvPath)
    ) {
      backofficeProvisionLock?.assertHeld()
      backofficeOwnerEnvFileLock?.assertHeld()
      assertBackofficeOwnerGenerationUnchanged?.()
      const curRaw = readFileSync(pendingOwnerWelcomeEmail.ownerEnvPath, 'utf8')
      const curTarget =
        /^#\s*eggy-upstash-bootstrap-target:\s*([a-f0-9]{16,64})\s*$/m.exec(curRaw)?.[1] || ''
      const matchesExpectedHash = curRaw.includes(
        `BACKOFFICE_OWNER_PASSWORD_HASH=${pendingOwnerWelcomeEmail.expectedHash}`
      )
      const clearUpstashMarker =
        pendingOwnerWelcomeEmail.finalizeUpstashPending &&
        /^#\s*eggy-upstash-bootstrap-state:\s*pending\s*$/m.test(curRaw) &&
        curTarget === pendingOwnerWelcomeEmail.upstashTargetId &&
        matchesExpectedHash
      const clearLocalWelcomeMarker =
        pendingOwnerWelcomeEmail.finalizeLocalWelcomePending &&
        /^#\s*eggy-owner-welcome-email:\s*pending\s*$/m.test(curRaw) &&
        matchesExpectedHash
      if (clearUpstashMarker || clearLocalWelcomeMarker) {
        const finalized = curRaw
          .split(/\r?\n/)
          .filter((ln) => {
            if (clearUpstashMarker && /^#\s*eggy-upstash-bootstrap-state:\s*pending\s*$/.test(ln)) {
              return false
            }
            if (
              clearLocalWelcomeMarker &&
              /^#\s*eggy-owner-welcome-email:\s*pending\s*$/.test(ln)
            ) {
              return false
            }
            return true
          })
          .join('\n')
        const tmpP = `${pendingOwnerWelcomeEmail.ownerEnvPath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`
        writeFileSync(tmpP, finalized, { mode: 0o600 })
        chmodSync(tmpP, 0o600)
        assertBackofficeOwnerGenerationUnchanged?.()
        renameSync(tmpP, pendingOwnerWelcomeEmail.ownerEnvPath)
        chmodSync(pendingOwnerWelcomeEmail.ownerEnvPath, 0o600)
      }
    }
  }
  } finally {
    backofficeOwnerEnvFileLock?.release()
    backofficeProvisionLock?.release()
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
        stripHyphens(
          (readiness.vercelAccountHandle || repository?.split('/')[0] || 'app')
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
        ) || 'app'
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
  const apiBase = stripTrailingSlashes(
    (options.apiBase || env.VERCEL_API_BASE || 'https://api.vercel.com').trim()
  )

  let resolvedValue =
    options.value !== undefined
      ? String(options.value)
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
  if (
    (key === 'BACKOFFICE_OWNER_PASSWORD_HASH' ||
      key === 'BACKOFFICE_OWNER_TOTP_SECRET_HEX' ||
      key === 'BACKOFFICE_OWNER_ID') &&
    (Boolean(options.gitBranch && options.gitBranch.trim()) ||
      targets.some((t) => t !== 'production'))
  ) {
    throw new CliError(
      `Refusing non-production or branch-scoped target for '${key}'; Backoffice bootstrap owner credentials must remain isolated to 'production' (--target production without --git-branch).`
    )
  }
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
    reconcileExisting: true,
    allowWriteOnlyTypeReplacement: Boolean(options.plain),
    allowWriteOnlyTargetNarrowing: true
  })

  if (!res.ok) {
    const unrecoveredIds = [
      ...(res.unrecoverableReplacedIds ?? []),
      ...(res.rollbackFailedIds ?? [])
    ]
    const lostDetail = unrecoveredIds.length
      ? `; previous entry ID(s) could not be restored: ${unrecoveredIds.join(', ')}`
      : ''
    throw new CliError(
      `Failed to set '${key}' on Vercel project '${projectRef}' (HTTP ${res.status})${lostDetail}.`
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
  const apiBase = stripTrailingSlashes(
    (options.apiBase || env.VERCEL_API_BASE || 'https://api.vercel.com').trim()
  )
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
    type VercelEnvRow = {
      id?: string
      key?: string
      type?: string
      target?: string[]
      gitBranch?: string
      securityIssues?: string[]
    }
    let envs: VercelEnvRow[]
    if (Array.isArray(envRes.data)) {
      envs = envRes.data as VercelEnvRow[]
    } else if (
      envRes.data &&
      typeof envRes.data === 'object' &&
      Array.isArray((envRes.data as { envs?: unknown }).envs)
    ) {
      envs = (envRes.data as { envs: VercelEnvRow[] }).envs
    } else {
      throw new CliError(`Received an unrecognized environment-variable response format for '${projName}'.`)
    }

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
        for (const other of sameKeyOthers) {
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
        if (!postRes.ok) {
          throw new CliError(
            `Failed to create split non-production sensitive env '${key}' on '${projName}' (HTTP ${postRes.status}).`
          )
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
  let gitignoreText = ''
  let gitignoreIsSymlink = false
  if (existsSync(gitignorePath)) {
    const lst = lstatSync(gitignorePath)
    if (lst.isSymbolicLink()) {
      gitignoreIsSymlink = true
    } else {
      gitignoreText = readFileSync(gitignorePath, 'utf8')
    }
  }
  const gitignoreHasDeepsec = DEEPSEC_GITIGNORE_LINE_RE.test(gitignoreText)
  let gitignoreUpdated = false

  if (!gitignoreHasDeepsec && !options.dryRun) {
    if (gitignoreIsSymlink) {
      throw new CliError(`Refusing to modify symlinked .gitignore at '${gitignorePath}'.`)
    }
    const prefix = gitignoreText.length > 0 && !gitignoreText.endsWith('\n') ? '\n' : ''
    const addition = `${prefix}\n# Vercel Labs Deepsec local audit workspace & vulnerability findings\n${DEEPSEC_GITIGNORE_ENTRY}\n`
    writeFileSync(gitignorePath, `${gitignoreText}${addition}`, 'utf8')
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
