/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, parse, resolve, sep } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import { collectConfiguredStaffStoreRelPaths } from '../backend-preset.js'
import { stampEggyGeneratedFileHeader } from '../blueprints/generated-header.js'
import { buildCoolifyEnvVarPayload } from '../blueprints/secret-env-policy.js'
import {
  buildCloudProvisioningScript,
  buildCoolifyCloudInitYaml,
  COOLIFY_AUTO_PROVISION_PROVIDERS,
  getCoolifyCloudProviderPreset,
  isValidTailscaleAuthKey,
  normalizeCoolifyCloudProvider,
  resolveDefaultCloudVmSshUser,
  shellEscapePosixPath,
  type CoolifyCloudProvider
} from '../cloud-providers.js'
import { defaultExecRunner, type ExecRunner } from '../git.js'
import { createGitHubClient, inspectRemoteRepositoryProtection } from '../github.js'
import type { Prompter } from '../prompts.js'
import { parseGitHubRepoFromRemoteUrl } from './push.js'

export const COOLIFY_NETWORK_SECURITY_MODES = ['tailscale', 'ufw-only'] as const
export type CoolifyNetworkSecurityMode = (typeof COOLIFY_NETWORK_SECURITY_MODES)[number]

export const COOLIFY_INGRESS_MODES = ['traefik', 'cloudflare-tunnel'] as const
export type CoolifyIngressMode = (typeof COOLIFY_INGRESS_MODES)[number]

export const COOLIFY_DB_MODES = ['supabase', 'coolify-postgres', 'none'] as const
export type CoolifyDatabaseMode = (typeof COOLIFY_DB_MODES)[number]

export const COOLIFY_REDIS_MODES = ['upstash-redis', 'coolify-redis', 'none'] as const
export type CoolifyRedisMode = (typeof COOLIFY_REDIS_MODES)[number]

export const COOLIFY_BACKUP_PROVIDERS = ['cloudflare-r2', 'none'] as const
export type CoolifyBackupProvider = (typeof COOLIFY_BACKUP_PROVIDERS)[number]

export type CoolifyZeroDomainMode =
  | 'custom-domain'
  | 'sslip-https'
  | 'tailscale-private'
  | 'ssh-tunnel'

const IPV4_RE =
  /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const IPV6_RE = /^[0-9a-fA-F:]{2,39}$/
const HOSTNAME_RE =
  /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/
const SSH_USER_RE = /^[a-z_][a-z0-9_-]{0,31}$/
const SSH_FINGERPRINT_RE = /^SHA256:[A-Za-z0-9+/]{43}=?$/
const COOLIFY_UUID_RE = /^[A-Za-z0-9_-]{4,64}$/
const EMAIL_RE = /^(?=.{3,254}$)[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/
const CLOUD_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/
const CLOUD_INSTANCE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/
const TAILSCALE_OR_LOOPBACK_HTTP_HOST_RE =
  /^(?:127\.0\.0\.1|localhost|\[::1\]|::1|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.ts\.net)$/i
const SENSITIVE_SUBPROCESS_ENV_KEYS = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'EGGY_TOKEN',
  'NPM_TOKEN',
  'DIGITALOCEAN_ACCESS_TOKEN',
  'HCLOUD_TOKEN',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_TUNNEL_TOKEN',
  'TAILSCALE_AUTH_KEY',
  'TAILSCALE_OAUTH_SECRET',
  'COOLIFY_API_TOKEN',
  'COOLIFY_ADMIN_PASSWORD',
  'RESEND_API_KEY',
  'RESEND_WEBHOOK_SECRET',
  'R2_SECRET_ACCESS_KEY',
  'BETTERSTACK_API_KEY',
  'TURNSTILE_SECRET_KEY',
  'POLAR_ACCESS_TOKEN',
  'STRIPE_SECRET_KEY'
] as const

function buildSanitizedLocalSubprocessEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const cleanEnv: NodeJS.ProcessEnv = { ...baseEnv }
  for (const key of SENSITIVE_SUBPROCESS_ENV_KEYS) {
    delete cleanEnv[key]
  }
  return cleanEnv
}

function isCoolifyPathSymlink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink()
  } catch {
    return false
  }
}

function assertNotSymlinkTarget(filePath: string, rootDir?: string): void {
  const absPath = resolve(filePath)
  if (isCoolifyPathSymlink(absPath)) {
    throw new CliError(
      `Refusing to overwrite symbolic link '${filePath}' for security.`
    )
  }
  if (!rootDir) return

  const resolvedRoot = resolve(rootDir)
  const fsRoot = parse(resolvedRoot).root
  let rootProbe = resolvedRoot
  while (dirname(rootProbe) !== fsRoot && dirname(rootProbe) !== rootProbe) {
    if (isCoolifyPathSymlink(rootProbe)) {
      throw new CliError(`Refusing to write inside symlinked root directory '${rootProbe}'.`)
    }
    rootProbe = dirname(rootProbe)
  }
  mkdirSync(resolvedRoot, { recursive: true })
  if (isCoolifyPathSymlink(resolvedRoot)) {
    throw new CliError(`Refusing to write inside symlinked root directory '${resolvedRoot}'.`)
  }
  const realRoot = realpathSync(resolvedRoot)
  if (
    absPath === resolvedRoot ||
    (!absPath.startsWith(`${resolvedRoot}${sep}`) &&
      !absPath.startsWith(`${resolvedRoot}/`) &&
      !absPath.startsWith(`${resolvedRoot}\\`))
  ) {
    throw new CliError(`Refusing to write '${filePath}' outside root directory '${resolvedRoot}'.`)
  }

  let cursor = dirname(absPath)
  let checkedExistingAncestor = false
  while (cursor.length >= resolvedRoot.length) {
    if (isCoolifyPathSymlink(cursor)) {
      throw new CliError(
        `Refusing to write '${filePath}' through symlinked ancestor directory '${cursor}'.`
      )
    }
    if (!checkedExistingAncestor && existsSync(cursor)) {
      checkedExistingAncestor = true
      const realAncestor = realpathSync(cursor)
      if (
        realAncestor !== realRoot &&
        !realAncestor.startsWith(`${realRoot}${sep}`) &&
        !realAncestor.startsWith(`${realRoot}/`) &&
        !realAncestor.startsWith(`${realRoot}\\`)
      ) {
        throw new CliError(
          `Refusing to write '${filePath}' outside root directory '${resolvedRoot}'.`
        )
      }
    }
    const nextCursor = dirname(cursor)
    if (nextCursor === cursor) break
    cursor = nextCursor
  }
}
const MULTI_LABEL_TLDS = new Set([
  'co.id',
  'my.id',
  'biz.id',
  'web.id',
  'or.id',
  'ac.id',
  'go.id',
  'sch.id',
  'desa.id',
  'ponpes.id',
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.au',
  'net.au',
  'org.au',
  'com.sg',
  'edu.sg',
  'co.jp',
  'ne.jp',
  'or.jp',
  'co.kr',
  'co.nz',
  'co.in',
  'com.br',
  'com.mx',
  'com.tr',
  'com.my',
  'com.ph',
  'com.vn',
  'co.za',
  'sslip.io',
  'nip.io'
])
const SUPPORTED_DISTROS = new Set([
  'ubuntu',
  'debian',
  'raspbian',
  'centos',
  'fedora',
  'rhel',
  'rocky',
  'almalinux',
  'opensuse',
  'opensuse-leap',
  'opensuse-tumbleweed',
  'sles',
  'arch',
  'alpine'
])

export interface CoolifyServerPreflight {
  reachable: boolean
  osKernel: string
  architecture: string
  distroId: string
  distroVersion: string
  hasRootOrSudo: boolean
  totalRamMb: number
  freeDiskGb: number
  coolifyAlreadyInstalled: boolean
  tailscaleIpv4: string | null
}

export interface CoolifyThirdPartyIntegrationPlan {
  emailProvider: 'resend' | 'none'
  resendSmtpHost: string
  resendSmtpPort: number
  networkSecurity: CoolifyNetworkSecurityMode
  ingress: CoolifyIngressMode
  backupProvider: CoolifyBackupProvider
  databaseMode: CoolifyDatabaseMode
  redisMode: CoolifyRedisMode
  monitoring: 'sentry+otel'
  uptime: 'betterstack'
  botProtection: 'turnstile'
  analytics: 'posthog'
  billing: 'polar' | 'stripe' | 'none'
}

export interface CoolifyThirdPartyReadiness {
  tailscaleReady: boolean
  tailscaleLoginUrl: string | null
  cloudflareTunnelReady: boolean
  cloudflareDnsSynced: string[]
  resendAppConfigured: boolean
  resendSystemSmtpConfigured: boolean
  resendApiVerified: boolean
  r2AppConfigured: boolean
  r2CoolifyBackupConfigured: boolean
  r2BackupScheduled: boolean
  betterStackMonitorCreated: boolean
  sentryConfigured: boolean
  turnstileConfigured: boolean
  posthogConfigured: boolean
  billingConfigured: boolean
  databaseConfigured: boolean
  redisConfigured: boolean
  authSecretGenerated: boolean
  deployKeyConfigured: boolean
  adminBootstrapped: boolean
  existingAdminPreserved: boolean
  adminEmail: string | null
  adminCredentialsFile: string | null
}

export interface CoolifyScaffoldingBundle {
  dockerfile: string
  dockerignore: string
  coolifyComposeYaml: string
  coolifyDeployWorkflowYaml: string
  coolifySelfHostingMarkdown: string
  cloudInitYaml: string
  cloudProvisionScript: string
}

export interface CoolifyWorkflowOptions {
  cwd?: string
  homeDirectory?: string
  sshDir?: string
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  fetchImpl?: typeof fetch
  openBrowserImpl?: (url: string) => boolean
  prompter?: Prompter
  isInteractiveTty?: boolean
  yes?: boolean
  dryRun?: boolean
  scaffoldOnly?: boolean
  noScaffold?: boolean
  noBrowser?: boolean
  syncGithubSecrets?: boolean
  generateSshKey?: boolean
  overwriteDockerfile?: boolean
  sshBootMaxRetries?: number
  sshBootRetryDelayMs?: number
  cloudProvider?: string
  region?: string
  instanceType?: string
  instanceName?: string
  provisionVm?: boolean
  host?: string
  user?: string
  port?: number | string
  sshKeyPath?: string
  hostFingerprint?: string
  userDomain?: string
  appDomain?: string
  coolifyDomain?: string
  coolifyUrl?: string
  coolifyAppUuid?: string
  adminEmail?: string
  networkSecurity?: string
  ingress?: string
  databaseMode?: string
  redisMode?: string
  backupProvider?: string
  emailProvider?: string
  billingProvider?: string
  repo?: string
  mainBranch?: string
  appPort?: number | string
  log?: (message: string) => void
}

export interface CoolifyWorkflowResult {
  mode: 'dry-run' | 'scaffold-only' | 'provisioned'
  repository: string | null
  mainBranch: string
  autoDeployTrigger: string
  cloud: {
    provider: CoolifyCloudProvider
    providerName: string
    costBadge: string
    region: string
    instanceType: string
    instanceName: string
    vmProvisioned: boolean
    provisionMethod: 'rest-api' | 'cloud-cli' | 'existing-host'
  }
  server: {
    host: string
    user: string
    port: number
    sshKeyPath: string
    generatedNewSshKey: boolean
    generatedPublicKey: string | null
    knownHostsPath: string
    preflight: CoolifyServerPreflight | null
  }
  domains: {
    userDomain: string | null
    appDomain: string
    appOrigin: string
    devDomain: string | null
    stgDomain: string | null
    hotDomain: string | null
    apiDomain: string | null
    healthcheckUrl: string
    coolifyDomain: string | null
    coolifyUrl: string
    zeroDomainMode: CoolifyZeroDomainMode
    sshTunnelCommand: string | null
  }
  integrations: CoolifyThirdPartyIntegrationPlan
  thirdPartyReadiness: CoolifyThirdPartyReadiness
  coolifyApiConfigured: boolean
  coolifyAppUuid: string | null
  browserOpened: boolean
  openedBrowserUrl: string | null
  syncedGithubSecrets: string[]
  writtenFiles: string[]
  warnings: string[]
}

export function validateCoolifyHostInput(raw: string): string {
  const clean = String(raw ?? '').trim()
  if (!clean) {
    throw new CliError('Coolify server IP or hostname is required.')
  }
  if (clean.startsWith('-')) {
    throw new CliError(
      `Invalid server host '${raw}': host cannot start with '-' (blocked against SSH option injection).`
    )
  }
  if (/[\x00-\x20\x7f@/?#\\;`$'"|&<>()]/.test(clean)) {
    throw new CliError(
      `Invalid server host '${raw}': provide a clean IPv4, IPv6, Tailscale MagicDNS, or FQDN without URL scheme or special characters.`
    )
  }
  const unwrapped = clean.startsWith('[') && clean.endsWith(']') ? clean.slice(1, -1) : clean
  if (IPV4_RE.test(unwrapped)) {
    return unwrapped
  }
  if (unwrapped.includes(':') && IPV6_RE.test(unwrapped)) {
    return unwrapped
  }
  if (HOSTNAME_RE.test(unwrapped)) {
    return unwrapped.toLowerCase()
  }
  throw new CliError(
    `Invalid server host '${raw}'. Expected a valid IPv4 address (e.g. 203.0.113.10), IPv6 address, or hostname (e.g. prod.example.com).`
  )
}

export function validateCoolifySshUser(raw: string): string {
  const clean = String(raw ?? '').trim()
  if (!SSH_USER_RE.test(clean)) {
    throw new CliError(
      `Invalid SSH username '${raw}'. Expected a POSIX username matching ^[a-z_][a-z0-9_-]{0,31}$ (e.g. 'root' or 'ubuntu').`
    )
  }
  return clean
}

export function validateCoolifyPort(raw: number | string | undefined, label = 'SSH port', fallback = 22): number {
  if (raw === undefined || String(raw).trim() === '') return fallback
  const num = Number(String(raw).trim())
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    throw new CliError(`Invalid ${label} '${String(raw)}'. Expected an integer between 1 and 65535.`)
  }
  return num
}

function stripSchemeAndPath(raw: string | null | undefined): string {
  const withoutScheme = String(raw ?? '').trim().replace(/^https?:\/\//i, '')
  const slashIdx = withoutScheme.indexOf('/')
  return slashIdx === -1 ? withoutScheme : withoutScheme.slice(0, slashIdx)
}

function stripTrailingPortDigits(hostWithPort: string): string {
  const colonIdx = hostWithPort.lastIndexOf(':')
  if (colonIdx <= 0) return hostWithPort
  const portPart = hostWithPort.slice(colonIdx + 1)
  if (!portPart || !/^\d+$/.test(portPart)) return hostWithPort
  return hostWithPort.slice(0, colonIdx)
}

export function validateCoolifyDomain(raw: string, label = 'domain'): string {
  const trimmed = stripSchemeAndPath(raw)
  if (!trimmed || trimmed.startsWith('-') || !HOSTNAME_RE.test(trimmed) || !trimmed.includes('.')) {
    throw new CliError(
      `Invalid ${label} '${raw}'. Provide a valid domain name such as 'app.example.com' or 'example.com'.`
    )
  }
  return trimmed.toLowerCase()
}

export function deriveRootDomain(domain: string): string {
  const clean = validateCoolifyDomain(domain, 'domain')
  const parts = clean.split('.')
  if (parts.length <= 2) return clean
  const lastTwo = parts.slice(-2).join('.')
  if (MULTI_LABEL_TLDS.has(lastTwo)) {
    return parts.length >= 3 ? parts.slice(-3).join('.') : clean
  }
  return lastTwo
}

export function normalizeUserRootDomain(raw: string): string {
  let clean = validateCoolifyDomain(raw, 'user domain')
  for (const prefix of ['coolify.', 'www.']) {
    if (clean.startsWith(prefix) && clean.slice(prefix.length).includes('.')) {
      clean = clean.slice(prefix.length)
      break
    }
  }
  return clean
}

export function isPlaceholderExampleDomain(domain: string | null | undefined): boolean {
  const clean = stripTrailingPortDigits(stripSchemeAndPath(domain).toLowerCase())
  if (!clean) return false
  return (
    clean === 'example.com' ||
    clean.endsWith('.example.com') ||
    clean === 'example.org' ||
    clean.endsWith('.example.org') ||
    clean === 'example.net' ||
    clean.endsWith('.example.net') ||
    clean === 'example.edu' ||
    clean.endsWith('.example.edu')
  )
}

export function isSslipOrMagicIpDomain(domain: string | null | undefined): boolean {
  const clean = stripTrailingPortDigits(stripSchemeAndPath(domain).toLowerCase())
  if (!clean) return false
  return (
    clean === 'sslip.io' ||
    clean.endsWith('.sslip.io') ||
    clean === 'nip.io' ||
    clean.endsWith('.nip.io')
  )
}

export function isPublicRoutableIpForSslip(rawHost: string): boolean {
  const clean = String(rawHost ?? '')
    .trim()
    .replace(/^\[|\]$/g, '')
  if (!clean) return false
  if (IPV4_RE.test(clean)) {
    const octets = clean.split('.').map((n) => Number(n))
    const [a = 0, b = 0] = octets
    // Reject unspecified, loopback, RFC1918 private, link-local, CGNAT/Tailscale (100.64.0.0/10), multicast/reserved
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && b === 168) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    return true
  }
  if (clean.includes(':') && IPV6_RE.test(clean)) {
    const lower = clean.toLowerCase()
    if (lower === '::' || lower === '::1') return false
    // Reject IPv6 link-local (fe80::/10) and ULA/Tailscale (fc00::/7)
    if (/^fe[89ab][0-9a-f]?:/i.test(lower)) return false
    if (/^f[cd][0-9a-f]{0,2}:/i.test(lower)) return false
    return true
  }
  return false
}

export function buildSslipRootDomain(rawHost: string): string | null {
  const clean = String(rawHost ?? '')
    .trim()
    .replace(/^\[|\]$/g, '')
  if (!isPublicRoutableIpForSslip(clean)) return null
  if (IPV4_RE.test(clean)) {
    return `${clean.replace(/\./g, '-')}.sslip.io`
  }
  if (clean.includes(':') && IPV6_RE.test(clean)) {
    let normalizedV6 = clean.toLowerCase()
    if (normalizedV6.startsWith(':')) normalizedV6 = `0${normalizedV6}`
    if (normalizedV6.endsWith(':')) normalizedV6 = `${normalizedV6}0`
    const candidate = `${normalizedV6.replace(/:/g, '-')}.sslip.io`
    return HOSTNAME_RE.test(candidate) ? candidate : null
  }
  return null
}

export function buildSshTunnelCommand(params: {
  sshKeyPath: string
  port: number
  user: string
  host: string
  localPort?: number
}): string {
  const localPort = validateCoolifyPort(params.localPort ?? 8000, 'local SSH tunnel port', 8000)
  const safeUser = validateCoolifySshUser(params.user)
  const safeHost = validateCoolifyHostInput(params.host)
  const safePort = validateCoolifyPort(params.port, 'SSH port', 22)
  const keyArg = shellEscapePosixPath(params.sshKeyPath, params.sshKeyPath)
  const portPart = safePort !== 22 ? ` -p ${safePort}` : ''
  return `ssh -i ${keyArg} -o IdentitiesOnly=yes${portPart} -N -L ${localPort}:127.0.0.1:8000 ${safeUser}@${safeHost}`
}

export function validateCoolifyBranchName(raw: string): string {
  const clean = String(raw ?? '').trim()
  if (
    !clean ||
    clean.startsWith('-') ||
    clean.includes('..') ||
    clean.endsWith('/') ||
    clean.endsWith('.lock') ||
    !/^[A-Za-z0-9._/-]{1,120}$/.test(clean)
  ) {
    throw new CliError(
      `Invalid Git branch name '${raw}'. Expected 1-120 alphanumeric, '.', '_', '-', or '/' characters without '..' or leading '-'.`
    )
  }
  return clean
}

export function validateCoolifyRepoSlug(raw: string): string {
  const clean = String(raw ?? '').trim()
  if (
    !clean ||
    clean.startsWith('-') ||
    clean.includes('..') ||
    !/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(clean)
  ) {
    throw new CliError(
      `Invalid GitHub repository '${raw}'. Expected '<owner>/<repo>' format (e.g. 'eggysh/my-app').`
    )
  }
  return clean
}

function resolveCoolifyAccessEndpoints(params: {
  coolifyDomain: string | null
  explicitCoolifyUrl: string | undefined
  tailscaleIpv4: string | null
  host: string
  user: string
  port: number
  sshKeyPath: string
  isProvisionedRun: boolean
}): {
  zeroDomainMode: CoolifyZeroDomainMode
  coolifyUrl: string
  sshTunnelCommand: string | null
} {
  const explicitUrl = params.explicitCoolifyUrl?.trim().replace(/\/+$/, '') || ''
  if (params.coolifyDomain) {
    const mode: CoolifyZeroDomainMode = isSslipOrMagicIpDomain(params.coolifyDomain)
      ? 'sslip-https'
      : 'custom-domain'
    return {
      zeroDomainMode: mode,
      coolifyUrl: explicitUrl || `https://${params.coolifyDomain}`,
      sshTunnelCommand: null
    }
  }
  const tailscaleTarget =
    params.tailscaleIpv4 ||
    (/^(?:100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[a-z0-9.-]+\.ts\.net)$/i.test(
      params.host
    )
      ? params.host
      : null)
  if (tailscaleTarget) {
    return {
      zeroDomainMode: 'tailscale-private',
      coolifyUrl: explicitUrl || `http://${tailscaleTarget}:8000`,
      sshTunnelCommand: null
    }
  }
  const tunnelHost = params.host || '127.0.0.1'
  const sshTunnelCommand = buildSshTunnelCommand({
    sshKeyPath: params.sshKeyPath,
    port: params.port,
    user: params.user,
    host: tunnelHost
  })
  return {
    zeroDomainMode: 'ssh-tunnel',
    coolifyUrl:
      explicitUrl ||
      (params.isProvisionedRun ? 'http://127.0.0.1:8000' : `http://${tunnelHost}:8000`),
    sshTunnelCommand
  }
}

export function isEncryptedOrPrivateCoolifyUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl ?? '').trim()
  if (!trimmed || /[\x00-\x20\x7f"'\`$;|&<>]/.test(trimmed)) return false
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return false
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return false
  }
  if (parsed.protocol === 'https:') {
    return Boolean(parsed.hostname)
  }
  if (parsed.protocol === 'http:') {
    return TAILSCALE_OR_LOOPBACK_HTTP_HOST_RE.test(parsed.hostname)
  }
  return false
}

