/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { isIP } from 'node:net'
import { homedir, hostname as osHostname } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { CliError } from '../auth.js'
import {
  assertPublicDnsResolution,
  hasPrivateWildcardDnsIp,
  isPrivateOrReservedIpAddress
} from '../github.js'

const DEFAULT_SAAS_BASE_URL = 'https://api.eggy.sh'
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const NATIVE_FETCH = globalThis.fetch

function stripControlChars(raw: string): string {
  return raw.replace(/[\x00-\x1f\x7f]/g, '')
}

function buildCleanBrowserSubprocessEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { ...baseEnv }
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

export function maskEggyAccessToken(token: string): string {
  const clean = stripControlChars(String(token ?? '').trim())
  if (clean.length <= 14) return 'eggy_cli_***'
  return `${clean.slice(0, 12)}...${clean.slice(-4)}`
}

/**
 * Validates `verificationUriComplete` returned by `/device/start` before printing or opening in a browser:
 * - Blocks `javascript:`, `file:`, `data:`, embedded credentials, and shell/control characters
 * - Requires `https:` on the configured `platformUrl` origin or `*.eggy.sh` / `eggy.sh`
 *   (or loopback `http:`/`https:` strictly when `platformUrl` itself is loopback).
 */
export function validateSafeDeviceVerificationUrl(rawUri: string, platformUrl: string): string {
  const trimmed = String(rawUri ?? '').trim()
  if (!trimmed || /[\s\x00-\x1f\x7f]/.test(trimmed)) {
    throw new CliError('Invalid device verification URL returned by server.')
  }
  let parsedUri: URL
  let parsedPlatform: URL
  try {
    parsedUri = new URL(trimmed)
    parsedPlatform = new URL(normalizeEggyPlatformUrl(platformUrl))
  } catch {
    throw new CliError('Invalid device verification URL returned by server.')
  }
  if (parsedUri.username || parsedUri.password) {
    throw new CliError('Refusing device verification URL containing embedded credentials.')
  }
  const platformHost = parsedPlatform.hostname.toLowerCase()
  const uriHost = parsedUri.hostname.toLowerCase()
  const platformIsLoopback = LOOPBACK_HOSTS.has(platformHost)

  if (platformIsLoopback) {
    if (
      (parsedUri.protocol !== 'http:' && parsedUri.protocol !== 'https:') ||
      !LOOPBACK_HOSTS.has(uriHost)
    ) {
      throw new CliError(
        `Untrusted device verification URL '${parsedUri.origin}': loopback platform requires a loopback verification origin.`
      )
    }
    return parsedUri.toString()
  }

  if (parsedUri.protocol !== 'https:') {
    throw new CliError(
      `Insecure device verification URL '${parsedUri.origin}': HTTPS is strictly required.`
    )
  }
  const isTrustedEggyDomain = uriHost === 'eggy.sh' || uriHost.endsWith('.eggy.sh')
  if (uriHost !== platformHost && !isTrustedEggyDomain) {
    throw new CliError(
      `Untrusted device verification host '${uriHost}' does not match platform '${platformHost}'.`
    )
  }
  return parsedUri.toString()
}

export interface StoredEggyCloudCredentials {
  platformUrl: string
  accessToken: string
  expiresAt: string
  plan: 'free' | 'pro' | 'enterprise'
  user: {
    id: string
    username: string
    email: string
    name: string
    githubLogin: string | null
  }
  savedAt: string
}

export function resolveEggyConfigDir(
  env: NodeJS.ProcessEnv = process.env,
  explicitHomeDir?: string
): string {
  const custom = env.EGGY_CONFIG_DIR?.trim()
  if (custom) return resolve(custom)
  const home = explicitHomeDir ?? env.HOME?.trim() ?? homedir()
  return join(resolve(home), '.config', 'eggy')
}

export function resolveEggyCredentialsPath(
  env: NodeJS.ProcessEnv = process.env,
  explicitHomeDir?: string
): string {
  return join(resolveEggyConfigDir(env, explicitHomeDir), 'credentials.json')
}

