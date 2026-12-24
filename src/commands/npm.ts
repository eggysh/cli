/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { basename, join, resolve } from 'node:path'
import { CliError } from '../auth.js'
import { defaultExecRunner, validateGitRemoteUrl, type ExecRunner } from '../git.js'
import {
  hasPrivateWildcardDnsIp,
  isLoopbackHostname,
  isPrivateOrReservedIpAddress
} from '../github.js'
import { parseRepoTarget } from './create.js'
import { parseGitHubRepoFromRemoteUrl } from './push.js'

export const DEFAULT_NPM_REGISTRY = 'https://registry.npmjs.org'
export const MIN_NPM_TRUST_VERSION = '11.15.0'

export type InteractiveExecRunner = (
  file: string,
  args: string[],
  options?: {
    cwd?: string
    env?: NodeJS.ProcessEnv
    timeoutMs?: number
  }
) => { status: number | null; error?: Error }

export function defaultInteractiveExecRunner(
  file: string,
  args: string[],
  options?: {
    cwd?: string
    env?: NodeJS.ProcessEnv
    timeoutMs?: number
  }
): { status: number | null; error?: Error } {
  if (file !== 'npm' && file !== 'pnpm') {
    throw new CliError(`Blocked interactive execution of unrecognized binary '${file}'.`)
  }
  const safeArgs = args.map((arg) => {
    const str = String(arg)
    if (str.includes('\0')) {
      throw new CliError('Blocked command argument containing NUL byte.')
    }
    return str
  })
  const res = spawnSync(file, safeArgs, {
    cwd: options?.cwd,
    env: options?.env ?? process.env,
    shell: false,
    stdio: 'inherit',
    timeout: options?.timeoutMs ?? 5 * 60 * 1000
  })
  return {
    status: res.status,
    error: res.error
  }
}

export interface NpmTrustRelationship {
  id: string
  type: string
  repository: string | null
  file: string | null
  environment: string | null
  permissions: string[]
  allowPublish: boolean
  allowStagePublish: boolean
}

export interface NpmStageEntry {
  id: string
  packageName: string | null
  version: string | null
  distTag: string | null
  createdAt: string | null
}

export interface NpmTrustWorkflowOptions {
  cwd?: string
  packageName?: string
  repo?: string
  workflowFile?: string
  environment?: string
  registry?: string
  stagedOnly?: boolean
  bootstrap?: boolean
  dryRun?: boolean
  isInteractiveTty?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  interactiveExec?: InteractiveExecRunner
  fetchImpl?: typeof fetch
  log?: (line: string) => void
}

export interface NpmTrustWorkflowResult {
  status: 'already-trusted' | 'configured' | 'upgraded' | 'dry-run'
  packageName: string
  packageVersion: string | null
  repository: string
  workflowFile: string
  environment: string | null
  registry: string
  npmUser: string | null
  packageExistsOnRegistry: boolean
  bootstrappedInitialPublish: boolean
  allowPublish: boolean
  allowStagePublish: boolean
  revokedTrustIds: string[]
  existingTrustConfigs: NpmTrustRelationship[]
  plannedTrustArgs: string[]
}

export interface NpmStatusWorkflowOptions {
  cwd?: string
  packageName?: string
  registry?: string
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  fetchImpl?: typeof fetch
}

export interface NpmStatusWorkflowResult {
  packageName: string
  localVersion: string | null
  registry: string
  npmVersion: string | null
  npmTrustSupported: boolean
  npmUser: string | null
  packageExistsOnRegistry: boolean
  latestPublishedVersion: string | null
  trustConfigs: NpmTrustRelationship[]
  directPublishEnabled: boolean
  stagedEntries: NpmStageEntry[]
}

export interface NpmApproveWorkflowOptions {
  cwd?: string
  packageName?: string
  stageId?: string
  registry?: string
  dryRun?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  interactiveExec?: InteractiveExecRunner
  log?: (line: string) => void
}

export interface NpmApproveWorkflowResult {
  status: 'approved' | 'none-pending' | 'dry-run'
  packageName: string
  approvedStageIds: string[]
  pendingStageEntries: NpmStageEntry[]
}

export function isNpmTrustSupportedVersion(rawVersion: string): boolean {
  const match = rawVersion.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/)
  if (!match) return false
  const major = Number.parseInt(match[1]!, 10)
  const minor = Number.parseInt(match[2]!, 10)
  return major > 11 || (major === 11 && minor >= 15)
}

function stripTrailingSlashes(raw: string): string {
  let out = raw
  while (out.endsWith('/')) out = out.slice(0, -1)
  return out
}