export function validateCoolifyUrl(raw: string): string {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) {
    throw new CliError('Coolify URL cannot be empty.')
  }
  if (/[\x00-\x20\x7f"'\`$;|&<>]/.test(trimmed)) {
    throw new CliError(
      `Invalid Coolify URL '${trimmed.replace(/[\x00-\x1f\x7f]/g, '')}': control characters, whitespace, and shell metacharacters are forbidden.`
    )
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new CliError(
      `Invalid Coolify URL '${trimmed}'. Expected an HTTPS URL (e.g. 'https://coolify.example.com') or private Tailscale/loopback URL ('http://100.x.y.z:8000' or 'http://127.0.0.1:8000').`
    )
  }
  if (parsed.username || parsed.password) {
    throw new CliError('Coolify URL must not embed credentials (user:password@host is forbidden).')
  }
  if (parsed.search || parsed.hash) {
    throw new CliError('Coolify URL must be a base origin/path without query parameters or hash fragments.')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new CliError(
      `Invalid Coolify URL protocol '${parsed.protocol}'. Only 'https://' (or private Tailscale/loopback 'http://') is permitted.`
    )
  }
  if (parsed.protocol === 'http:' && !TAILSCALE_OR_LOOPBACK_HTTP_HOST_RE.test(parsed.hostname)) {
    throw new CliError(
      `Refusing unencrypted public HTTP Coolify URL '${trimmed}'. Use 'https://' (custom domain or free sslip.io) or a private Tailscale/loopback address ('http://100.x.y.z:8000' / 'http://127.0.0.1:8000') so API tokens are never exposed in cleartext.`
    )
  }
  const bareCoolifyHost = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (
    bareCoolifyHost === 'metadata.google.internal' ||
    bareCoolifyHost.startsWith('169.254.') ||
    bareCoolifyHost.startsWith('0.') ||
    bareCoolifyHost.startsWith('fe8') ||
    bareCoolifyHost.startsWith('fe9') ||
    bareCoolifyHost.startsWith('fea') ||
    bareCoolifyHost.startsWith('feb') ||
    bareCoolifyHost.startsWith('::ffff:169.254.') ||
    bareCoolifyHost.startsWith('::ffff:a9fe:')
  ) {
    throw new CliError(
      `Refusing Coolify URL targeting link-local or cloud-metadata address '${parsed.hostname}'.`
    )
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${normalizedPath}`
}

export function openCoolifyUrlInBrowser(
  url: string,
  exec: ExecRunner = defaultExecRunner,
  platform: NodeJS.Platform = process.platform
): boolean {
  const trimmed = String(url ?? '').trim()
  if (!isEncryptedOrPrivateCoolifyUrl(trimmed)) {
    return false
  }
  if (isPlaceholderExampleDomain(trimmed)) {
    return false
  }
  const safeBrowserEnv = buildSanitizedLocalSubprocessEnv(process.env)
  try {
    if (platform === 'darwin') {
      exec('open', [trimmed], { env: safeBrowserEnv })
      return true
    }
    if (platform === 'win32') {
      exec('rundll32', ['url.dll,FileProtocolHandler', trimmed], { env: safeBrowserEnv })
      return true
    }
    exec('xdg-open', [trimmed], { env: safeBrowserEnv })
    return true
  } catch {
    return false
  }
}

export function validateCoolifyHostFingerprint(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null
  const clean = raw.trim()
  if (!SSH_FINGERPRINT_RE.test(clean)) {
    throw new CliError(
      `Invalid SSH host key fingerprint '${raw}'. Expected OpenSSH SHA256 format: 'SHA256:<43-base64-chars>'.`
    )
  }
  return clean
}

export function validateCoolifyAppUuid(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null
  const clean = raw.trim()
  if (!COOLIFY_UUID_RE.test(clean) || clean.startsWith('-')) {
    throw new CliError(
      `Invalid Coolify application UUID '${raw}'. Expected 4-64 alphanumeric, '-', or '_' characters.`
    )
  }
  return clean
}

function assertEnumChoice<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  fallback: T,
  label: string
): T {
  if (!raw || !raw.trim()) return fallback
  const normalized = raw.trim().toLowerCase()
  const found = allowed.find((item) => item === normalized)
  if (!found) {
    throw new CliError(
      `Invalid ${label} '${raw}'. Allowed values: ${allowed.join(', ')}.`
    )
  }
  return found
}

export function discoverDefaultSshPrivateKeyPath(sshDirectory: string): string | null {
  for (const candidate of [
    'id_ed25519_eggy_coolify',
    'id_ed25519',
    'id_ecdsa',
    'id_rsa'
  ]) {
    const full = join(sshDirectory, candidate)
    if (existsSync(full)) {
      try {
        const st = lstatSync(full)
        if (st.isFile()) return full
      } catch {
        // Ignore unreadable candidates
      }
    }
  }
  return null
}

export function ensureHardenedSshPrivateKey(params: {
  sshKeyPath: string
  generateIfMissing?: boolean
  comment?: string
  exec?: ExecRunner
}): { keyPath: string; generated: boolean; publicKey: string | null } {
  const exec = params.exec ?? defaultExecRunner
  const raw = params.sshKeyPath.trim()
  if (!raw || raw.startsWith('-')) {
    throw new CliError(`Invalid SSH private key path '${params.sshKeyPath}'.`)
  }
  const resolvedPath = raw.startsWith('~/')
    ? join(homedir(), raw.slice(2))
    : resolve(raw)

  let generated = false
  if (!existsSync(resolvedPath)) {
    if (!params.generateIfMissing) {
      throw new CliError(
        `SSH private key not found at '${resolvedPath}'. Provide an existing Ed25519 SSH key via '--ssh-key <path>' or pass '--generate-ssh-key' to generate a dedicated Ed25519 keypair.`
      )
    }
    const parent = dirname(resolvedPath)
    mkdirSync(parent, { recursive: true, mode: 0o700 })
    try {
      chmodSync(parent, 0o700)
    } catch {
      // Best-effort on non-POSIX filesystems
    }
    exec(
      'ssh-keygen',
      [
        '-t',
        'ed25519',
        '-a',
        '100',
        '-N',
        '',
        '-C',
        params.comment ?? 'eggy-coolify-ed25519',
        '-f',
        resolvedPath
      ],
      {}
    )
    generated = true
  }

  const lst = lstatSync(resolvedPath)
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw new CliError(
      `Refusing to use SSH private key '${resolvedPath}': must be a regular file (symlinks and directories are rejected).`
    )
  }

  const mode = statSync(resolvedPath).mode & 0o777
  if ((mode & 0o077) !== 0) {
    chmodSync(resolvedPath, 0o600)
  }

  const pubPath = `${resolvedPath}.pub`
  let publicKey: string | null = null
  if (existsSync(pubPath)) {
    try {
      publicKey = readFileSync(pubPath, 'utf8').trim()
    } catch {
      publicKey = null
    }
  }
  return { keyPath: resolvedPath, generated, publicKey }
}

export function validateCloudflareTunnelToken(raw: string | undefined): string {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return ''
  if (!/^[A-Za-z0-9+/=._-]{16,4096}$/.test(trimmed)) {
    throw new CliError(
      'Invalid CLOUDFLARE_TUNNEL_TOKEN: expected a single-line base64/JWT tunnel token without whitespace or control characters.'
    )
  }
  return trimmed
}

export function validateCoolifyInstallSha256(raw: string | undefined): string {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return ''
  if (!/^[0-9a-f]{64}$/i.test(trimmed)) {
    throw new CliError(
      'Invalid COOLIFY_INSTALL_SHA256: expected a 64-character hexadecimal SHA-256 digest.'
    )
  }
  return trimmed.toLowerCase()
}

export function upsertKnownHostsEntry(
  knownHostsPath: string,
  host: string,
  port: number,
  scannedKey: string
): void {
  const absKnownHosts = resolve(knownHostsPath)
  assertNotSymlinkTarget(absKnownHosts, dirname(absKnownHosts))
  const cleanHost = host.trim().toLowerCase()
  const bareHost = cleanHost.replace(/^\[|\]$/g, '')
  const bracketedToken = `[${bareHost}]:${port}`
  const existingLines = existsSync(absKnownHosts)
    ? readFileSync(absKnownHosts, 'utf8').split(/\r?\n/)
    : []
  const preserved = existingLines.filter((line) => {
    const trimmed = line.trim()
    if (!trimmed) return false
    if (trimmed.startsWith('#')) return true
    const firstField = (trimmed.split(/\s+/)[0] ?? '').toLowerCase()
    const hosts = firstField.split(',')
    return !hosts.some(
      (h) => h === bracketedToken || (port === 22 && (h === bareHost || h === cleanHost))
    )
  })
  const scannedLines = scannedKey
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'))
  const merged = [...preserved, ...scannedLines].join('\n') + '\n'
  const tmpPath = `${absKnownHosts}.eggy-tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  try {
    writeFileSync(tmpPath, merged, { encoding: 'utf8', mode: 0o600 })
    try {
      chmodSync(tmpPath, 0o600)
    } catch {
      // Ignore on non-POSIX
    }
    if (isCoolifyPathSymlink(absKnownHosts)) {
      throw new CliError(`Refusing to overwrite symbolic link '${knownHostsPath}' for security.`)
    }
    renameSync(tmpPath, absKnownHosts)
    try {
      chmodSync(absKnownHosts, 0o600)
    } catch {
      // Ignore on non-POSIX
    }
  } finally {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath)
    } catch {
      // Best-effort temp cleanup
    }
  }
}