export function normalizeEggyPlatformUrl(rawUrl?: string): string {
  const candidate = (rawUrl || process.env.EGGY_PLATFORM_URL || DEFAULT_SAAS_BASE_URL).trim()
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw new CliError(`Invalid Eggy SaaS URL '${candidate}'.`)
  }
  if (parsed.username || parsed.password) {
    throw new CliError('Eggy SaaS URL must not embed credentials.')
  }
  const lowerHost = parsed.hostname.toLowerCase()
  const isLoopback = LOOPBACK_HOSTS.has(lowerHost)
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new CliError('Eggy SaaS URL must use HTTPS (or http://localhost in development).')
  }
  if (!isLoopback) {
    const bareHost = lowerHost.replace(/^\[|\]$/g, '').replace(/\.+$/, '')
    if (
      !bareHost ||
      bareHost === 'localhost' ||
      (isIP(bareHost) !== 0 && isPrivateOrReservedIpAddress(bareHost)) ||
      bareHost === 'metadata.google.internal' ||
      bareHost.endsWith('.localhost') ||
      bareHost.endsWith('.local') ||
      bareHost.endsWith('.localdomain') ||
      bareHost.endsWith('.internal') ||
      hasPrivateWildcardDnsIp(bareHost)
    ) {
      throw new CliError(
        `Refusing Eggy SaaS URL targeting private, internal, or reserved host '${parsed.hostname}'.`
      )
    }
  }
  const lowerOrigin = parsed.origin.toLowerCase()
  if (lowerOrigin === 'https://eggy.sh') {
    return 'https://api.eggy.sh'
  }
  if (lowerOrigin === 'https://stg.eggy.sh') {
    return 'https://api-stg.eggy.sh'
  }
  if (lowerOrigin === 'https://hot.eggy.sh') {
    return 'https://api-hot.eggy.sh'
  }
  if (lowerOrigin === 'https://dev.eggy.sh') {
    return 'https://api-dev.eggy.sh'
  }
  return parsed.origin
}

function readRawStoredEggyCloudCredentials(
  env: NodeJS.ProcessEnv = process.env,
  explicitHomeDir?: string
): { creds: StoredEggyCloudCredentials | null; expired: boolean; expiredAt: string | null } {
  const filePath = resolveEggyCredentialsPath(env, explicitHomeDir)
  if (!existsSync(filePath)) return { creds: null, expired: false, expiredAt: null }
  try {
    if (lstatSync(filePath).isSymbolicLink()) {
      return { creds: null, expired: false, expiredAt: null }
    }
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as StoredEggyCloudCredentials
    if (
      !parsed ||
      typeof parsed.accessToken !== 'string' ||
      !parsed.accessToken.startsWith('eggy_cli_') ||
      parsed.accessToken.length < 16 ||
      parsed.accessToken.length > 512
    ) {
      return { creds: null, expired: false, expiredAt: null }
    }
    const safePlatformUrl = normalizeEggyPlatformUrl(parsed.platformUrl)
    const normalizedCreds: StoredEggyCloudCredentials = {
      ...parsed,
      platformUrl: safePlatformUrl
    }
    if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
      return { creds: null, expired: true, expiredAt: stripControlChars(String(parsed.expiresAt)) }
    }
    return { creds: normalizedCreds, expired: false, expiredAt: null }
  } catch {
    return { creds: null, expired: false, expiredAt: null }
  }
}

export function readStoredEggyCloudCredentials(
  env: NodeJS.ProcessEnv = process.env,
  explicitHomeDir?: string
): StoredEggyCloudCredentials | null {
  return readRawStoredEggyCloudCredentials(env, explicitHomeDir).creds
}