export function normalizeNpmRegistryUrl(raw?: string): string {
  const value = stripTrailingSlashes((raw || DEFAULT_NPM_REGISTRY).trim())
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new CliError(`Invalid npm registry URL '${value}'. Expected https://registry.npmjs.org.`)
  }
  if (parsed.username || parsed.password) {
    throw new CliError('npm registry URL must not contain embedded credentials.')
  }
  const isLoopback = isLoopbackHostname(parsed.hostname)
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new CliError(`npm registry URL must use HTTPS (got '${value}').`)
  }
  if (!isLoopback) {
    const bare = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')
    if (
      !bare ||
      bare === 'localhost' ||
      bare.endsWith('.localhost') ||
      bare.endsWith('.internal') ||
      bare.endsWith('.local') ||
      bare.endsWith('.localdomain') ||
      (isIP(bare) !== 0 && isPrivateOrReservedIpAddress(bare)) ||
      hasPrivateWildcardDnsIp(bare)
    ) {
      throw new CliError(
        `Refusing npm registry URL targeting private, internal, or rebinding host '${parsed.hostname}'.`
      )
    }
  }
  return parsed.origin + stripTrailingSlashes(parsed.pathname)
}

export function validateWorkflowFilename(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new CliError('GitHub Actions workflow filename cannot be empty.')
  }
  if (
    trimmed !== basename(trimmed) ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    !/^[A-Za-z0-9._-]+\.(?:yml|yaml)$/.test(trimmed)
  ) {
    throw new CliError(
      `Invalid workflow filename '${trimmed}'. Expected a plain '.yml' or '.yaml' file inside '.github/workflows/' (e.g. 'release.yml').`
    )
  }
  return trimmed
}

export function detectNpmPublishWorkflowFile(repoRoot: string): string {
  const wfDir = join(repoRoot, '.github', 'workflows')
  const candidates = ['release.yml', 'package-publish.yml', 'package.yml']
  for (const candidate of candidates) {
    const abs = join(wfDir, candidate)
    if (!existsSync(abs)) continue
    try {
      const content = readFileSync(abs, 'utf8')
      if (/\bnpm\s+publish\b/i.test(content) || /publish-npmjs/i.test(content)) {
        return candidate
      }
    } catch {
      // Ignore unreadable candidate
    }
  }
  for (const candidate of candidates) {
    if (existsSync(join(wfDir, candidate))) {
      return candidate
    }
  }
  return 'release.yml'
}

function normalizeTrustRecord(raw: unknown): NpmTrustRelationship | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const claims =
    obj.claims && typeof obj.claims === 'object'
      ? (obj.claims as Record<string, unknown>)
      : null
  const wfRef =
    claims?.workflow_ref && typeof claims.workflow_ref === 'object'
      ? (claims.workflow_ref as Record<string, unknown>)
      : null

  const id = typeof obj.id === 'string' ? obj.id.trim() : ''
  const type = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : ''
  const repositoryRaw =
    typeof obj.repository === 'string'
      ? obj.repository
      : typeof claims?.repository === 'string'
        ? claims.repository
        : null
  const fileRaw =
    typeof obj.file === 'string'
      ? obj.file
      : typeof wfRef?.file === 'string'
        ? wfRef.file
        : null
  const envRaw =
    typeof obj.environment === 'string'
      ? obj.environment
      : typeof claims?.environment === 'string'
        ? claims.environment
        : null

  const rawPerms = Array.isArray(obj.permissions)
    ? obj.permissions.filter((p): p is string => typeof p === 'string')
    : []

  if (!id && !type && !repositoryRaw && !fileRaw) return null

  const allowPublish =
    rawPerms.includes('createPackage') ||
    rawPerms.includes('publish') ||
    obj.allowPublish === true
  const allowStagePublish =
    rawPerms.includes('createStagedPackage') ||
    rawPerms.includes('stage publish') ||
    obj.allowStagePublish === true

  return {
    id,
    type: type || 'github',
    repository: repositoryRaw ? repositoryRaw.trim() : null,
    file: fileRaw ? fileRaw.trim() : null,
    environment: envRaw ? envRaw.trim() : null,
    permissions: rawPerms,
    allowPublish,
    allowStagePublish
  }
}

/**
 * Parses `npm trust list <pkg> --json` output across npm 11.15–11.20+.
 * Note: npm prints one pretty-printed JSON object per trust entry to stdout (not wrapped in an array),
 * or an empty string when no trust configurations exist.
 */