export function buildHardenedSshArgs(params: {
  sshKeyPath: string
  port: number
  knownHostsPath: string
  connectTimeoutSeconds?: number
  strictHostKeyChecking?: boolean
}): string[] {
  const cleanKnownHosts = String(params.knownHostsPath ?? '').replace(/[\x00\r\n"]+/g, '')
  const knownHostsOpt = cleanKnownHosts.includes(' ')
    ? `UserKnownHostsFile="${cleanKnownHosts}"`
    : `UserKnownHostsFile=${cleanKnownHosts}`
  return [
    '-i',
    params.sshKeyPath,
    '-p',
    String(params.port),
    '-o',
    'BatchMode=yes',
    '-o',
    'PasswordAuthentication=no',
    '-o',
    'KbdInteractiveAuthentication=no',
    '-o',
    'IdentitiesOnly=yes',
    '-o',
    'ForwardAgent=no',
    '-o',
    params.strictHostKeyChecking ? 'StrictHostKeyChecking=yes' : 'StrictHostKeyChecking=accept-new',
    '-o',
    knownHostsOpt,
    '-o',
    `ConnectTimeout=${params.connectTimeoutSeconds ?? 15}`,
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3'
  ]
}

/**
 * Generates the idempotent, hardened POSIX bootstrap script streamed to the VPS over SSH stdin.
 * Secrets (Tailscale auth key, Cloudflare Tunnel token) are passed via stdin lines / protected env,
 * NEVER interpolated onto command-line arguments visible in `ps aux`.
 */
export function buildCoolifyServerBootstrapScript(params: {
  networkSecurity: CoolifyNetworkSecurityMode
  ingress: CoolifyIngressMode
  sshPort: number
  tailscaleAuthKey?: string
  cloudflareTunnelToken?: string
  coolifyInstallSha256?: string
  sshPublicKey?: string | null
}): string {
  const tsKeyB64 = params.tailscaleAuthKey?.trim()
    ? Buffer.from(params.tailscaleAuthKey.trim(), 'utf8').toString('base64')
    : ''
  const validatedTunnelToken = validateCloudflareTunnelToken(params.cloudflareTunnelToken)
  const cfTunB64 = validatedTunnelToken
    ? Buffer.from(validatedTunnelToken, 'utf8').toString('base64')
    : ''
  const cleanInstallSha = validateCoolifyInstallSha256(params.coolifyInstallSha256)
  const sshPubB64 =
    params.sshPublicKey && /^ssh-(?:ed25519|rsa)|^ecdsa-sha2-/.test(params.sshPublicKey.trim())
      ? Buffer.from(params.sshPublicKey.trim().replace(/[\r\n]+/g, ''), 'utf8').toString('base64')
      : ''

  return `#!/usr/bin/env bash
set -euo pipefail

EGGY_SSH_PORT="${params.sshPort}"
EGGY_NET_MODE="${params.networkSecurity}"
EGGY_INGRESS_MODE="${params.ingress}"
EGGY_TS_KEY_B64="${tsKeyB64}"
EGGY_CF_TUN_B64="${cfTunB64}"
EGGY_COOLIFY_INSTALL_SHA256="${cleanInstallSha}"
EGGY_SSH_PUB_B64="${sshPubB64}"

echo "[eggy-coolify] 1/7 Verifying root privileges & OS baseline..."
if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: root or passwordless sudo is required to bootstrap Coolify." >&2
  exit 1
fi

if command -v apt-get >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates ufw fail2ban unattended-upgrades jq openssl
elif command -v dnf >/dev/null 2>&1; then
  dnf install -y -q curl ca-certificates firewalld fail2ban jq openssl || true
elif command -v yum >/dev/null 2>&1; then
  yum install -y -q curl ca-certificates firewalld fail2ban jq openssl || true
elif command -v apk >/dev/null 2>&1; then
  apk add --no-cache curl ca-certificates iptables fail2ban jq openssl bash || true
fi

echo "[eggy-coolify] 2/7 Ensuring 2GB swap & OOM build protection..."
SWAP_TOTAL_KB=$(awk '/SwapTotal/ {print $2}' /proc/meminfo 2>/dev/null || echo "0")
if [ "\${SWAP_TOTAL_KB:-0}" -lt 524288 ] && [ ! -f /swapfile ]; then
  if fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none; then
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile || true
    if ! grep -q '^/swapfile ' /etc/fstab 2>/dev/null; then
      echo '/swapfile none swap sw 0 0' >> /etc/fstab
    fi
  fi
fi
sysctl -w vm.swappiness=10 >/dev/null 2>&1 || true

echo "[eggy-coolify] 3/7 Hardening OpenSSH (anti-lockout key-only auth) & Fail2ban..."
if [ -n "$EGGY_SSH_PUB_B64" ]; then
  SSH_PUB_DEC=$(printf '%s' "$EGGY_SSH_PUB_B64" | base64 -d)
  TARGET_AUTH_DIR="/root/.ssh"
  if [ -n "\${SUDO_USER:-}" ] && [ -d "/home/\${SUDO_USER}" ]; then
    TARGET_AUTH_DIR="/home/\${SUDO_USER}/.ssh"
  fi
  mkdir -p "$TARGET_AUTH_DIR"
  chmod 700 "$TARGET_AUTH_DIR"
  touch "$TARGET_AUTH_DIR/authorized_keys"
  chmod 600 "$TARGET_AUTH_DIR/authorized_keys"
  if ! grep -Fqx "$SSH_PUB_DEC" "$TARGET_AUTH_DIR/authorized_keys" 2>/dev/null; then
    printf '%s\\n' "$SSH_PUB_DEC" >> "$TARGET_AUTH_DIR/authorized_keys"
  fi
  if [ -n "\${SUDO_USER:-}" ]; then
    chown -R "\${SUDO_USER}:\${SUDO_USER}" "$TARGET_AUTH_DIR" 2>/dev/null || true
  fi
  unset SSH_PUB_DEC
fi

HAS_AUTHORIZED_SSH_KEY=0
for ak in /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys; do
  if [ -s "$ak" ]; then
    HAS_AUTHORIZED_SSH_KEY=1
    break
  fi
done

if [ "$HAS_AUTHORIZED_SSH_KEY" -eq 1 ] && [ -d /etc/ssh/sshd_config.d ]; then
  cat > /etc/ssh/sshd_config.d/99-eggy-coolify-hardening.conf <<'EOF'
PermitRootLogin prohibit-password
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PermitEmptyPasswords no
PubkeyAcceptedAlgorithms ssh-ed25519,sk-ssh-ed25519@openssh.com,rsa-sha2-512,rsa-sha2-256
LoginGraceTime 20
MaxAuthTries 3
MaxSessions 3
AllowAgentForwarding no
AllowTcpForwarding local
X11Forwarding no
ClientAliveInterval 300
ClientAliveCountMax 2
EOF
  if [ "$EGGY_SSH_PORT" != "22" ]; then
    printf 'Port %s\\n' "$EGGY_SSH_PORT" >> /etc/ssh/sshd_config.d/99-eggy-coolify-hardening.conf
    if command -v semanage >/dev/null 2>&1; then
      semanage port -a -t ssh_port_t -p tcp "$EGGY_SSH_PORT" 2>/dev/null || semanage port -m -t ssh_port_t -p tcp "$EGGY_SSH_PORT" 2>/dev/null || true
    fi
    if systemctl list-unit-files ssh.socket >/dev/null 2>&1; then
      mkdir -p /etc/systemd/system/ssh.socket.d
      cat > /etc/systemd/system/ssh.socket.d/override.conf <<EOF
[Socket]
ListenStream=
ListenStream=0.0.0.0:\${EGGY_SSH_PORT}
ListenStream=[::]:\${EGGY_SSH_PORT}
EOF
      systemctl daemon-reload >/dev/null 2>&1 || true
    fi
  fi
  if sshd -t 2>/dev/null; then
    systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
  fi
fi
systemctl enable --now fail2ban >/dev/null 2>&1 || true

echo "[eggy-coolify] 4/7 Configuring Docker daemon log rotation (disk-full prevention)..."
mkdir -p /etc/docker
if [ ! -f /etc/docker/daemon.json ]; then
  cat > /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  },
  "live-restore": true
}
EOF
fi

TAILSCALE_IP=""
TAILSCALE_LOGIN_URL=""
if [ "$EGGY_NET_MODE" = "tailscale" ]; then
  echo "[eggy-coolify] 5/7 Installing & verifying Tailscale Zero-Trust Mesh VPN..."
  if ! command -v tailscale >/dev/null 2>&1; then
    . /etc/os-release
    TS_DISTRO="\${ID:-ubuntu}"
    TS_CODENAME="\${VERSION_CODENAME:-noble}"
    TS_VER_RAW="\${VERSION_ID:-}"
    TS_MAJOR="\${TS_VER_RAW%%.*}"
    if command -v apt-get >/dev/null 2>&1; then
      mkdir -p --mode=0755 /usr/share/keyrings
      curl --proto '=https' --tlsv1.2 -fsSL "https://pkgs.tailscale.com/stable/\${TS_DISTRO}/\${TS_CODENAME}.noarmor.gpg" -o /usr/share/keyrings/tailscale-archive-keyring.gpg
      chmod 0644 /usr/share/keyrings/tailscale-archive-keyring.gpg
      curl --proto '=https' --tlsv1.2 -fsSL "https://pkgs.tailscale.com/stable/\${TS_DISTRO}/\${TS_CODENAME}.tailscale-keyring.list" -o /etc/apt/sources.list.d/tailscale.list
      apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq tailscale
    elif command -v dnf >/dev/null 2>&1 || command -v yum >/dev/null 2>&1; then
      if [ "$TS_DISTRO" = "fedora" ]; then
        TS_REPO_URL="https://pkgs.tailscale.com/stable/fedora/tailscale.repo"
      elif [ "$TS_DISTRO" = "centos" ] && [ "$TS_MAJOR" = "7" ]; then
        TS_REPO_URL="https://pkgs.tailscale.com/stable/centos/7/tailscale.repo"
      else
        TS_REPO_URL="https://pkgs.tailscale.com/stable/rhel/\${TS_MAJOR:-9}/tailscale.repo"
      fi
      mkdir -p /etc/yum.repos.d
      curl --proto '=https' --tlsv1.2 -fsSL "$TS_REPO_URL" -o /etc/yum.repos.d/tailscale.repo
      if command -v dnf >/dev/null 2>&1; then dnf install -y -q tailscale; else yum install -y -q tailscale; fi
    elif command -v zypper >/dev/null 2>&1; then
      if [ "$TS_DISTRO" = "opensuse-tumbleweed" ]; then
        TS_ZYP_URL="https://pkgs.tailscale.com/stable/opensuse/tumbleweed/tailscale.repo"
      else
        TS_ZYP_URL="https://pkgs.tailscale.com/stable/opensuse/leap/\${TS_VER_RAW:-15.5}/tailscale.repo"
      fi
      mkdir -p /etc/zypp/repos.d
      curl --proto '=https' --tlsv1.2 -fsSL "$TS_ZYP_URL" -o /etc/zypp/repos.d/tailscale.repo
      zypper --non-interactive --gpg-auto-import-keys refresh
      zypper --non-interactive install tailscale
    elif command -v pacman >/dev/null 2>&1; then
      pacman -Sy --noconfirm tailscale
    elif command -v apk >/dev/null 2>&1; then
      apk add --no-cache tailscale
      if command -v rc-update >/dev/null 2>&1; then
        rc-update add tailscale default >/dev/null 2>&1 || true
        service tailscale start >/dev/null 2>&1 || true
      fi
    else
      echo "ERROR: Unsupported package manager for automatic Tailscale installation; pre-install tailscale or use --network-security ufw-only." >&2
      exit 1
    fi
  fi
  systemctl enable --now tailscaled >/dev/null 2>&1 || true
  if [ -n "$EGGY_TS_KEY_B64" ]; then
    TS_KEY_FILE=$(mktemp)
    chmod 600 "$TS_KEY_FILE"
    printf '%s' "$EGGY_TS_KEY_B64" | base64 -d > "$TS_KEY_FILE"
    unset EGGY_TS_KEY_B64
    tailscale up --auth-key="file:\${TS_KEY_FILE}" --ssh --accept-routes=false || true
    rm -f "$TS_KEY_FILE"
  fi
  TAILSCALE_IP=$(tailscale ip -4 2>/dev/null | head -n 1 || echo "")
  if [ -z "$TAILSCALE_IP" ] && [ -z "$EGGY_TS_KEY_B64" ] && command -v timeout >/dev/null 2>&1; then
    TAILSCALE_LOGIN_URL=$(timeout 6 tailscale up --ssh --accept-routes=false --qr=false 2>&1 | grep -Eo 'https://login\\.tailscale\\.com/a/[A-Za-z0-9]+' | head -n 1 || echo "")
  fi
else
  echo "[eggy-coolify] 5/7 Skipping Tailscale install (ufw-only mode selected)..."
fi

if [ "$EGGY_INGRESS_MODE" = "cloudflare-tunnel" ] && [ -n "$EGGY_CF_TUN_B64" ]; then
  echo "[eggy-coolify] 5b/7 Installing Cloudflare Tunnel (GPG-verified official repository)..."
  if ! command -v cloudflared >/dev/null 2>&1; then
    if command -v apt-get >/dev/null 2>&1; then
      mkdir -p --mode=0755 /usr/share/keyrings
      curl --proto '=https' --tlsv1.2 -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
      chmod 644 /usr/share/keyrings/cloudflare-main.gpg
      echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' > /etc/apt/sources.list.d/cloudflared.list
      apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq cloudflared
    elif command -v dnf >/dev/null 2>&1 || command -v yum >/dev/null 2>&1; then
      mkdir -p /etc/yum.repos.d
      curl --proto '=https' --tlsv1.2 -fsSL https://pkg.cloudflare.com/cloudflared.repo -o /etc/yum.repos.d/cloudflared.repo
      if command -v dnf >/dev/null 2>&1; then dnf install -y -q cloudflared; else yum install -y -q cloudflared; fi
    else
      echo "ERROR: Unsupported package manager for GPG-verified cloudflared installation; pre-install cloudflared manually." >&2
      exit 1
    fi
  fi
  mkdir -p /etc/cloudflared
  chmod 700 /etc/cloudflared
  umask 077
  CF_TUN_DEC=$(printf '%s' "$EGGY_CF_TUN_B64" | base64 -d | tr -d '\\r\\n')
  case "$CF_TUN_DEC" in
    ""|*[[:space:]]*)
      echo "ERROR: Invalid Cloudflare Tunnel token payload." >&2
      exit 1
      ;;
  esac
  printf 'TUNNEL_TOKEN=%s\\n' "$CF_TUN_DEC" > /etc/cloudflared/tunnel.env
  chmod 600 /etc/cloudflared/tunnel.env
  unset CF_TUN_DEC EGGY_CF_TUN_B64
  if command -v systemctl >/dev/null 2>&1; then
    CF_BIN_PATH=$(command -v cloudflared 2>/dev/null || echo "/usr/local/bin/cloudflared")
    cat > /etc/systemd/system/cloudflared.service <<EOF
[Unit]
Description=Cloudflare Zero-Inbound-Port Edge Tunnel (Managed by Eggy)
After=network-online.target
Wants=network-online.target

[Service]
TimeoutStartSec=0
Type=notify
EnvironmentFile=/etc/cloudflared/tunnel.env
ExecStart=\${CF_BIN_PATH} --no-autoupdate tunnel run
Restart=on-failure
RestartSec=5s

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload >/dev/null 2>&1 || true
    systemctl enable --now cloudflared >/dev/null 2>&1 || true
  fi
fi

echo "[eggy-coolify] 6/7 Applying Zero-Trust firewall rules (blocking public :8000/:6001/:6002 across UFW/firewalld/iptables)..."
if command -v ufw >/dev/null 2>&1; then
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  if [ -n "$TAILSCALE_IP" ]; then
    tailscale set --ssh >/dev/null 2>&1 || true
    ufw allow in on tailscale0 >/dev/null
  fi
  if [ -n "$TAILSCALE_IP" ] && printf '%s' "\${SSH_CONNECTION:-}" | grep -Eq '^(100\\.|fd7a:115c:a1e0:)'; then
    ufw delete allow "\${EGGY_SSH_PORT}/tcp" >/dev/null 2>&1 || true
    ufw delete limit "\${EGGY_SSH_PORT}/tcp" >/dev/null 2>&1 || true
  else
    ufw limit "\${EGGY_SSH_PORT}/tcp" >/dev/null
  fi
  if [ "$EGGY_INGRESS_MODE" = "traefik" ]; then
    ufw allow 80/tcp >/dev/null
    ufw allow 443/tcp >/dev/null
    ufw allow 443/udp >/dev/null
  fi
  ufw delete allow 8000/tcp >/dev/null 2>&1 || true
  ufw delete allow 6001/tcp >/dev/null 2>&1 || true
  ufw delete allow 6002/tcp >/dev/null 2>&1 || true
  ufw --force enable >/dev/null
elif command -v firewall-cmd >/dev/null 2>&1; then
  systemctl enable --now firewalld >/dev/null 2>&1 || true
  firewall-cmd --permanent --add-port="\${EGGY_SSH_PORT}/tcp" >/dev/null 2>&1 || true
  if [ "$EGGY_INGRESS_MODE" = "traefik" ]; then
    firewall-cmd --permanent --add-port=80/tcp >/dev/null 2>&1 || true
    firewall-cmd --permanent --add-port=443/tcp >/dev/null 2>&1 || true
    firewall-cmd --permanent --add-port=443/udp >/dev/null 2>&1 || true
  fi
  if [ -n "$TAILSCALE_IP" ]; then
    firewall-cmd --permanent --zone=trusted --add-interface=tailscale0 >/dev/null 2>&1 || true
  fi
  firewall-cmd --permanent --remove-port=8000/tcp >/dev/null 2>&1 || true
  firewall-cmd --permanent --remove-port=6001/tcp >/dev/null 2>&1 || true
  firewall-cmd --permanent --remove-port=6002/tcp >/dev/null 2>&1 || true
  firewall-cmd --reload >/dev/null 2>&1 || true
elif command -v iptables >/dev/null 2>&1; then
  for blocked_port in 8000 6001 6002; do
    iptables -C INPUT ! -i lo -p tcp --dport "$blocked_port" -j DROP 2>/dev/null || \\
      iptables -I INPUT 1 ! -i lo -p tcp --dport "$blocked_port" -j DROP 2>/dev/null || true
    if [ -n "$TAILSCALE_IP" ]; then
      iptables -C INPUT -i tailscale0 -p tcp --dport "$blocked_port" -j ACCEPT 2>/dev/null || \\
        iptables -I INPUT 1 -i tailscale0 -p tcp --dport "$blocked_port" -j ACCEPT 2>/dev/null || true
    fi
  done
fi

echo "[eggy-coolify] 7/7 Installing & verifying official Coolify v4 PaaS..."
if [ ! -d /data/coolify/source ]; then
  COOLIFY_INSTALL_TMP=$(mktemp)
  chmod 600 "$COOLIFY_INSTALL_TMP"
  curl --proto '=https' --tlsv1.2 -fsSL https://cdn.coollabs.io/coolify/install.sh -o "$COOLIFY_INSTALL_TMP"
  if [ ! -s "$COOLIFY_INSTALL_TMP" ] || ! head -n 1 "$COOLIFY_INSTALL_TMP" | grep -Eq '^#!/(usr/)?bin/(env )?(ba)?sh' || grep -Eiq '<!DOCTYPE|<html' "$COOLIFY_INSTALL_TMP" || ! grep -Eiq 'coollabs|coolify' "$COOLIFY_INSTALL_TMP"; then
    rm -f "$COOLIFY_INSTALL_TMP"
    echo "ERROR: Downloaded Coolify installer script failed integrity verification." >&2
    exit 1
  fi
  if [ -n "\${EGGY_COOLIFY_INSTALL_SHA256:-}" ]; then
    printf '%s  %s\\n' "$EGGY_COOLIFY_INSTALL_SHA256" "$COOLIFY_INSTALL_TMP" | sha256sum -c -
  elif [ "\${EGGY_COOLIFY_REQUIRE_SHA256:-0}" = "1" ]; then
    rm -f "$COOLIFY_INSTALL_TMP"
    echo "ERROR: EGGY_COOLIFY_INSTALL_SHA256 is required when EGGY_COOLIFY_REQUIRE_SHA256=1." >&2
    exit 1
  else
    COOLIFY_MIRROR_TMP=$(mktemp)
    chmod 600 "$COOLIFY_MIRROR_TMP"
    if ! curl --proto '=https' --tlsv1.2 -fsSL --max-time 15 https://raw.githubusercontent.com/coollabsio/coolify/v4.x/scripts/install.sh -o "$COOLIFY_MIRROR_TMP" || [ ! -s "$COOLIFY_MIRROR_TMP" ]; then
      rm -f "$COOLIFY_MIRROR_TMP" "$COOLIFY_INSTALL_TMP"
      echo "ERROR: Failed to download Coolify installer verification mirror from GitHub; refusing unverified execution." >&2
      exit 1
    fi
    UPSTREAM_GH_SHA=$(sha256sum "$COOLIFY_MIRROR_TMP" | awk '{print $1}' | head -n 1 || true)
    rm -f "$COOLIFY_MIRROR_TMP"
    if ! printf '%s' "$UPSTREAM_GH_SHA" | grep -Eq '^[0-9a-fA-F]{64}$' || ! printf '%s  %s\\n' "$UPSTREAM_GH_SHA" "$COOLIFY_INSTALL_TMP" | sha256sum -c - >/dev/null 2>&1; then
      rm -f "$COOLIFY_INSTALL_TMP"
      echo "ERROR: Failed to verify Coolify installer SHA-256 against pinned digest or upstream GitHub release mirror; refusing unverified execution." >&2
      exit 1
    fi
  fi
  bash "$COOLIFY_INSTALL_TMP"
  rm -f "$COOLIFY_INSTALL_TMP"
fi
if command -v iptables >/dev/null 2>&1 && iptables -L DOCKER-USER >/dev/null 2>&1; then
  for blocked_port in 8000 6001 6002; do
    if iptables -m conntrack -h >/dev/null 2>&1; then
      iptables -C DOCKER-USER ! -i tailscale0 ! -s 172.16.0.0/12 -p tcp -m conntrack --ctorigdstport "$blocked_port" -j DROP 2>/dev/null || \\
        iptables -I DOCKER-USER 1 ! -i tailscale0 ! -s 172.16.0.0/12 -p tcp -m conntrack --ctorigdstport "$blocked_port" -j DROP || true
      iptables -C DOCKER-USER -s 127.0.0.0/8 -p tcp -m conntrack --ctorigdstport "$blocked_port" -j RETURN 2>/dev/null || \\
        iptables -I DOCKER-USER 1 -s 127.0.0.0/8 -p tcp -m conntrack --ctorigdstport "$blocked_port" -j RETURN || true
      iptables -C DOCKER-USER -s 100.64.0.0/10 -p tcp -m conntrack --ctorigdstport "$blocked_port" -j RETURN 2>/dev/null || \\
        iptables -I DOCKER-USER 1 -s 100.64.0.0/10 -p tcp -m conntrack --ctorigdstport "$blocked_port" -j RETURN || true
    else
      iptables -C DOCKER-USER ! -i tailscale0 ! -s 172.16.0.0/12 -p tcp --dport "$blocked_port" -j DROP 2>/dev/null || \\
        iptables -I DOCKER-USER 1 ! -i tailscale0 ! -s 172.16.0.0/12 -p tcp --dport "$blocked_port" -j DROP || true
      iptables -C DOCKER-USER -s 127.0.0.0/8 -p tcp --dport "$blocked_port" -j RETURN 2>/dev/null || \\
        iptables -I DOCKER-USER 1 -s 127.0.0.0/8 -p tcp --dport "$blocked_port" -j RETURN || true
      iptables -C DOCKER-USER -s 100.64.0.0/10 -p tcp --dport "$blocked_port" -j RETURN 2>/dev/null || \\
        iptables -I DOCKER-USER 1 -s 100.64.0.0/10 -p tcp --dport "$blocked_port" -j RETURN || true
    fi
  done
fi

COOLIFY_HEALTH="starting"
for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
  if curl -fsS http://127.0.0.1:8000/api/health >/dev/null 2>&1 || curl -fsS http://127.0.0.1:8000/up >/dev/null 2>&1; then
    COOLIFY_HEALTH="healthy"
    break
  fi
  sleep 3
done

printf 'EGGY_COOLIFY_RESULT=%s|TAILSCALE_IP=%s|TAILSCALE_LOGIN_URL=%s\\n' "$COOLIFY_HEALTH" "$TAILSCALE_IP" "$TAILSCALE_LOGIN_URL"
`
}

export function buildCoolifyScaffoldingBundle(params: {
  repoName: string
  mainBranch: string
  appDomain: string
  coolifyUrl: string
  appPort: number
  projectType: 'general' | 'web-frontend' | 'backend' | 'fullstack'
  hasPrisma: boolean
  isMonorepo?: boolean
  hasPackagesDir?: boolean
  extraStaffStoreRelPaths?: readonly string[]
  packageManager?: 'pnpm' | 'npm' | 'yarn' | 'bun'
  integrations: CoolifyThirdPartyIntegrationPlan
  cloudProvider?: CoolifyCloudProvider
  region?: string
  instanceType?: string
  instanceName?: string
  sshPublicKey?: string | null
  sshUser?: string
  sshPort?: number
}): CoolifyScaffoldingBundle {
  const {
    repoName,
    appDomain,
    coolifyUrl,
    appPort,
    projectType,
    hasPrisma,
    integrations
  } = params
  const mainBranch = validateCoolifyBranchName(params.mainBranch || 'main')
  const isMonorepo = params.isMonorepo ?? false
  const pkgMgr = params.packageManager ?? 'pnpm'

  const prismaGenerateStep = hasPrisma
    ? '\nRUN pnpm --filter api db:generate 2>/dev/null || npx prisma generate 2>/dev/null || true'
    : ''

  const backendStartCmd = isMonorepo
    ? '["sh", "-c", "if [ -f apps/api/dist/main.js ]; then exec node apps/api/dist/main.js; else exec node apps/api/src/main.ts; fi"]'
    : '["sh", "-c", "if [ -f dist/main.js ]; then exec node dist/main.js; else exec node src/main.ts; fi"]'
  let depsBlock: string
  let buildStep: string
  let startCmd: string
  if (pkgMgr === 'npm') {
    depsBlock = `COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi`
    buildStep = 'RUN npm run build'
    startCmd = projectType === 'backend' ? backendStartCmd : '["npm", "run", "start"]'
  } else if (pkgMgr === 'yarn') {
    depsBlock = `COPY package.json yarn.lock* .yarnrc.yml* ./
RUN yarn install --immutable || yarn install`
    buildStep = 'RUN yarn build'
    startCmd = projectType === 'backend' ? backendStartCmd : '["yarn", "start"]'
  } else if (pkgMgr === 'bun') {
    depsBlock = `COPY package.json bun.lock* bun.lockb* ./
RUN npm install -g bun && (bun install --frozen-lockfile || bun install)`
    buildStep = 'RUN bun run build'
    startCmd = projectType === 'backend' ? backendStartCmd : '["bun", "run", "start"]'
  } else {
    const packagesCopyLine = params.hasPackagesDir === false ? '' : '\nCOPY packages ./packages'
    depsBlock = isMonorepo
      ? `COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml* turbo.json* ./
COPY apps ./apps${packagesCopyLine}
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi`
      : `COPY package.json pnpm-lock.yaml* ./
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi`
    buildStep = 'RUN pnpm run build'
    startCmd = projectType === 'backend' ? backendStartCmd : '["pnpm", "start"]'
  }

  const dockerfile = `# syntax=docker/dockerfile:1.7
# Hardened Multi-Stage Production Dockerfile for Coolify v4 (Node 24 Alpine, non-root, ${pkgMgr})
FROM node:24-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apk add --no-cache libc6-compat openssl curl && corepack enable

FROM base AS deps
WORKDIR /app
${depsBlock}

FROM base AS builder
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app ./
COPY . .${prismaGenerateStep}
${buildStep}

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=${appPort}
RUN apk add --no-cache curl openssl && corepack enable \\
  && addgroup --system --gid 10001 eggy \\
  && adduser --system --uid 10001 --ingroup eggy eggy

COPY --from=builder --chown=eggy:eggy /app ./

USER eggy
EXPOSE ${appPort}

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=3 \\
  CMD curl -fsS "http://127.0.0.1:\${PORT}/api/health" || exit 1

CMD ${startCmd}
`

  const customStaffIgnoreLines = (params.extraStaffStoreRelPaths ?? [])
    .flatMap((rel) => [rel, `${rel}.*`])
    .filter(Boolean)
  const dockerignore = `# Never copy secrets, git internals, or local build caches into Docker images
.git
.github
.githooks
.env
.env.*
!.env.example
*.pem
*.key
*.p12
*.pfx
.deepsec
.eggy-local-session.enc
.eggy-backoffice-staff.json
.eggy-backoffice-staff.json.*
.eggy-platform-telemetry.json${customStaffIgnoreLines.length > 0 ? `\n${customStaffIgnoreLines.join('\n')}` : ''}
node_modules
**/node_modules
.next
**/.next
dist
**/dist
.turbo
**/.turbo
.test-build
**/.test-build
coverage
e2e
playwright-report
test-results
`

  const selfHostedDbService =
    integrations.databaseMode === 'coolify-postgres'
      ? `
  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: \${POSTGRES_USER:-eggy}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}
      POSTGRES_DB: \${POSTGRES_DB:-${repoName.replace(/[^a-zA-Z0-9_]/g, '_')}}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $\${POSTGRES_USER:-eggy}"]
      interval: 10s
      timeout: 5s
      retries: 5
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
`
      : ''

  const selfHostedRedisService =
    integrations.redisMode === 'coolify-redis'
      ? `
  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes", "--requirepass", "\${REDIS_PASSWORD:?REDIS_PASSWORD is required}"]
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "-a", "\${REDIS_PASSWORD}", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
`
      : ''

  const dependsOnLines: string[] = []
  if (integrations.databaseMode === 'coolify-postgres') {
    dependsOnLines.push('      postgres:\n        condition: service_healthy')
  }
  if (integrations.redisMode === 'coolify-redis') {
    dependsOnLines.push('      redis:\n        condition: service_healthy')
  }
  const dependsOnBlock =
    dependsOnLines.length > 0 ? `\n    depends_on:\n${dependsOnLines.join('\n')}` : ''

  const volumeLines: string[] = []
  if (integrations.databaseMode === 'coolify-postgres') volumeLines.push('  postgres_data:')
  if (integrations.redisMode === 'coolify-redis') volumeLines.push('  redis_data:')
  const volumesBlock =
    volumeLines.length > 0 ? `\nvolumes:\n${volumeLines.join('\n')}\n` : ''

  const rootEmailDomain = deriveRootDomain(appDomain)
  const defaultResendFromEmail =
    isPlaceholderExampleDomain(rootEmailDomain) || isSslipOrMagicIpDomain(rootEmailDomain)
      ? 'onboarding@resend.dev'
      : `noreply@${rootEmailDomain}`

  const coolifyComposeYaml = `# Coolify v4 Production Docker Compose Stack — ${repoName}
# Auto-deployed exclusively when a verified Release PR merges into '${mainBranch}'.
services:
  app:
    build:
      context: .
      dockerfile: Dockerfile
    restart: unless-stopped
    stop_grace_period: 30s
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    expose:
      - "${appPort}"${dependsOnBlock}
    environment:
      NODE_ENV: production
      PORT: "${appPort}"
      APP_URL: \${SERVICE_URL_APP:-https://${appDomain}}
      AUTH_BASE_URL: \${SERVICE_URL_APP:-https://${appDomain}}
      AUTH_SECRET: \${AUTH_SECRET:?AUTH_SECRET (>=32 chars) is required}
      DATABASE_URL: \${DATABASE_URL:-}
      DIRECT_URL: \${DIRECT_URL:-}
      # Resend Transactional & Inbound Email (bypasses VPS port-25 blocks)
      RESEND_API_KEY: \${RESEND_API_KEY:-}
      RESEND_FROM_EMAIL: \${RESEND_FROM_EMAIL:-${defaultResendFromEmail}}
      RESEND_WEBHOOK_SECRET: \${RESEND_WEBHOOK_SECRET:-}
      # Sentry Developer Free + W3C OpenTelemetry / Axiom (sendDefaultPii=false)
      SENTRY_DSN: \${SENTRY_DSN:-}
      SENTRY_ENVIRONMENT: production
      OTEL_SERVICE_NAME: "${repoName}"
      OTEL_EXPORTER_OTLP_ENDPOINT: \${OTEL_EXPORTER_OTLP_ENDPOINT:-}
      OTEL_EXPORTER_OTLP_HEADERS: \${OTEL_EXPORTER_OTLP_HEADERS:-}
      # Cloudflare Turnstile (Unlimited Anti-Bot)
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: \${NEXT_PUBLIC_TURNSTILE_SITE_KEY:-}
      TURNSTILE_SECRET_KEY: \${TURNSTILE_SECRET_KEY:-}
      # PostHog Privacy-First Analytics ($ip=null) & Better Stack Status Page
      POSTHOG_PROJECT_API_KEY: \${POSTHOG_PROJECT_API_KEY:-}
      POSTHOG_HOST: \${POSTHOG_HOST:-https://us.i.posthog.com}
      BETTERSTACK_STATUS_PAGE_URL: \${BETTERSTACK_STATUS_PAGE_URL:-https://status.${rootEmailDomain}}
      # Upstash Serverless Redis / Internal Redis
      UPSTASH_REDIS_REST_URL: \${UPSTASH_REDIS_REST_URL:-}
      UPSTASH_REDIS_REST_TOKEN: \${UPSTASH_REDIS_REST_TOKEN:-}
      # Polar.sh (MoR) / Stripe Billing
      POLAR_ACCESS_TOKEN: \${POLAR_ACCESS_TOKEN:-}
      POLAR_WEBHOOK_SECRET: \${POLAR_WEBHOOK_SECRET:-}
      STRIPE_SECRET_KEY: \${STRIPE_SECRET_KEY:-}
      STRIPE_WEBHOOK_SECRET: \${STRIPE_WEBHOOK_SECRET:-}
      # Cloudflare R2 (Zero-Egress Object Storage & Off-Server S3 Backups)
      R2_ACCOUNT_ID: \${R2_ACCOUNT_ID:-}
      R2_ACCESS_KEY_ID: \${R2_ACCESS_KEY_ID:-}
      R2_SECRET_ACCESS_KEY: \${R2_SECRET_ACCESS_KEY:-}
      R2_BUCKET_NAME: \${R2_BUCKET_NAME:-}
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://127.0.0.1:${appPort}/api/health"]
      interval: 15s
      timeout: 5s
      retries: 4
      start_period: 25s
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
${selfHostedDbService}${selfHostedRedisService}${volumesBlock}`

  const coolifyDeployWorkflowYaml = `name: Coolify Production Deploy

on:
  push:
    branches:
      - ${mainBranch}
  release:
    types:
      - published
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: coolify-production-deploy-${mainBranch}
  cancel-in-progress: false

jobs:
  deploy-coolify:
    name: Trigger Coolify Deploy & Verify Live Health
    runs-on: ubuntu-latest
    timeout-minutes: 15
    env:
      TS_OAUTH_CLIENT_ID: \${{ secrets.TAILSCALE_OAUTH_CLIENT_ID }}
      TS_OAUTH_SECRET: \${{ secrets.TAILSCALE_OAUTH_SECRET }}
    steps:
      - name: Connect ephemeral Tailscale Zero-Trust node (when Coolify API is private on tailnet)
        if: \${{ env.TS_OAUTH_CLIENT_ID != '' && env.TS_OAUTH_SECRET != '' }}
        run: |
          set -euo pipefail
          if ! command -v tailscale >/dev/null 2>&1; then
            . /etc/os-release
            sudo mkdir -p --mode=0755 /usr/share/keyrings
            curl --proto '=https' --tlsv1.2 -fsSL "https://pkgs.tailscale.com/stable/\${ID:-ubuntu}/\${VERSION_CODENAME:-noble}.noarmor.gpg" | sudo tee /usr/share/keyrings/tailscale-archive-keyring.gpg >/dev/null
            sudo chmod 0644 /usr/share/keyrings/tailscale-archive-keyring.gpg
            curl --proto '=https' --tlsv1.2 -fsSL "https://pkgs.tailscale.com/stable/\${ID:-ubuntu}/\${VERSION_CODENAME:-noble}.tailscale-keyring.list" | sudo tee /etc/apt/sources.list.d/tailscale.list >/dev/null
            sudo apt-get update -qq && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq tailscale
          fi
          sudo tailscaled --state=mem: &
          sleep 2
          TS_AUTH_FILE=$(mktemp)
          chmod 600 "$TS_AUTH_FILE"
          trap 'rm -f "$TS_AUTH_FILE"' EXIT
          printf '%s?ephemeral=true&preauthorized=true' "$TS_OAUTH_SECRET" > "$TS_AUTH_FILE"
          unset TS_OAUTH_SECRET
          sudo tailscale up --auth-key="file:\${TS_AUTH_FILE}" --advertise-tags=tag:ci --accept-routes=false
          rm -f "$TS_AUTH_FILE"
      - name: Trigger Coolify v4 Production Deployment on '${mainBranch}' Release
        env:
          COOLIFY_URL: \${{ secrets.COOLIFY_URL }}
          COOLIFY_API_TOKEN: \${{ secrets.COOLIFY_API_TOKEN }}
          COOLIFY_APP_UUID: \${{ secrets.COOLIFY_APP_UUID }}
          CF_ACCESS_CLIENT_ID: \${{ secrets.CF_ACCESS_CLIENT_ID }}
          CF_ACCESS_CLIENT_SECRET: \${{ secrets.CF_ACCESS_CLIENT_SECRET }}
        run: |
          set -euo pipefail
          if [ -z "$COOLIFY_URL" ] || [ -z "$COOLIFY_API_TOKEN" ] || [ -z "$COOLIFY_APP_UUID" ]; then
            echo "::notice::Coolify secrets (COOLIFY_URL, COOLIFY_API_TOKEN, COOLIFY_APP_UUID) not yet configured; skipping remote webhook trigger."
            exit 0
          fi
          BASE_URL="\${COOLIFY_URL%/}"
          if ! printf '%s' "$BASE_URL" | grep -Eq '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/.*)?$|^http://(127\\.0\\.0\\.1|localhost|100\\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\\.[0-9]+\\.[0-9]+|[A-Za-z0-9.-]+\\.ts\\.net)(:[0-9]+)?(/.*)?$'; then
            echo "::error::Refusing to transmit COOLIFY_API_TOKEN over unencrypted public HTTP COOLIFY_URL. Configure HTTPS or private Tailscale mesh."
            exit 1
          fi
          if ! printf '%s' "$COOLIFY_APP_UUID" | grep -Eq '^[A-Za-z0-9_-]{4,64}$'; then
            echo "::error::Invalid COOLIFY_APP_UUID format."
            exit 1
          fi
          DEPLOY_ENDPOINT="\${BASE_URL}/api/v1/deploy?uuid=\${COOLIFY_APP_UUID}&force=false"
          escape_curl_cfg_val() {
            printf '%s' "$1" | tr -d '\\r\\n' | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g'
          }
          call_coolify_api() {
            local endpoint="$1"
            local safe_token
            local curl_tls_args=()
            if printf '%s' "$endpoint" | grep -q '^https://'; then
              curl_tls_args=(--proto '=https' --tlsv1.2)
            fi
            safe_token=$(escape_curl_cfg_val "$COOLIFY_API_TOKEN")
            {
              printf 'header = "Authorization: Bearer %s"\\n' "$safe_token"
              printf 'header = "Accept: application/json"\\n'
              if [ -n "\${CF_ACCESS_CLIENT_ID:-}" ] && [ -n "\${CF_ACCESS_CLIENT_SECRET:-}" ]; then
                printf 'header = "CF-Access-Client-Id: %s"\\n' "$(escape_curl_cfg_val "$CF_ACCESS_CLIENT_ID")"
                printf 'header = "CF-Access-Client-Secret: %s"\\n' "$(escape_curl_cfg_val "$CF_ACCESS_CLIENT_SECRET")"
              fi
            } | curl --fail-with-body -sS --max-time 30 "\${curl_tls_args[@]}" --config - "$endpoint"
          }
          DEPLOY_RESP=$(call_coolify_api "$DEPLOY_ENDPOINT")
          DEPLOYMENT_UUID=$(printf '%s' "$DEPLOY_RESP" | jq -r '.deployments[0].deployment_uuid // .deployment_uuid // empty' 2>/dev/null || echo "")
          if [ -n "$DEPLOYMENT_UUID" ] && printf '%s' "$DEPLOYMENT_UUID" | grep -Eq '^[A-Za-z0-9_-]{4,64}$'; then
            echo "Tracking Coolify deployment '\${DEPLOYMENT_UUID}' until container build & rollout finish..."
            for poll in $(seq 1 36); do
              STATUS_JSON=$(call_coolify_api "\${BASE_URL}/api/v1/deployments/\${DEPLOYMENT_UUID}" || echo "{}")
              STATUS=$(printf '%s' "$STATUS_JSON" | jq -r '.status // empty' 2>/dev/null || echo "")
              if [ "$STATUS" = "finished" ]; then
                echo "Coolify deployment '\${DEPLOYMENT_UUID}' finished cleanly."
                break
              fi
              if [ "$STATUS" = "failed" ] || [ "$STATUS" = "cancelled" ] || [ "$STATUS" = "error" ]; then
                echo "::error::Coolify deployment '\${DEPLOYMENT_UUID}' ended with status '\${STATUS}'."
                exit 1
              fi
              sleep 10
            done
          fi
      - name: Verify Post-Deploy Live Production Readiness (/api/health)
        env:
          COOLIFY_HEALTHCHECK_URL: \${{ secrets.COOLIFY_HEALTHCHECK_URL }}
        run: |
          set -euo pipefail
          if [ -z "$COOLIFY_HEALTHCHECK_URL" ]; then
            exit 0
          fi
          HC_CURL_ARGS=(-fsS --max-time 10)
          if printf '%s' "$COOLIFY_HEALTHCHECK_URL" | grep -q '^https://'; then
            HC_CURL_ARGS+=(--proto '=https' --tlsv1.2)
          fi
          for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
            if curl "\${HC_CURL_ARGS[@]}" "$COOLIFY_HEALTHCHECK_URL" >/dev/null; then
              echo "Production healthcheck passed on attempt \${attempt}: \${COOLIFY_HEALTHCHECK_URL}"
              exit 0
            fi
            echo "Waiting for Coolify rolling container swap (attempt \${attempt}/12)..."
            sleep 10
          done
          echo "::error::Production healthcheck failed after 12 attempts: \${COOLIFY_HEALTHCHECK_URL}"
          exit 1
`

  const coolifySelfHostingMarkdown = `# Self-Hosted Coolify v4 Production Architecture (\`eggy/COOLIFY_SELF_HOSTING.md\`)

This repository is equipped for **zero-vendor-lock-in self-hosting on Coolify v4** via \`eggy coolify\`, combining Zero-Trust server security, automatic deployment strictly when a Release merges into \`${mainBranch}\`, and best-in-class 3rd-party integrations.

---

## 1. Release-Gated Auto-Deploy Pipeline (\`dev -> release/v* -> ${mainBranch} -> Coolify\`)

1. Feature branches merge into \`dev\` via \`eggy push\` (**never** deployed prematurely to production).
2. Running \`eggy release\` stages \`release/v<SemVer>\`, passes Codecov + CodeRabbit review, creates a verified **Merge Commit** on \`${mainBranch}\`, and publishes the signed Git tag & GitHub Release.
3. Merging the Release into \`${mainBranch}\` triggers \`.github/workflows/coolify-deploy.yml\`, which invokes Coolify REST API v1 (\`/api/v1/deploy?uuid=<COOLIFY_APP_UUID>\`) and verifies live zero-downtime container rollover against \`https://${appDomain}/api/health\`.

---

## 2. Hardened Zero-Trust Server & Coolify Security Baseline

| Security Control | Configured Posture | Why It Matters on Self-Hosted VPS |
| --- | --- | --- |
| **SSH Access** | **Ed25519 Key-Only (\`PasswordAuthentication no\`) + Fail2ban** | Eliminates SSH password brute-force attacks completely |
| **Zero-Trust Control Plane** | **${integrations.networkSecurity === 'tailscale' ? 'Tailscale Mesh VPN (`tailscale0`, Free up to 100 devices)' : 'UFW Strict Firewall (`ufw limit 22/tcp`)'}** | **Blocks public internet access to Coolify port \`:8000\`, \`:6001\`, and \`:6002\`** — admin UI is reachable only over private WireGuard mesh or HTTPS proxy |
| **Public App Ingress** | **${integrations.ingress === 'cloudflare-tunnel' ? 'Cloudflare Tunnel (`cloudflared` — 0 inbound TCP ports open on VPS!)' : 'Coolify Traefik v3 Let\'s Encrypt TLS (`80/443`) + Cloudflare WAF'}** | Automatic TLS 1.3, HTTP/3, HSTS, and DDoS mitigation |
| **Disk & OOM Protection** | **2 GB Swap (\`vm.swappiness=10\`) + Docker \`json-file\` Rotation (\`10m x 3\`)** | Prevents Docker/Nixpacks builds from OOM-killing the server and stops container logs from filling \`100%\` of VPS disk |
| **Container Runtime** | **Multi-stage \`node:24-alpine\` as non-root UID \`10001\` (\`Dockerfile\`)** | Minimal attack surface + native \`HEALTHCHECK\` probing \`/api/health\` |

---

## 3. Recommended 3rd-Party Integrations for Coolify

Self-hosting compute on Coolify works best when paired with external Free-Tier services for email deliverability, off-server backups, and external uptime alerting:

1. **Resend (3,000 emails/mo) — Solves VPS Port-25 SMTP Blocking:**
   - **Coolify System Notifications (\`Settings -> Notifications -> Email\`):** Host \`${integrations.resendSmtpHost}\`, Port \`${integrations.resendSmtpPort}\` (TLS), Username \`resend\`, Password \`<RESEND_API_KEY>\`, From \`alerts@${appDomain}\`.
   - **Application Transactional & Svix Inbound Email:** Set \`RESEND_API_KEY\`, \`RESEND_FROM_EMAIL=noreply@${appDomain}\`, and \`RESEND_WEBHOOK_SECRET\`.
2. **Cloudflare R2 (10 GB/mo + Zero Egress Forever) — Off-Server Encrypted Backups:**
   - **Coolify S3 Storage (\`Storages -> + Add S3\`):** Endpoint \`https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com\`, Region \`auto\`, Bucket \`<R2_BUCKET_NAME>\`. Enable daily scheduled backups for Coolify instance & PostgreSQL databases so a catastrophic VPS hardware failure loses zero data!
3. **Better Stack Uptime (10 monitors + \`status.${appDomain}\`):**
   - External multi-region monitor probing \`https://${appDomain}/api/health\` every 3 minutes (alerts you even if the entire VPS datacenter goes offline).
4. **Sentry (Developer Free) + OpenTelemetry / Axiom (\`500 GB/mo Free\`):**
   - Ships sanitized errors (\`sendDefaultPii: false\`) and \`traceparent\` OTLP logs/traces off-server so container restarts never wipe forensic telemetry and local VPS RAM stays lean.
5. **Cloudflare Turnstile (Unlimited Anti-Bot), PostHog (1M events/mo, \`$ip: null\`), & Polar.sh (MoR):**
   - Pre-wired in \`coolify.compose.yaml\` and \`eggy/scaffolding/integrations-blueprint.ts\`.

---

## 4. Required GitHub Actions Secrets (Auto-Synced by \`eggy coolify\`)

| Secret Name | Value |
| --- | --- |
| \`COOLIFY_URL\` | \`${coolifyUrl}\` |
| \`COOLIFY_API_TOKEN\` | Coolify API token (\`Keys & Tokens -> API Tokens\`, \`deploy\` scope) |
| \`COOLIFY_APP_UUID\` | Coolify Application UUID pinned to branch \`${mainBranch}\` |
| \`COOLIFY_HEALTHCHECK_URL\` | \`https://${appDomain}/api/health\` |
| \`TAILSCALE_OAUTH_CLIENT_ID\` / \`TAILSCALE_OAUTH_SECRET\` | *(Optional)* Connect GitHub runner directly to private Tailscale tailnet when \`COOLIFY_URL\` is private-only; also powers \`$0\` Backoffice Tailscale Control-Plane (\`pnpm backoffice:provision\`) alongside private \`tailscale serve --bg 3005\` on VPS |
`

  const activeCloudProvider = params.cloudProvider ?? 'google-cloud'
  const cloudPreset = getCoolifyCloudProviderPreset(activeCloudProvider)
  const cloudInitYaml = buildCoolifyCloudInitYaml({
    sshPublicKey: params.sshPublicKey,
    sshUser: params.sshUser,
    sshPort: params.sshPort,
    networkSecurity: integrations.networkSecurity,
    ingress: integrations.ingress
  })
  const cloudProvisionScript = buildCloudProvisioningScript({
    provider: activeCloudProvider,
    instanceName: params.instanceName || `${repoName}-coolify`,
    region: params.region || cloudPreset.defaultRegion,
    instanceType: params.instanceType || cloudPreset.defaultInstanceType,
    cloudInitPath: 'infra/coolify-cloud-init.yaml',
    ingress: integrations.ingress,
    sshPort: params.sshPort
  })

  return {
    dockerfile,
    dockerignore,
    coolifyComposeYaml,
    coolifyDeployWorkflowYaml,
    coolifySelfHostingMarkdown: `${coolifySelfHostingMarkdown}
---

## 5. Selected Cloud Provider (\`${activeCloudProvider}\` — ${cloudPreset.costBadge})

- **Provider:** **${cloudPreset.name}** (\`${params.region || cloudPreset.defaultRegion}\`, \`${params.instanceType || cloudPreset.defaultInstanceType}\`)
- **Free-Tier / Allowance:** ${cloudPreset.freeAllowanceSummary}
- **Zero-Trust Cloud-Init:** \`infra/coolify-cloud-init.yaml\`
- **Provisioning Script:** \`infra/provision-coolify-vm.sh\`
`,
    cloudInitYaml,
    cloudProvisionScript
  }
}

function readLocalEggyJsonMetadata(cwd: string): {
  mainBranch: string
  projectType: 'general' | 'web-frontend' | 'backend' | 'fullstack'
  hasPrisma: boolean
  isMonorepo: boolean
  packageManager: 'pnpm' | 'npm' | 'yarn' | 'bun'
} {
  let mainBranch = 'main'
  let projectType: 'general' | 'web-frontend' | 'backend' | 'fullstack' = 'fullstack'
  const eggyJsonPath = join(cwd, '.github', 'eggy.json')
  if (existsSync(eggyJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(eggyJsonPath, 'utf8')) as {
        mainBranch?: unknown
        projectType?: unknown
      }
      if (typeof parsed.mainBranch === 'string' && parsed.mainBranch.trim()) {
        mainBranch = parsed.mainBranch.trim()
      }
      if (
        parsed.projectType === 'general' ||
        parsed.projectType === 'web-frontend' ||
        parsed.projectType === 'backend' ||
        parsed.projectType === 'fullstack'
      ) {
        projectType = parsed.projectType
      }
    } catch {
      // Fallback safely
    }
  }
  const hasPrisma =
    existsSync(join(cwd, 'apps/api/prisma/schema.prisma')) ||
    existsSync(join(cwd, 'prisma/schema.prisma'))
  const isMonorepo =
    existsSync(join(cwd, 'pnpm-workspace.yaml')) ||
    existsSync(join(cwd, 'turbo.json')) ||
    (existsSync(join(cwd, 'apps')) && existsSync(join(cwd, 'packages')))
  let packageManager: 'pnpm' | 'npm' | 'yarn' | 'bun' = 'pnpm'
  if (existsSync(join(cwd, 'bun.lock')) || existsSync(join(cwd, 'bun.lockb'))) {
    packageManager = 'bun'
  } else if (existsSync(join(cwd, 'yarn.lock'))) {
    packageManager = 'yarn'
  } else if (
    existsSync(join(cwd, 'package-lock.json')) &&
    !existsSync(join(cwd, 'pnpm-lock.yaml'))
  ) {
    packageManager = 'npm'
  }
  return { mainBranch, projectType, hasPrisma, isMonorepo, packageManager }
}

function updateEggyJsonWithCoolifyMetadata(params: {
  cwd: string
  mainBranch: string
  userDomain: string | null
  appDomain: string
  coolifyDomain: string | null
  cloudProvider: CoolifyCloudProvider
  region: string
  instanceType: string
  integrations: CoolifyThirdPartyIntegrationPlan
}): boolean {
  const eggyJsonPath = join(params.cwd, '.github', 'eggy.json')
  if (!existsSync(eggyJsonPath)) return false
  try {
    assertNotSymlinkTarget(eggyJsonPath, params.cwd)
    if (lstatSync(eggyJsonPath).isSymbolicLink()) return false
    const parsed = JSON.parse(readFileSync(eggyJsonPath, 'utf8')) as Record<string, unknown>
    parsed.deployment = {
      provider: 'coolify',
      cloudProvider: params.cloudProvider,
      region: params.region,
      instanceType: params.instanceType,
      autoDeployOnReleaseBranch: params.mainBranch,
      healthcheckPath: '/api/health',
      ...(params.userDomain ? { userDomain: params.userDomain } : {}),
      appDomain: params.appDomain,
      ...(params.coolifyDomain ? { coolifyDomain: params.coolifyDomain } : {}),
      networkSecurity: params.integrations.networkSecurity,
      ingress: params.integrations.ingress,
      backupProvider: params.integrations.backupProvider,
      emailSmtpProvider: params.integrations.emailProvider,
      databaseMode: params.integrations.databaseMode,
      redisMode: params.integrations.redisMode
    }
    writeFileSync(eggyJsonPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8')
    return true
  } catch {
    return false
  }
}

function isTruthyFlag(raw: string | undefined): boolean {
  if (!raw) return false
  const normalized = raw.trim().toLowerCase()
  return normalized === '1' || normalized === 'true' || normalized === 'yes'
}

async function syncCloudflareDnsRecords(params: {
  apiToken: string
  rootDomain: string
  hostnames: string[]
  targetIp: string
  proxied: boolean
  fetchImpl: typeof fetch
  log: (msg: string) => void
  warnings: string[]
}): Promise<string[]> {
  const synced: string[] = []
  const recordType = IPV4_RE.test(params.targetIp)
    ? 'A'
    : IPV6_RE.test(params.targetIp)
      ? 'AAAA'
      : null
  if (
    !recordType ||
    isPlaceholderExampleDomain(params.rootDomain) ||
    isSslipOrMagicIpDomain(params.rootDomain)
  ) {
    return synced
  }

  const headers = {
    Authorization: `Bearer ${params.apiToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }
  try {
    params.log(`Auto-configuring Cloudflare DNS (${recordType} -> ${params.targetIp}) for ${params.hostnames.join(', ')}...`)
    const zoneRes = await params.fetchImpl(
      `https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(params.rootDomain)}&status=active`,
      {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(12_000)
      }
    )
    if (!zoneRes.ok) {
      params.warnings.push(
        `Cloudflare DNS lookup returned HTTP ${zoneRes.status}; ensure DNS ${recordType} records for ${params.hostnames.join(' & ')} point to ${params.targetIp}.`
      )
      return synced
    }
    const zoneJson = (await zoneRes.json()) as {
      success?: boolean
      result?: Array<{ id?: string; name?: string }>
    }
    const zoneId = zoneJson.result?.[0]?.id
    if (!zoneId) {
      params.warnings.push(
        `Cloudflare active zone '${params.rootDomain}' was not found on this API token; point DNS ${recordType} records (${params.hostnames.join(', ')}) to ${params.targetIp} at your registrar.`
      )
      return synced
    }

    for (const fqdn of params.hostnames) {
      if (!fqdn || isPlaceholderExampleDomain(fqdn) || isSslipOrMagicIpDomain(fqdn)) continue
      const listRes = await params.fetchImpl(
        `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records?type=${recordType}&name=${encodeURIComponent(fqdn)}`,
        {
          method: 'GET',
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(12_000)
        }
      )
      let existingId: string | null = null
      if (listRes.ok) {
        const listJson = (await listRes.json()) as { result?: Array<{ id?: string }> }
        existingId = listJson.result?.[0]?.id ?? null
      }
      const recordBody = JSON.stringify({
        type: recordType,
        name: fqdn,
        content: params.targetIp,
        ttl: 60,
        proxied: params.proxied
      })
      const upsertRes = await params.fetchImpl(
        existingId
          ? `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records/${existingId}`
          : `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records`,
        {
          method: existingId ? 'PATCH' : 'POST',
          headers,
          body: recordBody,
          redirect: 'error',
          signal: AbortSignal.timeout(12_000)
        }
      )
      if (upsertRes.ok) {
        synced.push(fqdn)
      } else {
        params.warnings.push(
          `Cloudflare DNS upsert for '${fqdn}' returned HTTP ${upsertRes.status}; verify Zone:DNS:Edit token permission.`
        )
      }
    }
  } catch (err) {
    params.warnings.push(
      `Cloudflare DNS auto-sync skipped (${err instanceof Error ? err.message : String(err)}); verify DNS ${recordType} records for ${params.hostnames.join(' & ')} -> ${params.targetIp}.`
    )
  }
  return synced
}

async function verifyResendApiReadiness(params: {
  apiKey: string
  rootDomain: string
  fetchImpl: typeof fetch
  log: (msg: string) => void
  warnings: string[]
}): Promise<boolean> {
  try {
    params.log(`Verifying Resend email API key & sender domain ('${params.rootDomain}')...`)
    const res = await params.fetchImpl('https://api.resend.com/domains', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        Accept: 'application/json'
      },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000)
    })
    if (!res.ok) {
      params.warnings.push(
        `Resend API verification returned HTTP ${res.status}; verify your RESEND_API_KEY in https://resend.com/api-keys.`
      )
      return false
    }
    const body = (await res.json()) as {
      data?: Array<{ name?: string; status?: string }>
    }
    if (
      !isPlaceholderExampleDomain(params.rootDomain) &&
      !isSslipOrMagicIpDomain(params.rootDomain)
    ) {
      const matched = (body.data ?? []).find(
        (d) => d.name?.toLowerCase() === params.rootDomain.toLowerCase()
      )
      if (!matched || matched.status !== 'verified') {
        params.warnings.push(
          `Resend API key is active, but sender domain '${params.rootDomain}' is ${matched ? `currently '${matched.status}'` : 'not yet added'} in Resend (add SPF/DKIM at https://resend.com/domains).`
        )
      }
    }
    return true
  } catch {
    return false
  }
}