export function saveEggyCloudCredentials(
  creds: StoredEggyCloudCredentials,
  env: NodeJS.ProcessEnv = process.env,
  explicitHomeDir?: string
): string {
  const safePlatformUrl = normalizeEggyPlatformUrl(creds.platformUrl)
  if (
    typeof creds.accessToken !== 'string' ||
    !creds.accessToken.startsWith('eggy_cli_') ||
    creds.accessToken.length < 16 ||
    creds.accessToken.length > 512
  ) {
    throw new CliError('Refusing to store invalid Eggy CLI access token.')
  }
  const filePath = resolveEggyCredentialsPath(env, explicitHomeDir)
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (lstatSync(dir).isSymbolicLink()) {
    throw new CliError(`Refusing to store credentials inside symlinked directory '${dir}'.`)
  }
  try {
    chmodSync(dir, 0o700)
  } catch {
    // Non-POSIX platform no-op
  }
  if (existsSync(filePath) && lstatSync(filePath).isSymbolicLink()) {
    throw new CliError(`Refusing to overwrite symlinked credentials file '${filePath}'.`)
  }
  const normalizedPayload: StoredEggyCloudCredentials = {
    ...creds,
    platformUrl: safePlatformUrl
  }
  const tmpPath = `${filePath}.eggy-tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  writeFileSync(tmpPath, `${JSON.stringify(normalizedPayload, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600
  })
  try {
    chmodSync(tmpPath, 0o600)
  } catch {
    // Non-POSIX platform no-op
  }
  renameSync(tmpPath, filePath)
  try {
    chmodSync(filePath, 0o600)
  } catch {
    // Non-POSIX platform no-op
  }
  return filePath
}

export function clearEggyCloudCredentials(
  env: NodeJS.ProcessEnv = process.env,
  explicitHomeDir?: string
): boolean {
  const filePath = resolveEggyCredentialsPath(env, explicitHomeDir)
  let lst: ReturnType<typeof lstatSync> | null = null
  try {
    lst = lstatSync(filePath)
  } catch {
    lst = null
  }
  if (!lst) return false
  if (lst.isSymbolicLink()) {
    throw new CliError(`Refusing to remove symlinked credentials path '${filePath}'.`)
  }
  rmSync(filePath, { force: true })
  return true
}