export function parseNpmTrustListJson(rawOutput: string): NpmTrustRelationship[] {
  const trimmed = rawOutput.trim()
  if (!trimmed) return []

  const results: NpmTrustRelationship[] = []
  const pushParsed = (val: unknown): void => {
    if (Array.isArray(val)) {
      for (const item of val) {
        const norm = normalizeTrustRecord(item)
        if (norm) results.push(norm)
      }
      return
    }
    const norm = normalizeTrustRecord(val)
    if (norm) results.push(norm)
  }

  try {
    pushParsed(JSON.parse(trimmed))
    return results
  } catch {
    // Fall through to streaming concatenated JSON object parser (`{...}\n{...}`)
  }

  let depth = 0
  let inString = false
  let escaped = false
  let start = -1

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '{') {
      if (depth === 0) start = i
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0 && start >= 0) {
        const chunk = trimmed.slice(start, i + 1)
        try {
          pushParsed(JSON.parse(chunk))
        } catch {
          // Ignore non-JSON log fragments
        }
        start = -1
      }
    }
  }

  return results
}

export function parseNpmStageListJson(rawOutput: string): NpmStageEntry[] {
  const trimmed = rawOutput.trim()
  if (!trimmed) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return []
  }

  const rawItems: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { objects?: unknown[] }).objects)
      ? (parsed as { objects: unknown[] }).objects
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { stages?: unknown[] }).stages)
        ? (parsed as { stages: unknown[] }).stages
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown[] }).data)
          ? (parsed as { data: unknown[] }).data
          : parsed && typeof parsed === 'object'
            ? [parsed]
            : []

  const entries: NpmStageEntry[] = []
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const id =
      typeof rec.id === 'string'
        ? rec.id.trim()
        : typeof rec.stageId === 'string'
          ? rec.stageId.trim()
          : typeof rec.stage_id === 'string'
            ? rec.stage_id.trim()
            : ''
    if (!id) continue
    entries.push({
      id,
      packageName:
        typeof rec.package === 'string'
          ? rec.package
          : typeof rec.name === 'string'
            ? rec.name
            : null,
      version: typeof rec.version === 'string' ? rec.version : null,
      distTag:
        typeof rec.tag === 'string'
          ? rec.tag
          : typeof rec.distTag === 'string'
            ? rec.distTag
            : null,
      createdAt:
        typeof rec.created === 'string'
          ? rec.created
          : typeof rec.createdAt === 'string'
            ? rec.createdAt
            : null
    })
  }
  return entries
}

function buildSanitizedNpmEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { ...env }
  delete clean.GH_TOKEN
  delete clean.GITHUB_TOKEN
  return clean
}

function resolvePackageAndRepoContext(options: {
  cwd: string
  explicitPackageName?: string
  explicitRepo?: string
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}): {
  repoRoot: string
  packageName: string
  packageVersion: string | null
  hasBuildScript: boolean
  fullRepo: string | null
} {
  let repoRoot = options.cwd
  try {
    repoRoot = resolve(
      options.exec('git', ['rev-parse', '--show-toplevel'], {
        cwd: options.cwd,
        env: options.env
      }).trim()
    )
  } catch {
    repoRoot = options.cwd
  }

  let pkgName = options.explicitPackageName?.trim() || ''
  let pkgVersion: string | null = null
  let hasBuildScript = false
  let pkgPrivate = false

  const pkgJsonPath = join(repoRoot, 'package.json')
  if (existsSync(pkgJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
        name?: unknown
        version?: unknown
        private?: unknown
        scripts?: Record<string, unknown>
      }
      if (!pkgName && typeof parsed.name === 'string') {
        pkgName = parsed.name.trim()
      }
      if (typeof parsed.version === 'string' && parsed.version.trim()) {
        pkgVersion = parsed.version.trim()
      }
      pkgPrivate = parsed.private === true
      hasBuildScript = typeof parsed.scripts?.build === 'string' && parsed.scripts.build.trim().length > 0
    } catch {
      throw new CliError(`Could not parse '${pkgJsonPath}'.`)
    }
  }

  if (!pkgName) {
    throw new CliError(
      `No npm package name found in '${pkgJsonPath}'. Run inside a publishable npm package directory or pass '--package <name>'.`
    )
  }
  if (pkgName.startsWith('-') || /[\s\x00-\x1f\x7f]/.test(pkgName)) {
    throw new CliError(`Invalid npm package name '${pkgName}'.`)
  }
  if (!options.explicitPackageName && pkgPrivate) {
    throw new CliError(
      `Package '${pkgName}' is marked '"private": true' in package.json and cannot be published to npmjs.com.`
    )
  }

  let fullRepo: string | null = null
  if (options.explicitRepo) {
    const t = parseRepoTarget(options.explicitRepo)
    if (!t.owner) {
      throw new CliError(`--repo must be in '<owner>/<repo>' format (got '${options.explicitRepo}').`)
    }
    fullRepo = `${t.owner}/${t.name}`
  } else {
    try {
      const rawOrigin = options
        .exec('git', ['remote', 'get-url', 'origin'], { cwd: repoRoot, env: options.env })
        .trim()
      const safeOrigin = validateGitRemoteUrl(rawOrigin)
      const parsed = parseGitHubRepoFromRemoteUrl(safeOrigin)
      if (parsed) {
        fullRepo = `${parsed.owner}/${parsed.repo}`
      }
    } catch {
      fullRepo = null
    }
  }

  return {
    repoRoot,
    packageName: pkgName,
    packageVersion: pkgVersion,
    hasBuildScript,
    fullRepo
  }
}