async function ensureBetterStackUptimeMonitor(params: {
  apiKey: string
  healthcheckUrl: string
  monitorName: string
  fetchImpl: typeof fetch
  log: (msg: string) => void
  warnings: string[]
}): Promise<boolean> {
  if (isPlaceholderExampleDomain(params.healthcheckUrl)) return false
  try {
    params.log(`Provisioning Better Stack 3-minute HTTPS uptime monitor (${params.healthcheckUrl})...`)
    const res = await params.fetchImpl('https://uptime.betterstack.com/api/v2/monitors', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        monitor_type: 'status',
        url: params.healthcheckUrl,
        pronounceable_name: params.monitorName,
        check_frequency: 180,
        request_timeout: 15,
        recovery_period: 180,
        confirmation_period: 60,
        http_method: 'get',
        expected_status_codes: [200]
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000)
    })
    if (res.ok || res.status === 422) {
      return true
    }
    params.warnings.push(
      `Better Stack monitor creation returned HTTP ${res.status}; check BETTERSTACK_API_KEY permissions.`
    )
    return false
  } catch (err) {
    params.warnings.push(
      `Better Stack monitor auto-creation skipped (${err instanceof Error ? err.message : String(err)}).`
    )
    return false
  }
}

export function buildCoolifyTurnkeyConfigScript(payload: {
  coolifyUrl: string
  appDomain: string
  appOrigin: string
  appPort: number
  projectName: string
  repository: string | null
  isPrivateRepo?: boolean
  useDockerCompose?: boolean
  mainBranch: string
  adminEmail: string
  adminPassword: string
  existingApiToken: string
  existingAppUuid: string
  resendSmtp: {
    enabled: boolean
    host: string
    port: number
    apiKey: string
    fromAddress: string
    fromName: string
  }
  r2Backup: {
    enabled: boolean
    accountId: string
    accessKeyId: string
    secretAccessKey: string
    bucket: string
  }
  envs: Array<{
    key: string
    value: string
    is_preview: boolean
    is_build_time?: boolean
    is_literal?: boolean
    is_shown_once?: boolean
  }>
}): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')
  const phpBootstrapCode = `<?php
$raw = stream_get_contents(STDIN);
$cfg = json_decode($raw, true);
if (!is_array($cfg) || !file_exists('/var/www/html/vendor/autoload.php')) {
    exit(0);
}
try {
    require '/var/www/html/vendor/autoload.php';
    $app = require '/var/www/html/bootstrap/app.php';
    $app->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap();

    $hasCol = function (string $table, string $col): bool {
        try {
            return Illuminate\\Support\\Facades\\Schema::hasColumn($table, $col);
        } catch (\\Throwable $e) {
            return false;
        }
    };

    $fqdnUpdated = false;
    if (class_exists('App\\\\Models\\\\InstanceSettings')) {
        $settings = App\\Models\\InstanceSettings::first() ?? new App\\Models\\InstanceSettings();
        if (!empty($cfg['coolifyUrl']) && str_starts_with($cfg['coolifyUrl'], 'https://') && $hasCol('instance_settings', 'fqdn')) {
            if ($settings->fqdn !== $cfg['coolifyUrl']) {
                $settings->fqdn = $cfg['coolifyUrl'];
                $fqdnUpdated = true;
            }
        }
        if ($hasCol('instance_settings', 'is_api_enabled')) {
            $settings->is_api_enabled = true;
        }
        $smtp = $cfg['resendSmtp'] ?? [];
        if (!empty($smtp['enabled']) && !empty($smtp['apiKey']) && $hasCol('instance_settings', 'smtp_enabled')) {
            $settings->smtp_enabled = true;
            if ($hasCol('instance_settings', 'smtp_host')) $settings->smtp_host = $smtp['host'];
            if ($hasCol('instance_settings', 'smtp_port')) $settings->smtp_port = (int) $smtp['port'];
            if ($hasCol('instance_settings', 'smtp_encryption')) $settings->smtp_encryption = 'tls';
            if ($hasCol('instance_settings', 'smtp_username')) $settings->smtp_username = 'resend';
            if ($hasCol('instance_settings', 'smtp_password')) $settings->smtp_password = $smtp['apiKey'];
            if ($hasCol('instance_settings', 'smtp_from_address')) $settings->smtp_from_address = $smtp['fromAddress'];
            if ($hasCol('instance_settings', 'smtp_from_name')) $settings->smtp_from_name = $smtp['fromName'];
            echo "EGGY_TURNKEY_SMTP=1\\n";
        }
        $settings->save();
        if ($fqdnUpdated && class_exists('App\\\\Actions\\\\Server\\\\StartProxy') && class_exists('App\\\\Models\\\\Server')) {
            try {
                $srv = App\\Models\\Server::orderBy('id')->first();
                if ($srv && class_exists('App\\\\Actions\\\\Proxy\\\\CheckProxy')) {
                    Illuminate\\Support\\Facades\\Artisan::call('optimize:clear');
                }
            } catch (\\Throwable $proxyErr) {
                // Non-fatal across Coolify minor versions
            }
        }
    }

    $user = null;
    if (class_exists('App\\\\Models\\\\User')) {
        $user = App\\Models\\User::orderBy('id')->first();
        if (!$user && !empty($cfg['adminEmail']) && !empty($cfg['adminPassword'])) {
            $user = App\\Models\\User::create([
                'name' => 'Eggy Admin',
                'email' => $cfg['adminEmail'],
                'password' => Illuminate\\Support\\Facades\\Hash::make($cfg['adminPassword']),
            ]);
            if (class_exists('App\\\\Models\\\\Team')) {
                $team = App\\Models\\Team::orderBy('id')->first();
                if ($team && method_exists($user, 'teams') && !$user->teams()->where('team_id', $team->id)->exists()) {
                    $user->teams()->attach($team->id, ['role' => 'owner']);
                }
            }
            echo "EGGY_ADMIN_BOOTSTRAPPED=1\\n";
        } elseif ($user && !empty($user->email)) {
            echo "EGGY_EXISTING_ADMIN_EMAIL=" . $user->email . "\\n";
        }
        if ($user && class_exists('App\\\\Models\\\\InstanceSettings')) {
            $settings = App\\Models\\InstanceSettings::first();
            if ($settings && $hasCol('instance_settings', 'is_registration_enabled')) {
                $settings->is_registration_enabled = false;
                $settings->save();
            }
        }
    }

    $teamId = 0;
    if (class_exists('App\\\\Models\\\\Team')) {
        $firstTeam = App\\Models\\Team::orderBy('id')->first();
        if ($firstTeam) {
            $teamId = $firstTeam->id;
        }
    }

    if (empty($cfg['existingApiToken']) && $user && method_exists($user, 'createToken')) {
        $newTok = $user->createToken('eggy-gitops-auto-deploy', ['read', 'write', 'deploy']);
        if (isset($newTok->accessToken) && $hasCol('personal_access_tokens', 'team_id')) {
            $newTok->accessToken->team_id = $teamId;
            $newTok->accessToken->save();
        }
        if (!empty($newTok->plainTextToken)) {
            echo "EGGY_MINTED_API_TOKEN=" . $newTok->plainTextToken . "\\n";
        }
    }

    if (!empty($cfg['repository']) && !empty($cfg['deployPrivateKey']) && class_exists('App\\\\Models\\\\PrivateKey')) {
        $keyName = 'eggy-github-deploy-' . ($cfg['projectName'] ?? 'app');
        $existingKey = App\\Models\\PrivateKey::where('name', $keyName)->first();
        if (!$existingKey) {
            $pk = new App\\Models\\PrivateKey();
            $pk->name = $keyName;
            $pk->description = 'Read-only GitHub Deploy Key managed by eggy coolify';
            $pk->private_key = $cfg['deployPrivateKey'];
            if ($hasCol('private_keys', 'team_id')) $pk->team_id = $teamId;
            if ($hasCol('private_keys', 'is_git_related')) $pk->is_git_related = true;
            $pk->save();
            if (!empty($pk->uuid)) {
                echo "EGGY_DEPLOY_KEY_UUID=" . $pk->uuid . "\\n";
            }
            if (!empty($cfg['deployPublicKey'])) {
                echo "EGGY_DEPLOY_PUBLIC_KEY=" . $cfg['deployPublicKey'] . "\\n";
            }
        } elseif (!empty($existingKey->uuid)) {
            echo "EGGY_DEPLOY_KEY_UUID=" . $existingKey->uuid . "\\n";
        }
    }

    $r2 = $cfg['r2Backup'] ?? [];
    if (!empty($r2['enabled']) && !empty($r2['accountId']) && !empty($r2['accessKeyId']) && !empty($r2['secretAccessKey']) && !empty($r2['bucket']) && class_exists('App\\\\Models\\\\S3Storage')) {
        $endpoint = 'https://' . $r2['accountId'] . '.r2.cloudflarestorage.com';
        $storage = App\\Models\\S3Storage::where('endpoint', $endpoint)->where('bucket', $r2['bucket'])->first() ?? new App\\Models\\S3Storage();
        $storage->name = 'Cloudflare R2 Off-Server Backup';
        $storage->description = 'Provisioned automatically by eggy coolify (zero egress)';
        $storage->endpoint = $endpoint;
        $storage->bucket = $r2['bucket'];
        $storage->region = 'auto';
        $storage->key = $r2['accessKeyId'];
        $storage->secret = $r2['secretAccessKey'];
        if ($hasCol('s3_storages', 'team_id')) $storage->team_id = $teamId;
        if ($hasCol('s3_storages', 'is_usable')) $storage->is_usable = true;
        $storage->save();
        echo "EGGY_TURNKEY_R2_S3=1\\n";

        if (class_exists('App\\\\Models\\\\ScheduledDatabaseBackup') && class_exists('App\\\\Models\\\\StandalonePostgresql')) {
            $pgDbs = App\\Models\\StandalonePostgresql::all();
            foreach ($pgDbs as $pgDb) {
                $sched = App\\Models\\ScheduledDatabaseBackup::where('database_id', $pgDb->id)
                    ->where('database_type', get_class($pgDb))
                    ->first() ?? new App\\Models\\ScheduledDatabaseBackup();
                $sched->enabled = true;
                $sched->frequency = '0 2 * * *';
                $sched->save_s3 = true;
                $sched->s3_storage_id = $storage->id;
                $sched->database_id = $pgDb->id;
                $sched->database_type = get_class($pgDb);
                if ($hasCol('scheduled_database_backups', 'team_id')) $sched->team_id = $teamId;
                if ($hasCol('scheduled_database_backups', 'number_of_backups_locally')) $sched->number_of_backups_locally = 3;
                $sched->save();
            }
            echo "EGGY_TURNKEY_R2_SCHEDULE=1\\n";
        }
    }
} catch (\\Throwable $e) {
    fwrite(STDERR, "[eggy-coolify] container bootstrap notice: " . $e->getMessage() . "\\n");
}
`
  const phpCodeB64 = Buffer.from(phpBootstrapCode, 'utf8').toString('base64')

  return `#!/usr/bin/env bash
set -euo pipefail
DATA=$(printf '%s' "${payloadB64}" | base64 -d)
TOK=$(printf '%s' "$DATA" | jq -r '.existingApiToken // ""')
UUID=$(printf '%s' "$DATA" | jq -r '.existingAppUuid // ""')
BRANCH=$(printf '%s' "$DATA" | jq -r '.mainBranch')
REPO=$(printf '%s' "$DATA" | jq -r '.repository // ""')
IS_PRIVATE_REPO=$(printf '%s' "$DATA" | jq -r 'if .isPrivateRepo then "1" else "0" end')
USE_COMPOSE=$(printf '%s' "$DATA" | jq -r 'if .useDockerCompose then "1" else "0" end')
COOLIFY_PUBLIC_URL=$(printf '%s' "$DATA" | jq -r '.coolifyUrl // ""')
PROJECT_NAME=$(printf '%s' "$DATA" | jq -r '.projectName')
APP_ORIGIN=$(printf '%s' "$DATA" | jq -r '.appOrigin')
APP_PORT=$(printf '%s' "$DATA" | jq -r '.appPort')
DEPLOY_KEY_UUID=""

if [ -n "$REPO" ] && command -v ssh-keygen >/dev/null 2>&1; then
  TMP_DK_DIR=$(mktemp -d)
  chmod 700 "$TMP_DK_DIR"
  if ssh-keygen -t ed25519 -a 64 -N "" -C "eggy-coolify-deploy@\${PROJECT_NAME}" -f "$TMP_DK_DIR/id_ed25519" -q 2>/dev/null; then
    DK_PRIV=$(cat "$TMP_DK_DIR/id_ed25519")
    DK_PUB=$(tr -d '\\r\\n' < "$TMP_DK_DIR/id_ed25519.pub")
    DATA=$(printf '%s' "$DATA" | jq -c --arg priv "$DK_PRIV" --arg pub "$DK_PUB" '. + {deployPrivateKey: $priv, deployPublicKey: $pub}')
    unset DK_PRIV DK_PUB
  fi
  rm -rf "$TMP_DK_DIR"
fi

coolify_escape_cfg() {
  printf '%s' "$1" | tr -d '\\r\\n' | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g'
}

coolify_get() {
  local endpoint="$1"
  local safe_tok
  safe_tok=$(coolify_escape_cfg "$TOK")
  printf 'header = "Authorization: Bearer %s"\\nheader = "Accept: application/json"\\n' "$safe_tok" | \\
    curl -fsS --max-time 15 --config - "$endpoint" 2>/dev/null
}

coolify_write() {
  local method="$1"
  local endpoint="$2"
  local body_json="$3"
  local tmp_payload
  local safe_tok
  safe_tok=$(coolify_escape_cfg "$TOK")
  tmp_payload=$(mktemp)
  chmod 600 "$tmp_payload"
  printf '%s' "$body_json" > "$tmp_payload"
  local resp=""
  if resp=$(printf 'header = "Authorization: Bearer %s"\\nheader = "Accept: application/json"\\nheader = "Content-Type: application/json"\\n' "$safe_tok" | \\
    curl -fsS --max-time 20 -X "$method" --data-binary "@\${tmp_payload}" --config - "$endpoint" 2>/dev/null); then
    rm -f "$tmp_payload"
    printf '%s' "$resp"
    return 0
  fi
  rm -f "$tmp_payload"
  return 1
}

if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' 2>/dev/null | grep -qx 'coolify'; then
  PHP_CODE=$(printf '%s' "${phpCodeB64}" | base64 -d)
  PHP_OUT=$(printf '%s' "$DATA" | docker exec -i coolify php -r "$PHP_CODE" 2>/dev/null || true)
  unset PHP_CODE
  if [ -n "$PHP_OUT" ]; then
    printf '%s\\n' "$PHP_OUT"
    MINTED_TOK=$(printf '%s\\n' "$PHP_OUT" | sed -n 's/^EGGY_MINTED_API_TOKEN=//p' | head -n 1)
    if [ -z "$TOK" ] && [ -n "$MINTED_TOK" ]; then
      TOK="$MINTED_TOK"
    fi
    DEPLOY_KEY_UUID=$(printf '%s\\n' "$PHP_OUT" | sed -n 's/^EGGY_DEPLOY_KEY_UUID=//p' | head -n 1)
    unset MINTED_TOK PHP_OUT
  fi
fi

if [ -n "$TOK" ] && [ -z "$UUID" ] && [ -n "$REPO" ]; then
  EXISTING_APPS=$(coolify_get "http://127.0.0.1:8000/api/v1/applications" || echo "[]")
  FOUND_UUID=$(printf '%s' "$EXISTING_APPS" | jq -r --arg repo "$REPO" --arg fqdn "$APP_ORIGIN" 'def norm_repo: ascii_downcase | gsub(" "; "") | ltrimstr("https://github.com/") | ltrimstr("http://github.com/") | ltrimstr("ssh://git@github.com/") | ltrimstr("git@github.com:") | rtrimstr("/") | rtrimstr(".git") | ltrimstr("/") | rtrimstr("/"); def norm_url: ascii_downcase | gsub(" "; "") | rtrimstr("/"); .[] | select(((($repo | norm_repo) != "") and ((.git_repository // "" | norm_repo) == ($repo | norm_repo))) or ((($fqdn | norm_url) != "") and ((.fqdn // "" | split(",") | map(norm_url) | index($fqdn | norm_url)) != null))) | .uuid' 2>/dev/null | head -n 1 || echo "")
  if [ -n "$FOUND_UUID" ] && [ "$FOUND_UUID" != "null" ]; then
    UUID="$FOUND_UUID"
  else
    SERVERS_JSON=$(coolify_get "http://127.0.0.1:8000/api/v1/servers" || echo "[]")
    SERVER_UUID=$(printf '%s' "$SERVERS_JSON" | jq -r '.[0].uuid // ""' 2>/dev/null || echo "")
    PROJECTS_JSON=$(coolify_get "http://127.0.0.1:8000/api/v1/projects" || echo "[]")
    PROJECT_UUID=$(printf '%s' "$PROJECTS_JSON" | jq -r --arg name "$PROJECT_NAME" '(.[] | select(.name == $name) | .uuid) // .[0].uuid // ""' 2>/dev/null || echo "")
    if [ -z "$PROJECT_UUID" ]; then
      PROJ_PAYLOAD=$(jq -nc --arg name "$PROJECT_NAME" '{name: $name, description: "Managed by Eggy GitOps"}')
      NEW_PROJ=$(coolify_write "POST" "http://127.0.0.1:8000/api/v1/projects" "$PROJ_PAYLOAD" || echo "{}")
      PROJECT_UUID=$(printf '%s' "$NEW_PROJ" | jq -r '.uuid // ""' 2>/dev/null || echo "")
    fi
    if [ -n "$SERVER_UUID" ] && [ -n "$PROJECT_UUID" ]; then
      CREATED_APP="{}"
      if [ "$USE_COMPOSE" = "1" ]; then
        COMPOSE_PAYLOAD=$(jq -nc \\
          --arg project_uuid "$PROJECT_UUID" \\
          --arg server_uuid "$SERVER_UUID" \\
          --arg git_repository "$(if [ "$IS_PRIVATE_REPO" = "1" ] && [ -n "$DEPLOY_KEY_UUID" ]; then printf 'git@github.com:%s.git' "$REPO"; else printf 'https://github.com/%s.git' "$REPO"; fi)" \\
          --arg git_branch "$BRANCH" \\
          --arg domains "$APP_ORIGIN" \\
          --arg name "$PROJECT_NAME" \\
          --arg pk_uuid "$DEPLOY_KEY_UUID" \\
          '{project_uuid: $project_uuid, server_uuid: $server_uuid, environment_name: "production", git_repository: $git_repository, git_branch: $git_branch, build_pack: "dockercompose", docker_compose_location: "/coolify.compose.yaml", domains: $domains, name: $name, instant_deploy: false} + (if $pk_uuid != "" then {private_key_uuid: $pk_uuid} else {} end)')
        CREATED_APP=$(coolify_write "POST" "http://127.0.0.1:8000/api/v1/applications/dockercompose" "$COMPOSE_PAYLOAD" || echo "{}")
      fi
      NEW_UUID=$(printf '%s' "$CREATED_APP" | jq -r '.uuid // ""' 2>/dev/null || echo "")
      if { [ -z "$NEW_UUID" ] || [ "$NEW_UUID" = "null" ]; } && [ "$IS_PRIVATE_REPO" = "1" ] && [ -n "$DEPLOY_KEY_UUID" ]; then
        PRIV_PAYLOAD=$(jq -nc \\
          --arg project_uuid "$PROJECT_UUID" \\
          --arg server_uuid "$SERVER_UUID" \\
          --arg private_key_uuid "$DEPLOY_KEY_UUID" \\
          --arg git_repository "git@github.com:\${REPO}.git" \\
          --arg git_branch "$BRANCH" \\
          --arg ports_exposes "$APP_PORT" \\
          --arg domains "$APP_ORIGIN" \\
          --arg name "$PROJECT_NAME" \\
          '{project_uuid: $project_uuid, server_uuid: $server_uuid, environment_name: "production", private_key_uuid: $private_key_uuid, git_repository: $git_repository, git_branch: $git_branch, build_pack: "dockerfile", ports_exposes: $ports_exposes, domains: $domains, name: $name, instant_deploy: false}')
        CREATED_APP=$(coolify_write "POST" "http://127.0.0.1:8000/api/v1/applications/private-deploy-key" "$PRIV_PAYLOAD" || echo "{}")
        NEW_UUID=$(printf '%s' "$CREATED_APP" | jq -r '.uuid // ""' 2>/dev/null || echo "")
      fi
      if [ -z "$NEW_UUID" ] || [ "$NEW_UUID" = "null" ]; then
        CREATE_PAYLOAD=$(jq -nc \\
          --arg project_uuid "$PROJECT_UUID" \\
          --arg server_uuid "$SERVER_UUID" \\
          --arg git_repository "https://github.com/\${REPO}.git" \\
          --arg git_branch "$BRANCH" \\
          --arg ports_exposes "$APP_PORT" \\
          --arg domains "$APP_ORIGIN" \\
          --arg name "$PROJECT_NAME" \\
          '{project_uuid: $project_uuid, server_uuid: $server_uuid, environment_name: "production", git_repository: $git_repository, git_branch: $git_branch, build_pack: "dockerfile", ports_exposes: $ports_exposes, domains: $domains, name: $name, instant_deploy: false}')
        CREATED_APP=$(coolify_write "POST" "http://127.0.0.1:8000/api/v1/applications/public" "$CREATE_PAYLOAD" || echo "{}")
        NEW_UUID=$(printf '%s' "$CREATED_APP" | jq -r '.uuid // ""' 2>/dev/null || echo "")
      fi
      if [ -n "$NEW_UUID" ] && [ "$NEW_UUID" != "null" ]; then
        UUID="$NEW_UUID"
      fi
    fi
  fi
  if [ -n "$UUID" ]; then
    printf 'EGGY_MINTED_APP_UUID=%s\\n' "$UUID"
  fi
fi

if [ -n "$TOK" ] && [ -n "$UUID" ]; then
  PATCH_APP_PAYLOAD=$(jq -nc --arg git_branch "$BRANCH" --arg domains "$APP_ORIGIN" '{git_branch: $git_branch, domains: $domains}')
  coolify_write "PATCH" "http://127.0.0.1:8000/api/v1/applications/\${UUID}" "$PATCH_APP_PAYLOAD" >/dev/null 2>&1 || true
  printf '%s' "$DATA" | jq -c '.envs[]' | while read -r item; do
    if ! coolify_write "POST" "http://127.0.0.1:8000/api/v1/applications/\${UUID}/envs" "$item" >/dev/null 2>&1; then
      if ! coolify_write "PATCH" "http://127.0.0.1:8000/api/v1/applications/\${UUID}/envs" "$item" >/dev/null 2>&1; then
        fallback_item=$(printf '%s' "$item" | jq -c 'del(.is_shown_once)' 2>/dev/null || printf '%s' "$item")
        coolify_write "POST" "http://127.0.0.1:8000/api/v1/applications/\${UUID}/envs" "$fallback_item" >/dev/null 2>&1 || \\
          coolify_write "PATCH" "http://127.0.0.1:8000/api/v1/applications/\${UUID}/envs" "$fallback_item" >/dev/null 2>&1 || true
      fi
    fi
  done
  printf 'EGGY_TURNKEY_API_SYNCED=1\\n'
fi

if printf '%s' "$COOLIFY_PUBLIC_URL" | grep -q '^https://'; then
  HTTPS_READY=0
  for _ in 1 2 3 4 5; do
    if curl -fsS --max-time 4 "\${COOLIFY_PUBLIC_URL}/up" >/dev/null 2>&1 || curl -fsS --max-time 4 "$COOLIFY_PUBLIC_URL" >/dev/null 2>&1; then
      HTTPS_READY=1
      break
    fi
    sleep 3
  done
  if [ "$HTTPS_READY" -eq 1 ]; then
    printf 'EGGY_HTTPS_READY=1\\n'
  else
    printf 'EGGY_HTTPS_DNS_PENDING=1\\n'
  fi
fi

unset TOK DATA
`
}