export async function runEggyLogoutWorkflow(
  options: {
    homeDirectory?: string
    env?: NodeJS.ProcessEnv
    fetchImpl?: typeof fetch
    offline?: boolean
  } = {}
): Promise<{ ok: true; cleared: boolean; revokedOnline: boolean }> {
  const env = options.env ?? process.env
  const fetchFn = options.fetchImpl ?? globalThis.fetch
  const stored = readStoredEggyCloudCredentials(env, options.homeDirectory)
  let revokedOnline = false
  if (stored && !options.offline) {
    try {
      const parsedStored = new URL(stored.platformUrl)
      if (!LOOPBACK_HOSTS.has(parsedStored.hostname.toLowerCase()) && fetchFn === NATIVE_FETCH) {
        await assertPublicDnsResolution(parsedStored.hostname, 'Eggy SaaS Cloud')
      }
      const res = await fetchFn(`${stored.platformUrl}/device/revoke`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${stored.accessToken}`,
          'User-Agent': 'eggy-cli/0.1'
        },
        body: JSON.stringify({ clientType: 'cli' }),
        redirect: 'error',
        signal: AbortSignal.timeout(5_000)
      })
      revokedOnline = res.ok
    } catch {
      revokedOnline = false
    }
  }
  const cleared = clearEggyCloudCredentials(env, options.homeDirectory)
  return { ok: true, cleared, revokedOnline }
}

function tryOpenBrowser(url: string, platformUrl: string, env?: NodeJS.ProcessEnv): boolean {
  let safeUrl: string
  try {
    safeUrl = validateSafeDeviceVerificationUrl(url, platformUrl)
  } catch {
    return false
  }
  const cleanEnv = buildCleanBrowserSubprocessEnv(env)
  try {
    if (process.platform === 'darwin') {
      execFileSync('open', [safeUrl], { stdio: 'ignore', timeout: 5_000, env: cleanEnv })
      return true
    }
    if (process.platform === 'linux') {
      execFileSync('xdg-open', [safeUrl], { stdio: 'ignore', timeout: 5_000, env: cleanEnv })
      return true
    }
    if (process.platform === 'win32') {
      // Never invoke `cmd.exe /c start` (vulnerable to `&`/`|`/`%VAR%` command injection); use rundll32 FileProtocolHandler directly.
      execFileSync('rundll32', ['url.dll,FileProtocolHandler', safeUrl], {
        stdio: 'ignore',
        timeout: 5_000,
        env: cleanEnv
      })
      return true
    }
  } catch {
    return false
  }
  return false
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

export interface LoginWorkflowOptions {
  platformUrl?: string
  clientType?: 'cli' | 'desktop'
  clientName?: string
  noBrowser?: boolean
  timeoutMs?: number
  pollIntervalMs?: number
  homeDirectory?: string
  env?: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  log?: (line: string) => void
}

export async function runEggyLoginWorkflow(
  options: LoginWorkflowOptions = {}
): Promise<StoredEggyCloudCredentials> {
  const env = options.env ?? process.env
  const fetchFn = options.fetchImpl ?? globalThis.fetch
  const sleep = options.sleep ?? defaultSleep
  const log = options.log ?? (() => {})
  const platformUrl = normalizeEggyPlatformUrl(options.platformUrl ?? env.EGGY_PLATFORM_URL)
  const clientType = options.clientType ?? 'cli'
  const clientName = stripControlChars(
    options.clientName?.trim() || `${osHostname()} (${process.platform})`
  ).slice(0, 128)

  const parsedPlatform = new URL(platformUrl)
  if (!LOOPBACK_HOSTS.has(parsedPlatform.hostname.toLowerCase()) && fetchFn === NATIVE_FETCH) {
    await assertPublicDnsResolution(parsedPlatform.hostname, 'Eggy SaaS Cloud')
  }

  let startRes: Response
  try {
    startRes = await fetchFn(`${platformUrl}/device/start`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'eggy-cli/0.1'
      },
      body: JSON.stringify({ clientType, clientName }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000)
    })
  } catch (err) {
    throw new CliError(
      `Unable to reach Eggy SaaS Cloud at '${platformUrl}' (${err instanceof Error ? err.message : String(err)}). Verify your internet connection.`
    )
  }

  if (!startRes.ok) {
    throw new CliError(`Failed to start device authorization at '${platformUrl}' (HTTP ${startRes.status}).`)
  }

  const startData = (await startRes.json()) as {
    deviceCode: string
    userCode: string
    verificationUri: string
    verificationUriComplete: string
    expiresInSeconds: number
    intervalSeconds: number
  }
  if (!startData?.deviceCode || typeof startData.deviceCode !== 'string') {
    throw new CliError('Invalid device authorization challenge received from server.')
  }
  const safeVerificationUrl = validateSafeDeviceVerificationUrl(
    startData.verificationUriComplete || startData.verificationUri,
    platformUrl
  )
  const safeUserCode = stripControlChars(String(startData.userCode ?? '')).trim().slice(0, 64)

  log(`Open ${safeVerificationUrl} and confirm device code: ${safeUserCode}`)
  if (!options.noBrowser) {
    tryOpenBrowser(safeVerificationUrl, platformUrl, env)
  }

  const maxWaitMs = options.timeoutMs ?? Math.max(5_000, (startData.expiresInSeconds || 300) * 1000)
  let currentPollMs =
    options.pollIntervalMs ?? Math.max(250, (startData.intervalSeconds || 5) * 1000)
  const startedAt = Date.now()

  while (Date.now() - startedAt < maxWaitMs) {
    await sleep(currentPollMs)
    let pollRes: Response
    try {
      pollRes = await fetchFn(`${platformUrl}/device/poll`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'eggy-cli/0.1'
        },
        body: JSON.stringify({ deviceCode: startData.deviceCode }),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000)
      })
    } catch {
      continue
    }

    if (!pollRes.ok) {
      throw new CliError(`Device authorization poll failed (HTTP ${pollRes.status}).`)
    }

    const pollData = (await pollRes.json()) as
      | { status: 'pending'; expiresInSeconds: number }
      | { status: 'slow_down'; intervalSeconds?: number }
      | { status: 'denied' | 'access_denied' }
      | { status: 'expired' }
      | {
          status: 'approved'
          accessToken: string
          expiresAt: string
          plan: 'free' | 'pro' | 'enterprise'
          user: {
            id: string
            username: string
            email: string
            name: string
            githubLogin: string | null
          }
        }

    if (pollData.status === 'slow_down') {
      currentPollMs = pollData.intervalSeconds
        ? Math.max(currentPollMs + 5_000, pollData.intervalSeconds * 1000)
        : currentPollMs + 5_000
      continue
    }

    if (pollData.status === 'denied' || pollData.status === 'access_denied') {
      throw new CliError('Device authorization was denied in the browser. Re-run `eggy login` to try again.')
    }

    if (pollData.status === 'expired') {
      throw new CliError('Device authorization code expired. Re-run `eggy login`.')
    }

    if (pollData.status === 'approved') {
      if (
        typeof pollData.accessToken !== 'string' ||
        !pollData.accessToken.startsWith('eggy_cli_')
      ) {
        throw new CliError('Server returned an invalid Eggy CLI access token format.')
      }
      const creds: StoredEggyCloudCredentials = {
        platformUrl,
        accessToken: pollData.accessToken,
        expiresAt: pollData.expiresAt,
        plan: pollData.plan,
        user: {
          id: stripControlChars(String(pollData.user.id ?? '')),
          username: stripControlChars(String(pollData.user.username ?? '')),
          email: stripControlChars(String(pollData.user.email ?? '')),
          name: stripControlChars(String(pollData.user.name ?? '')),
          githubLogin:
            typeof pollData.user.githubLogin === 'string'
              ? stripControlChars(pollData.user.githubLogin)
              : null
        },
        savedAt: new Date().toISOString()
      }
      saveEggyCloudCredentials(creds, env, options.homeDirectory)
      return creds
    }
  }

  throw new CliError('Timed out waiting for browser device authorization. Re-run `eggy login`.')
}

export async function runEggyWhoamiWorkflow(options: {
  homeDirectory?: string
  env?: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
  verifyOnline?: boolean
} = {}): Promise<{
  authenticated: boolean
  expired?: boolean
  platformUrl: string | null
  plan: 'free' | 'pro' | 'enterprise' | null
  expiresAt: string | null
  user: StoredEggyCloudCredentials['user'] | null
  workspacesCount?: number
  credentialsPath?: string
}> {
  const env = options.env ?? process.env
  const fetchFn = options.fetchImpl ?? globalThis.fetch
  const credentialsPath = resolveEggyCredentialsPath(env, options.homeDirectory)
  const rawStored = readRawStoredEggyCloudCredentials(env, options.homeDirectory)
  if (!rawStored.creds) {
    return {
      authenticated: false,
      ...(rawStored.expired ? { expired: true } : {}),
      platformUrl: null,
      plan: null,
      expiresAt: rawStored.expiredAt,
      user: null,
      credentialsPath
    }
  }
  const stored = rawStored.creds

  if (options.verifyOnline !== false) {
    try {
      const parsedStored = new URL(stored.platformUrl)
      if (!LOOPBACK_HOSTS.has(parsedStored.hostname.toLowerCase()) && fetchFn === NATIVE_FETCH) {
        await assertPublicDnsResolution(parsedStored.hostname, 'Eggy SaaS Cloud')
      }
      const res = await fetchFn(`${stored.platformUrl}/device/me`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${stored.accessToken}`,
          'User-Agent': 'eggy-cli/0.1'
        },
        redirect: 'error',
        signal: AbortSignal.timeout(8_000)
      })
      if (res.status === 401) {
        clearEggyCloudCredentials(env, options.homeDirectory)
        return {
          authenticated: false,
          platformUrl: stored.platformUrl,
          plan: null,
          expiresAt: null,
          user: null
        }
      }
      if (res.ok) {
        const live = (await res.json()) as {
          plan?: 'free' | 'pro' | 'enterprise'
          workspacesCount?: number
          user?: StoredEggyCloudCredentials['user']
        }
        return {
          authenticated: true,
          platformUrl: stored.platformUrl,
          plan: live.plan ?? stored.plan,
          expiresAt: stored.expiresAt,
          user: live.user ?? stored.user,
          workspacesCount: live.workspacesCount
        }
      }
    } catch {
      // Offline graceful fallback to cached verified profile
    }
  }

  return {
    authenticated: true,
    platformUrl: stored.platformUrl,
    plan: stored.plan,
    expiresAt: stored.expiresAt,
    user: stored.user,
    credentialsPath
  }
}