async function inspectPackageOnRegistry(
  pkgName: string,
  registry: string,
  fetchImpl: typeof fetch
): Promise<{ exists: boolean; latestVersion: string | null }> {
  const encoded = encodeURIComponent(pkgName).replace(/%2F/gi, '%2f')
  const url = `${registry}/${encoded}`
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: {
      Accept: 'application/vnd.npm.install-v1+json, application/json',
      'User-Agent': 'eggy-cli-npm-trust'
    },
    redirect: 'error',
    signal: AbortSignal.timeout(8_000)
  })
  if (res.status === 404) {
    return { exists: false, latestVersion: null }
  }
  if (!res.ok) {
    throw new CliError(
      `Failed to query npm registry '${registry}' for '${pkgName}' (HTTP ${res.status}).`
    )
  }
  const body = (await res.json().catch(() => ({}))) as {
    'dist-tags'?: { latest?: unknown }
  }
  const latest =
    typeof body['dist-tags']?.latest === 'string' && body['dist-tags'].latest.trim()
      ? body['dist-tags'].latest.trim()
      : null
  return { exists: true, latestVersion: latest }
}

/**
 * `eggy npm trust` — 1-time CLI setup for 100% hands-free forever npmjs.com OIDC Trusted Publishing
 * (zero manual `npmjs.com/package/<pkg>/access` browser visits, zero long-lived `NPM_TOKEN` secrets).
 */