async function destroyProvisionedCloudVmBestEffort(params: {
  provider: CoolifyCloudProvider
  resourceId: number | string | null | undefined
  env: NodeJS.ProcessEnv
  fetchImpl: typeof fetch
  log: (msg: string) => void
}): Promise<boolean> {
  if (!params.resourceId) return false
  const endpoint =
    params.provider === 'digitalocean' && params.env.DIGITALOCEAN_ACCESS_TOKEN?.trim()
      ? {
          url: `https://api.digitalocean.com/v2/droplets/${encodeURIComponent(String(params.resourceId))}`,
          token: params.env.DIGITALOCEAN_ACCESS_TOKEN.trim(),
          label: 'DigitalOcean Droplet'
        }
      : params.provider === 'hetzner' && params.env.HCLOUD_TOKEN?.trim()
        ? {
            url: `https://api.hetzner.cloud/v1/servers/${encodeURIComponent(String(params.resourceId))}`,
            token: params.env.HCLOUD_TOKEN.trim(),
            label: 'Hetzner Cloud server'
          }
        : null
  if (!endpoint) return false
  try {
    params.log(`Cleaning up unbootstrapped ${endpoint.label} #${params.resourceId} after bootstrap failure...`)
    const res = await params.fetchImpl(endpoint.url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${endpoint.token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000)
    })
    return res.ok || res.status === 204
  } catch {
    return false
  }
}

async function provisionCloudVmInstance(params: {
  provider: CoolifyCloudProvider
  instanceName: string
  region: string
  instanceType: string
  sshPublicKey: string
  sshPublicKeyPath: string
  cloudInitYaml: string
  cloudInitPath: string
  ingress: CoolifyIngressMode
  sshPort: number
  cwd: string
  env: NodeJS.ProcessEnv
  exec: ExecRunner
  fetchImpl: typeof fetch
  log: (msg: string) => void
}): Promise<{ ip: string; method: 'rest-api' | 'cloud-cli'; resourceId?: number | null }> {
  const { provider, instanceName, region, instanceType, sshPublicKey, cloudInitYaml, fetchImpl, env, exec, cwd, log } = params

  if (provider === 'digitalocean' && env.DIGITALOCEAN_ACCESS_TOKEN?.trim()) {
    log(`Provisioning DigitalOcean Droplet '${instanceName}' (${region}, ${instanceType}) via DigitalOcean HTTPS API v2...`)
    const token = env.DIGITALOCEAN_ACCESS_TOKEN.trim()
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    }
    const keyRes = await fetchImpl('https://api.digitalocean.com/v2/account/keys', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: `${instanceName}-ed25519`, public_key: sshPublicKey }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000)
    })
    let sshKeyIdOrFp: number | string | null = null
    if (keyRes.ok) {
      const keyJson = (await keyRes.json()) as { ssh_key?: { id?: number; fingerprint?: string } }
      sshKeyIdOrFp = keyJson.ssh_key?.id ?? keyJson.ssh_key?.fingerprint ?? null
    }

    const dropRes = await fetchImpl('https://api.digitalocean.com/v2/droplets', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: instanceName,
        region,
        size: instanceType,
        image: 'ubuntu-24-04-x64',
        ...(sshKeyIdOrFp ? { ssh_keys: [sshKeyIdOrFp] } : {}),
        user_data: cloudInitYaml,
        ipv6: true,
        monitoring: true
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000)
    })
    if (!dropRes.ok) {
      throw new CliError(`DigitalOcean Droplet creation failed (HTTP ${dropRes.status}).`)
    }
    const dropData = (await dropRes.json()) as {
      droplet?: { id?: number; networks?: { v4?: Array<{ ip_address?: string; type?: string }> } }
    }
    const dropletId = dropData.droplet?.id ?? null
    const immediateIp = dropData.droplet?.networks?.v4?.find((n) => n.type === 'public')?.ip_address
    if (immediateIp) {
      return { ip: immediateIp, method: 'rest-api', resourceId: dropletId }
    }
    if (!dropletId) {
      throw new CliError('DigitalOcean API response did not include droplet ID.')
    }
    for (let i = 0; i < 15; i += 1) {
      await new Promise((r) => setTimeout(r, 2000))
      const pollRes = await fetchImpl(`https://api.digitalocean.com/v2/droplets/${dropletId}`, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000)
      })
      if (pollRes.ok) {
        const pollJson = (await pollRes.json()) as {
          droplet?: { networks?: { v4?: Array<{ ip_address?: string; type?: string }> } }
        }
        const pubIp = pollJson.droplet?.networks?.v4?.find((n) => n.type === 'public')?.ip_address
        if (pubIp) return { ip: pubIp, method: 'rest-api', resourceId: dropletId }
      }
    }
    await destroyProvisionedCloudVmBestEffort({
      provider,
      resourceId: dropletId,
      env,
      fetchImpl,
      log
    })
    throw new CliError('Timed out waiting for DigitalOcean Droplet public IPv4 assignment.')
  }

  if (provider === 'hetzner' && env.HCLOUD_TOKEN?.trim()) {
    log(`Provisioning Hetzner Cloud server '${instanceName}' (${region}, ${instanceType}) via Hetzner HTTPS API v1...`)
    const token = env.HCLOUD_TOKEN.trim()
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    }
    const keyRes = await fetchImpl('https://api.hetzner.cloud/v1/ssh_keys', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: `${instanceName}-ed25519`, public_key: sshPublicKey }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000)
    })
    let keyId: number | null = null
    if (keyRes.ok) {
      const kj = (await keyRes.json()) as { ssh_key?: { id?: number } }
      keyId = kj.ssh_key?.id ?? null
    }
    const srvRes = await fetchImpl('https://api.hetzner.cloud/v1/servers', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: instanceName,
        server_type: instanceType,
        location: region,
        image: 'ubuntu-24.04',
        ...(keyId ? { ssh_keys: [keyId] } : {}),
        user_data: cloudInitYaml
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000)
    })
    if (!srvRes.ok) {
      throw new CliError(`Hetzner Cloud server creation failed (HTTP ${srvRes.status}).`)
    }
    const srvJson = (await srvRes.json()) as {
      server?: { id?: number; public_net?: { ipv4?: { ip?: string } } }
    }
    const ip = srvJson.server?.public_net?.ipv4?.ip
    if (!ip) {
      await destroyProvisionedCloudVmBestEffort({
        provider,
        resourceId: srvJson.server?.id ?? null,
        env,
        fetchImpl,
        log
      })
      throw new CliError('Hetzner Cloud API response did not include a public IPv4 address.')
    }
    return { ip, method: 'rest-api', resourceId: srvJson.server?.id ?? null }
  }

  // Fallback to executing the audited provider CLI script (gcloud, aws, az, doctl, hcloud)
  const scriptContent = buildCloudProvisioningScript({
    provider,
    instanceName,
    region,
    instanceType,
    cloudInitPath: params.cloudInitPath,
    sshPublicKeyPath: params.sshPublicKeyPath,
    ingress: params.ingress,
    sshPort: params.sshPort
  })
  log(`Provisioning '${instanceName}' on ${provider} (${region}, ${instanceType}) via official cloud CLI...`)
  const cliOut = exec('bash', ['-s'], {
    cwd,
    env: stripNonCloudProviderSecretsFromEnv(env),
    input: scriptContent,
    timeoutMs: 300_000
  })
  const ipv4Match = cliOut
    .trim()
    .split(/\s+/)
    .reverse()
    .find((tok) => IPV4_RE.test(tok))
  if (!ipv4Match) {
    throw new CliError(
      `Cloud CLI completed for '${provider}', but no public IPv4 address was detected in output. Pass '--host <ip>' manually.`
    )
  }
  return { ip: ipv4Match, method: 'cloud-cli' }
}

const NON_CLOUD_CLI_SECRET_ENV_KEYS = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'EGGY_TOKEN',
  'NPM_TOKEN',
  'VERCEL_TOKEN',
  'SLACK_BOT_TOKEN',
  'COOLIFY_API_TOKEN',
  'SUPABASE_ACCESS_TOKEN',
  'NEON_API_KEY',
  'RESEND_API_KEY',
  'STRIPE_SECRET_KEY',
  'POLAR_ACCESS_TOKEN',
  'AUTH_SECRET',
  'ENCRYPTION_MASTER_KEY'
] as const

export function stripNonCloudProviderSecretsFromEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const cleanEnv: NodeJS.ProcessEnv = { ...baseEnv }
  for (const key of NON_CLOUD_CLI_SECRET_ENV_KEYS) {
    delete cleanEnv[key]
  }
  return cleanEnv
}

export function parsePreflightOutput(rawOutput: string): CoolifyServerPreflight {
  const lines = rawOutput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const kv = new Map<string, string>()
  for (const line of lines) {
    const idx = line.indexOf('=')
    if (idx > 0) {
      kv.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim())
    }
  }

  return {
    reachable: kv.get('EGGY_SSH_OK') === '1',
    osKernel: kv.get('KERNEL') || 'Linux',
    architecture: kv.get('ARCH') || 'x86_64',
    distroId: (kv.get('DISTRO_ID') || 'linux').toLowerCase(),
    distroVersion: kv.get('DISTRO_VER') || '',
    hasRootOrSudo: kv.get('HAS_SUDO') === '1',
    totalRamMb: Math.max(0, Number(kv.get('RAM_MB') || '0') || 0),
    freeDiskGb: Math.max(0, Number(kv.get('DISK_GB') || '0') || 0),
    coolifyAlreadyInstalled: kv.get('COOLIFY_INSTALLED') === '1',
    tailscaleIpv4: kv.get('TAILSCALE_IP') || null
  }
}