export async function runNpmTrustWorkflow(
  options: NpmTrustWorkflowOptions = {}
): Promise<NpmTrustWorkflowResult> {
  const env = options.env ?? process.env
  const npmEnv = buildSanitizedNpmEnv(env)
  const cwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const interactiveExec = options.interactiveExec ?? defaultInteractiveExecRunner
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const log = options.log ?? (() => {})
  const registry = normalizeNpmRegistryUrl(options.registry)
  const isInteractive = options.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
  const allowPublish = !options.stagedOnly
  const allowStagePublish = true

  const ctx = resolvePackageAndRepoContext({
    cwd,
    explicitPackageName: options.packageName,
    explicitRepo: options.repo,
    exec,
    env: npmEnv
  })

  if (!ctx.fullRepo) {
    throw new CliError(
      `Could not infer GitHub '<owner>/<repo>' from Git remote 'origin'. Pass '--repo <owner>/<repo>'.`
    )
  }

  const workflowFile = options.workflowFile
    ? validateWorkflowFilename(options.workflowFile)
    : detectNpmPublishWorkflowFile(ctx.repoRoot)
  const environment = options.environment?.trim() || null

  // 1. Verify npm >= 11.15.0 (required for `npm trust github`)
  let npmVersion = ''
  try {
    npmVersion = exec('npm', ['--version'], { cwd: ctx.repoRoot, env: npmEnv, timeoutMs: 10_000 }).trim()
  } catch {
    throw new CliError(
      "Required binary 'npm' was not found on PATH. Install Node 24+ / npm >= 11.15.0 and try again."
    )
  }
  if (!isNpmTrustSupportedVersion(npmVersion)) {
    throw new CliError(
      `Local npm v${npmVersion} is below v${MIN_NPM_TRUST_VERSION} required for 'npm trust github'. Upgrade with 'npm install -g npm@latest' and re-run 'eggy npm trust'.`
    )
  }

  // 2. Check npm CLI authentication (`npm whoami`); if unauthenticated in interactive TTY, run 1-time `npm login`
  const checkWhoami = (): string | null => {
    try {
      const out = exec('npm', ['whoami', '--registry', registry], {
        cwd: ctx.repoRoot,
        env: npmEnv,
        timeoutMs: 15_000
      }).trim()
      return out || null
    } catch {
      return null
    }
  }

  let npmUser = checkWhoami()
  if (!npmUser && !options.dryRun) {
    if (isInteractive) {
      log(`Not logged in to ${registry}. Starting 1-time 'npm login' (browser passkey/2FA)...`)
      const loginRes = interactiveExec('npm', ['login', '--registry', registry], {
        cwd: ctx.repoRoot,
        env: npmEnv
      })
      if (loginRes.error || loginRes.status !== 0) {
        throw new CliError(
          `'npm login' did not complete (exit ${loginRes.status ?? 'error'}). Run 'npm login' and retry 'eggy npm trust'.`
        )
      }
      npmUser = checkWhoami()
    }
    if (!npmUser) {
      throw new CliError(
        `Not logged in to ${registry}. Run 'npm login' once, then run 'eggy npm trust' to link forever hands-free OIDC publishing (no browser /access setup needed).`
      )
    }
  }

  // 3. Check if package exists on registry; if 404 (brand-new Day-0 package), run 1-time initial publish bootstrap
  log(`Checking package '${ctx.packageName}' on ${registry}...`)
  const regInfo = await inspectPackageOnRegistry(ctx.packageName, registry, fetchImpl)
  let packageExistsOnRegistry = regInfo.exists
  let bootstrappedInitialPublish = false

  if (!packageExistsOnRegistry && options.bootstrap !== false && !options.dryRun) {
    // Refuse to pack/publish a dirty working tree during Day-0 initial bootstrap
    try {
      const dirtyStatus = exec('git', ['status', '--porcelain'], {
        cwd: ctx.repoRoot,
        env: npmEnv,
        timeoutMs: 10_000
      }).trim()
      if (dirtyStatus) {
        throw new CliError(
          `Working tree has uncommitted changes; refusing initial npmjs.com bootstrap publish for '${ctx.packageName}'. Commit or stash your edits first, or pass '--no-bootstrap'.`
        )
      }
    } catch (gitStatusErr) {
      if (gitStatusErr instanceof CliError) throw gitStatusErr
    }
    log(
      `Package '${ctx.packageName}' does not exist on ${registry} yet (404). Running 1-time initial publish bootstrap so OIDC Trusted Publishing can be attached...`
    )
    if (ctx.hasBuildScript) {
      const usePnpm = existsSync(join(ctx.repoRoot, 'pnpm-lock.yaml'))
      const buildBin = usePnpm ? 'pnpm' : 'npm'
      const buildArgs = usePnpm ? ['run', 'build'] : ['run', 'build']
      log(`Building package via '${buildBin} run build'...`)
      const buildRes = interactiveExec(buildBin, buildArgs, { cwd: ctx.repoRoot, env: npmEnv })
      if (buildRes.error || buildRes.status !== 0) {
        throw new CliError(
          `Package build failed before initial npmjs.com bootstrap publish (exit ${buildRes.status ?? 'error'}).`
        )
      }
    }
    const pkgJsonPath = join(ctx.repoRoot, 'package.json')
    const needsBootstrapVersionStamp =
      Boolean(ctx.packageVersion && /^0\.0\.0(?:-|$)/.test(ctx.packageVersion)) &&
      existsSync(pkgJsonPath)
    const originalPkgJsonRaw = needsBootstrapVersionStamp ? readFileSync(pkgJsonPath, 'utf8') : null
    let pubRes: ReturnType<typeof interactiveExec>
    try {
      if (needsBootstrapVersionStamp && originalPkgJsonRaw) {
        const stamped = originalPkgJsonRaw.replace(
          /("version"\s*:\s*")[^"]+(")/,
          '$10.0.1$2'
        )
        writeFileSync(pkgJsonPath, stamped, 'utf8')
      }
      pubRes = interactiveExec(
        'npm',
        ['publish', '--access', 'public', '--registry', registry],
        { cwd: ctx.repoRoot, env: npmEnv }
      )
    } finally {
      if (originalPkgJsonRaw !== null) {
        writeFileSync(pkgJsonPath, originalPkgJsonRaw, 'utf8')
      }
    }
    if (pubRes.error || pubRes.status !== 0) {
      throw new CliError(
        `Initial bootstrap 'npm publish --access public' failed (exit ${pubRes.status ?? 'error'}). Ensure your npm account has publish rights for '${ctx.packageName}' and retry 'eggy npm trust'.`
      )
    }
    packageExistsOnRegistry = true
    bootstrappedInitialPublish = true
  }

  // 4. Inspect existing Trusted Publisher entries via `npm trust list <pkg> --json`.
  // On a cold session right after `npm login`, npm's `otplease` requires a TTY (`stdin.isTTY && stdout.isTTY`)
  // to complete 1-time web 2FA (`EOTP`); if non-TTY `exec` hits `EOTP`, elevate interactively once and re-read JSON.
  const isOtpAuthError = (err: unknown): boolean => {
    const parts: string[] = []
    if (err instanceof Error && err.message) parts.push(err.message)
    if (err && typeof err === 'object') {
      const obj = err as { stderr?: unknown; stdout?: unknown }
      if (typeof obj.stderr === 'string') parts.push(obj.stderr)
      if (typeof obj.stdout === 'string') parts.push(obj.stdout)
    }
    const combined = parts.join('\n')
    return /EOTP|E401|one-time pass|two-factor|Authenticate your account/i.test(combined)
  }

  const readExistingTrustConfigs = (allowInteractiveElevation: boolean): NpmTrustRelationship[] => {
    try {
      const rawList = exec(
        'npm',
        ['trust', 'list', ctx.packageName, '--json', '--registry', registry],
        {
          cwd: ctx.repoRoot,
          env: npmEnv,
          timeoutMs: 20_000
        }
      )
      return parseNpmTrustListJson(rawList)
    } catch (err) {
      if (allowInteractiveElevation && isInteractive && !options.dryRun && isOtpAuthError(err)) {
        log(
          `Completing 1-time npm 2FA to inspect existing Trusted Publisher settings for '${ctx.packageName}'...`
        )
        const elevateRes = interactiveExec(
          'npm',
          ['trust', 'list', ctx.packageName, '--registry', registry],
          { cwd: ctx.repoRoot, env: npmEnv }
        )
        if (!elevateRes.error && elevateRes.status === 0) {
          try {
            const rawAfter = exec(
              'npm',
              ['trust', 'list', ctx.packageName, '--json', '--registry', registry],
              {
                cwd: ctx.repoRoot,
                env: npmEnv,
                timeoutMs: 20_000
              }
            )
            return parseNpmTrustListJson(rawAfter)
          } catch {
            return []
          }
        }
      }
      return []
    }
  }

  let existingTrustConfigs: NpmTrustRelationship[] = []
  if (packageExistsOnRegistry && npmUser) {
    existingTrustConfigs = readExistingTrustConfigs(true)
  }

  const plannedTrustArgs = [
    'trust',
    'github',
    ctx.packageName,
    '--repo',
    ctx.fullRepo,
    '--file',
    workflowFile,
    ...(environment ? ['--environment', environment] : []),
    ...(allowPublish ? ['--allow-publish'] : []),
    ...(allowStagePublish ? ['--allow-stage-publish'] : []),
    '--registry',
    registry,
    '-y'
  ]

  const isMatchingExactTrust = (cfg: NpmTrustRelationship): boolean =>
    cfg.type === 'github' &&
    (cfg.repository || '').toLowerCase() === ctx.fullRepo!.toLowerCase() &&
    cfg.file === workflowFile &&
    (cfg.environment || null) === environment &&
    cfg.allowPublish === allowPublish &&
    cfg.allowStagePublish === allowStagePublish

  const matchingExact = existingTrustConfigs.find(isMatchingExactTrust)

  if (matchingExact) {
    return {
      status: 'already-trusted',
      packageName: ctx.packageName,
      packageVersion: ctx.packageVersion,
      repository: ctx.fullRepo,
      workflowFile,
      environment,
      registry,
      npmUser,
      packageExistsOnRegistry,
      bootstrappedInitialPublish,
      allowPublish,
      allowStagePublish,
      revokedTrustIds: [],
      existingTrustConfigs,
      plannedTrustArgs
    }
  }

  if (options.dryRun) {
    return {
      status: 'dry-run',
      packageName: ctx.packageName,
      packageVersion: ctx.packageVersion,
      repository: ctx.fullRepo,
      workflowFile,
      environment,
      registry,
      npmUser,
      packageExistsOnRegistry,
      bootstrappedInitialPublish: !packageExistsOnRegistry && options.bootstrap !== false,
      allowPublish,
      allowStagePublish,
      revokedTrustIds: existingTrustConfigs.map((c) => c.id).filter(Boolean),
      existingTrustConfigs,
      plannedTrustArgs
    }
  }

  if (!packageExistsOnRegistry) {
    throw new CliError(
      `Package '${ctx.packageName}' does not exist on ${registry} yet and '--no-bootstrap' was set. Publish v0.0.1 once or omit '--no-bootstrap' so 'eggy npm trust' can bootstrap it automatically.`
    )
  }

  // 5. npmjs.com currently allows 1 Trusted Publisher per package: revoke stale/stage-only entry before upgrading
  const revokedTrustIds: string[] = []
  const revokeTrustEntries = (entries: NpmTrustRelationship[]): void => {
    for (const existing of entries) {
      if (!existing.id || revokedTrustIds.includes(existing.id)) continue
      log(
        `Replacing existing Trusted Publisher (${existing.id}${existing.allowPublish ? '' : ', stage-only'}) for '${ctx.packageName}'...`
      )
      const revRes = interactiveExec(
        'npm',
        ['trust', 'revoke', ctx.packageName, `--id=${existing.id}`, '--registry', registry],
        { cwd: ctx.repoRoot, env: npmEnv }
      )
      if (revRes.error || revRes.status !== 0) {
        throw new CliError(
          `Failed to revoke previous Trusted Publisher '${existing.id}' on '${ctx.packageName}' (exit ${revRes.status ?? 'error'}).`
        )
      }
      revokedTrustIds.push(existing.id)
    }
  }

  revokeTrustEntries(existingTrustConfigs)

  // 6. Create GitHub Actions OIDC Trusted Publisher (`--allow-publish --allow-stage-publish -y`)
  log(
    `Linking '${ctx.packageName}' <-> GitHub Actions (${ctx.fullRepo} / ${workflowFile}${allowPublish ? ', direct OIDC publish enabled' : ', staged-only'})...`
  )
  let trustRes = interactiveExec('npm', plannedTrustArgs, {
    cwd: ctx.repoRoot,
    env: npmEnv
  })
  if (trustRes.error || trustRes.status !== 0) {
    // Self-healing 409 Conflict recovery: if the user's 2FA session was just elevated by `npm trust github`,
    // re-list existing Trusted Publishers, revoke any conflicting stage-only/stale entry, and retry once automatically.
    const postFailureConfigs = readExistingTrustConfigs(false)
    if (postFailureConfigs.some(isMatchingExactTrust)) {
      return {
        status: 'already-trusted',
        packageName: ctx.packageName,
        packageVersion: ctx.packageVersion,
        repository: ctx.fullRepo,
        workflowFile,
        environment,
        registry,
        npmUser,
        packageExistsOnRegistry,
        bootstrappedInitialPublish,
        allowPublish,
        allowStagePublish,
        revokedTrustIds,
        existingTrustConfigs: postFailureConfigs,
        plannedTrustArgs
      }
    }
    const unrevokedConflicts = postFailureConfigs.filter(
      (c) => Boolean(c.id) && !revokedTrustIds.includes(c.id)
    )
    if (unrevokedConflicts.length > 0) {
      existingTrustConfigs = postFailureConfigs
      log(
        `Detected pre-existing Trusted Publisher on '${ctx.packageName}' after 2FA elevation; upgrading automatically...`
      )
      revokeTrustEntries(unrevokedConflicts)
      trustRes = interactiveExec('npm', plannedTrustArgs, {
        cwd: ctx.repoRoot,
        env: npmEnv
      })
    }
  }
  if (trustRes.error || trustRes.status !== 0) {
    throw new CliError(
      `'npm trust github' failed for '${ctx.packageName}' (exit ${trustRes.status ?? 'error'}). Ensure 2FA is enabled on your npm account and you have write access to '${ctx.packageName}'.`
    )
  }

  return {
    status: revokedTrustIds.length > 0 ? 'upgraded' : 'configured',
    packageName: ctx.packageName,
    packageVersion: ctx.packageVersion,
    repository: ctx.fullRepo,
    workflowFile,
    environment,
    registry,
    npmUser,
    packageExistsOnRegistry,
    bootstrappedInitialPublish,
    allowPublish,
    allowStagePublish,
    revokedTrustIds,
    existingTrustConfigs,
    plannedTrustArgs
  }
}

export async function runNpmStatusWorkflow(
  options: NpmStatusWorkflowOptions = {}
): Promise<NpmStatusWorkflowResult> {
  const env = options.env ?? process.env
  const npmEnv = buildSanitizedNpmEnv(env)
  const cwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const registry = normalizeNpmRegistryUrl(options.registry)

  const ctx = resolvePackageAndRepoContext({
    cwd,
    explicitPackageName: options.packageName,
    exec,
    env: npmEnv
  })

  let npmVersion: string | null = null
  try {
    npmVersion = exec('npm', ['--version'], { cwd: ctx.repoRoot, env: npmEnv, timeoutMs: 10_000 }).trim() || null
  } catch {
    npmVersion = null
  }
  const npmTrustSupported = Boolean(npmVersion && isNpmTrustSupportedVersion(npmVersion))

  let npmUser: string | null = null
  if (npmVersion) {
    try {
      npmUser =
        exec('npm', ['whoami', '--registry', registry], {
          cwd: ctx.repoRoot,
          env: npmEnv,
          timeoutMs: 15_000
        }).trim() || null
    } catch {
      npmUser = null
    }
  }

  const regInfo = await inspectPackageOnRegistry(ctx.packageName, registry, fetchImpl)

  let trustConfigs: NpmTrustRelationship[] = []
  let stagedEntries: NpmStageEntry[] = []

  if (npmTrustSupported && npmUser && regInfo.exists) {
    try {
      const rawTrust = exec(
        'npm',
        ['trust', 'list', ctx.packageName, '--json', '--registry', registry],
        { cwd: ctx.repoRoot, env: npmEnv, timeoutMs: 20_000 }
      )
      trustConfigs = parseNpmTrustListJson(rawTrust)
    } catch {
      trustConfigs = []
    }

    try {
      const rawStage = exec(
        'npm',
        ['stage', 'list', ctx.packageName, '--json', '--registry', registry],
        { cwd: ctx.repoRoot, env: npmEnv, timeoutMs: 20_000 }
      )
      stagedEntries = parseNpmStageListJson(rawStage)
    } catch {
      stagedEntries = []
    }
  }

  return {
    packageName: ctx.packageName,
    localVersion: ctx.packageVersion,
    registry,
    npmVersion,
    npmTrustSupported,
    npmUser,
    packageExistsOnRegistry: regInfo.exists,
    latestPublishedVersion: regInfo.latestVersion,
    trustConfigs,
    directPublishEnabled: trustConfigs.some((c) => c.allowPublish),
    stagedEntries
  }
}

export async function runNpmApproveWorkflow(
  options: NpmApproveWorkflowOptions = {}
): Promise<NpmApproveWorkflowResult> {
  const env = options.env ?? process.env
  const npmEnv = buildSanitizedNpmEnv(env)
  const cwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const interactiveExec = options.interactiveExec ?? defaultInteractiveExecRunner
  const log = options.log ?? (() => {})
  const registry = normalizeNpmRegistryUrl(options.registry)

  const ctx = resolvePackageAndRepoContext({
    cwd,
    explicitPackageName: options.packageName,
    exec,
    env: npmEnv
  })

  if (options.stageId && options.stageId.trim()) {
    const cleanId = options.stageId.trim()
    if (cleanId.startsWith('-') || /[\s\x00-\x1f\x7f]/.test(cleanId)) {
      throw new CliError(`Invalid npm stage release ID '${cleanId}'.`)
    }
    if (options.dryRun) {
      return {
        status: 'dry-run',
        packageName: ctx.packageName,
        approvedStageIds: [cleanId],
        pendingStageEntries: [
          { id: cleanId, packageName: ctx.packageName, version: null, distTag: null, createdAt: null }
        ]
      }
    }
    log(`Approving staged npm release '${cleanId}'...`)
    const res = interactiveExec('npm', ['stage', 'approve', cleanId, '--registry', registry], {
      cwd: ctx.repoRoot,
      env: npmEnv
    })
    if (res.error || res.status !== 0) {
      throw new CliError(`'npm stage approve ${cleanId}' failed (exit ${res.status ?? 'error'}).`)
    }
    return {
      status: 'approved',
      packageName: ctx.packageName,
      approvedStageIds: [cleanId],
      pendingStageEntries: []
    }
  }

  let pendingStageEntries: NpmStageEntry[] = []
  try {
    const rawStage = exec(
      'npm',
      ['stage', 'list', ctx.packageName, '--json', '--registry', registry],
      { cwd: ctx.repoRoot, env: npmEnv, timeoutMs: 20_000 }
    )
    pendingStageEntries = parseNpmStageListJson(rawStage)
  } catch (err) {
    throw new CliError(
      `Could not list staged releases for '${ctx.packageName}' (${err instanceof Error ? err.message : String(err)}). Ensure you are logged in via 'npm login'.`
    )
  }

  if (pendingStageEntries.length === 0) {
    return {
      status: 'none-pending',
      packageName: ctx.packageName,
      approvedStageIds: [],
      pendingStageEntries: []
    }
  }

  if (options.dryRun) {
    return {
      status: 'dry-run',
      packageName: ctx.packageName,
      approvedStageIds: pendingStageEntries.map((e) => e.id),
      pendingStageEntries
    }
  }

  const approvedStageIds: string[] = []
  for (const entry of pendingStageEntries) {
    log(
      `Approving staged release '${entry.id}'${entry.version ? ` (${ctx.packageName}@${entry.version})` : ''}...`
    )
    const res = interactiveExec('npm', ['stage', 'approve', entry.id, '--registry', registry], {
      cwd: ctx.repoRoot,
      env: npmEnv
    })
    if (res.error || res.status !== 0) {
      throw new CliError(
        `'npm stage approve ${entry.id}' failed (exit ${res.status ?? 'error'}).`
      )
    }
    approvedStageIds.push(entry.id)
  }

  return {
    status: 'approved',
    packageName: ctx.packageName,
    approvedStageIds,
    pendingStageEntries
  }
}