export async function runCoolifyWorkflow(
  options: CoolifyWorkflowOptions = {}
): Promise<CoolifyWorkflowResult> {
  const cwd = resolve(options.cwd ?? process.cwd())
  const home = options.homeDirectory ?? homedir()
  const sshDir = options.sshDir ?? join(home, '.ssh')
  const env = options.env ?? process.env
  const safeLocalSubprocessEnv = buildSanitizedLocalSubprocessEnv(env)
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const warnings: string[] = []

  const explicitValidatedCoolifyUrl = options.coolifyUrl?.trim()
    ? validateCoolifyUrl(options.coolifyUrl)
    : env.COOLIFY_URL?.trim()
      ? validateCoolifyUrl(env.COOLIFY_URL)
      : undefined

  const localMeta = readLocalEggyJsonMetadata(cwd)
  const mainBranch = validateCoolifyBranchName(options.mainBranch?.trim() || localMeta.mainBranch)

  // Resolve GitHub repository (<owner>/<repo>) if inside a git repo
  let repository: string | null = options.repo?.trim()
    ? validateCoolifyRepoSlug(options.repo)
    : null
  if (!repository) {
    try {
      const originUrl = exec('git', ['remote', 'get-url', 'origin'], {
        cwd,
        env: safeLocalSubprocessEnv
      }).trim()
      const parsedRepo = parseGitHubRepoFromRemoteUrl(originUrl)
      if (parsedRepo) {
        repository = validateCoolifyRepoSlug(`${parsedRepo.owner}/${parsedRepo.repo}`)
      }
    } catch {
      repository = null
    }
  }
  const defaultAppSlug = repository ? repository.split('/')[1] || 'eggy-app' : 'eggy-app'

  // 1. Collect Cloud Provider (Free-First ranked) & all required server/stack inputs
  const prompter = options.prompter
  const canPrompt = Boolean(prompter && !options.yes)
  const fetchFn = options.fetchImpl ?? globalThis.fetch

  let rawCloudProvider = options.cloudProvider?.trim() || env.COOLIFY_CLOUD_PROVIDER?.trim() || ''
  if (!rawCloudProvider) {
    if (options.provisionVm && canPrompt && prompter) {
      rawCloudProvider = await prompter.askChoice({
        label:
          'Coolify 1-token auto-provision cloud provider (DigitalOcean or Hetzner Cloud)',
        choices: COOLIFY_AUTO_PROVISION_PROVIDERS,
        defaultValue: 'digitalocean'
      })
    } else if (!options.provisionVm) {
      rawCloudProvider = 'custom-server'
    }
  }
  let cloudProvider: CoolifyCloudProvider
  try {
    cloudProvider = normalizeCoolifyCloudProvider(
      rawCloudProvider,
      options.host ? 'custom-server' : 'google-cloud'
    )
  } catch (err) {
    throw new CliError(err instanceof Error ? err.message : String(err))
  }
  const cloudPreset = getCoolifyCloudProviderPreset(cloudProvider)
  const cloudRegion = options.region?.trim() || cloudPreset.defaultRegion
  if (!CLOUD_SLUG_RE.test(cloudRegion)) {
    throw new CliError(
      `Invalid cloud region '${cloudRegion}'. Expected 1-64 alphanumeric, '.', '_', ':', '/', or '-' characters.`
    )
  }
  const cloudInstanceType = options.instanceType?.trim() || cloudPreset.defaultInstanceType
  if (!CLOUD_SLUG_RE.test(cloudInstanceType)) {
    throw new CliError(
      `Invalid cloud instance type '${cloudInstanceType}'. Expected 1-64 alphanumeric, '.', '_', ':', '/', or '-' characters.`
    )
  }
  const cloudInstanceName = options.instanceName?.trim() || `${defaultAppSlug}-coolify`
  if (!CLOUD_INSTANCE_NAME_RE.test(cloudInstanceName)) {
    throw new CliError(
      `Invalid cloud instance name '${cloudInstanceName}'. Expected 1-63 alphanumeric, '.', '_', or '-' characters starting with an alphanumeric character.`
    )
  }
  const shouldProvisionVm = Boolean(options.provisionVm && cloudProvider !== 'custom-server')

  let rawHost = options.host?.trim() || env.COOLIFY_SSH_HOST?.trim() || ''
  if (!rawHost && !options.scaffoldOnly && !shouldProvisionVm) {
    if (canPrompt && prompter) {
      rawHost = await prompter.askText({
        label: 'Coolify server IP or hostname (IPv4 / IPv6 / Tailscale MagicDNS / FQDN)',
        required: true,
        validate: validateCoolifyHostInput
      })
    } else if (options.dryRun) {
      rawHost = '203.0.113.10'
    } else {
      throw new CliError(
        `Missing server IP or hostname. Run 'eggy coolify' interactively, pass '--host <ip-or-fqdn>', or pass '--provider ${cloudProvider} --provision-vm' to create a new VM automatically.`
      )
    }
  }
  let host =
    (options.scaffoldOnly || shouldProvisionVm) && !rawHost
      ? '127.0.0.1'
      : validateCoolifyHostInput(rawHost)

  const defaultSshUser = shouldProvisionVm
    ? resolveDefaultCloudVmSshUser(cloudProvider)
    : 'root'
  let rawUser = options.user?.trim() || env.COOLIFY_SSH_USER?.trim() || ''
  if (!rawUser && canPrompt && prompter && !options.scaffoldOnly) {
    rawUser = await prompter.askText({
      label: 'SSH username (root or passwordless sudo user)',
      defaultValue: defaultSshUser,
      validate: validateCoolifySshUser
    })
  }
  const user = validateCoolifySshUser(rawUser || defaultSshUser)

  let rawPort: number | string | undefined = options.port ?? env.COOLIFY_SSH_PORT
  if (rawPort === undefined && canPrompt && prompter && !options.scaffoldOnly) {
    rawPort = await prompter.askText({
      label: 'SSH port',
      defaultValue: '22',
      validate: (v) => String(validateCoolifyPort(v, 'SSH port', 22))
    })
  }
  const port = validateCoolifyPort(rawPort, 'SSH port', 22)
  const appPort = validateCoolifyPort(options.appPort, 'application container port', 3000)

  const detectedKey = discoverDefaultSshPrivateKeyPath(sshDir)
  const fallbackGeneratedKeyPath = join(sshDir, 'id_ed25519_eggy_coolify')
  let rawKeyPath = options.sshKeyPath?.trim() || env.COOLIFY_SSH_KEY_PATH?.trim() || ''
  let shouldGenerateKey = Boolean(options.generateSshKey)

  if (!rawKeyPath && !options.scaffoldOnly) {
    if (canPrompt && prompter) {
      const authMethod = await prompter.askChoice({
        label: 'SSH key authentication mode (passwords disabled for zero-trust security)',
        choices: ['existing-ssh-key', 'generate-ed25519-key'] as const,
        defaultValue: detectedKey ? 'existing-ssh-key' : 'generate-ed25519-key'
      })
      if (authMethod === 'generate-ed25519-key') {
        shouldGenerateKey = true
        rawKeyPath = await prompter.askText({
          label: 'Path for new Ed25519 SSH private key',
          defaultValue: fallbackGeneratedKeyPath
        })
      } else {
        rawKeyPath = await prompter.askText({
          label: 'Path to SSH private key (Ed25519 recommended)',
          defaultValue: detectedKey ?? join(sshDir, 'id_ed25519'),
          required: true
        })
      }
    } else {
      rawKeyPath = detectedKey ?? fallbackGeneratedKeyPath
    }
  } else if (!rawKeyPath) {
    rawKeyPath = detectedKey ?? fallbackGeneratedKeyPath
  }

  const hostFingerprint = validateCoolifyHostFingerprint(options.hostFingerprint)

  let rawNetMode = options.networkSecurity
  if (!rawNetMode && canPrompt && prompter) {
    rawNetMode = await prompter.askChoice({
      label: 'Zero-Trust control-plane network security',
      choices: COOLIFY_NETWORK_SECURITY_MODES,
      defaultValue: 'tailscale'
    })
  }
  const networkSecurity = assertEnumChoice(
    rawNetMode,
    COOLIFY_NETWORK_SECURITY_MODES,
    'tailscale',
    'network security mode'
  )

  let rawIngress = options.ingress
  if (!rawIngress && canPrompt && prompter) {
    rawIngress = await prompter.askChoice({
      label: 'Public HTTPS ingress architecture (traefik = Let\'s Encrypt 80/443, cloudflare-tunnel = 0 open inbound ports)',
      choices: COOLIFY_INGRESS_MODES,
      defaultValue: 'traefik'
    })
  }
  const ingress = assertEnumChoice(
    rawIngress,
    COOLIFY_INGRESS_MODES,
    'traefik',
    'ingress mode'
  )

  let rawUserDomain = options.userDomain?.trim() || env.COOLIFY_USER_DOMAIN?.trim() || ''
  if (
    !rawUserDomain &&
    !options.appDomain?.trim() &&
    !env.COOLIFY_APP_DOMAIN?.trim() &&
    canPrompt &&
    prompter
  ) {
    rawUserDomain = await prompter.askText({
      label:
        'Your custom domain (e.g. mydomain.com — auto-configures https://coolify.<domain> & https://app.<domain>)',
      defaultValue: '',
      placeholder:
        ingress === 'traefik'
          ? 'leave blank if you have no domain — auto-provisions free https://app.<ip-with-dashes>.sslip.io 4-env HTTPS'
          : 'leave blank if you have no domain yet'
    })
  }
  const cleanedUserDomainInput = rawUserDomain.trim()
  const userDomain =
    cleanedUserDomainInput &&
    cleanedUserDomainInput.toLowerCase() !== 'none' &&
    !isPlaceholderExampleDomain(cleanedUserDomainInput)
      ? normalizeUserRootDomain(cleanedUserDomainInput)
      : null

  const initialSslipRoot =
    !userDomain && ingress === 'traefik' ? buildSslipRootDomain(host) : null

  const rawExplicitAppDomain = options.appDomain?.trim() || env.COOLIFY_APP_DOMAIN?.trim() || ''
  const defaultAppDomain = userDomain
    ? `app.${userDomain}`
    : initialSslipRoot
      ? `app.${initialSslipRoot}`
      : `${defaultAppSlug}.example.com`
  let rawAppDomain = rawExplicitAppDomain
  if (!rawAppDomain && canPrompt && prompter) {
    rawAppDomain = await prompter.askText({
      label: 'Production application domain (e.g. app.example.com)',
      defaultValue: defaultAppDomain,
      required: true,
      validate: (v) => validateCoolifyDomain(v, 'application domain')
    })
  }
  let appDomain =
    isPlaceholderExampleDomain(rawAppDomain) && initialSslipRoot
      ? `app.${initialSslipRoot}`
      : validateCoolifyDomain(rawAppDomain || defaultAppDomain, 'application domain')
  const hasExplicitRealAppDomain =
    !isPlaceholderExampleDomain(appDomain) && !isSslipOrMagicIpDomain(appDomain)

  let effectiveRootDomain = userDomain ?? deriveRootDomain(appDomain)
  const rawExplicitCoolifyDomain =
    options.coolifyDomain?.trim() || env.COOLIFY_DASHBOARD_DOMAIN?.trim() || ''
  let explicitlyDisabledCoolifyDomain = rawExplicitCoolifyDomain.toLowerCase() === 'none'
  let rawCoolifyDomain = rawExplicitCoolifyDomain
  if (!rawCoolifyDomain && canPrompt && prompter) {
    const defaultCoolifyPromptDomain = !isPlaceholderExampleDomain(appDomain)
      ? `coolify.${effectiveRootDomain}`
      : ''
    rawCoolifyDomain = await prompter.askText({
      label: 'Coolify dashboard HTTPS domain (leave blank for private Tailscale-only :8000 access)',
      defaultValue: defaultCoolifyPromptDomain,
      placeholder: "type 'none' for private Tailscale/SSH-tunnel :8000 access"
    })
    if (rawCoolifyDomain.trim().toLowerCase() === 'none') {
      explicitlyDisabledCoolifyDomain = true
    }
  } else if (!rawCoolifyDomain && userDomain) {
    rawCoolifyDomain = `coolify.${userDomain}`
  } else if (
    !rawCoolifyDomain &&
    initialSslipRoot &&
    !hasExplicitRealAppDomain &&
    !explicitlyDisabledCoolifyDomain
  ) {
    rawCoolifyDomain = `coolify.${initialSslipRoot}`
  }
  const normalizedCoolifyDomainFlag = rawCoolifyDomain.trim().toLowerCase()
  let coolifyDomain =
    normalizedCoolifyDomainFlag &&
    normalizedCoolifyDomainFlag !== 'none' &&
    !isPlaceholderExampleDomain(rawCoolifyDomain)
      ? validateCoolifyDomain(rawCoolifyDomain, 'Coolify dashboard domain')
      : !explicitlyDisabledCoolifyDomain &&
          isPlaceholderExampleDomain(rawCoolifyDomain) &&
          initialSslipRoot
        ? `coolify.${initialSslipRoot}`
        : null

  let rawDbMode = options.databaseMode
  if (!rawDbMode && canPrompt && prompter) {
    rawDbMode = await prompter.askChoice({
      label: 'Production PostgreSQL mode (supabase = managed pooled, coolify-postgres = self-hosted PG17 in Coolify)',
      choices: COOLIFY_DB_MODES,
      defaultValue: 'supabase'
    })
  }
  const databaseMode = assertEnumChoice(rawDbMode, COOLIFY_DB_MODES, 'supabase', 'database mode')

  let rawRedisMode = options.redisMode
  if (!rawRedisMode && canPrompt && prompter) {
    rawRedisMode = await prompter.askChoice({
      label: 'Production Redis mode (upstash-redis = managed serverless, coolify-redis = self-hosted Redis 7 in Coolify)',
      choices: COOLIFY_REDIS_MODES,
      defaultValue: 'upstash-redis'
    })
  }
  const redisMode = assertEnumChoice(
    rawRedisMode,
    COOLIFY_REDIS_MODES,
    'upstash-redis',
    'redis mode'
  )

  const backupProvider = assertEnumChoice(
    options.backupProvider,
    COOLIFY_BACKUP_PROVIDERS,
    'cloudflare-r2',
    'backup provider'
  )
  const emailProvider = assertEnumChoice(
    options.emailProvider,
    ['resend', 'none'] as const,
    'resend',
    'email provider'
  )
  const billingProvider = assertEnumChoice(
    options.billingProvider,
    ['polar', 'stripe', 'none'] as const,
    'polar',
    'billing provider'
  )

  // Optional runtime tokens read securely from environment or interactive session (NEVER via CLI flags!)
  let tailscaleAuthKey = env.TAILSCALE_AUTH_KEY?.trim() || ''
  if (
    networkSecurity === 'tailscale' &&
    !tailscaleAuthKey &&
    canPrompt &&
    prompter &&
    !options.scaffoldOnly &&
    !options.dryRun
  ) {
    tailscaleAuthKey = await prompter.askText({
      label: 'Tailscale Auth Key (tskey-auth-... from login.tailscale.com/admin/settings/keys)',
      placeholder: 'skip to authenticate interactively via tailscale login URL on server'
    })
  }
  if (tailscaleAuthKey && !isValidTailscaleAuthKey(tailscaleAuthKey)) {
    throw new CliError(
      "Invalid TAILSCALE_AUTH_KEY. Expected a valid 'tskey-auth-...' (or 'tskey-client-...') key without spaces or placeholder text."
    )
  }

  const coolifyInstallSha256 = validateCoolifyInstallSha256(
    env.COOLIFY_INSTALL_SHA256 ?? env.EGGY_COOLIFY_INSTALL_SHA256
  )
  let cloudflareTunnelToken = validateCloudflareTunnelToken(env.CLOUDFLARE_TUNNEL_TOKEN)
  if (
    ingress === 'cloudflare-tunnel' &&
    !cloudflareTunnelToken &&
    canPrompt &&
    prompter &&
    !options.scaffoldOnly &&
    !options.dryRun
  ) {
    cloudflareTunnelToken = validateCloudflareTunnelToken(
      await prompter.askText({
        label: 'Cloudflare Tunnel Token (eyJh... from Zero Trust -> Networks -> Tunnels)',
        placeholder: 'skip to configure tunnel later'
      })
    )
  }

  let coolifyApiToken = env.COOLIFY_API_TOKEN?.trim() || ''
  let coolifyAppUuid = validateCoolifyAppUuid(
    options.coolifyAppUuid ?? env.COOLIFY_APP_UUID
  )
  if (!coolifyApiToken && canPrompt && prompter && !options.scaffoldOnly && !options.dryRun) {
    coolifyApiToken = await prompter.askText({
      label: 'Coolify API Token (from Keys & Tokens -> API Tokens, for GitHub main release auto-deploy)',
      placeholder: 'leave blank on first install — eggy coolify will auto-bootstrap admin & mint COOLIFY_API_TOKEN'
    })
  }
  if (
    coolifyApiToken &&
    !coolifyAppUuid &&
    canPrompt &&
    prompter &&
    !options.scaffoldOnly &&
    !options.dryRun
  ) {
    const enteredUuid = await prompter.askText({
      label: 'Coolify Application UUID (pinned to main branch)',
      placeholder: 'leave blank to auto-create Coolify Project & Application UUID'
    })
    coolifyAppUuid = validateCoolifyAppUuid(enteredUuid)
  }

  const explicitAdminEmail =
    options.adminEmail?.trim() || env.COOLIFY_ADMIN_EMAIL?.trim() || ''
  const resolveDefaultAdminEmail = (rootDom: string): string =>
    isPlaceholderExampleDomain(rootDom) || isSslipOrMagicIpDomain(rootDom)
      ? 'admin@coolify.local'
      : `admin@${rootDom}`
  const rawAdminEmail = explicitAdminEmail || resolveDefaultAdminEmail(effectiveRootDomain)
  if (!EMAIL_RE.test(rawAdminEmail)) {
    throw new CliError(`Invalid Coolify admin email '${rawAdminEmail}'.`)
  }
  let adminEmail = rawAdminEmail.toLowerCase()

  // Hydrate 3rd-party credentials from env + optional interactive wizard (skippable with 1 Enter)
  const runtimeSecrets: Record<string, string> = {}
  for (const key of [
    'AUTH_SECRET',
    'POSTGRES_PASSWORD',
    'REDIS_PASSWORD',
    'CLOUDFLARE_API_TOKEN',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'RESEND_WEBHOOK_SECRET',
    'BETTERSTACK_API_KEY',
    'SENTRY_DSN',
    'OTEL_EXPORTER_OTLP_ENDPOINT',
    'OTEL_EXPORTER_OTLP_HEADERS',
    'NEXT_PUBLIC_TURNSTILE_SITE_KEY',
    'TURNSTILE_SECRET_KEY',
    'POSTHOG_PROJECT_API_KEY',
    'POLAR_ACCESS_TOKEN',
    'POLAR_WEBHOOK_SECRET',
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
    'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET_NAME',
    'DATABASE_URL',
    'DIRECT_URL',
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN'
  ]) {
    const val = env[key]?.trim()
    if (val) runtimeSecrets[key] = val
  }

  if (canPrompt && prompter && !options.scaffoldOnly && !options.dryRun) {
    const thirdPartyWizardChoice = await prompter.askChoice({
      label:
        'Configure optional 3rd-party API keys now (Cloudflare DNS, Resend, R2 Backup, Better Stack, Sentry)?',
      choices: ['skip-use-env', 'configure-now'] as const,
      defaultValue: 'skip-use-env'
    })
    if (thirdPartyWizardChoice === 'configure-now') {
      if (!runtimeSecrets.CLOUDFLARE_API_TOKEN) {
        const cfTok = await prompter.askText({
          label: `Cloudflare DNS API Token (Zone:DNS:Edit — auto-points coolify.${effectiveRootDomain} & ${appDomain} to VPS IP)`,
          defaultValue: ''
        })
        if (cfTok.trim()) runtimeSecrets.CLOUDFLARE_API_TOKEN = cfTok.trim()
      }
      if (emailProvider === 'resend' && !runtimeSecrets.RESEND_API_KEY) {
        const reKey = await prompter.askText({
          label: 'Resend API Key (re_... — auto-configures App Email & Coolify System SMTP smtp.resend.com:465)',
          defaultValue: ''
        })
        if (reKey.trim()) runtimeSecrets.RESEND_API_KEY = reKey.trim()
      }
      if (backupProvider === 'cloudflare-r2' && !runtimeSecrets.R2_ACCOUNT_ID) {
        const r2Acc = await prompter.askText({
          label: 'Cloudflare R2 Account ID (for off-server encrypted Coolify & PostgreSQL S3 backups)',
          defaultValue: ''
        })
        if (r2Acc.trim()) {
          runtimeSecrets.R2_ACCOUNT_ID = r2Acc.trim()
          const r2Key = await prompter.askText({
            label: 'Cloudflare R2 S3 Access Key ID',
            defaultValue: runtimeSecrets.R2_ACCESS_KEY_ID ?? ''
          })
          const r2Sec = await prompter.askText({
            label: 'Cloudflare R2 S3 Secret Access Key',
            defaultValue: runtimeSecrets.R2_SECRET_ACCESS_KEY ?? ''
          })
          const r2Bkt = await prompter.askText({
            label: 'Cloudflare R2 Backup Bucket Name',
            defaultValue: runtimeSecrets.R2_BUCKET_NAME ?? `${defaultAppSlug}-backups`
          })
          if (r2Key.trim()) runtimeSecrets.R2_ACCESS_KEY_ID = r2Key.trim()
          if (r2Sec.trim()) runtimeSecrets.R2_SECRET_ACCESS_KEY = r2Sec.trim()
          if (r2Bkt.trim()) runtimeSecrets.R2_BUCKET_NAME = r2Bkt.trim()
        }
      }
      if (!runtimeSecrets.BETTERSTACK_API_KEY) {
        const bsKey = await prompter.askText({
          label: `Better Stack Uptime API Key (auto-creates 3-min HTTPS monitor for https://${appDomain}/api/health)`,
          defaultValue: ''
        })
        if (bsKey.trim()) runtimeSecrets.BETTERSTACK_API_KEY = bsKey.trim()
      }
      if (!runtimeSecrets.SENTRY_DSN) {
        const dsn = await prompter.askText({
          label: 'Sentry DSN (https://...@....ingest.sentry.io/... — error & trace monitoring)',
          defaultValue: ''
        })
        if (dsn.trim()) runtimeSecrets.SENTRY_DSN = dsn.trim()
      }
      if (databaseMode === 'supabase' && !runtimeSecrets.DATABASE_URL) {
        const dbUrl = await prompter.askText({
          label: 'Supabase PostgreSQL Pooled DATABASE_URL',
          defaultValue: ''
        })
        if (dbUrl.trim()) runtimeSecrets.DATABASE_URL = dbUrl.trim()
      }
      if (redisMode === 'upstash-redis' && !runtimeSecrets.UPSTASH_REDIS_REST_URL) {
        const redisUrl = await prompter.askText({
          label: 'Upstash Redis REST URL',
          defaultValue: ''
        })
        if (redisUrl.trim()) {
          runtimeSecrets.UPSTASH_REDIS_REST_URL = redisUrl.trim()
          const redisTok = await prompter.askText({
            label: 'Upstash Redis REST Token',
            defaultValue: ''
          })
          if (redisTok.trim()) runtimeSecrets.UPSTASH_REDIS_REST_TOKEN = redisTok.trim()
        }
      }
    }
  }

  let authSecretGenerated = false
  if (!runtimeSecrets.AUTH_SECRET) {
    runtimeSecrets.AUTH_SECRET = randomBytes(32).toString('base64url')
    authSecretGenerated = true
  }
  if (databaseMode === 'coolify-postgres') {
    if (!runtimeSecrets.POSTGRES_PASSWORD) {
      runtimeSecrets.POSTGRES_PASSWORD = randomBytes(24).toString('base64url')
    }
    if (!runtimeSecrets.DATABASE_URL) {
      const pgDbName = defaultAppSlug.replace(/[^a-zA-Z0-9_]/g, '_')
      runtimeSecrets.DATABASE_URL = `postgresql://eggy:${encodeURIComponent(runtimeSecrets.POSTGRES_PASSWORD)}@postgres:5432/${pgDbName}?schema=public`
    }
  }
  if (redisMode === 'coolify-redis' && !runtimeSecrets.REDIS_PASSWORD) {
    runtimeSecrets.REDIS_PASSWORD = randomBytes(24).toString('base64url')
  }
  const hasExplicitResendFromEmail = Boolean(runtimeSecrets.RESEND_FROM_EMAIL)
  if (emailProvider === 'resend' && runtimeSecrets.RESEND_API_KEY && !hasExplicitResendFromEmail) {
    runtimeSecrets.RESEND_FROM_EMAIL =
      isPlaceholderExampleDomain(effectiveRootDomain) ||
      isSslipOrMagicIpDomain(effectiveRootDomain)
        ? 'onboarding@resend.dev'
        : `noreply@${effectiveRootDomain}`
  }

  const thirdPartyReadiness: CoolifyThirdPartyReadiness = {
    tailscaleReady: false,
    tailscaleLoginUrl: null,
    cloudflareTunnelReady: Boolean(ingress === 'cloudflare-tunnel' && cloudflareTunnelToken),
    cloudflareDnsSynced: [],
    resendAppConfigured: Boolean(emailProvider === 'resend' && runtimeSecrets.RESEND_API_KEY),
    resendSystemSmtpConfigured: false,
    resendApiVerified: false,
    r2AppConfigured: Boolean(
      backupProvider === 'cloudflare-r2' &&
        runtimeSecrets.R2_ACCOUNT_ID &&
        runtimeSecrets.R2_ACCESS_KEY_ID &&
        runtimeSecrets.R2_SECRET_ACCESS_KEY &&
        runtimeSecrets.R2_BUCKET_NAME
    ),
    r2CoolifyBackupConfigured: false,
    r2BackupScheduled: false,
    betterStackMonitorCreated: false,
    sentryConfigured: Boolean(runtimeSecrets.SENTRY_DSN || runtimeSecrets.OTEL_EXPORTER_OTLP_ENDPOINT),
    turnstileConfigured: Boolean(runtimeSecrets.TURNSTILE_SECRET_KEY),
    posthogConfigured: Boolean(runtimeSecrets.POSTHOG_PROJECT_API_KEY),
    billingConfigured: Boolean(runtimeSecrets.POLAR_ACCESS_TOKEN || runtimeSecrets.STRIPE_SECRET_KEY),
    databaseConfigured: Boolean(databaseMode === 'none' || runtimeSecrets.DATABASE_URL),
    redisConfigured: Boolean(
      redisMode === 'none' ||
        runtimeSecrets.UPSTASH_REDIS_REST_URL ||
        (redisMode === 'coolify-redis' && runtimeSecrets.REDIS_PASSWORD)
    ),
    authSecretGenerated,
    deployKeyConfigured: false,
    adminBootstrapped: false,
    existingAdminPreserved: false,
    adminEmail,
    adminCredentialsFile: null
  }

  let resolvedCoolifyUrl = explicitValidatedCoolifyUrl
    ? explicitValidatedCoolifyUrl
    : coolifyDomain
      ? `https://${coolifyDomain}`
      : `http://${host}:8000`

  let appOrigin = `https://${appDomain}`
  let healthcheckUrl = `${appOrigin}/api/health`
  const knownHostsDir = join(home, '.config', 'eggy')
  const knownHostsPath = join(knownHostsDir, 'coolify_known_hosts')

  const integrations: CoolifyThirdPartyIntegrationPlan = {
    emailProvider,
    resendSmtpHost: 'smtp.resend.com',
    resendSmtpPort: 465,
    networkSecurity,
    ingress,
    backupProvider,
    databaseMode,
    redisMode,
    monitoring: 'sentry+otel',
    uptime: 'betterstack',
    botProtection: 'turnstile',
    analytics: 'posthog',
    billing: billingProvider
  }

  const hasPackagesDir = existsSync(join(cwd, 'packages'))
  const configuredStaffStoreRelPaths = (() => {
    try {
      return collectConfiguredStaffStoreRelPaths(cwd, env)
    } catch {
      return []
    }
  })()

  let bundle = buildCoolifyScaffoldingBundle({
    repoName: defaultAppSlug,
    mainBranch,
    appDomain,
    coolifyUrl: resolvedCoolifyUrl,
    appPort,
    projectType: localMeta.projectType,
    hasPrisma: localMeta.hasPrisma,
    isMonorepo: localMeta.isMonorepo,
    hasPackagesDir,
    extraStaffStoreRelPaths: configuredStaffStoreRelPaths,
    packageManager: localMeta.packageManager,
    integrations,
    cloudProvider,
    region: cloudRegion,
    instanceType: cloudInstanceType,
    instanceName: cloudInstanceName,
    sshUser: user,
    sshPort: port
  })

  // Dry-run mode returns the full verified execution plan with zero SSH or disk mutations
  if (options.dryRun) {
    const dryRunAccess = resolveCoolifyAccessEndpoints({
      coolifyDomain,
      explicitCoolifyUrl: explicitValidatedCoolifyUrl,
      tailscaleIpv4: null,
      host,
      user,
      port,
      sshKeyPath: rawKeyPath,
      isProvisionedRun: false
    })
    return {
      mode: 'dry-run',
      repository,
      mainBranch,
      autoDeployTrigger: `push:${mainBranch} + release:published -> .github/workflows/coolify-deploy.yml`,
      cloud: {
        provider: cloudProvider,
        providerName: cloudPreset.name,
        costBadge: cloudPreset.costBadge,
        region: cloudRegion,
        instanceType: cloudInstanceType,
        instanceName: cloudInstanceName,
        vmProvisioned: false,
        provisionMethod: shouldProvisionVm
          ? cloudPreset.supportsDirectRestApi
            ? 'rest-api'
            : 'cloud-cli'
          : 'existing-host'
      },
      server: {
        host,
        user,
        port,
        sshKeyPath: rawKeyPath,
        generatedNewSshKey: false,
        generatedPublicKey: null,
        knownHostsPath,
        preflight: null
      },
      domains: {
        userDomain,
        appDomain,
        appOrigin,
        devDomain: isPlaceholderExampleDomain(effectiveRootDomain)
          ? null
          : `dev.${effectiveRootDomain}`,
        stgDomain: isPlaceholderExampleDomain(effectiveRootDomain)
          ? null
          : `stg.${effectiveRootDomain}`,
        hotDomain: isPlaceholderExampleDomain(effectiveRootDomain)
          ? null
          : `hot.${effectiveRootDomain}`,
        apiDomain:
          isPlaceholderExampleDomain(effectiveRootDomain) ||
          (localMeta.projectType !== 'fullstack' && localMeta.projectType !== 'backend')
            ? null
            : `api.${effectiveRootDomain}`,
        healthcheckUrl,
        coolifyDomain,
        coolifyUrl: dryRunAccess.coolifyUrl,
        zeroDomainMode: dryRunAccess.zeroDomainMode,
        sshTunnelCommand: dryRunAccess.sshTunnelCommand
      },
      integrations,
      thirdPartyReadiness,
      coolifyApiConfigured: Boolean(coolifyApiToken && coolifyAppUuid),
      coolifyAppUuid,
      browserOpened: false,
      openedBrowserUrl: null,
      syncedGithubSecrets: [],
      writtenFiles: options.noScaffold
        ? []
        : [
            'Dockerfile',
            '.dockerignore',
            'coolify.compose.yaml',
            'infra/coolify-cloud-init.yaml',
            'infra/provision-coolify-vm.sh',
            '.github/workflows/coolify-deploy.yml',
            'eggy/COOLIFY_SELF_HOSTING.md'
          ],
      warnings
    }
  }

  let preflight: CoolifyServerPreflight | null = null
  let keyInfo = {
    keyPath: rawKeyPath,
    generated: false,
    publicKey: null as string | null
  }
  let coolifyApiConfigured = false
  let vmProvisioned = false
  let provisionedResourceId: number | null = null
  let provisionMethod: 'rest-api' | 'cloud-cli' | 'existing-host' = 'existing-host'

  // 2. Acquire & verify SSH access (+ optional automated Cloud VM creation!) + execute hardened Coolify v4 bootstrap
  if (!options.scaffoldOnly) {
    log(`Preparing Ed25519 SSH key authentication (${rawKeyPath})...`)
    keyInfo = ensureHardenedSshPrivateKey({
      sshKeyPath: rawKeyPath,
      generateIfMissing: shouldGenerateKey || shouldProvisionVm,
      comment: `eggy-coolify@${cloudInstanceName}`,
      exec
    })

    bundle = buildCoolifyScaffoldingBundle({
      repoName: defaultAppSlug,
      mainBranch,
      appDomain,
      coolifyUrl: resolvedCoolifyUrl,
      appPort,
      projectType: localMeta.projectType,
      hasPrisma: localMeta.hasPrisma,
      isMonorepo: localMeta.isMonorepo,
      hasPackagesDir,
      extraStaffStoreRelPaths: configuredStaffStoreRelPaths,
      packageManager: localMeta.packageManager,
      integrations,
      cloudProvider,
      region: cloudRegion,
      instanceType: cloudInstanceType,
      instanceName: cloudInstanceName,
      sshPublicKey: keyInfo.publicKey,
      sshUser: user,
      sshPort: port
    })

    if (shouldProvisionVm) {
      const cloudInitDiskPath = join(cwd, 'infra', 'coolify-cloud-init.yaml')
      assertNotSymlinkTarget(cloudInitDiskPath, cwd)
      mkdirSync(dirname(cloudInitDiskPath), { recursive: true })
      assertNotSymlinkTarget(cloudInitDiskPath, cwd)
      let detectedLicense = 'MIT'
      try {
        const pkgPath = join(cwd, 'package.json')
        if (existsSync(pkgPath)) {
          const parsedPkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { license?: unknown }
          if (typeof parsedPkg.license === 'string' && parsedPkg.license.trim()) {
            detectedLicense = parsedPkg.license.trim()
          }
        }
      } catch {
        // Fallback to MIT
      }
      writeFileSync(
        cloudInitDiskPath,
        stampEggyGeneratedFileHeader('infra/coolify-cloud-init.yaml', bundle.cloudInitYaml, {
          license: detectedLicense,
        }),
        'utf8'
      )
      const provisioned = await provisionCloudVmInstance({
        provider: cloudProvider,
        instanceName: cloudInstanceName,
        region: cloudRegion,
        instanceType: cloudInstanceType,
        sshPublicKey: keyInfo.publicKey || 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEggy eggy-coolify',
        sshPublicKeyPath: `${keyInfo.keyPath}.pub`,
        cloudInitYaml: bundle.cloudInitYaml,
        cloudInitPath: cloudInitDiskPath,
        ingress,
        sshPort: port,
        cwd,
        env,
        exec,
        fetchImpl: fetchFn,
        log
      })
      host = validateCoolifyHostInput(provisioned.ip)
      vmProvisioned = true
      provisionedResourceId = provisioned.resourceId ?? null
      provisionMethod = provisioned.method

      if (!userDomain && !hasExplicitRealAppDomain && ingress === 'traefik') {
        const provisionedSslip = buildSslipRootDomain(host)
        if (provisionedSslip) {
          appDomain = `app.${provisionedSslip}`
          effectiveRootDomain = provisionedSslip
          appOrigin = `https://${appDomain}`
          healthcheckUrl = `${appOrigin}/api/health`
          if (!explicitlyDisabledCoolifyDomain && !coolifyDomain) {
            coolifyDomain = `coolify.${provisionedSslip}`
          }
          if (!explicitAdminEmail) {
            adminEmail = resolveDefaultAdminEmail(effectiveRootDomain)
            thirdPartyReadiness.adminEmail = adminEmail
          }
          if (
            emailProvider === 'resend' &&
            runtimeSecrets.RESEND_API_KEY &&
            !hasExplicitResendFromEmail
          ) {
            runtimeSecrets.RESEND_FROM_EMAIL = 'onboarding@resend.dev'
          }
          if (!explicitValidatedCoolifyUrl) {
            resolvedCoolifyUrl = coolifyDomain ? `https://${coolifyDomain}` : `http://${host}:8000`
          }
          log(
            `Auto-assigned free wildcard sslip.io 4-env HTTPS domains for new VM (${host}): ${appOrigin}, https://dev.${provisionedSslip}, https://stg.${provisionedSslip}, https://hot.${provisionedSslip}${coolifyDomain ? ` & https://${coolifyDomain}` : ''}`
          )
          bundle = buildCoolifyScaffoldingBundle({
            repoName: defaultAppSlug,
            mainBranch,
            appDomain,
            coolifyUrl: resolvedCoolifyUrl,
            appPort,
            projectType: localMeta.projectType,
            hasPrisma: localMeta.hasPrisma,
            isMonorepo: localMeta.isMonorepo,
            hasPackagesDir,
            extraStaffStoreRelPaths: configuredStaffStoreRelPaths,
            packageManager: localMeta.packageManager,
            integrations,
            cloudProvider,
            region: cloudRegion,
            instanceType: cloudInstanceType,
            instanceName: cloudInstanceName,
            sshPublicKey: keyInfo.publicKey,
            sshUser: user,
            sshPort: port
          })
        }
      } else if (!explicitValidatedCoolifyUrl && !coolifyDomain) {
        resolvedCoolifyUrl = `http://${host}:8000`
      }
    }

    const maxBootRetries = vmProvisioned ? Math.max(1, options.sshBootMaxRetries ?? 20) : 1
    const bootRetryDelayMs = Math.max(0, options.sshBootRetryDelayMs ?? 3000)
    const isTransientBootSshError = (err: unknown): boolean => {
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase()
      return (
        msg.includes('connection refused') ||
        msg.includes('connection timed out') ||
        msg.includes('operation timed out') ||
        msg.includes('no route to host') ||
        msg.includes('network is unreachable') ||
        msg.includes('connection reset') ||
        msg.includes('kex_exchange_identification') ||
        msg.includes('connection closed by remote host')
      )
    }

    const remoteCmd = user === 'root' ? 'bash -s' : 'sudo -n bash -s'
    let bootstrapOut = ''
    try {
      assertNotSymlinkTarget(knownHostsPath, knownHostsDir)
      try {
        chmodSync(knownHostsDir, 0o700)
      } catch {
        // Ignore on non-POSIX
      }
      if (hostFingerprint) {
        log(`Verifying pinned server SSH host key fingerprint (${hostFingerprint})...`)
        let scannedKey = ''
        for (let attempt = 1; attempt <= maxBootRetries; attempt += 1) {
          try {
            scannedKey = exec('ssh-keyscan', ['-p', String(port), '-T', '10', '--', host], {
              cwd,
              env: safeLocalSubprocessEnv
            })
            if (scannedKey.trim()) break
          } catch (scanErr) {
            if (attempt >= maxBootRetries || !isTransientBootSshError(scanErr)) {
              throw scanErr
            }
          }
          if (attempt < maxBootRetries) {
            log(`Waiting for new VM SSH daemon on ${host}:${port} (attempt ${attempt}/${maxBootRetries})...`)
            await new Promise((r) => setTimeout(r, bootRetryDelayMs))
          }
        }
        const fpOut = exec('ssh-keygen', ['-lf', '-'], {
          cwd,
          env: safeLocalSubprocessEnv,
          input: scannedKey
        })
        if (!fpOut.includes(hostFingerprint)) {
          throw new CliError(
            `SSH host key fingerprint mismatch for '${host}:${port}'! Expected '${hostFingerprint}', got '${fpOut.trim()}'. Aborting to prevent MITM interception.`
          )
        }
        assertNotSymlinkTarget(knownHostsPath, knownHostsDir)
        upsertKnownHostsEntry(knownHostsPath, host, port, scannedKey)
      } else {
        log(
          `Using Trust-On-First-Use SSH host verification (${knownHostsPath}); pass '--host-fingerprint SHA256:...' for strict MITM pinning.`
        )
      }

      const sshBaseArgs = buildHardenedSshArgs({
        sshKeyPath: keyInfo.keyPath,
        port,
        knownHostsPath,
        strictHostKeyChecking: Boolean(hostFingerprint)
      })

      log(`Connecting to ${user}@${host}:${port} over SSH key authentication (preflight probe)...`)
      const preflightProbe = [
        'set -e',
        'KERNEL=$(uname -s 2>/dev/null || echo Linux)',
        'ARCH=$(uname -m 2>/dev/null || echo unknown)',
        'DISTRO_ID="linux"',
        'DISTRO_VER=""',
        'if [ -f /etc/os-release ]; then . /etc/os-release; DISTRO_ID="${ID:-linux}"; DISTRO_VER="${VERSION_ID:-}"; fi',
        'HAS_SUDO=0',
        'if [ "$(id -u)" -eq 0 ] || sudo -n true 2>/dev/null; then HAS_SUDO=1; fi',
        'RAM_MB=$(awk \'/MemTotal/ {printf "%d", $2/1024}\' /proc/meminfo 2>/dev/null || echo 0)',
        'DISK_GB=$(df -Pk / 2>/dev/null | awk \'NR==2 {printf "%d", $4/1048576}\' || echo 0)',
        'COOLIFY_INSTALLED=0',
        'if [ -d /data/coolify/source ]; then COOLIFY_INSTALLED=1; fi',
        'TS_IP=$(tailscale ip -4 2>/dev/null | head -n 1 || echo "")',
        'printf "EGGY_SSH_OK=1\\nKERNEL=%s\\nARCH=%s\\nDISTRO_ID=%s\\nDISTRO_VER=%s\\nHAS_SUDO=%s\\nRAM_MB=%s\\nDISK_GB=%s\\nCOOLIFY_INSTALLED=%s\\nTAILSCALE_IP=%s\\n" "$KERNEL" "$ARCH" "$DISTRO_ID" "$DISTRO_VER" "$HAS_SUDO" "$RAM_MB" "$DISK_GB" "$COOLIFY_INSTALLED" "$TS_IP"'
      ].join('; ')

      let rawPreflightOut = ''
      for (let attempt = 1; attempt <= maxBootRetries; attempt += 1) {
        try {
          rawPreflightOut = exec(
            'ssh',
            [...sshBaseArgs, '--', `${user}@${host}`, preflightProbe],
            { cwd, env: safeLocalSubprocessEnv }
          )
          break
        } catch (err) {
          if (attempt < maxBootRetries && isTransientBootSshError(err)) {
            log(`Waiting for VM SSH readiness on ${user}@${host}:${port} (attempt ${attempt}/${maxBootRetries})...`)
            await new Promise((r) => setTimeout(r, bootRetryDelayMs))
            continue
          }
          const pubHint = keyInfo.publicKey
            ? `\nAuthorize this SSH public key on your server first (e.g. via your VPS cloud console):\n  ${keyInfo.publicKey}`
            : ''
          throw new CliError(
            `Unable to authenticate to '${user}@${host}:${port}' using SSH key '${keyInfo.keyPath}'. ${err instanceof Error ? err.message : String(err)}${pubHint}`
          )
        }
      }

      preflight = parsePreflightOutput(rawPreflightOut)
      if (!preflight.reachable) {
        throw new CliError(`SSH preflight probe to '${user}@${host}:${port}' returned an invalid response.`)
      }
      if (preflight.osKernel.toLowerCase() !== 'linux') {
        throw new CliError(
          `Coolify requires a Linux server (detected '${preflight.osKernel}' on '${host}').`
        )
      }
      if (!preflight.hasRootOrSudo) {
        throw new CliError(
          `SSH user '${user}' on '${host}' does not have root or passwordless sudo privileges required to install Docker, UFW, Tailscale, and Coolify.`
        )
      }
      if (!SUPPORTED_DISTROS.has(preflight.distroId)) {
        warnings.push(
          `Linux distribution '${preflight.distroId}' is non-standard for Coolify v4 (Ubuntu 22.04/24.04 LTS or Debian 12 recommended).`
        )
      }
      if (preflight.totalRamMb > 0 && preflight.totalRamMb < 1800) {
        warnings.push(
          `Server RAM is ${preflight.totalRamMb} MB (< 2048 MB recommended for Coolify v4); 2 GB swapfile will be enabled automatically.`
        )
      }
      if (preflight.freeDiskGb > 0 && preflight.freeDiskGb < 15) {
        warnings.push(
          `Server free disk space is ${preflight.freeDiskGb} GB (< 20 GB recommended for Docker images & rollbacks).`
        )
      }

      // 3. Stream hardened bootstrap script over SSH stdin (`sudo bash -s`)
      log(
        `Bootstrapping hardened Coolify v4, ${networkSecurity === 'tailscale' ? 'Tailscale Zero-Trust VPN + ' : ''}UFW, Fail2ban, swap, & Docker log rotation on ${host}...`
      )
      const bootstrapScript = buildCoolifyServerBootstrapScript({
        networkSecurity,
        ingress,
        sshPort: port,
        tailscaleAuthKey,
        cloudflareTunnelToken,
        coolifyInstallSha256,
        sshPublicKey: keyInfo.publicKey
      })
      bootstrapOut = exec(
        'ssh',
        [...sshBaseArgs, '--', `${user}@${host}`, remoteCmd],
        { cwd, env: safeLocalSubprocessEnv, input: bootstrapScript, timeoutMs: 600_000 }
      )
    } catch (sshBootstrapErr) {
      if (vmProvisioned && provisionedResourceId) {
        await destroyProvisionedCloudVmBestEffort({
          provider: cloudProvider,
          resourceId: provisionedResourceId,
          env,
          fetchImpl: fetchFn,
          log
        })
      }
      throw sshBootstrapErr
    }
    const sshBaseArgs = buildHardenedSshArgs({
      sshKeyPath: keyInfo.keyPath,
      port,
      knownHostsPath,
      strictHostKeyChecking: Boolean(hostFingerprint)
    })

    const tsMatch = bootstrapOut.match(/TAILSCALE_IP=([0-9.]+)/)
    if (tsMatch?.[1] && preflight) {
      preflight.tailscaleIpv4 = tsMatch[1]
    }
    const tsUrlMatch = bootstrapOut.match(
      /TAILSCALE_LOGIN_URL=(https:\/\/login\.tailscale\.com\/a\/[A-Za-z0-9]+)/
    )
    if (tsUrlMatch?.[1]) {
      thirdPartyReadiness.tailscaleLoginUrl = tsUrlMatch[1]
      warnings.push(
        `Authenticate this server on your Tailscale Zero-Trust tailnet by opening: ${tsUrlMatch[1]}`
      )
    }
    thirdPartyReadiness.tailscaleReady = Boolean(
      networkSecurity === 'tailscale' && (preflight?.tailscaleIpv4 || tailscaleAuthKey)
    )
    if (!bootstrapOut.includes('EGGY_COOLIFY_RESULT=healthy')) {
      warnings.push(
        'Coolify containers are still initializing in the background; check status via `docker ps` or http://127.0.0.1:8000 over SSH/Tailscale in ~60 seconds.'
      )
    }

    // 3b. Execute zero-dependency 3rd-party HTTPS API automations (Cloudflare DNS, Resend check, Better Stack Uptime)
    const allowExternalApiCalls = Boolean(options.fetchImpl) || !process.env.NODE_TEST_CONTEXT
    if (allowExternalApiCalls) {
      if (
        runtimeSecrets.CLOUDFLARE_API_TOKEN &&
        !isPlaceholderExampleDomain(effectiveRootDomain) &&
        !isSslipOrMagicIpDomain(effectiveRootDomain)
      ) {
        const dnsTargets = [
          coolifyDomain,
          appDomain,
          `dev.${effectiveRootDomain}`,
          `stg.${effectiveRootDomain}`,
          `hot.${effectiveRootDomain}`,
          ...(localMeta.projectType === 'fullstack' || localMeta.projectType === 'backend'
            ? [`api.${effectiveRootDomain}`]
            : [])
        ].filter((d): d is string => Boolean(d))
        thirdPartyReadiness.cloudflareDnsSynced = await syncCloudflareDnsRecords({
          apiToken: runtimeSecrets.CLOUDFLARE_API_TOKEN,
          rootDomain: effectiveRootDomain,
          hostnames: dnsTargets,
          targetIp: host,
          proxied: ingress === 'cloudflare-tunnel',
          fetchImpl: fetchFn,
          log,
          warnings
        })
      }
      if (emailProvider === 'resend' && runtimeSecrets.RESEND_API_KEY) {
        thirdPartyReadiness.resendApiVerified = await verifyResendApiReadiness({
          apiKey: runtimeSecrets.RESEND_API_KEY,
          rootDomain: effectiveRootDomain,
          fetchImpl: fetchFn,
          log,
          warnings
        })
      }
      if (runtimeSecrets.BETTERSTACK_API_KEY) {
        thirdPartyReadiness.betterStackMonitorCreated = await ensureBetterStackUptimeMonitor({
          apiKey: runtimeSecrets.BETTERSTACK_API_KEY,
          healthcheckUrl,
          monitorName: `${defaultAppSlug} Production (/api/health)`,
          fetchImpl: fetchFn,
          log,
          warnings
        })
      }
    }

    // 3c. Turnkey Coolify container & loopback API bootstrap (1-run Admin, FQDN, API token, System Resend SMTP, R2 S3 Backup, & App Env sync!)
    log(
      `Applying turnkey Coolify instance configuration (${coolifyDomain ? `https://${coolifyDomain}` : 'private control plane'}, 3rd-party bindings, & production app env) over encrypted SSH...`
    )
    const envEntries: Array<[string, string]> = [
      ['APP_URL', appOrigin],
      ['AUTH_BASE_URL', appOrigin],
      ['OTEL_SERVICE_NAME', defaultAppSlug],
      ['BETTERSTACK_STATUS_PAGE_URL', `https://status.${effectiveRootDomain}`]
    ]
    for (const secretKey of [
      'AUTH_SECRET',
      'POSTGRES_PASSWORD',
      'REDIS_PASSWORD',
      'RESEND_API_KEY',
      'RESEND_FROM_EMAIL',
      'RESEND_WEBHOOK_SECRET',
      'SENTRY_DSN',
      'OTEL_EXPORTER_OTLP_ENDPOINT',
      'OTEL_EXPORTER_OTLP_HEADERS',
      'NEXT_PUBLIC_TURNSTILE_SITE_KEY',
      'TURNSTILE_SECRET_KEY',
      'POSTHOG_PROJECT_API_KEY',
      'POLAR_ACCESS_TOKEN',
      'POLAR_WEBHOOK_SECRET',
      'STRIPE_SECRET_KEY',
      'STRIPE_WEBHOOK_SECRET',
      'R2_ACCOUNT_ID',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
      'R2_BUCKET_NAME',
      'DATABASE_URL',
      'DIRECT_URL',
      'UPSTASH_REDIS_REST_URL',
      'UPSTASH_REDIS_REST_TOKEN'
    ]) {
      const val = runtimeSecrets[secretKey]?.trim()
      if (val) envEntries.push([secretKey, val])
    }

    let isPrivateRepo = false
    if (repository && (!process.env.NODE_TEST_CONTEXT || Boolean(options.exec))) {
      try {
        const privOut = exec(
          'gh',
          ['repo', 'view', repository, '--json', 'isPrivate', '-q', '.isPrivate'],
          { cwd }
        ).trim()
        isPrivateRepo = privOut === 'true'
      } catch {
        isPrivateRepo = false
      }
    }

    const generatedAdminPassword =
      env.COOLIFY_ADMIN_PASSWORD?.trim() || randomBytes(18).toString('base64url')
    const targetCoolifyPublicUrl = coolifyDomain ? `https://${coolifyDomain}` : resolvedCoolifyUrl
    const useDockerCompose =
      databaseMode === 'coolify-postgres' || redisMode === 'coolify-redis'
    const turnkeyScript = buildCoolifyTurnkeyConfigScript({
      coolifyUrl: targetCoolifyPublicUrl,
      appDomain,
      appOrigin,
      appPort,
      projectName: defaultAppSlug,
      repository,
      isPrivateRepo,
      useDockerCompose,
      mainBranch,
      adminEmail,
      adminPassword: generatedAdminPassword,
      existingApiToken: coolifyApiToken,
      existingAppUuid: coolifyAppUuid ?? '',
      resendSmtp: {
        enabled: Boolean(emailProvider === 'resend' && runtimeSecrets.RESEND_API_KEY),
        host: integrations.resendSmtpHost,
        port: integrations.resendSmtpPort,
        apiKey: runtimeSecrets.RESEND_API_KEY ?? '',
        fromAddress:
          isPlaceholderExampleDomain(effectiveRootDomain) ||
          isSslipOrMagicIpDomain(effectiveRootDomain)
            ? runtimeSecrets.RESEND_FROM_EMAIL || 'onboarding@resend.dev'
            : `alerts@${effectiveRootDomain}`,
        fromName: `${defaultAppSlug} Coolify`
      },
      r2Backup: {
        enabled: thirdPartyReadiness.r2AppConfigured,
        accountId: runtimeSecrets.R2_ACCOUNT_ID ?? '',
        accessKeyId: runtimeSecrets.R2_ACCESS_KEY_ID ?? '',
        secretAccessKey: runtimeSecrets.R2_SECRET_ACCESS_KEY ?? '',
        bucket: runtimeSecrets.R2_BUCKET_NAME ?? ''
      },
      envs: envEntries.map(([key, value]) => buildCoolifyEnvVarPayload(key, value))
    })

    try {
      const turnkeyOut = exec('ssh', [...sshBaseArgs, '--', `${user}@${host}`, remoteCmd], {
        cwd,
        env: safeLocalSubprocessEnv,
        input: turnkeyScript,
        timeoutMs: 120_000
      })
      const mintedTokMatch = turnkeyOut.match(/EGGY_MINTED_API_TOKEN=([^\r\n]+)/)
      if (!coolifyApiToken && mintedTokMatch?.[1]?.trim()) {
        coolifyApiToken = mintedTokMatch[1].trim()
      }
      const mintedUuidMatch = turnkeyOut.match(/EGGY_MINTED_APP_UUID=([A-Za-z0-9_-]{4,64})/)
      if (!coolifyAppUuid && mintedUuidMatch?.[1]?.trim()) {
        coolifyAppUuid = validateCoolifyAppUuid(mintedUuidMatch[1].trim())
      }
      if (turnkeyOut.includes('EGGY_ADMIN_BOOTSTRAPPED=1')) {
        thirdPartyReadiness.adminBootstrapped = true
        thirdPartyReadiness.adminEmail = adminEmail
        const safeHostSlug = host.replace(/[^a-zA-Z0-9._-]/g, '_')
        const credsPath = join(knownHostsDir, `coolify-admin-${safeHostSlug}.json`)
        assertNotSymlinkTarget(credsPath, knownHostsDir)
        writeFileSync(
          credsPath,
          `${JSON.stringify(
            {
              coolifyUrl: targetCoolifyPublicUrl,
              adminEmail,
              initialPassword: generatedAdminPassword,
              createdAt: new Date().toISOString(),
              note: 'Rotate this initial password and enable 2FA after signing in to Coolify.'
            },
            null,
            2
          )}\n`,
          { encoding: 'utf8', mode: 0o600 }
        )
        try {
          chmodSync(credsPath, 0o600)
        } catch {
          // Ignore on non-POSIX
        }
        thirdPartyReadiness.adminCredentialsFile = credsPath
      }
      const existingAdminMatch = turnkeyOut.match(/EGGY_EXISTING_ADMIN_EMAIL=([^\r\n]+)/)
      if (existingAdminMatch?.[1]?.trim()) {
        thirdPartyReadiness.existingAdminPreserved = true
        thirdPartyReadiness.adminEmail = existingAdminMatch[1].trim()
      }
      const deployPubMatch = turnkeyOut.match(/EGGY_DEPLOY_PUBLIC_KEY=(ssh-ed25519 [^\r\n]+)/)
      if (deployPubMatch?.[1]?.trim() && repository) {
        try {
          exec(
            'gh',
            [
              'repo',
              'deploy-key',
              'add',
              '-',
              '--repo',
              repository,
              '--title',
              `Coolify Auto-Deploy (${host})`
            ],
            { cwd, input: `${deployPubMatch[1].trim()}\n` }
          )
          thirdPartyReadiness.deployKeyConfigured = true
        } catch {
          warnings.push(
            `Could not register read-only GitHub Deploy Key on '${repository}' automatically; authorize the Coolify Deploy Key in GitHub -> Settings -> Deploy keys if the repository is private.`
          )
        }
      } else if (turnkeyOut.includes('EGGY_DEPLOY_KEY_UUID=')) {
        thirdPartyReadiness.deployKeyConfigured = true
      }
      if (turnkeyOut.includes('EGGY_TURNKEY_SMTP=1')) {
        thirdPartyReadiness.resendSystemSmtpConfigured = true
      }
      if (turnkeyOut.includes('EGGY_TURNKEY_R2_S3=1')) {
        thirdPartyReadiness.r2CoolifyBackupConfigured = true
      }
      if (turnkeyOut.includes('EGGY_TURNKEY_R2_SCHEDULE=1')) {
        thirdPartyReadiness.r2BackupScheduled = true
      }
      if (
        turnkeyOut.includes('EGGY_HTTPS_DNS_PENDING=1') &&
        coolifyDomain &&
        !isSslipOrMagicIpDomain(coolifyDomain)
      ) {
        warnings.push(
          `HTTPS certificate for 'https://${coolifyDomain}' is still waiting for DNS propagation; ensure DNS A/AAAA record 'coolify.${effectiveRootDomain}' points to '${host}'.`
        )
      }
      if (
        turnkeyOut.includes('EGGY_TURNKEY_API_SYNCED=1') ||
        Boolean(coolifyApiToken && coolifyAppUuid)
      ) {
        coolifyApiConfigured = Boolean(coolifyApiToken && coolifyAppUuid)
      }
    } catch {
      warnings.push(
        `Could not auto-configure Coolify application via local API; verify Coolify container health on '${host}'.`
      )
    }
  }

  // 4. Write repository Coolify production scaffolding files & `.github/workflows/coolify-deploy.yml`
  const writtenFiles: string[] = []
  if (!options.noScaffold) {
    log(
      `Writing hardened Dockerfile, coolify.compose.yaml, eggy/COOLIFY_SELF_HOSTING.md, & '${mainBranch}' release auto-deploy workflow...`
    )
    const filesToEmit: Array<[string, string]> = [
      ['Dockerfile', bundle.dockerfile],
      ['.dockerignore', bundle.dockerignore],
      ['coolify.compose.yaml', bundle.coolifyComposeYaml],
      ['infra/coolify-cloud-init.yaml', bundle.cloudInitYaml],
      ['infra/provision-coolify-vm.sh', bundle.cloudProvisionScript],
      ['.github/workflows/coolify-deploy.yml', bundle.coolifyDeployWorkflowYaml],
      ['eggy/COOLIFY_SELF_HOSTING.md', bundle.coolifySelfHostingMarkdown]
    ]

    for (const [relPath, content] of filesToEmit) {
      const full = join(cwd, relPath)
      assertNotSymlinkTarget(full, cwd)
      if (relPath === 'Dockerfile' && existsSync(full) && !options.overwriteDockerfile) {
        try {
          const existingDocker = readFileSync(full, 'utf8')
          if (
            !existingDocker.includes('Hardened Multi-Stage Production Dockerfile for Coolify v4')
          ) {
            warnings.push(
              `Preserved existing custom 'Dockerfile' (pass '--overwrite-dockerfile' to replace with Eggy's Node 24 template).`
            )
            continue
          }
        } catch {
          // Proceed to write when unreadable
        }
      }
      mkdirSync(dirname(full), { recursive: true })
      assertNotSymlinkTarget(full, cwd)
      let detectedLicense = 'MIT'
      try {
        const pkgPath = join(cwd, 'package.json')
        if (existsSync(pkgPath)) {
          const parsedPkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { license?: unknown }
          if (typeof parsedPkg.license === 'string' && parsedPkg.license.trim()) {
            detectedLicense = parsedPkg.license.trim()
          }
        }
      } catch {
        // Fallback to MIT
      }
      writeFileSync(
        full,
        stampEggyGeneratedFileHeader(relPath, content, { license: detectedLicense }),
        {
          encoding: 'utf8',
          ...(relPath.endsWith('.sh') ? { mode: 0o755 } : {})
        }
      )
      writtenFiles.push(relPath)
    }

    if (
      updateEggyJsonWithCoolifyMetadata({
        cwd,
        mainBranch,
        userDomain,
        appDomain,
        coolifyDomain,
        cloudProvider,
        region: cloudRegion,
        instanceType: cloudInstanceType,
        integrations
      })
    ) {
      writtenFiles.push('.github/eggy.json')
    }
  }

  const finalAccess = resolveCoolifyAccessEndpoints({
    coolifyDomain,
    explicitCoolifyUrl: explicitValidatedCoolifyUrl,
    tailscaleIpv4: preflight?.tailscaleIpv4 ?? null,
    host,
    user,
    port,
    sshKeyPath: keyInfo.keyPath,
    isProvisionedRun: !options.scaffoldOnly
  })
  const finalCoolifyUrl = finalAccess.coolifyUrl

  if (!options.scaffoldOnly) {
    if (finalAccess.zeroDomainMode === 'ssh-tunnel' && !explicitValidatedCoolifyUrl) {
      warnings.push(
        `Coolify dashboard has no public HTTPS domain and Tailscale is not connected yet; open an SSH tunnel ('${finalAccess.sshTunnelCommand}') and visit http://127.0.0.1:8000.`
      )
    } else if (!isEncryptedOrPrivateCoolifyUrl(finalCoolifyUrl)) {
      warnings.push(
        `Coolify URL '${finalCoolifyUrl}' uses plain HTTP outside Tailscale/loopback. Configure HTTPS ('--coolify-domain coolify.<domain>') or Tailscale before sending API tokens from GitHub Actions.`
      )
    }
  }

  // 5. Sync GitHub Actions secrets securely over `gh secret set` stdin (zero CLI argv leakage & zero cleartext HTTP token exposure)
  const syncedGithubSecrets: string[] = []
  const shouldSyncSecrets = options.syncGithubSecrets ?? true
  if (shouldSyncSecrets && repository && !options.scaffoldOnly) {
    const effectiveCoolifyUrl =
      finalAccess.zeroDomainMode === 'ssh-tunnel' && !explicitValidatedCoolifyUrl
        ? resolvedCoolifyUrl
        : finalCoolifyUrl

    if (coolifyApiToken && coolifyAppUuid) {
      if (!isEncryptedOrPrivateCoolifyUrl(effectiveCoolifyUrl)) {
        warnings.push(
          `Skipped syncing COOLIFY_API_TOKEN to GitHub Actions because '${effectiveCoolifyUrl}' is unencrypted public HTTP (port 8000 is also blocked by Zero-Trust firewall). Enable HTTPS ('--user-domain <domain>' or Traefik sslip.io) or Tailscale mesh before syncing CI deploy secrets.`
        )
      } else {
        const resolvedDevHost = isPlaceholderExampleDomain(effectiveRootDomain)
          ? null
          : `dev.${effectiveRootDomain}`
        const resolvedStgHost = isPlaceholderExampleDomain(effectiveRootDomain)
          ? null
          : `stg.${effectiveRootDomain}`
        const resolvedHotHost = isPlaceholderExampleDomain(effectiveRootDomain)
          ? null
          : `hot.${effectiveRootDomain}`
        const candidateSecrets: Array<[string, string]> = [
          ['COOLIFY_URL', effectiveCoolifyUrl],
          ['COOLIFY_HEALTHCHECK_URL', healthcheckUrl],
          ['COOLIFY_API_TOKEN', coolifyApiToken],
          ['COOLIFY_APP_UUID', coolifyAppUuid]
        ]
        if (resolvedDevHost) {
          candidateSecrets.push(['COOLIFY_DEV_HEALTHCHECK_URL', `https://${resolvedDevHost}/api/health`])
        }
        if (resolvedStgHost) {
          candidateSecrets.push(['COOLIFY_STG_HEALTHCHECK_URL', `https://${resolvedStgHost}/api/health`])
        }
        if (resolvedHotHost) {
          candidateSecrets.push(['COOLIFY_HOT_HEALTHCHECK_URL', `https://${resolvedHotHost}/api/health`])
        }
        if (env.COOLIFY_DEV_APP_UUID?.trim()) {
          candidateSecrets.push(['COOLIFY_DEV_APP_UUID', validateCoolifyAppUuid(env.COOLIFY_DEV_APP_UUID)!])
        }
        if (env.COOLIFY_STG_APP_UUID?.trim()) {
          candidateSecrets.push(['COOLIFY_STG_APP_UUID', validateCoolifyAppUuid(env.COOLIFY_STG_APP_UUID)!])
        }
        if (env.COOLIFY_HOT_APP_UUID?.trim()) {
          candidateSecrets.push(['COOLIFY_HOT_APP_UUID', validateCoolifyAppUuid(env.COOLIFY_HOT_APP_UUID)!])
        }
        if (env.TAILSCALE_OAUTH_CLIENT_ID?.trim() && env.TAILSCALE_OAUTH_SECRET?.trim()) {
          candidateSecrets.push(
            ['TAILSCALE_OAUTH_CLIENT_ID', env.TAILSCALE_OAUTH_CLIENT_ID.trim()],
            ['TAILSCALE_OAUTH_SECRET', env.TAILSCALE_OAUTH_SECRET.trim()]
          )
        }

        for (const [secretName, secretValue] of candidateSecrets) {
          try {
            exec('gh', ['secret', 'set', secretName, '--repo', repository], {
              cwd,
              input: secretValue
            })
            syncedGithubSecrets.push(secretName)
          } catch {
            warnings.push(
              `Could not set GitHub Actions secret '${secretName}' on '${repository}' automatically (run 'gh secret set ${secretName} --repo ${repository}').`
            )
          }
        }
      }
    }
  }

  // 6. Auto-open new browser tab to https://coolify.<user-domain> (or https://coolify.<ip>.sslip.io / http://<tailscale-ip>:8000) once provisioning completes!
  let browserOpened = false
  let openedBrowserUrl: string | null = null
  const shouldAutoOpenBrowser =
    !options.scaffoldOnly &&
    !options.noBrowser &&
    !isPlaceholderExampleDomain(finalCoolifyUrl) &&
    (finalAccess.zeroDomainMode !== 'ssh-tunnel' || Boolean(explicitValidatedCoolifyUrl)) &&
    isEncryptedOrPrivateCoolifyUrl(finalCoolifyUrl) &&
    !/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]|::1)(?::\d+)?(?:\/|$)/i.test(finalCoolifyUrl) &&
    (Boolean(options.openBrowserImpl) ||
      (!isTruthyFlag(env.CI) && (!process.env.NODE_TEST_CONTEXT || Boolean(options.exec))))

  if (shouldAutoOpenBrowser) {
    log(`Opening Coolify dashboard in a new browser tab (${finalCoolifyUrl})...`)
    browserOpened = options.openBrowserImpl
      ? options.openBrowserImpl(finalCoolifyUrl)
      : openCoolifyUrlInBrowser(finalCoolifyUrl, exec)
    if (browserOpened) {
      openedBrowserUrl = finalCoolifyUrl
    }
  }

  // Best-effort remote branch protection warning on live Coolify provisioning
  if (!options.scaffoldOnly && repository) {
    const [repoOwner, repoName] = repository.split('/')
    if (repoOwner && repoName) {
      try {
        const ghTokenForProtectionCheck = resolveGitHubToken({ env }).token
        let configuredDevBranch = 'dev'
        const eggyConfigPath = join(cwd, '.github', 'eggy.json')
        if (existsSync(eggyConfigPath) && !lstatSync(eggyConfigPath).isSymbolicLink()) {
          try {
            const parsedEggy = JSON.parse(readFileSync(eggyConfigPath, 'utf8')) as {
              devBranch?: unknown
            }
            if (typeof parsedEggy.devBranch === 'string' && parsedEggy.devBranch.trim()) {
              configuredDevBranch = validateCoolifyBranchName(parsedEggy.devBranch)
            }
          } catch {
            // Keep safe 'dev' fallback if optional metadata is malformed
          }
        }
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
          devBranch: configuredDevBranch
        })
        if (prot.warning) {
          warnings.push(prot.warning)
          log(`⚠️  ${prot.warning}`)
        }
      } catch {
        // Non-fatal: Coolify provisioning always proceeds
      }
    }
  }

  return {
    mode: options.scaffoldOnly ? 'scaffold-only' : 'provisioned',
    repository,
    mainBranch,
    autoDeployTrigger: `push:${mainBranch} + release:published -> .github/workflows/coolify-deploy.yml`,
    cloud: {
      provider: cloudProvider,
      providerName: cloudPreset.name,
      costBadge: cloudPreset.costBadge,
      region: cloudRegion,
      instanceType: cloudInstanceType,
      instanceName: cloudInstanceName,
      vmProvisioned,
      provisionMethod
    },
    server: {
      host,
      user,
      port,
      sshKeyPath: keyInfo.keyPath,
      generatedNewSshKey: keyInfo.generated,
      generatedPublicKey: keyInfo.publicKey,
      knownHostsPath,
      preflight
    },
    domains: {
      userDomain,
      appDomain,
      appOrigin,
      devDomain: isPlaceholderExampleDomain(effectiveRootDomain)
        ? null
        : `dev.${effectiveRootDomain}`,
      stgDomain: isPlaceholderExampleDomain(effectiveRootDomain)
        ? null
        : `stg.${effectiveRootDomain}`,
      hotDomain: isPlaceholderExampleDomain(effectiveRootDomain)
        ? null
        : `hot.${effectiveRootDomain}`,
      apiDomain:
        isPlaceholderExampleDomain(effectiveRootDomain) ||
        (localMeta.projectType !== 'fullstack' && localMeta.projectType !== 'backend')
          ? null
          : `api.${effectiveRootDomain}`,
      healthcheckUrl,
      coolifyDomain,
      coolifyUrl: finalCoolifyUrl,
      zeroDomainMode: finalAccess.zeroDomainMode,
      sshTunnelCommand: finalAccess.sshTunnelCommand
    },
    integrations,
    thirdPartyReadiness,
    coolifyApiConfigured,
    coolifyAppUuid,
    browserOpened,
    openedBrowserUrl,
    syncedGithubSecrets,
    writtenFiles,
    warnings
  }
}
