/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { CliError } from '../auth.js'
import {
  BACKEND_DATABASE_PROVIDERS,
  BACKEND_DATABASES,
  BACKEND_ORMS
} from '../backend-preset.js'
import {
  AUTH_OAUTH_PROVIDERS,
  COOLIFY_CLOUD_PROVIDERS,
  CREATE_AI_MODELS,
  CREATE_AI_SDK_PROVIDERS,
  CREATE_AI_THINKING_LEVELS,
  CREATE_ANALYTICS_PROVIDERS,
  CREATE_ANDROID_PLAY_TRACKS,
  CREATE_BILLING_PROVIDERS,
  CREATE_CHATOPS_PROVIDERS,
  CREATE_CONTAINER_REGISTRIES,
  CREATE_DATABASE_ENGINES,
  CREATE_DATABASE_ORMS,
  CREATE_DATABASE_PROVIDERS,
  CREATE_DEFAULT_THEMES,
  CREATE_DESKTOP_FRAMEWORKS,
  CREATE_DESKTOP_LINUX_STORES,
  CREATE_DESKTOP_TARGET_OS,
  CREATE_DOCKER_BASE_RUNTIMES,
  CREATE_DOCKER_PLATFORMS,
  CREATE_DOCKER_REGISTRY_TARGETS,
  CREATE_GITHUB_ACTION_BRANDING_COLORS,
  CREATE_GITHUB_ACTION_BRANDING_ICONS,
  CREATE_GITHUB_APP_PERMISSION_PRESETS,
  CREATE_GITHUB_MARKETPLACE_CATEGORIES,
  CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES,
  CREATE_IOS_RELEASE_TRACKS,
  CREATE_MERGER_PROVIDERS,
  CREATE_MOBILE_BUILD_ENGINES,
  CREATE_MOBILE_FRAMEWORKS,
  CREATE_MOBILE_PLATFORMS,
  CREATE_MONITORING_PROVIDERS,
  CREATE_NOTIFICATION_TRANSPORTS,
  CREATE_NPM_REGISTRY_TARGETS,
  CREATE_PAYMENT_GATEWAYS,
  CREATE_PM_PROVIDERS,
  CREATE_PROD_SUBDOMAIN_MODES,
  CREATE_PROGRAMMING_LANGUAGES,
  CREATE_QUEUE_PROVIDERS,
  CREATE_SHELL_MODES,
  CREATE_STORAGE_PROVIDERS,
  CREATE_UPTIME_PROVIDERS,
  EGGY_PRIMARY_PROJECT_TYPES,
  SHADCN_BASE_COLORS,
  SHADCN_BASES,
  SHADCN_CHART_COLORS,
  SHADCN_FONT_HEADINGS,
  SHADCN_FONTS,
  SHADCN_ICON_LIBRARIES,
  SHADCN_MENU_ACCENTS,
  SHADCN_MENU_COLORS,
  SHADCN_RADII,
  SHADCN_STYLES,
  SHADCN_TEMPLATES,
  SHADCN_THEMES,
  STANDARD_ADDITIONAL_SUBDOMAINS,
  type AuthOAuthProvider,
  type EggyCreateArchitecturePresetId,
  type EggyCreateDatabaseEngine,
  type EggyCreateDatabaseOrm,
  type EggyCreateDatabaseProvider,
  type EggyCreatePaymentGatewayId,
  type EggyCreateProdSubdomainMode,
  type EggyCreateProgrammingLanguageId
} from '../enums/index.js'
import {
  NAMED_SHADCN_PRESETS,
  validateShadcnConfiguration,
  type ShadcnUiConfiguration
} from '../shadcn-preset.js'
import {
  buildRecommendedInitialAiPrompt,
  createDefaultDistributionConfig,
  createDefaultEggyCreatePresetState,
  createDefaultGovernanceSelection,
  createDefaultNotificationSelection,
  createDefaultPhoneProviderSelection,
  createDefaultThirdPartySelection,
  EXTRA_DB_ENGINES,
  getCompatibleBackendDatabaseOptions,
  getCompatibleCreateDatabaseOptions,
  MAX_PAYMENT_GATEWAYS,
  MAX_SOCIAL_AUTH_PROVIDERS,
  sanitizeCustomLanguageLabel,
  sanitizeDistributionConfig,
  sanitizeGitHubWebhookEventsCsv,
  sanitizeSubdomainLabel,
  type EggyCreateAdditionalDatabase,
  type EggyCreateDistributionConfig,
  type EggyCreateGovernanceSelection,
  type EggyCreateNotificationSelection,
  type EggyCreatePhoneProviderSelection,
  type EggyCreatePresetState,
  type EggyCreateThirdPartySelection
} from './preset-catalogs-and-state.js'

// ============================================================================
// Ultra-Short Base62 Bitpacked Eggy Preset-Token (`e<Base62>`, e.g. `e09m`)
// ============================================================================

const BASE62_ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

const ALL_CREATE_ARCHITECTURES: readonly EggyCreateArchitecturePresetId[] = [
  ...EGGY_PRIMARY_PROJECT_TYPES,
  'custom'
]
const LEGACY_CREATE_ARCHITECTURES_8: readonly EggyCreateArchitecturePresetId[] = [
  'fullstack',
  'frontend',
  'backend',
  'mobile',
  'desktop',
  'cli',
  'npm-library',
  'custom'
]
const DEPLOYMENT_TARGETS = ['vercel', 'coolify', 'none'] as const

function bigIntToBase62(num: bigint, minLength = 1): string {
  if (num <= 0n) {
    return '0'.repeat(Math.max(1, minLength))
  }
  let n = num
  let out = ''
  while (n > 0n) {
    const rem = Number(n % 62n)
    out = BASE62_ALPHABET[rem]! + out
    n /= 62n
  }
  return out.length < minLength ? out.padStart(minLength, '0') : out
}

function base62ToBigInt(str: string): bigint {
  if (!str || !/^[0-9A-Za-z]+$/.test(str)) {
    throw new CliError('Eggy preset token contains invalid Base62 characters.')
  }
  let out = 0n
  for (let i = 0; i < str.length; i += 1) {
    const idx = BASE62_ALPHABET.indexOf(str[i]!)
    if (idx < 0) {
      throw new CliError('Eggy preset token contains invalid Base62 characters.')
    }
    out = out * 62n + BigInt(idx)
  }
  return out
}

function computeFnv1a8(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  const u32 = hash >>> 0
  return ((u32 >>> 24) ^ (u32 >>> 16) ^ (u32 >>> 8) ^ u32) & 0xff
}

function computeFnv1a12(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  const u32 = hash >>> 0
  return ((u32 >>> 12) ^ (u32 & 0xfff)) & 0xfff
}

function computeFnv1a16(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  const u32 = hash >>> 0
  return ((u32 >>> 16) ^ (u32 & 0xffff)) & 0xffff
}

function computeFnv1aHex8(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function bitWidthOf(arr: readonly unknown[]): number {
  let bits = 1
  while ((1 << bits) < arr.length) {
    bits += 1
  }
  return bits
}

const COMPAT_DB_TUPLES: ReadonlyArray<{
  engine: EggyCreateDatabaseEngine
  provider: EggyCreateDatabaseProvider
  orm: EggyCreateDatabaseOrm
}> = (() => {
  const list: Array<{
    engine: EggyCreateDatabaseEngine
    provider: EggyCreateDatabaseProvider
    orm: EggyCreateDatabaseOrm
  }> = []
  for (const engine of CREATE_DATABASE_ENGINES) {
    const compat = getCompatibleCreateDatabaseOptions(engine)
    for (const provider of compat.providers) {
      for (const orm of compat.orms) {
        list.push({ engine, provider, orm })
      }
    }
  }
  return list
})()

const EXTRA_COMPAT_DB_TUPLES: ReadonlyArray<EggyCreateAdditionalDatabase> = (() => {
  const list: EggyCreateAdditionalDatabase[] = []
  for (const engine of EXTRA_DB_ENGINES) {
    const compat = getCompatibleCreateDatabaseOptions(engine)
    for (const provider of compat.providers) {
      for (const orm of compat.orms) {
        if (provider !== 'none' && orm !== 'none') {
          list.push({ engine, provider, orm })
        }
      }
    }
  }
  return list
})()

const SOCIAL_MAX3_COMBOS: ReadonlyArray<readonly AuthOAuthProvider[]> = (() => {
  const n = AUTH_OAUTH_PROVIDERS.length
  const out: Array<readonly AuthOAuthProvider[]> = [[]]
  for (let i = 0; i < n; i += 1) {
    out.push([AUTH_OAUTH_PROVIDERS[i]!])
  }
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      out.push([AUTH_OAUTH_PROVIDERS[i]!, AUTH_OAUTH_PROVIDERS[j]!])
    }
  }
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      for (let k = j + 1; k < n; k += 1) {
        out.push([
          AUTH_OAUTH_PROVIDERS[i]!,
          AUTH_OAUTH_PROVIDERS[j]!,
          AUTH_OAUTH_PROVIDERS[k]!
        ])
      }
    }
  }
  return out
})()

function findSocialComboIndex(providers: readonly AuthOAuthProvider[]): number {
  const canonical = AUTH_OAUTH_PROVIDERS.filter((id) => providers.includes(id)).slice(
    0,
    MAX_SOCIAL_AUTH_PROVIDERS
  )
  const key = canonical.join(',')
  const idx = SOCIAL_MAX3_COMBOS.findIndex((c) => c.join(',') === key)
  return idx >= 0 ? idx : 0
}

function findCompatDbTupleIndex(
  engine: EggyCreateDatabaseEngine,
  provider: EggyCreateDatabaseProvider,
  orm: EggyCreateDatabaseOrm
): number {
  const idx = COMPAT_DB_TUPLES.findIndex(
    (t) => t.engine === engine && t.provider === provider && t.orm === orm
  )
  return idx >= 0 ? idx : 0
}

function findExtraCompatDbTupleIndex(extra: EggyCreateAdditionalDatabase): number {
  const idx = EXTRA_COMPAT_DB_TUPLES.findIndex(
    (t) => t.engine === extra.engine && t.provider === extra.provider && t.orm === extra.orm
  )
  return idx >= 0 ? idx : 0
}

const SPARSE_PATCH_FIELD_WIDTHS: readonly number[] = [
  bitWidthOf(LEGACY_CREATE_ARCHITECTURES_8),
  bitWidthOf(SHADCN_STYLES),
  bitWidthOf(SHADCN_BASE_COLORS),
  bitWidthOf(SHADCN_THEMES),
  bitWidthOf(SHADCN_CHART_COLORS),
  bitWidthOf(SHADCN_FONT_HEADINGS),
  bitWidthOf(SHADCN_FONTS),
  bitWidthOf(SHADCN_ICON_LIBRARIES),
  bitWidthOf(SHADCN_RADII),
  bitWidthOf(SHADCN_MENU_COLORS),
  bitWidthOf(SHADCN_MENU_ACCENTS),
  bitWidthOf(SHADCN_TEMPLATES),
  bitWidthOf(SHADCN_BASES),
  4,
  bitWidthOf(DEPLOYMENT_TARGETS),
  bitWidthOf(COOLIFY_CLOUD_PROVIDERS),
  4,
  bitWidthOf(COMPAT_DB_TUPLES) + 2,
  5,
  STANDARD_ADDITIONAL_SUBDOMAINS.length,
  3,
  bitWidthOf(SOCIAL_MAX3_COMBOS),
  4,
  6,
  CREATE_PAYMENT_GATEWAYS.length,
  4 + bitWidthOf(CREATE_NOTIFICATION_TRANSPORTS),
  6,
  14
]

function packThirdPartyBools(tp: EggyCreateThirdPartySelection): number {
  return (
    (tp.coderabbit ? 1 : 0) |
    (tp.codecov ? 2 : 0) |
    (tp.resend ? 4 : 0) |
    (tp.turnstile ? 8 : 0) |
    (tp.cache ? 16 : 0) |
    (tp.e2e ? 32 : 0)
  )
}

function packThirdPartyEnums(tp: EggyCreateThirdPartySelection): number {
  const m = Math.max(0, CREATE_MERGER_PROVIDERS.indexOf(tp.merger))
  const mo = Math.max(0, CREATE_MONITORING_PROVIDERS.indexOf(tp.monitoring))
  const u = Math.max(0, CREATE_UPTIME_PROVIDERS.indexOf(tp.uptime))
  const a = Math.max(0, CREATE_ANALYTICS_PROVIDERS.indexOf(tp.analytics))
  const q = Math.max(0, CREATE_QUEUE_PROVIDERS.indexOf(tp.queue))
  const b = Math.max(0, CREATE_BILLING_PROVIDERS.indexOf(tp.billing))
  const s = Math.max(0, CREATE_STORAGE_PROVIDERS.indexOf(tp.storage))
  return m | (mo << 2) | (u << 4) | (a << 6) | (q << 8) | (b << 10) | (s << 12)
}

function unpackThirdParties(tpBools: number, tpEnums: number): EggyCreateThirdPartySelection {
  return {
    coderabbit: Boolean(tpBools & 1),
    codecov: Boolean(tpBools & 2),
    resend: Boolean(tpBools & 4),
    turnstile: Boolean(tpBools & 8),
    cache: Boolean(tpBools & 16),
    e2e: Boolean(tpBools & 32),
    merger: CREATE_MERGER_PROVIDERS[tpEnums & 3] ?? 'builtin',
    monitoring: CREATE_MONITORING_PROVIDERS[(tpEnums >> 2) & 3] ?? 'sentry',
    uptime: CREATE_UPTIME_PROVIDERS[(tpEnums >> 4) & 3] ?? 'betterstack',
    analytics: CREATE_ANALYTICS_PROVIDERS[(tpEnums >> 6) & 3] ?? 'posthog',
    queue: CREATE_QUEUE_PROVIDERS[(tpEnums >> 8) & 3] ?? 'inngest',
    billing: CREATE_BILLING_PROVIDERS[(tpEnums >> 10) & 3] ?? 'polar',
    storage: CREATE_STORAGE_PROVIDERS[(tpEnums >> 12) & 3] ?? 'cloudflare-r2'
  }
}

class BitWriter {
  private value = 0n
  private bitPos = 0n

  write(bits: number | bigint, width: number): void {
    const mask = (1n << BigInt(width)) - 1n
    const v = BigInt(bits) & mask
    this.value |= v << this.bitPos
    this.bitPos += BigInt(width)
  }

  writeEnum<T>(arr: readonly T[], item: T): void {
    const idx = arr.indexOf(item)
    this.write(idx >= 0 ? idx : 0, bitWidthOf(arr))
  }

  finishWithSentinel(): bigint {
    return this.value | (1n << this.bitPos)
  }
}

class BitReader {
  private value: bigint
  private remainingBits: number

  constructor(withSentinel: bigint) {
    if (withSentinel < 1n) {
      throw new CliError('Malformed Eggy preset token bitstream.')
    }
    let msb = 0
    let tmp = withSentinel
    while (tmp > 1n) {
      tmp >>= 1n
      msb += 1
    }
    const mask = msb > 0 ? (1n << BigInt(msb)) - 1n : 0n
    this.value = withSentinel & mask
    this.remainingBits = msb
  }

  read(width: number): number {
    if (this.remainingBits < width) {
      throw new CliError('Malformed Eggy preset token bitstream.')
    }
    const mask = (1n << BigInt(width)) - 1n
    const out = Number(this.value & mask)
    this.value >>= BigInt(width)
    this.remainingBits -= width
    return out
  }

  readBigInt(width: number): bigint {
    if (this.remainingBits < width) {
      throw new CliError('Malformed Eggy preset token bitstream.')
    }
    const mask = (1n << BigInt(width)) - 1n
    const out = this.value & mask
    this.value >>= BigInt(width)
    this.remainingBits -= width
    return out
  }

  readEnum<T>(arr: readonly T[], fallback: T): T {
    const idx = this.read(bitWidthOf(arr))
    return arr[idx] ?? fallback
  }

  isFinished(): boolean {
    return this.remainingBits === 0
  }
}

interface PresetFreeTextExtension {
  langs?: string[]
  subs?: string[]
  stg?: string
  htf?: string
  ehtf?: boolean
  dev?: string
  api?: string
  bof?: string
  cfy?: string
  pm?: EggyCreateProdSubdomainMode
  pc?: string
  pwr?: boolean
  crg?: string
  gov?: Partial<EggyCreateGovernanceSelection>
  php?: Partial<EggyCreatePhoneProviderSelection>
  tps?: Partial<EggyCreateThirdPartySelection>
  dist?: Partial<EggyCreateDistributionConfig> | EggyCreateDistributionConfig
}

export const EGGY_PRESET_TOKEN_LENGTH = 9

export function isEggyCreatePresetTokenFormat(rawToken: string): boolean {
  const trimmed = String(rawToken ?? '').trim()
  return (
    /^e[0-9A-Za-z]{3,2048}$/.test(trimmed) ||
    /^eggy1_[A-Za-z0-9_-]+_[0-9a-f]{8}$/i.test(trimmed)
  )
}

const V6_SPACE = 62n ** 8n
const V6_SUBSPACE_B_SIZE = 2n ** 43n
const V6_SUBSPACE_A_LIMIT = V6_SPACE - V6_SUBSPACE_B_SIZE
const V6_MAX_INLINE_PAYLOAD = V6_SUBSPACE_A_LIMIT / 32n
const V6_TIER1_LIMIT = 5_500_000_000_000n
const V6_TIER2_LIMIT = V6_MAX_INLINE_PAYLOAD - 1n - V6_TIER1_LIMIT

const V6_FEISTEL_MASK24 = 0xffffffn
const V6_FEISTEL_ROUND_KEYS = [
  0x9e3779b9,
  0x85ebca6b,
  0xc2b2ae35,
  0x27d4eb2f
] as const

function v6FeistelRoundFn(r24: bigint, roundKey: number): bigint {
  let h = (Number(r24) ^ roundKey) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0
  return BigInt((h ^ (h >>> 16)) & 0xffffff)
}

function v6FeistelPermute48(val: bigint): bigint {
  let cur = val
  do {
    let l = (cur >> 24n) & V6_FEISTEL_MASK24
    let r = cur & V6_FEISTEL_MASK24
    for (let i = 0; i < 4; i += 1) {
      const nextL = r
      const nextR = l ^ v6FeistelRoundFn(r, V6_FEISTEL_ROUND_KEYS[i]!)
      l = nextL
      r = nextR
    }
    cur = (l << 24n) | r
  } while (cur >= V6_SPACE)
  return cur
}

function v6FeistelUnpermute48(val: bigint): bigint {
  let cur = val
  do {
    let l = (cur >> 24n) & V6_FEISTEL_MASK24
    let r = cur & V6_FEISTEL_MASK24
    for (let i = 3; i >= 0; i -= 1) {
      const prevR = l
      const prevL = r ^ v6FeistelRoundFn(l, V6_FEISTEL_ROUND_KEYS[i]!)
      l = prevL
      r = prevR
    }
    cur = (l << 24n) | r
  } while (cur >= V6_SPACE)
  return cur
}

function formatV6Fixed9Token(rawInSpace: bigint): string {
  return `e${bigIntToBase62(v6FeistelPermute48(rawInSpace), 8)}`
}

function computeDeterministicDigest38(canonicalPayload: string): bigint {
  let h1 = 0x811c9dc5
  let h2 = 0xcbf29ce4
  for (let i = 0; i < canonicalPayload.length; i += 1) {
    const ch = canonicalPayload.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193) >>> 0
    h2 ^= ch ^ ((i * 0x9e3779b9) & 0xffff)
    h2 = Math.imul(h2 ^ (h2 >>> 13), 0x85ebca6b) >>> 0
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 0xc2b2ae35) >>> 0
  h2 = Math.imul(h2 ^ (h2 >>> 16), 0x27d4eb2f) >>> 0
  const low32 = BigInt(h1 >>> 0)
  const high6 = BigInt((h2 ^ (h2 >>> 19)) & 0x3f)
  return (high6 << 32n) | low32
}

function computeV6SubspaceBTokenFromPayload(canonicalPayload: string): string {
  const digest38 = computeDeterministicDigest38(canonicalPayload)
  const checksum5 = computeFnv1a8(`e6b:${digest38.toString(36)}`) & 0x1f
  const raw = V6_SUBSPACE_A_LIMIT + ((digest38 << 5n) | BigInt(checksum5))
  return formatV6Fixed9Token(raw)
}

export const DEFAULT_EGGY_PRESET_TOKEN: string = (() => {
  const c0 = computeFnv1a8('e6a:0') & 0x1f
  return formatV6Fixed9Token(BigInt(c0))
})()

export function isDefaultEggyCreatePresetToken(
  rawToken?: string | null
): boolean {
  const trimmed = String(rawToken ?? '').trim()
  return (
    !trimmed ||
    trimmed === DEFAULT_EGGY_PRESET_TOKEN ||
    trimmed === 'e09m'
  )
}

const MAX_IN_MEMORY_PRESET_REGISTRY = 2048
const MAX_DISK_PRESET_REGISTRY = 256
const inMemoryPresetTokenRegistry = new Map<string, string>()

function resolveCliPresetRegistryFilePath(): string {
  const custom = process.env.EGGY_CONFIG_DIR?.trim()
  const dir = custom
    ? resolve(custom)
    : join(resolve(process.env.HOME?.trim() || homedir()), '.config', 'eggy')
  return join(dir, 'preset-tokens.json')
}

function readDiskPresetRegistryPayload(shortCode: string): string | null {
  try {
    const filePath = resolveCliPresetRegistryFilePath()
    if (!existsSync(filePath) || lstatSync(filePath).isSymbolicLink()) {
      return null
    }
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Record<
      string,
      unknown
    >
    const raw = parsed?.[shortCode]
    return typeof raw === 'string' && raw.length >= 10 && raw.length <= 4096
      ? raw
      : null
  } catch {
    return null
  }
}

function persistDiskPresetRegistryEntry(
  shortCode: string,
  canonicalPayload: string
): void {
  try {
    const filePath = resolveCliPresetRegistryFilePath()
    const dir = dirname(filePath)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (lstatSync(dir).isSymbolicLink()) return
    let entries: Record<string, string> = {}
    if (existsSync(filePath)) {
      if (lstatSync(filePath).isSymbolicLink()) return
      try {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Record<
          string,
          unknown
        >
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (
              /^e[0-9A-Za-z]{8}$/.test(k) &&
              typeof v === 'string' &&
              v.length >= 10 &&
              v.length <= 4096
            ) {
              entries[k] = v
            }
          }
        }
      } catch {
        entries = {}
      }
    }
    delete entries[shortCode]
    entries[shortCode] = canonicalPayload
    const keys = Object.keys(entries)
    if (keys.length > MAX_DISK_PRESET_REGISTRY) {
      for (const oldKey of keys.slice(0, keys.length - MAX_DISK_PRESET_REGISTRY)) {
        delete entries[oldKey]
      }
    }
    const tmpPath = `${filePath}.tmp-${process.pid}`
    writeFileSync(tmpPath, `${JSON.stringify(entries)}\n`, {
      encoding: 'utf8',
      mode: 0o600
    })
    renameSync(tmpPath, filePath)
  } catch {
    // Non-fatal cache write failure (e.g. read-only sandbox environment)
  }
}

function storeInMemoryPresetRegistryEntry(
  shortCode: string,
  canonicalPayload: string,
  persistToDisk = true
): void {
  if (inMemoryPresetTokenRegistry.has(shortCode)) {
    inMemoryPresetTokenRegistry.delete(shortCode)
  } else if (inMemoryPresetTokenRegistry.size >= MAX_IN_MEMORY_PRESET_REGISTRY) {
    const oldestKey = inMemoryPresetTokenRegistry.keys().next().value
    if (oldestKey) {
      inMemoryPresetTokenRegistry.delete(oldestKey)
    }
  }
  inMemoryPresetTokenRegistry.set(shortCode, canonicalPayload)
  if (persistToDisk) {
    persistDiskPresetRegistryEntry(shortCode, canonicalPayload)
  }
}

export function isRegistryBackedEggyPresetToken(rawToken: string): boolean {
  const trimmed = String(rawToken ?? '').trim()
  if (!/^e[0-9A-Za-z]{8}$/.test(trimmed)) return false
  const permuted = base62ToBigInt(trimmed.slice(1))
  const raw = v6FeistelUnpermute48(permuted)
  if (raw < V6_SUBSPACE_A_LIMIT) return false
  const offsetB = raw - V6_SUBSPACE_A_LIMIT
  const checksum5 = Number(offsetB & 0x1fn)
  const digest38 = offsetB >> 5n
  return checksum5 === (computeFnv1a8(`e6b:${digest38.toString(36)}`) & 0x1f)
}

export function getRegisteredEggyPresetTokenPayload(
  shortCode: string
): string | null {
  const trimmed = String(shortCode ?? '').trim()
  const mem = inMemoryPresetTokenRegistry.get(trimmed)
  if (mem) return mem
  const disk = readDiskPresetRegistryPayload(trimmed)
  if (disk && registerEggyPresetTokenPayload(trimmed, disk, false)) {
    return inMemoryPresetTokenRegistry.get(trimmed) ?? null
  }
  return null
}

const V5_GOV_WORKFLOW_MODES = ['split-actions', 'unified-action', 'app'] as const
const V5_PHONE_ROUTING = ['geo-smart', 'whatsapp-first', 'sms-first'] as const
const V5_WA_GATEWAYS = ['meta-cloud', 'twilio-whatsapp', 'custom-webhook', 'none'] as const
const V5_SMS_GATEWAYS = [
  'auto',
  'twilio',
  'zenziva',
  'telnyx',
  'vonage',
  'aws-sms',
  'custom-webhook',
  'none'
] as const
const V5_TG_GATEWAYS = ['telegram-bot', 'telegram-gateway', 'custom-webhook', 'none'] as const

const V5_NUM_ATOMS = 42

const V5_ATOM_RADICES: readonly number[] = [
  ALL_CREATE_ARCHITECTURES.length, // 0: architecture (8)
  SHADCN_STYLES.length + 1, // 1: shadcnNamedMacro (9, 0=unused, 1..8=SHADCN_STYLES)
  SHADCN_STYLES.length, // 2: style (8)
  SHADCN_BASE_COLORS.length, // 3: baseColor (8)
  SHADCN_THEMES.length, // 4: theme (25)
  SHADCN_CHART_COLORS.length, // 5: chartColor (25)
  SHADCN_FONT_HEADINGS.length, // 6: heading (23)
  SHADCN_FONTS.length, // 7: font (22)
  SHADCN_ICON_LIBRARIES.length, // 8: iconLibrary (5)
  SHADCN_RADII.length, // 9: radius (5)
  SHADCN_MENU_COLORS.length, // 10: menuColor (4)
  SHADCN_MENU_ACCENTS.length, // 11: menuAccent (2)
  SHADCN_TEMPLATES.length, // 12: template (6)
  SHADCN_BASES.length, // 13: base (2)
  16, // 14: scBits
  DEPLOYMENT_TARGETS.length * COOLIFY_CLOUD_PROVIDERS.length, // 15: deployCombo (18)
  16, // 16: dpBits
  COMPAT_DB_TUPLES.length, // 17: primaryDbTupleIdx
  4, // 18: dbBits
  EXTRA_COMPAT_DB_TUPLES.length + 1, // 19: extraDb0
  EXTRA_COMPAT_DB_TUPLES.length + 1, // 20: extraDb1
  32 * CREATE_PROD_SUBDOMAIN_MODES.length, // 21: dmPacked (128)
  1 << STANDARD_ADDITIONAL_SUBDOMAINS.length, // 22: stdSubMask (64)
  8, // 23: phBits
  SOCIAL_MAX3_COMBOS.length, // 24: socialComboIdx
  32, // 25: auBits5 (incl. passwordReset)
  64, // 26: sfBits
  CREATE_PAYMENT_GATEWAYS.length + 1, // 27: paymentChoice (9)
  16 * CREATE_NOTIFICATION_TRANSPORTS.length, // 28: notifPacked (64)
  64, // 29: tpBools
  CREATE_MERGER_PROVIDERS.length, // 30
  CREATE_MONITORING_PROVIDERS.length, // 31
  CREATE_UPTIME_PROVIDERS.length, // 32
  CREATE_ANALYTICS_PROVIDERS.length, // 33
  CREATE_QUEUE_PROVIDERS.length, // 34
  CREATE_BILLING_PROVIDERS.length, // 35
  CREATE_STORAGE_PROVIDERS.length, // 36
  CREATE_AI_SDK_PROVIDERS.length, // 37: tp.aiSdk (4)
  40, // 38: tpRestOptionalExtras (4 * 5 * 2)
  2, // 39: gov.accountType (2 -> non-default radix = 1!)
  192, // 40: govRestModes (3 * 2 * 2 * 2 * 8)
  3072 // 41: phoneProvidersPacked (3 * 4 * 8 * 4 * 8)
]

function v5Binom(n: number, r: number): bigint {
  if (r < 0 || r > n) return 0n
  if (r === 0 || r === n) return 1n
  const k = Math.min(r, n - r)
  let res = 1n
  for (let i = 1; i <= k; i += 1) {
    res = (res * BigInt(n - k + i)) / BigInt(i)
  }
  return res
}

function v5Tier1CombSpace(): bigint {
  let sum = 0n
  for (let m = 1; m <= 6; m += 1) {
    sum += v5Binom(V5_NUM_ATOMS, m)
  }
  return sum
}

function v5UnrankSubset(n: number, k: number, rankInK: bigint): number[] {
  const atoms = new Array<number>(k)
  let rem = rankInK
  let upper = n
  for (let j = k; j >= 1; j -= 1) {
    let x = upper - 1
    while (x >= j && v5Binom(x, j) > rem) {
      x -= 1
    }
    atoms[j - 1] = x
    rem -= v5Binom(x, j)
    upper = x
  }
  return atoms
}

function v5ToNonDefaultIndex(curIdx: number, defIdx: number): number {
  return curIdx < defIdx ? curIdx : curIdx - 1
}

function v5FromNonDefaultIndex(nonDefIdx: number, defIdx: number): number {
  return nonDefIdx < defIdx ? nonDefIdx : nonDefIdx + 1
}

function packTpRestExtras(tp: EggyCreateThirdPartySelection): number {
  const chatIdx = Math.max(0, CREATE_CHATOPS_PROVIDERS.indexOf(tp.chatops ?? 'none'))
  const pmIdx = Math.max(0, CREATE_PM_PROVIDERS.indexOf(tp.projectManagement ?? 'none'))
  const regIdx = Math.max(
    0,
    CREATE_CONTAINER_REGISTRIES.indexOf(tp.containerRegistry ?? 'none')
  )
  return (chatIdx * 5 + pmIdx) * 2 + regIdx
}

function unpackTpRestExtras(packed: number, target: EggyCreateThirdPartySelection): void {
  let v = packed
  const regIdx = v % 2
  v = Math.floor(v / 2)
  const pmIdx = v % 5
  const chatIdx = Math.floor(v / 5) % 4
  target.chatops = CREATE_CHATOPS_PROVIDERS[chatIdx] ?? 'none'
  target.projectManagement = CREATE_PM_PROVIDERS[pmIdx] ?? 'none'
  target.containerRegistry = CREATE_CONTAINER_REGISTRIES[regIdx] ?? 'none'
}

function packGovRestModes(gov: EggyCreateGovernanceSelection): number {
  let v = Math.max(0, V5_GOV_WORKFLOW_MODES.indexOf(gov.workflowMode))
  v = v * 2 + (gov.hashAlgorithm === 'sha-256' ? 1 : 0)
  v = v * 2 + (gov.coolifyNetworkSecurity === 'ufw-only' ? 1 : 0)
  v = v * 2 + (gov.coolifyIngress === 'cloudflare-tunnel' ? 1 : 0)
  const bools =
    (gov.syncFloatingTags ? 1 : 0) |
    (gov.publishGithubPackages ? 2 : 0) |
    (gov.revokeOnPost ? 4 : 0)
  return v * 8 + bools
}

function unpackGovRestModes(
  packed: number,
  base: EggyCreateGovernanceSelection
): EggyCreateGovernanceSelection {
  let v = packed
  const bools = v % 8
  v = Math.floor(v / 8)
  const ingressBit = v % 2
  v = Math.floor(v / 2)
  const secBit = v % 2
  v = Math.floor(v / 2)
  const hashBit = v % 2
  const wfIdx = Math.floor(v / 2) % 3
  return {
    ...base,
    workflowMode: V5_GOV_WORKFLOW_MODES[wfIdx] ?? 'app',
    hashAlgorithm: hashBit === 1 ? 'sha-256' : 'sha-1',
    coolifyNetworkSecurity: secBit === 1 ? 'ufw-only' : 'tailscale',
    coolifyIngress: ingressBit === 1 ? 'cloudflare-tunnel' : 'traefik',
    syncFloatingTags: Boolean(bools & 1),
    publishGithubPackages: Boolean(bools & 2),
    revokeOnPost: Boolean(bools & 4)
  }
}

function buildInitialV5AtomDefaults(): number[] {
  const def = createDefaultEggyCreatePresetState()
  const dTp = createDefaultThirdPartySelection()
  const defGov = createDefaultGovernanceSelection()
  const defPhp = createDefaultPhoneProviderSelection()
  return [
    Math.max(0, ALL_CREATE_ARCHITECTURES.indexOf(def.architecture)),
    0,
    Math.max(0, SHADCN_STYLES.indexOf(def.shadcn.style)),
    Math.max(0, SHADCN_BASE_COLORS.indexOf(def.shadcn.baseColor)),
    Math.max(0, SHADCN_THEMES.indexOf(def.shadcn.theme)),
    Math.max(0, SHADCN_CHART_COLORS.indexOf(def.shadcn.chartColor)),
    Math.max(0, SHADCN_FONT_HEADINGS.indexOf(def.shadcn.heading)),
    Math.max(0, SHADCN_FONTS.indexOf(def.shadcn.font)),
    Math.max(0, SHADCN_ICON_LIBRARIES.indexOf(def.shadcn.iconLibrary)),
    Math.max(0, SHADCN_RADII.indexOf(def.shadcn.radius)),
    Math.max(0, SHADCN_MENU_COLORS.indexOf(def.shadcn.menuColor)),
    Math.max(0, SHADCN_MENU_ACCENTS.indexOf(def.shadcn.menuAccent)),
    Math.max(0, SHADCN_TEMPLATES.indexOf(def.shadcn.template)),
    Math.max(0, SHADCN_BASES.indexOf(def.shadcn.base)),
    0b0011,
    0,
    1,
    findCompatDbTupleIndex(def.database.engine, def.database.provider, def.database.orm),
    3,
    0,
    0,
    1 | 2 | 4 | 16,
    0,
    3,
    findSocialComboIndex(def.socialProviders),
    1 | 2 | 4 | 16,
    31,
    0,
    7,
    packThirdPartyBools(dTp),
    Math.max(0, CREATE_MERGER_PROVIDERS.indexOf(dTp.merger)),
    Math.max(0, CREATE_MONITORING_PROVIDERS.indexOf(dTp.monitoring)),
    Math.max(0, CREATE_UPTIME_PROVIDERS.indexOf(dTp.uptime)),
    Math.max(0, CREATE_ANALYTICS_PROVIDERS.indexOf(dTp.analytics)),
    Math.max(0, CREATE_QUEUE_PROVIDERS.indexOf(dTp.queue)),
    Math.max(0, CREATE_BILLING_PROVIDERS.indexOf(dTp.billing)),
    Math.max(0, CREATE_STORAGE_PROVIDERS.indexOf(dTp.storage)),
    Math.max(0, CREATE_AI_SDK_PROVIDERS.indexOf(dTp.aiSdk ?? 'none')),
    packTpRestExtras(dTp),
    0,
    packGovRestModes(defGov),
    packPhoneProviders(defPhp)
  ]
}

function applyNamedMacroToV5Defaults(
  namedStyle: (typeof SHADCN_STYLES)[number],
  defs: number[]
): void {
  const named = NAMED_SHADCN_PRESETS[namedStyle]
  defs[2] = Math.max(0, SHADCN_STYLES.indexOf(named.style))
  defs[3] = Math.max(0, SHADCN_BASE_COLORS.indexOf(named.baseColor))
  defs[4] = Math.max(0, SHADCN_THEMES.indexOf(named.theme))
  defs[5] = Math.max(0, SHADCN_CHART_COLORS.indexOf(named.chartColor))
  defs[6] = Math.max(0, SHADCN_FONT_HEADINGS.indexOf(named.fontHeading))
  defs[7] = Math.max(0, SHADCN_FONTS.indexOf(named.font))
  defs[8] = Math.max(0, SHADCN_ICON_LIBRARIES.indexOf(named.iconLibrary))
  defs[9] = Math.max(0, SHADCN_RADII.indexOf(named.radius))
  defs[10] = Math.max(0, SHADCN_MENU_COLORS.indexOf(named.menuColor))
  defs[11] = Math.max(0, SHADCN_MENU_ACCENTS.indexOf(named.menuAccent))
}

function packTpOptionalExtras(tp: EggyCreateThirdPartySelection): number {
  const aiIdx = Math.max(0, CREATE_AI_SDK_PROVIDERS.indexOf(tp.aiSdk ?? 'none'))
  const chatIdx = Math.max(0, CREATE_CHATOPS_PROVIDERS.indexOf(tp.chatops ?? 'none'))
  const pmIdx = Math.max(0, CREATE_PM_PROVIDERS.indexOf(tp.projectManagement ?? 'none'))
  const regIdx = Math.max(0, CREATE_CONTAINER_REGISTRIES.indexOf(tp.containerRegistry ?? 'none'))
  return ((aiIdx * 4 + chatIdx) * 5 + pmIdx) * 2 + regIdx
}

function unpackTpOptionalExtras(packed: number, target: EggyCreateThirdPartySelection): void {
  let v = packed
  const regIdx = v % 2
  v = Math.floor(v / 2)
  const pmIdx = v % 5
  v = Math.floor(v / 5)
  const chatIdx = v % 4
  const aiIdx = Math.floor(v / 4) % 4
  target.aiSdk = CREATE_AI_SDK_PROVIDERS[aiIdx] ?? 'none'
  target.chatops = CREATE_CHATOPS_PROVIDERS[chatIdx] ?? 'none'
  target.projectManagement = CREATE_PM_PROVIDERS[pmIdx] ?? 'none'
  target.containerRegistry = CREATE_CONTAINER_REGISTRIES[regIdx] ?? 'none'
}

function packGovFlagsAndModes(gov: EggyCreateGovernanceSelection): number {
  let v = gov.accountType === 'organization' ? 1 : 0
  v = v * 3 + Math.max(0, V5_GOV_WORKFLOW_MODES.indexOf(gov.workflowMode))
  v = v * 2 + (gov.hashAlgorithm === 'sha-256' ? 1 : 0)
  v = v * 2 + (gov.coolifyNetworkSecurity === 'ufw-only' ? 1 : 0)
  v = v * 2 + (gov.coolifyIngress === 'cloudflare-tunnel' ? 1 : 0)
  const bools =
    (gov.syncFloatingTags ? 1 : 0) |
    (gov.publishGithubPackages ? 2 : 0) |
    (gov.revokeOnPost ? 4 : 0)
  return v * 8 + bools
}

function unpackGovFlagsAndModes(
  packed: number,
  base: EggyCreateGovernanceSelection
): EggyCreateGovernanceSelection {
  let v = packed
  const bools = v % 8
  v = Math.floor(v / 8)
  const ingressBit = v % 2
  v = Math.floor(v / 2)
  const secBit = v % 2
  v = Math.floor(v / 2)
  const hashBit = v % 2
  v = Math.floor(v / 2)
  const wfIdx = v % 3
  const acctBit = Math.floor(v / 3) % 2
  return {
    ...base,
    accountType: acctBit === 1 ? 'organization' : 'personal',
    workflowMode: V5_GOV_WORKFLOW_MODES[wfIdx] ?? 'app',
    hashAlgorithm: hashBit === 1 ? 'sha-256' : 'sha-1',
    coolifyNetworkSecurity: secBit === 1 ? 'ufw-only' : 'tailscale',
    coolifyIngress: ingressBit === 1 ? 'cloudflare-tunnel' : 'traefik',
    syncFloatingTags: Boolean(bools & 1),
    publishGithubPackages: Boolean(bools & 2),
    revokeOnPost: Boolean(bools & 4)
  }
}

function packPhoneProviders(php: EggyCreatePhoneProviderSelection): number {
  let v = Math.max(0, V5_PHONE_ROUTING.indexOf(php.routing))
  v = v * 4 + Math.max(0, V5_WA_GATEWAYS.indexOf(php.whatsappGateway))
  v = v * 8 + Math.max(0, V5_SMS_GATEWAYS.indexOf(php.smsGateway))
  v = v * 4 + Math.max(0, V5_TG_GATEWAYS.indexOf(php.telegramGateway))
  const alerts =
    (php.securityAlerts ? 1 : 0) | (php.backupMfa ? 2 : 0) | (php.releaseAlerts ? 4 : 0)
  return v * 8 + alerts
}

function unpackPhoneProviders(packed: number): EggyCreatePhoneProviderSelection {
  let v = packed
  const alerts = v % 8
  v = Math.floor(v / 8)
  const tgIdx = v % 4
  v = Math.floor(v / 4)
  const smsIdx = v % 8
  v = Math.floor(v / 8)
  const waIdx = v % 4
  const rtIdx = Math.floor(v / 4) % 3
  return {
    routing: V5_PHONE_ROUTING[rtIdx] ?? 'geo-smart',
    whatsappGateway: V5_WA_GATEWAYS[waIdx] ?? 'meta-cloud',
    smsGateway: V5_SMS_GATEWAYS[smsIdx] ?? 'auto',
    telegramGateway: V5_TG_GATEWAYS[tgIdx] ?? 'telegram-bot',
    securityAlerts: Boolean(alerts & 1),
    backupMfa: Boolean(alerts & 2),
    releaseAlerts: Boolean(alerts & 4)
  }
}

const V6_CUSTOM_FRAMEWORKS_RADIX =
  (SHADCN_TEMPLATES.length + 1) *
  CREATE_MOBILE_FRAMEWORKS.length *
  CREATE_MOBILE_PLATFORMS.length *
  CREATE_DESKTOP_FRAMEWORKS.length *
  CREATE_SHELL_MODES.length

const V6_DIST_MOBILE_RADIX =
  CREATE_MOBILE_BUILD_ENGINES.length *
  2 *
  CREATE_ANDROID_PLAY_TRACKS.length *
  2 *
  CREATE_IOS_RELEASE_TRACKS.length

const V6_DIST_DESKTOP_RADIX =
  CREATE_DESKTOP_TARGET_OS.length *
  CREATE_DESKTOP_LINUX_STORES.length *
  32

const V6_DIST_MOBILE_DESKTOP_RADIX =
  V6_DIST_MOBILE_RADIX * V6_DIST_DESKTOP_RADIX

const V6_DIST_NPM_DOCKER_RADIX =
  CREATE_NPM_REGISTRY_TARGETS.length *
  2 *
  2 *
  CREATE_DOCKER_REGISTRY_TARGETS.length *
  CREATE_DOCKER_BASE_RUNTIMES.length *
  CREATE_DOCKER_PLATFORMS.length *
  2

const V6_DIST_GH_CAT_APP_RADIX =
  CREATE_GITHUB_MARKETPLACE_CATEGORIES.length *
  CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES.length *
  CREATE_GITHUB_APP_PERMISSION_PRESETS.length *
  16

const V6_DIST_GH_BRAND_RADIX =
  CREATE_GITHUB_ACTION_BRANDING_ICONS.length *
  CREATE_GITHUB_ACTION_BRANDING_COLORS.length

const V6_NUM_ATOMS = 49

const V6_ATOM_RADICES: readonly number[] = [
  ...V5_ATOM_RADICES.slice(0, 21),
  64 * CREATE_PROD_SUBDOMAIN_MODES.length,
  ...V5_ATOM_RADICES.slice(22, 42),
  4096,
  V6_CUSTOM_FRAMEWORKS_RADIX,
  1 << CREATE_PROGRAMMING_LANGUAGES.length,
  V6_DIST_MOBILE_DESKTOP_RADIX,
  V6_DIST_NPM_DOCKER_RADIX,
  V6_DIST_GH_CAT_APP_RADIX,
  V6_DIST_GH_BRAND_RADIX
]

function v6Tier1CombSpace(): bigint {
  let sum = 0n
  for (let m = 1; m <= 6; m += 1) {
    sum += v5Binom(V6_NUM_ATOMS, m)
  }
  return sum
}

function packV6CustomFrameworks(
  customLayers: EggyCreatePresetState['customLayers'],
  syncedShadcnTemplate: ShadcnUiConfiguration['template']
): number {
  const webFwOverride =
    customLayers.webFramework === syncedShadcnTemplate
      ? 0
      : Math.max(0, SHADCN_TEMPLATES.indexOf(customLayers.webFramework)) + 1
  let v = webFwOverride
  v =
    v * CREATE_MOBILE_FRAMEWORKS.length +
    Math.max(0, CREATE_MOBILE_FRAMEWORKS.indexOf(customLayers.mobileFramework))
  v =
    v * CREATE_MOBILE_PLATFORMS.length +
    Math.max(0, CREATE_MOBILE_PLATFORMS.indexOf(customLayers.mobilePlatforms))
  v =
    v * CREATE_DESKTOP_FRAMEWORKS.length +
    Math.max(0, CREATE_DESKTOP_FRAMEWORKS.indexOf(customLayers.desktopFramework))
  v =
    v * CREATE_SHELL_MODES.length +
    Math.max(0, CREATE_SHELL_MODES.indexOf(customLayers.shellMode))
  return v
}

function unpackV6CustomFrameworks(
  packed: number,
  target: EggyCreatePresetState['customLayers']
): void {
  let v = packed
  const shellIdx = v % CREATE_SHELL_MODES.length
  v = Math.floor(v / CREATE_SHELL_MODES.length)
  const deskFwIdx = v % CREATE_DESKTOP_FRAMEWORKS.length
  v = Math.floor(v / CREATE_DESKTOP_FRAMEWORKS.length)
  const mobPlatIdx = v % CREATE_MOBILE_PLATFORMS.length
  v = Math.floor(v / CREATE_MOBILE_PLATFORMS.length)
  const mobFwIdx = v % CREATE_MOBILE_FRAMEWORKS.length
  const webFwOverride = Math.floor(v / CREATE_MOBILE_FRAMEWORKS.length)
  target.mobileFramework =
    CREATE_MOBILE_FRAMEWORKS[mobFwIdx] ?? target.mobileFramework
  target.mobilePlatforms =
    CREATE_MOBILE_PLATFORMS[mobPlatIdx] ?? target.mobilePlatforms
  target.desktopFramework =
    CREATE_DESKTOP_FRAMEWORKS[deskFwIdx] ?? target.desktopFramework
  target.shellMode = CREATE_SHELL_MODES[shellIdx] ?? target.shellMode
  if (webFwOverride > 0 && SHADCN_TEMPLATES[webFwOverride - 1]) {
    target.webFramework = SHADCN_TEMPLATES[webFwOverride - 1]!
  }
}

function packV6DistMobileDesktop(dist: EggyCreateDistributionConfig): number {
  let m = Math.max(
    0,
    CREATE_MOBILE_BUILD_ENGINES.indexOf(dist.mobile.buildEngine)
  )
  m = m * 2 + (dist.mobile.androidPlayStoreEnabled ? 1 : 0)
  m =
    m * CREATE_ANDROID_PLAY_TRACKS.length +
    Math.max(0, CREATE_ANDROID_PLAY_TRACKS.indexOf(dist.mobile.androidPlayTrack))
  m = m * 2 + (dist.mobile.iosAppStoreEnabled ? 1 : 0)
  m =
    m * CREATE_IOS_RELEASE_TRACKS.length +
    Math.max(0, CREATE_IOS_RELEASE_TRACKS.indexOf(dist.mobile.iosReleaseTrack))

  let d = Math.max(0, CREATE_DESKTOP_TARGET_OS.indexOf(dist.desktop.targetOs))
  d =
    d * CREATE_DESKTOP_LINUX_STORES.length +
    Math.max(0, CREATE_DESKTOP_LINUX_STORES.indexOf(dist.desktop.linuxStores))
  const dBools =
    (dist.desktop.autoUpdater ? 1 : 0) |
    (dist.desktop.githubReleases ? 2 : 0) |
    (dist.desktop.macAppStore ? 4 : 0) |
    (dist.desktop.microsoftStore ? 8 : 0) |
    (dist.desktop.homebrewTap ? 16 : 0)
  d = d * 32 + dBools
  return m * V6_DIST_DESKTOP_RADIX + d
}

function unpackV6DistMobileDesktop(
  packed: number,
  target: EggyCreateDistributionConfig
): void {
  let d = packed % V6_DIST_DESKTOP_RADIX
  let m = Math.floor(packed / V6_DIST_DESKTOP_RADIX)

  const dBools = d % 32
  d = Math.floor(d / 32)
  const linuxIdx = d % CREATE_DESKTOP_LINUX_STORES.length
  const osIdx = Math.floor(d / CREATE_DESKTOP_LINUX_STORES.length)
  target.desktop.targetOs =
    CREATE_DESKTOP_TARGET_OS[osIdx] ?? target.desktop.targetOs
  target.desktop.linuxStores =
    CREATE_DESKTOP_LINUX_STORES[linuxIdx] ?? target.desktop.linuxStores
  target.desktop.autoUpdater = Boolean(dBools & 1)
  target.desktop.githubReleases = Boolean(dBools & 2)
  target.desktop.macAppStore = Boolean(dBools & 4)
  target.desktop.microsoftStore = Boolean(dBools & 8)
  target.desktop.homebrewTap = Boolean(dBools & 16)

  const iosTrackIdx = m % CREATE_IOS_RELEASE_TRACKS.length
  m = Math.floor(m / CREATE_IOS_RELEASE_TRACKS.length)
  const iosEnabled = (m % 2) === 1
  m = Math.floor(m / 2)
  const playTrackIdx = m % CREATE_ANDROID_PLAY_TRACKS.length
  m = Math.floor(m / CREATE_ANDROID_PLAY_TRACKS.length)
  const playEnabled = (m % 2) === 1
  const engIdx = Math.floor(m / 2)
  target.mobile.buildEngine =
    CREATE_MOBILE_BUILD_ENGINES[engIdx] ?? target.mobile.buildEngine
  target.mobile.androidPlayStoreEnabled = playEnabled
  target.mobile.androidPlayTrack =
    CREATE_ANDROID_PLAY_TRACKS[playTrackIdx] ?? target.mobile.androidPlayTrack
  target.mobile.iosAppStoreEnabled = iosEnabled
  target.mobile.iosReleaseTrack =
    CREATE_IOS_RELEASE_TRACKS[iosTrackIdx] ?? target.mobile.iosReleaseTrack
}

function packV6DistNpmDocker(dist: EggyCreateDistributionConfig): number {
  let v = Math.max(
    0,
    CREATE_NPM_REGISTRY_TARGETS.indexOf(dist.npm.registryTarget)
  )
  v = v * 2 + (dist.npm.access === 'restricted' ? 1 : 0)
  v = v * 2 + (dist.npm.oidcProvenance ? 1 : 0)
  v =
    v * CREATE_DOCKER_REGISTRY_TARGETS.length +
    Math.max(
      0,
      CREATE_DOCKER_REGISTRY_TARGETS.indexOf(dist.docker.registryTarget)
    )
  v =
    v * CREATE_DOCKER_BASE_RUNTIMES.length +
    Math.max(0, CREATE_DOCKER_BASE_RUNTIMES.indexOf(dist.docker.baseRuntime))
  v =
    v * CREATE_DOCKER_PLATFORMS.length +
    Math.max(0, CREATE_DOCKER_PLATFORMS.indexOf(dist.docker.platforms))
  v = v * 2 + (dist.docker.cosignOidcSign ? 1 : 0)
  return v
}

function unpackV6DistNpmDocker(
  packed: number,
  target: EggyCreateDistributionConfig
): void {
  let v = packed
  target.docker.cosignOidcSign = (v % 2) === 1
  v = Math.floor(v / 2)
  const platIdx = v % CREATE_DOCKER_PLATFORMS.length
  v = Math.floor(v / CREATE_DOCKER_PLATFORMS.length)
  const rtIdx = v % CREATE_DOCKER_BASE_RUNTIMES.length
  v = Math.floor(v / CREATE_DOCKER_BASE_RUNTIMES.length)
  const dRegIdx = v % CREATE_DOCKER_REGISTRY_TARGETS.length
  v = Math.floor(v / CREATE_DOCKER_REGISTRY_TARGETS.length)
  target.npm.oidcProvenance = (v % 2) === 1
  v = Math.floor(v / 2)
  target.npm.access = (v % 2) === 1 ? 'restricted' : 'public'
  const nRegIdx = Math.floor(v / 2)

  target.npm.registryTarget =
    CREATE_NPM_REGISTRY_TARGETS[nRegIdx] ?? target.npm.registryTarget
  target.docker.registryTarget =
    CREATE_DOCKER_REGISTRY_TARGETS[dRegIdx] ?? target.docker.registryTarget
  target.docker.baseRuntime =
    CREATE_DOCKER_BASE_RUNTIMES[rtIdx] ?? target.docker.baseRuntime
  target.docker.platforms =
    CREATE_DOCKER_PLATFORMS[platIdx] ?? target.docker.platforms
}

function packV6DistGhCatApp(dist: EggyCreateDistributionConfig): number {
  const g = dist.githubMarketplace
  let v = Math.max(
    0,
    CREATE_GITHUB_MARKETPLACE_CATEGORIES.indexOf(g.primaryCategory)
  )
  v =
    v * CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES.length +
    Math.max(
      0,
      CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES.indexOf(
        g.secondaryCategory
      )
    )
  v =
    v * CREATE_GITHUB_APP_PERMISSION_PRESETS.length +
    Math.max(
      0,
      CREATE_GITHUB_APP_PERMISSION_PRESETS.indexOf(g.appPermissionPreset)
    )
  const bools =
    (g.syncFloatingMajorMinorTags ? 1 : 0) |
    (g.slsaProvenance ? 2 : 0) |
    (g.cosignOidcSign ? 4 : 0) |
    (g.publishSignedGitHubPackage ? 8 : 0)
  return v * 16 + bools
}

function unpackV6DistGhCatApp(
  packed: number,
  target: EggyCreateDistributionConfig
): void {
  const g = target.githubMarketplace
  let v = packed
  const bools = v % 16
  v = Math.floor(v / 16)
  const permIdx = v % CREATE_GITHUB_APP_PERMISSION_PRESETS.length
  v = Math.floor(v / CREATE_GITHUB_APP_PERMISSION_PRESETS.length)
  const secIdx = v % CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES.length
  const priIdx = Math.floor(
    v / CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES.length
  )
  const pri =
    CREATE_GITHUB_MARKETPLACE_CATEGORIES[priIdx] ?? g.primaryCategory
  const rawSec =
    CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES[secIdx] ??
    g.secondaryCategory
  g.primaryCategory = pri
  g.secondaryCategory = rawSec === pri ? 'none' : rawSec
  g.appPermissionPreset =
    CREATE_GITHUB_APP_PERMISSION_PRESETS[permIdx] ?? g.appPermissionPreset
  g.syncFloatingMajorMinorTags = Boolean(bools & 1)
  g.slsaProvenance = Boolean(bools & 2)
  g.cosignOidcSign = Boolean(bools & 4)
  g.publishSignedGitHubPackage = Boolean(bools & 8)
}

function packV6DistGhBrand(dist: EggyCreateDistributionConfig): number {
  const g = dist.githubMarketplace
  const iconIdx = Math.max(
    0,
    CREATE_GITHUB_ACTION_BRANDING_ICONS.indexOf(g.actionBrandingIcon)
  )
  const colIdx = Math.max(
    0,
    CREATE_GITHUB_ACTION_BRANDING_COLORS.indexOf(g.actionBrandingColor)
  )
  return iconIdx * CREATE_GITHUB_ACTION_BRANDING_COLORS.length + colIdx
}

function unpackV6DistGhBrand(
  packed: number,
  target: EggyCreateDistributionConfig
): void {
  const g = target.githubMarketplace
  const colIdx = packed % CREATE_GITHUB_ACTION_BRANDING_COLORS.length
  const iconIdx = Math.floor(
    packed / CREATE_GITHUB_ACTION_BRANDING_COLORS.length
  )
  g.actionBrandingIcon =
    CREATE_GITHUB_ACTION_BRANDING_ICONS[iconIdx] ?? g.actionBrandingIcon
  g.actionBrandingColor =
    CREATE_GITHUB_ACTION_BRANDING_COLORS[colIdx] ?? g.actionBrandingColor
}

function createLegacyPreBackofficeDefaultState(): EggyCreatePresetState {
  const state = createDefaultEggyCreatePresetState()
  state.domainConfig.enableBackoffice = false
  state.surfaces.backoffice = false
  return state
}

function buildInitialV6AtomDefaults(): number[] {
  const base42 = buildInitialV5AtomDefaults()
  const def = createDefaultEggyCreatePresetState()
  const defDist = createDefaultDistributionConfig()
  base42[21] = 1 | 2 | 4 | 8 | 16 | 32
  base42[26] = 63
  return [
    ...base42,
    0b000011100011,
    packV6CustomFrameworks(def.customLayers, def.shadcn.template),
    1,
    packV6DistMobileDesktop(defDist),
    packV6DistNpmDocker(defDist),
    packV6DistGhCatApp(defDist),
    packV6DistGhBrand(defDist)
  ]
}

export function encodeEggyCreatePresetPayload(state: EggyCreatePresetState): string {
  const defaults = createDefaultEggyCreatePresetState()
  const validShadcn = validateShadcnConfiguration(state.shadcn)
  const compatDb = getCompatibleCreateDatabaseOptions(state.database.engine)
  const safeDbProvider = compatDb.providers.includes(state.database.provider)
    ? state.database.provider
    : compatDb.defaultProvider
  const safeDbOrm = compatDb.orms.includes(state.database.orm)
    ? state.database.orm
    : compatDb.defaultOrm

  const clBits =
    (state.customLayers.webFrontend ? 1 : 0) |
    (state.customLayers.backendApi ? 2 : 0) |
    (state.customLayers.mobileApp ? 4 : 0) |
    (state.customLayers.desktopApp ? 8 : 0) |
    (state.customLayers.publishPackage ? 16 : 0) |
    (state.customLayers.useShadcn ? 32 : 0) |
    (state.customLayers.useTailwind ? 64 : 0) |
    (state.customLayers.useNestJs ? 128 : 0) |
    (state.customLayers.customStack ? 256 : 0) |
    (state.customLayers.dockerImage ? 512 : 0) |
    (state.customLayers.githubApp ? 1024 : 0) |
    (state.customLayers.githubAction ? 2048 : 0)
  const defaultClBits = 0b000011100011

  const selectedProgLangs = CREATE_PROGRAMMING_LANGUAGES.filter((l) =>
    (state.customLayers.programmingLanguages ?? ['typescript']).includes(l)
  )
  let langMask = 0
  for (let i = 0; i < CREATE_PROGRAMMING_LANGUAGES.length; i += 1) {
    if (selectedProgLangs.includes(CREATE_PROGRAMMING_LANGUAGES[i]!)) {
      langMask |= 1 << i
    }
  }
  const defaultLangMask = 1

  const customLangDiff =
    clBits !== defaultClBits ||
    state.customLayers.webFramework !== defaults.customLayers.webFramework ||
    state.customLayers.mobileFramework !== defaults.customLayers.mobileFramework ||
    state.customLayers.mobilePlatforms !== defaults.customLayers.mobilePlatforms ||
    state.customLayers.desktopFramework !== defaults.customLayers.desktopFramework ||
    state.customLayers.shellMode !== defaults.customLayers.shellMode ||
    langMask !== defaultLangMask

  const g0Dirty = state.architecture !== defaults.architecture || customLangDiff

  const scBits =
    (validShadcn.pointer ? 1 : 0) |
    (validShadcn.monorepo ? 2 : 0) |
    (validShadcn.rtl ? 4 : 0) |
    (state.defaultTheme === 'light' ? 8 : 0)
  const defaultScBits = 0b0011
  const g1Dirty =
    validShadcn.style !== defaults.shadcn.style ||
    validShadcn.baseColor !== defaults.shadcn.baseColor ||
    validShadcn.theme !== defaults.shadcn.theme ||
    validShadcn.chartColor !== defaults.shadcn.chartColor ||
    validShadcn.heading !== defaults.shadcn.heading ||
    validShadcn.font !== defaults.shadcn.font ||
    validShadcn.iconLibrary !== defaults.shadcn.iconLibrary ||
    validShadcn.radius !== defaults.shadcn.radius ||
    validShadcn.menuColor !== defaults.shadcn.menuColor ||
    validShadcn.menuAccent !== defaults.shadcn.menuAccent ||
    validShadcn.template !== defaults.shadcn.template ||
    validShadcn.base !== defaults.shadcn.base ||
    scBits !== defaultScBits

  const dpTargetIdx = Math.max(0, DEPLOYMENT_TARGETS.indexOf(state.deployment.target))
  const dpProvIdx = Math.max(
    0,
    COOLIFY_CLOUD_PROVIDERS.indexOf(state.deployment.coolifyProvider)
  )
  const deployCombo = dpTargetIdx * COOLIFY_CLOUD_PROVIDERS.length + dpProvIdx
  const defaultDeployCombo = 0
  const dpBits =
    (state.deployment.provisionVm ? 1 : 0) |
    (state.deployment.nestjsMau ? 2 : 0) |
    (state.deployment.nestjsDevtools ? 4 : 0) |
    (state.deployment.nestjsObserve ? 8 : 0)
  const g2Dirty = deployCombo !== defaultDeployCombo || dpBits !== 1

  const dbBits = (state.database.monorepo ? 1 : 0) | (state.database.strict ? 2 : 0)
  const primaryDbTupleIdx = findCompatDbTupleIndex(
    state.database.engine,
    safeDbProvider,
    safeDbOrm
  )
  const defaultDbTupleIdx = findCompatDbTupleIndex(
    defaults.database.engine,
    defaults.database.provider,
    defaults.database.orm
  )
  const g3Dirty = primaryDbTupleIdx !== defaultDbTupleIdx || dbBits !== 3

  const cleanExtraDbs: EggyCreateAdditionalDatabase[] = []
  for (const extra of (state.additionalDatabases ?? []).slice(0, 6)) {
    if (!EXTRA_DB_ENGINES.includes(extra.engine)) continue
    const extraCompat = getCompatibleCreateDatabaseOptions(extra.engine)
    const prov = extraCompat.providers.includes(extra.provider)
      ? extra.provider
      : extraCompat.defaultProvider
    const orm = extraCompat.orms.includes(extra.orm) ? extra.orm : extraCompat.defaultOrm
    if (prov !== 'none' && orm !== 'none') {
      cleanExtraDbs.push({ engine: extra.engine, provider: prov, orm })
    }
  }
  const g4Dirty = cleanExtraDbs.length > 0

  const enableStg = state.domainConfig.enableStaging ?? true
  const enableDev = state.domainConfig.enableDev ?? true
  const enableApi = state.domainConfig.enableApi ?? true
  const enableBackoffice = Boolean(state.domainConfig.enableBackoffice)
  const enableCoolify = state.domainConfig.enableCoolify ?? true
  const cleanProdMode = state.domainConfig.prodSubdomainMode ?? 'root'
  const prodModeIdx = Math.max(0, CREATE_PROD_SUBDOMAIN_MODES.indexOf(cleanProdMode))

  const uniqueExtraSubs: string[] = []
  for (const sub of state.domainConfig.additionalSubdomains ?? []) {
    const clean = sanitizeSubdomainLabel(sub, '')
    if (clean && !uniqueExtraSubs.includes(clean)) {
      uniqueExtraSubs.push(clean)
    }
  }
  let stdSubMask = 0
  const nonStdSubs: string[] = []
  for (const sub of uniqueExtraSubs) {
    const stdIdx = (STANDARD_ADDITIONAL_SUBDOMAINS as readonly string[]).indexOf(sub)
    if (stdIdx >= 0) {
      stdSubMask |= 1 << stdIdx
    } else {
      nonStdSubs.push(sub)
    }
  }
  const dmBits =
    (enableStg ? 1 : 0) |
    (enableDev ? 2 : 0) |
    (enableApi ? 4 : 0) |
    (enableBackoffice ? 8 : 0) |
    (enableCoolify ? 16 : 0)
  const dmPacked = dmBits | (prodModeIdx << 5)
  const defaultDmPacked = 1 | 2 | 4 | 16
  const g5Dirty = dmPacked !== defaultDmPacked || stdSubMask !== 0

  const phBits =
    (state.phoneChannels.whatsapp ? 1 : 0) |
    (state.phoneChannels.sms ? 2 : 0) |
    (state.phoneChannels.telegram ? 4 : 0)
  const g6Dirty = phBits !== 3

  const socialComboIdx = findSocialComboIndex(state.socialProviders)
  const defaultSocialComboIdx = findSocialComboIndex(defaults.socialProviders)
  const g7Dirty = socialComboIdx !== defaultSocialComboIdx

  const passwordResetOn = state.additionalAuth.passwordReset !== false
  const auBits5 =
    (state.additionalAuth.passkeys ? 1 : 0) |
    (state.additionalAuth.mfaTotp ? 2 : 0) |
    (state.additionalAuth.credentials ? 4 : 0) |
    (state.additionalAuth.allowUsernameLogin ? 8 : 0) |
    (passwordResetOn ? 16 : 0)
  const defaultAuBits5 = 1 | 2 | 4 | 16
  const g8Dirty = auBits5 !== defaultAuBits5

  const sfBits =
    (state.surfaces.landingPage ? 1 : 0) |
    (state.surfaces.authPages ? 2 : 0) |
    (state.surfaces.dashboard ? 4 : 0) |
    (state.surfaces.profile ? 8 : 0) |
    (state.surfaces.cookieDialog ? 16 : 0) |
    (state.surfaces.backoffice ? 32 : 0)
  const g9Dirty = sfBits !== 31

  const tp: EggyCreateThirdPartySelection = {
    ...createDefaultThirdPartySelection(),
    ...(state.thirdParties ?? {})
  }
  const dTp = createDefaultThirdPartySelection()
  const tpBools = packThirdPartyBools(tp)
  const defaultTpBools = packThirdPartyBools(dTp)
  const tpEnums = packThirdPartyEnums(tp)
  const defaultTpEnums = packThirdPartyEnums(dTp)
  const tpExtrasPacked = packTpOptionalExtras(tp)
  const defaultTpExtrasPacked = packTpOptionalExtras(dTp)
  const g10Dirty =
    tpBools !== defaultTpBools ||
    tpEnums !== defaultTpEnums ||
    tpExtrasPacked !== defaultTpExtrasPacked

  const notif: EggyCreateNotificationSelection = {
    ...createDefaultNotificationSelection(),
    ...(state.notifications ?? {})
  }
  const notifBits =
    (notif.inAppCenter ? 1 : 0) |
    (notif.webPushVapid ? 2 : 0) |
    (notif.emailAlerts ? 4 : 0) |
    (notif.desktopIpc ? 8 : 0)
  const notifTransportIdx = Math.max(
    0,
    CREATE_NOTIFICATION_TRANSPORTS.indexOf(notif.realtimeTransport)
  )
  const notifPacked = notifBits | (notifTransportIdx << 4)
  const defaultNotifPacked = 7
  const g11Dirty = notifPacked !== defaultNotifPacked

  const cleanPayments = CREATE_PAYMENT_GATEWAYS.filter((id) =>
    (state.paymentGateways ?? []).includes(id)
  ).slice(0, MAX_PAYMENT_GATEWAYS)
  const paymentChoice =
    cleanPayments.length === 0 ? 0 : CREATE_PAYMENT_GATEWAYS.indexOf(cleanPayments[0]!) + 1
  const g12Dirty = paymentChoice !== 0

  const defGov = createDefaultGovernanceSelection()
  const effGov: EggyCreateGovernanceSelection = {
    ...defGov,
    ...(state.governance ?? {}),
    eggyAppSlug: 'eggysh',
    brokerUrl: 'https://api.eggy.sh'
  }
  const govPacked = packGovFlagsAndModes(effGov)
  const defaultGovPacked = packGovFlagsAndModes(defGov)

  const defPhp = createDefaultPhoneProviderSelection()
  const effPhp: EggyCreatePhoneProviderSelection = {
    ...defPhp,
    ...(state.phoneProviders ?? {})
  }
  const phpPacked = packPhoneProviders(effPhp)
  const defaultPhpPacked = packPhoneProviders(defPhp)
  const g13NativeDirty = govPacked !== defaultGovPacked || phpPacked !== defaultPhpPacked

  const customFreeLangs = (state.customLayers.customProgrammingLanguages ?? [])
    .map(sanitizeCustomLanguageLabel)
    .filter(Boolean)
    .slice(0, 8)
  const cleanStg = sanitizeSubdomainLabel(state.domainConfig.stagingSubdomain, 'stg')
  const cleanHot = sanitizeSubdomainLabel(state.domainConfig.hotfixSubdomain, 'hot')
  const enableHotfix = state.domainConfig.enableHotfix ?? true
  const cleanDev = sanitizeSubdomainLabel(state.domainConfig.devSubdomain, 'dev')
  const cleanApi = sanitizeSubdomainLabel(state.domainConfig.apiSubdomain, 'api')
  const cleanBof = sanitizeSubdomainLabel(
    state.domainConfig.backofficeSubdomain,
    'backoffice'
  )
  const cleanCfy = sanitizeSubdomainLabel(state.domainConfig.coolifySubdomain, 'coolify')
  const cleanProdCustom = sanitizeSubdomainLabel(
    state.domainConfig.prodCustomSubdomain,
    'app'
  )

  const ext: PresetFreeTextExtension = {}
  if (customFreeLangs.length > 0) ext.langs = customFreeLangs
  if (nonStdSubs.length > 0) ext.subs = nonStdSubs.slice(0, 8)
  if (cleanStg !== 'stg') ext.stg = cleanStg
  if (cleanHot !== 'hot') ext.htf = cleanHot
  if (!enableHotfix) ext.ehtf = false
  if (cleanDev !== 'dev') ext.dev = cleanDev
  if (cleanApi !== 'api') ext.api = cleanApi
  if (cleanBof !== 'backoffice') ext.bof = cleanBof
  if (cleanCfy !== 'coolify') ext.cfy = cleanCfy
  if (cleanProdMode === 'custom' && cleanProdCustom !== 'app') {
    ext.pc = cleanProdCustom
  }
  const cleanCoolifyRegion = String(state.deployment.coolifyRegion ?? '')
    .trim()
    .slice(0, 48)
  if (cleanCoolifyRegion && cleanCoolifyRegion !== 'us-west1') {
    ext.crg = cleanCoolifyRegion
  }

  const govTextKeys: ReadonlyArray<keyof EggyCreateGovernanceSelection> = [
    'mainBranch',
    'devBranch',
    'releaseBranch',
    'hotfixBranch',
    'commitMessage',
    'commitDescription',
    'botAssignee',
    'coolifySshUser',
    'coolifySshPort'
  ]
  const govDiff: Partial<EggyCreateGovernanceSelection> = {}
  for (const k of govTextKeys) {
    const curVal = effGov[k]
    if (curVal !== undefined && curVal !== defGov[k]) {
      ;(govDiff as Record<string, unknown>)[k] = curVal
    }
  }
  if (Object.keys(govDiff).length > 0) ext.gov = govDiff

  const planTpKeys = [
    'coderabbitPlan',
    'coderabbitReviewDrafts',
    'codecovPlan',
    'codecovUseOidc',
    'codecovPatchTarget',
    'resendPlan',
    'resendOutbound',
    'resendInbound',
    'resendSandbox',
    'monitoringPlan',
    'monitoringTracing',
    'monitoringHealthCheck'
  ] as const
  const tpsDiff: Partial<EggyCreateThirdPartySelection> = {}
  for (const k of planTpKeys) {
    if (tp[k] !== undefined && tp[k] !== dTp[k]) {
      ;(tpsDiff as Record<string, unknown>)[k] = tp[k]
    }
  }
  if (Object.keys(tpsDiff).length > 0) ext.tps = tpsDiff
  if (state.distribution) {
    const cleanDist = sanitizeDistributionConfig(state.distribution)
    const defDist = createDefaultDistributionConfig()
    const distDiff: Record<string, Record<string, unknown>> = {}
    for (const sec of [
      'mobile',
      'desktop',
      'npm',
      'docker',
      'githubMarketplace'
    ] as const) {
      const curSec = cleanDist[sec] as unknown as Record<string, unknown>
      const defSec = defDist[sec] as unknown as Record<string, unknown>
      const secDiff: Record<string, unknown> = {}
      for (const k of Object.keys(defSec)) {
        if (curSec[k] !== defSec[k]) {
          secDiff[k] = curSec[k]
        }
      }
      if (Object.keys(secDiff).length > 0) {
        distDiff[sec] = secDiff
      }
    }
    if (Object.keys(distDiff).length > 0) {
      ext.dist = distDiff as unknown as EggyCreateDistributionConfig
    }
  }
  const hasExt = Object.keys(ext).length > 0

  const dirtyMask15 =
    (g0Dirty ? 1 << 0 : 0) |
    (g1Dirty ? 1 << 1 : 0) |
    (g2Dirty ? 1 << 2 : 0) |
    (g3Dirty ? 1 << 3 : 0) |
    (g4Dirty ? 1 << 4 : 0) |
    (g5Dirty ? 1 << 5 : 0) |
    (g6Dirty ? 1 << 6 : 0) |
    (g7Dirty ? 1 << 7 : 0) |
    (g8Dirty ? 1 << 8 : 0) |
    (g9Dirty ? 1 << 9 : 0) |
    (g10Dirty ? 1 << 10 : 0) |
    (g11Dirty ? 1 << 11 : 0) |
    (g12Dirty ? 1 << 12 : 0) |
    (g13NativeDirty ? 1 << 13 : 0) |
    (hasExt ? 1 << 14 : 0)

  if (dirtyMask15 === 0) {
    const w0 = new BitWriter()
    w0.write(0, 1)
    const p0 = w0.finishWithSentinel()
    const c0 = computeFnv1a8(`e4:${p0.toString(36)}`)
    return `e${bigIntToBase62((p0 << 8n) | BigInt(c0), 9)}`
  }

  const wg = new BitWriter()
  wg.write(dirtyMask15, 15)
  if (g0Dirty) {
    wg.writeEnum(ALL_CREATE_ARCHITECTURES, state.architecture)
    wg.write(customLangDiff ? 1 : 0, 1)
    if (customLangDiff) {
      wg.write(clBits, 12)
      wg.writeEnum(SHADCN_TEMPLATES, state.customLayers.webFramework)
      wg.writeEnum(CREATE_MOBILE_FRAMEWORKS, state.customLayers.mobileFramework)
      wg.writeEnum(CREATE_MOBILE_PLATFORMS, state.customLayers.mobilePlatforms)
      wg.writeEnum(CREATE_DESKTOP_FRAMEWORKS, state.customLayers.desktopFramework)
      wg.writeEnum(CREATE_SHELL_MODES, state.customLayers.shellMode)
      wg.write(langMask, CREATE_PROGRAMMING_LANGUAGES.length)
    }
  }
  if (g1Dirty) {
    wg.writeEnum(SHADCN_STYLES, validShadcn.style)
    wg.writeEnum(SHADCN_BASE_COLORS, validShadcn.baseColor)
    wg.writeEnum(SHADCN_THEMES, validShadcn.theme)
    wg.writeEnum(SHADCN_CHART_COLORS, validShadcn.chartColor)
    wg.writeEnum(SHADCN_FONT_HEADINGS, validShadcn.heading)
    wg.writeEnum(SHADCN_FONTS, validShadcn.font)
    wg.writeEnum(SHADCN_ICON_LIBRARIES, validShadcn.iconLibrary)
    wg.writeEnum(SHADCN_RADII, validShadcn.radius)
    wg.writeEnum(SHADCN_MENU_COLORS, validShadcn.menuColor)
    wg.writeEnum(SHADCN_MENU_ACCENTS, validShadcn.menuAccent)
    wg.writeEnum(SHADCN_TEMPLATES, validShadcn.template)
    wg.writeEnum(SHADCN_BASES, validShadcn.base)
    wg.write(scBits, 4)
  }
  if (g2Dirty) {
    wg.writeEnum(DEPLOYMENT_TARGETS, state.deployment.target)
    wg.writeEnum(COOLIFY_CLOUD_PROVIDERS, state.deployment.coolifyProvider)
    wg.write(dpBits, 4)
  }
  if (g3Dirty) {
    wg.write(primaryDbTupleIdx, bitWidthOf(COMPAT_DB_TUPLES))
    wg.write(dbBits, 2)
  }
  if (g4Dirty) {
    wg.write(cleanExtraDbs.length, 3)
    for (const extra of cleanExtraDbs) {
      wg.write(findExtraCompatDbTupleIndex(extra), bitWidthOf(EXTRA_COMPAT_DB_TUPLES))
    }
  }
  if (g5Dirty) {
    wg.write(dmPacked, 7)
    wg.write(stdSubMask, STANDARD_ADDITIONAL_SUBDOMAINS.length)
  }
  if (g6Dirty) wg.write(phBits, 3)
  if (g7Dirty) wg.write(socialComboIdx, bitWidthOf(SOCIAL_MAX3_COMBOS))
  if (g8Dirty) wg.write(auBits5, 5)
  if (g9Dirty) wg.write(sfBits, 6)
  if (g10Dirty) {
    wg.write(tpBools, 6)
    wg.write(tpEnums, 14)
    wg.write(tpExtrasPacked, 8)
  }
  if (g11Dirty) wg.write(notifPacked, 4 + bitWidthOf(CREATE_NOTIFICATION_TRANSPORTS))
  if (g12Dirty) wg.write(paymentChoice, 4)
  if (g13NativeDirty) {
    wg.write(govPacked !== defaultGovPacked ? 1 : 0, 1)
    if (govPacked !== defaultGovPacked) wg.write(govPacked, 9)
    wg.write(phpPacked !== defaultPhpPacked ? 1 : 0, 1)
    if (phpPacked !== defaultPhpPacked) wg.write(phpPacked, 12)
  }
  if (hasExt) {
    const extBytes = new TextEncoder().encode(JSON.stringify(ext))
    wg.write(extBytes.length, 10)
    for (const byte of extBytes) {
      wg.write(byte, 8)
    }
  }
  let bestV5Payload = wg.finishWithSentinel() * 3n + 2n

  const combinadicUnsupportedLayerDiff =
    clBits !== defaultClBits ||
    state.customLayers.webFramework !== validShadcn.template ||
    state.customLayers.mobileFramework !== defaults.customLayers.mobileFramework ||
    state.customLayers.mobilePlatforms !== defaults.customLayers.mobilePlatforms ||
    state.customLayers.desktopFramework !== defaults.customLayers.desktopFramework ||
    state.customLayers.shellMode !== defaults.customLayers.shellMode ||
    langMask !== defaultLangMask

  if (!combinadicUnsupportedLayerDiff && cleanExtraDbs.length <= 2 && !hasExt) {
    const encodeCombinadicCandidate = (useNamedMacro: boolean): bigint | null => {
      const defs = buildInitialV5AtomDefaults()
      if (useNamedMacro) {
        applyNamedMacroToV5Defaults(validShadcn.style, defs)
      }
      const curVals: number[] = [
        Math.max(0, ALL_CREATE_ARCHITECTURES.indexOf(state.architecture)),
        useNamedMacro ? Math.max(0, SHADCN_STYLES.indexOf(validShadcn.style)) + 1 : 0,
        Math.max(0, SHADCN_STYLES.indexOf(validShadcn.style)),
        Math.max(0, SHADCN_BASE_COLORS.indexOf(validShadcn.baseColor)),
        Math.max(0, SHADCN_THEMES.indexOf(validShadcn.theme)),
        Math.max(0, SHADCN_CHART_COLORS.indexOf(validShadcn.chartColor)),
        Math.max(0, SHADCN_FONT_HEADINGS.indexOf(validShadcn.heading)),
        Math.max(0, SHADCN_FONTS.indexOf(validShadcn.font)),
        Math.max(0, SHADCN_ICON_LIBRARIES.indexOf(validShadcn.iconLibrary)),
        Math.max(0, SHADCN_RADII.indexOf(validShadcn.radius)),
        Math.max(0, SHADCN_MENU_COLORS.indexOf(validShadcn.menuColor)),
        Math.max(0, SHADCN_MENU_ACCENTS.indexOf(validShadcn.menuAccent)),
        Math.max(0, SHADCN_TEMPLATES.indexOf(validShadcn.template)),
        Math.max(0, SHADCN_BASES.indexOf(validShadcn.base)),
        scBits,
        deployCombo,
        dpBits,
        primaryDbTupleIdx,
        dbBits,
        cleanExtraDbs[0] ? findExtraCompatDbTupleIndex(cleanExtraDbs[0]) + 1 : 0,
        cleanExtraDbs[1] ? findExtraCompatDbTupleIndex(cleanExtraDbs[1]) + 1 : 0,
        dmPacked,
        stdSubMask,
        phBits,
        socialComboIdx,
        auBits5,
        sfBits,
        paymentChoice,
        notifPacked,
        tpBools,
        Math.max(0, CREATE_MERGER_PROVIDERS.indexOf(tp.merger)),
        Math.max(0, CREATE_MONITORING_PROVIDERS.indexOf(tp.monitoring)),
        Math.max(0, CREATE_UPTIME_PROVIDERS.indexOf(tp.uptime)),
        Math.max(0, CREATE_ANALYTICS_PROVIDERS.indexOf(tp.analytics)),
        Math.max(0, CREATE_QUEUE_PROVIDERS.indexOf(tp.queue)),
        Math.max(0, CREATE_BILLING_PROVIDERS.indexOf(tp.billing)),
        Math.max(0, CREATE_STORAGE_PROVIDERS.indexOf(tp.storage)),
        Math.max(0, CREATE_AI_SDK_PROVIDERS.indexOf(tp.aiSdk ?? 'none')),
        packTpRestExtras(tp),
        effGov.accountType === 'organization' ? 1 : 0,
        packGovRestModes(effGov),
        phpPacked
      ]

      const atoms: number[] = []
      const nonDefs: number[] = []
      for (let i = 0; i < V5_NUM_ATOMS; i += 1) {
        if (curVals[i] !== defs[i]) {
          atoms.push(i)
          nonDefs.push(v5ToNonDefaultIndex(curVals[i]!, defs[i]!))
        }
      }
      const k = atoms.length
      if (k < 1 || k > 16) return null

      let valAcc = 0n
      for (let j = k - 1; j >= 0; j -= 1) {
        const d = BigInt(V5_ATOM_RADICES[atoms[j]!]! - 1)
        valAcc = valAcc * d + BigInt(nonDefs[j]!)
      }
      let rankInK = 0n
      for (let j = 0; j < k; j += 1) {
        rankInK += v5Binom(atoms[j]!, j + 1)
      }

      if (k <= 6) {
        let prefix = 0n
        for (let m = 1; m < k; m += 1) {
          prefix += v5Binom(V5_NUM_ATOMS, m)
        }
        const combinedRank = prefix + rankInK
        const raw = valAcc * v5Tier1CombSpace() + combinedRank
        return (raw + 1n) * 3n + 0n
      }
      const combSpace = v5Binom(V5_NUM_ATOMS, k)
      const raw = (valAcc * combSpace + rankInK) * 10n + BigInt(k - 7)
      return (raw + 1n) * 3n + 1n
    }

    const candDirect = encodeCombinadicCandidate(false)
    const candNamed = encodeCombinadicCandidate(true)
    if (candDirect !== null && candDirect < bestV5Payload) {
      bestV5Payload = candDirect
    }
    if (candNamed !== null && candNamed < bestV5Payload) {
      bestV5Payload = candNamed
    }
  }

  const checksum5 = computeFnv1a8(`e5:${bestV5Payload.toString(36)}`) & 0x1f
  const combined = (bestV5Payload << 5n) | BigInt(checksum5)
  return `e${bigIntToBase62(combined, 9)}`
}

function tryEncodeV6InlinePayload(state: EggyCreatePresetState): bigint | null {
  const validShadcn = validateShadcnConfiguration(state.shadcn)
  const compatDb = getCompatibleCreateDatabaseOptions(state.database.engine)
  const safeDbProvider = compatDb.providers.includes(state.database.provider)
    ? state.database.provider
    : compatDb.defaultProvider
  const safeDbOrm = compatDb.orms.includes(state.database.orm)
    ? state.database.orm
    : compatDb.defaultOrm

  const cleanExtraDbs: EggyCreateAdditionalDatabase[] = []
  for (const extra of (state.additionalDatabases ?? []).slice(0, 6)) {
    if (!EXTRA_DB_ENGINES.includes(extra.engine)) continue
    const extraCompat = getCompatibleCreateDatabaseOptions(extra.engine)
    const prov = extraCompat.providers.includes(extra.provider)
      ? extra.provider
      : extraCompat.defaultProvider
    const orm = extraCompat.orms.includes(extra.orm)
      ? extra.orm
      : extraCompat.defaultOrm
    if (prov !== 'none' && orm !== 'none') {
      cleanExtraDbs.push({ engine: extra.engine, provider: prov, orm })
    }
  }
  if (cleanExtraDbs.length > 2) return null

  const customFreeLangs = (state.customLayers.customProgrammingLanguages ?? [])
    .map(sanitizeCustomLanguageLabel)
    .filter(Boolean)
    .slice(0, 8)
  if (customFreeLangs.length > 0) return null

  const uniqueExtraSubs: string[] = []
  for (const sub of state.domainConfig.additionalSubdomains ?? []) {
    const clean = sanitizeSubdomainLabel(sub, '')
    if (clean && !uniqueExtraSubs.includes(clean)) {
      uniqueExtraSubs.push(clean)
    }
  }
  let stdSubMask = 0
  for (const sub of uniqueExtraSubs) {
    const stdIdx = (STANDARD_ADDITIONAL_SUBDOMAINS as readonly string[]).indexOf(sub)
    if (stdIdx < 0) return null
    stdSubMask |= 1 << stdIdx
  }

  const cleanProdMode = state.domainConfig.prodSubdomainMode ?? 'root'
  const cleanProdCustom = sanitizeSubdomainLabel(
    state.domainConfig.prodCustomSubdomain,
    'app'
  )
  if (
    sanitizeSubdomainLabel(state.domainConfig.stagingSubdomain, 'stg') !== 'stg' ||
    sanitizeSubdomainLabel(state.domainConfig.hotfixSubdomain, 'hot') !== 'hot' ||
    sanitizeSubdomainLabel(state.domainConfig.devSubdomain, 'dev') !== 'dev' ||
    sanitizeSubdomainLabel(state.domainConfig.apiSubdomain, 'api') !== 'api' ||
    sanitizeSubdomainLabel(state.domainConfig.backofficeSubdomain, 'backoffice') !==
      'backoffice' ||
    sanitizeSubdomainLabel(state.domainConfig.coolifySubdomain, 'coolify') !==
      'coolify' ||
    (cleanProdMode === 'custom' && cleanProdCustom !== 'app')
  ) {
    return null
  }

  // The inline layout has no slot for the Coolify region. Nondefault regions
  // must take the canonical payload path, which preserves them via `ext.crg`.
  const cleanCoolifyRegion = String(state.deployment.coolifyRegion ?? '')
    .trim()
    .slice(0, 48)
  if (cleanCoolifyRegion && cleanCoolifyRegion !== 'us-west1') {
    return null
  }

  const defGov = createDefaultGovernanceSelection()
  const effGov: EggyCreateGovernanceSelection = {
    ...defGov,
    ...(state.governance ?? {}),
    eggyAppSlug: 'eggysh',
    brokerUrl: 'https://api.eggy.sh'
  }
  const govTextKeys: ReadonlyArray<keyof EggyCreateGovernanceSelection> = [
    'mainBranch',
    'devBranch',
    'releaseBranch',
    'hotfixBranch',
    'commitMessage',
    'commitDescription',
    'botAssignee',
    'coolifySshUser',
    'coolifySshPort'
  ]
  for (const k of govTextKeys) {
    if (effGov[k] !== undefined && effGov[k] !== defGov[k]) {
      return null
    }
  }

  const dTp = createDefaultThirdPartySelection()
  const tp: EggyCreateThirdPartySelection = {
    ...dTp,
    ...(state.thirdParties ?? {})
  }
  const planTpKeys = [
    'coderabbitPlan',
    'coderabbitReviewDrafts',
    'codecovPlan',
    'codecovUseOidc',
    'codecovPatchTarget',
    'resendPlan',
    'resendOutbound',
    'resendInbound',
    'resendSandbox',
    'monitoringPlan',
    'monitoringTracing',
    'monitoringHealthCheck'
  ] as const
  for (const k of planTpKeys) {
    if (tp[k] !== undefined && tp[k] !== dTp[k]) {
      return null
    }
  }

  const defDist = createDefaultDistributionConfig()
  const cleanDist = state.distribution
    ? sanitizeDistributionConfig(state.distribution)
    : defDist
  if (
    cleanDist.mobile.appBundleId ||
    cleanDist.mobile.androidPlayStoreUrl ||
    cleanDist.mobile.appleTeamId ||
    cleanDist.mobile.iosAppStoreId ||
    cleanDist.desktop.desktopAppId ||
    cleanDist.desktop.directDownloadUrl ||
    cleanDist.npm.packageName ||
    cleanDist.docker.imageNamespace ||
    cleanDist.githubMarketplace.appWebhookEvents !==
      defDist.githubMarketplace.appWebhookEvents
  ) {
    return null
  }

  const clBits =
    (state.customLayers.webFrontend ? 1 : 0) |
    (state.customLayers.backendApi ? 2 : 0) |
    (state.customLayers.mobileApp ? 4 : 0) |
    (state.customLayers.desktopApp ? 8 : 0) |
    (state.customLayers.publishPackage ? 16 : 0) |
    (state.customLayers.useShadcn ? 32 : 0) |
    (state.customLayers.useTailwind ? 64 : 0) |
    (state.customLayers.useNestJs ? 128 : 0) |
    (state.customLayers.customStack ? 256 : 0) |
    (state.customLayers.dockerImage ? 512 : 0) |
    (state.customLayers.githubApp ? 1024 : 0) |
    (state.customLayers.githubAction ? 2048 : 0)

  const selectedProgLangs = CREATE_PROGRAMMING_LANGUAGES.filter((l) =>
    (state.customLayers.programmingLanguages ?? ['typescript']).includes(l)
  )
  let langMask = 0
  for (let i = 0; i < CREATE_PROGRAMMING_LANGUAGES.length; i += 1) {
    if (selectedProgLangs.includes(CREATE_PROGRAMMING_LANGUAGES[i]!)) {
      langMask |= 1 << i
    }
  }
  if (langMask === 0) langMask = 1

  const scBits =
    (validShadcn.pointer ? 1 : 0) |
    (validShadcn.monorepo ? 2 : 0) |
    (validShadcn.rtl ? 4 : 0) |
    (state.defaultTheme === 'light' ? 8 : 0)

  const dpTargetIdx = Math.max(
    0,
    DEPLOYMENT_TARGETS.indexOf(state.deployment.target)
  )
  const dpProvIdx = Math.max(
    0,
    COOLIFY_CLOUD_PROVIDERS.indexOf(state.deployment.coolifyProvider)
  )
  const deployCombo = dpTargetIdx * COOLIFY_CLOUD_PROVIDERS.length + dpProvIdx
  const dpBits =
    (state.deployment.provisionVm ? 1 : 0) |
    (state.deployment.nestjsMau ? 2 : 0) |
    (state.deployment.nestjsDevtools ? 4 : 0) |
    (state.deployment.nestjsObserve ? 8 : 0)

  const dbBits =
    (state.database.monorepo ? 1 : 0) | (state.database.strict ? 2 : 0)
  const primaryDbTupleIdx = findCompatDbTupleIndex(
    state.database.engine,
    safeDbProvider,
    safeDbOrm
  )

  const prodModeIdx = Math.max(
    0,
    CREATE_PROD_SUBDOMAIN_MODES.indexOf(cleanProdMode)
  )
  const v6DmBits =
    ((state.domainConfig.enableStaging ?? true) ? 1 : 0) |
    ((state.domainConfig.enableDev ?? true) ? 2 : 0) |
    ((state.domainConfig.enableApi ?? true) ? 4 : 0) |
    (state.domainConfig.enableBackoffice ? 8 : 0) |
    ((state.domainConfig.enableCoolify ?? true) ? 16 : 0) |
    ((state.domainConfig.enableHotfix ?? true) ? 32 : 0)
  const v6DmPacked = v6DmBits | (prodModeIdx << 6)

  const phBits =
    (state.phoneChannels.whatsapp ? 1 : 0) |
    (state.phoneChannels.sms ? 2 : 0) |
    (state.phoneChannels.telegram ? 4 : 0)

  const socialComboIdx = findSocialComboIndex(state.socialProviders)
  const passwordResetOn = state.additionalAuth.passwordReset !== false
  const auBits5 =
    (state.additionalAuth.passkeys ? 1 : 0) |
    (state.additionalAuth.mfaTotp ? 2 : 0) |
    (state.additionalAuth.credentials ? 4 : 0) |
    (state.additionalAuth.allowUsernameLogin ? 8 : 0) |
    (passwordResetOn ? 16 : 0)

  const sfBits =
    (state.surfaces.landingPage ? 1 : 0) |
    (state.surfaces.authPages ? 2 : 0) |
    (state.surfaces.dashboard ? 4 : 0) |
    (state.surfaces.profile ? 8 : 0) |
    (state.surfaces.cookieDialog ? 16 : 0) |
    (state.surfaces.backoffice ? 32 : 0)

  const notif: EggyCreateNotificationSelection = {
    ...createDefaultNotificationSelection(),
    ...(state.notifications ?? {})
  }
  const notifBits =
    (notif.inAppCenter ? 1 : 0) |
    (notif.webPushVapid ? 2 : 0) |
    (notif.emailAlerts ? 4 : 0) |
    (notif.desktopIpc ? 8 : 0)
  const notifTransportIdx = Math.max(
    0,
    CREATE_NOTIFICATION_TRANSPORTS.indexOf(notif.realtimeTransport)
  )
  const notifPacked = notifBits | (notifTransportIdx << 4)

  const cleanPayments = CREATE_PAYMENT_GATEWAYS.filter((id) =>
    (state.paymentGateways ?? []).includes(id)
  ).slice(0, MAX_PAYMENT_GATEWAYS)
  const paymentChoice =
    cleanPayments.length === 0
      ? 0
      : CREATE_PAYMENT_GATEWAYS.indexOf(cleanPayments[0]!) + 1

  const defPhp = createDefaultPhoneProviderSelection()
  const effPhp: EggyCreatePhoneProviderSelection = {
    ...defPhp,
    ...(state.phoneProviders ?? {})
  }
  const phpPacked = packPhoneProviders(effPhp)

  const encodeCandidate = (useNamedMacro: boolean): bigint | null => {
    const defs = buildInitialV6AtomDefaults()
    if (useNamedMacro) {
      applyNamedMacroToV5Defaults(validShadcn.style, defs)
    }
    const curVals: number[] = [
      Math.max(0, ALL_CREATE_ARCHITECTURES.indexOf(state.architecture)),
      useNamedMacro
        ? Math.max(0, SHADCN_STYLES.indexOf(validShadcn.style)) + 1
        : 0,
      Math.max(0, SHADCN_STYLES.indexOf(validShadcn.style)),
      Math.max(0, SHADCN_BASE_COLORS.indexOf(validShadcn.baseColor)),
      Math.max(0, SHADCN_THEMES.indexOf(validShadcn.theme)),
      Math.max(0, SHADCN_CHART_COLORS.indexOf(validShadcn.chartColor)),
      Math.max(0, SHADCN_FONT_HEADINGS.indexOf(validShadcn.heading)),
      Math.max(0, SHADCN_FONTS.indexOf(validShadcn.font)),
      Math.max(0, SHADCN_ICON_LIBRARIES.indexOf(validShadcn.iconLibrary)),
      Math.max(0, SHADCN_RADII.indexOf(validShadcn.radius)),
      Math.max(0, SHADCN_MENU_COLORS.indexOf(validShadcn.menuColor)),
      Math.max(0, SHADCN_MENU_ACCENTS.indexOf(validShadcn.menuAccent)),
      Math.max(0, SHADCN_TEMPLATES.indexOf(validShadcn.template)),
      Math.max(0, SHADCN_BASES.indexOf(validShadcn.base)),
      scBits,
      deployCombo,
      dpBits,
      primaryDbTupleIdx,
      dbBits,
      cleanExtraDbs[0] ? findExtraCompatDbTupleIndex(cleanExtraDbs[0]) + 1 : 0,
      cleanExtraDbs[1] ? findExtraCompatDbTupleIndex(cleanExtraDbs[1]) + 1 : 0,
      v6DmPacked,
      stdSubMask,
      phBits,
      socialComboIdx,
      auBits5,
      sfBits,
      paymentChoice,
      notifPacked,
      packThirdPartyBools(tp),
      Math.max(0, CREATE_MERGER_PROVIDERS.indexOf(tp.merger)),
      Math.max(0, CREATE_MONITORING_PROVIDERS.indexOf(tp.monitoring)),
      Math.max(0, CREATE_UPTIME_PROVIDERS.indexOf(tp.uptime)),
      Math.max(0, CREATE_ANALYTICS_PROVIDERS.indexOf(tp.analytics)),
      Math.max(0, CREATE_QUEUE_PROVIDERS.indexOf(tp.queue)),
      Math.max(0, CREATE_BILLING_PROVIDERS.indexOf(tp.billing)),
      Math.max(0, CREATE_STORAGE_PROVIDERS.indexOf(tp.storage)),
      Math.max(0, CREATE_AI_SDK_PROVIDERS.indexOf(tp.aiSdk ?? 'none')),
      packTpRestExtras(tp),
      effGov.accountType === 'organization' ? 1 : 0,
      packGovRestModes(effGov),
      phpPacked,
      clBits,
      packV6CustomFrameworks(state.customLayers, validShadcn.template),
      langMask,
      packV6DistMobileDesktop(cleanDist),
      packV6DistNpmDocker(cleanDist),
      packV6DistGhCatApp(cleanDist),
      packV6DistGhBrand(cleanDist)
    ]

    const atoms: number[] = []
    const nonDefs: number[] = []
    for (let i = 0; i < V6_NUM_ATOMS; i += 1) {
      if (curVals[i] !== defs[i]) {
        atoms.push(i)
        nonDefs.push(v5ToNonDefaultIndex(curVals[i]!, defs[i]!))
      }
    }
    const k = atoms.length
    if (k === 0) return 0n
    if (k > 16) return null

    let valAcc = 0n
    for (let j = k - 1; j >= 0; j -= 1) {
      const d = BigInt(V6_ATOM_RADICES[atoms[j]!]! - 1)
      valAcc = valAcc * d + BigInt(nonDefs[j]!)
    }
    let rankInK = 0n
    for (let j = 0; j < k; j += 1) {
      rankInK += v5Binom(atoms[j]!, j + 1)
    }

    if (k <= 6) {
      let prefix = 0n
      for (let m = 1; m < k; m += 1) {
        prefix += v5Binom(V6_NUM_ATOMS, m)
      }
      const combinedRank = prefix + rankInK
      const raw = valAcc * v6Tier1CombSpace() + combinedRank
      return raw < V6_TIER1_LIMIT ? 1n + raw : null
    }
    const combSpace = v5Binom(V6_NUM_ATOMS, k)
    const raw2 = (valAcc * combSpace + rankInK) * 10n + BigInt(k - 7)
    return raw2 < V6_TIER2_LIMIT ? 1n + V6_TIER1_LIMIT + raw2 : null
  }

  const candDirect = encodeCandidate(false)
  if (candDirect === 0n) return 0n
  const candNamed = encodeCandidate(true)
  if (candDirect !== null && candNamed !== null) {
    return candDirect <= candNamed ? candDirect : candNamed
  }
  return candDirect ?? candNamed
}

export function encodeEggyCreatePresetToken(state: EggyCreatePresetState): string {
  const inlinePayload = tryEncodeV6InlinePayload(state)
  if (inlinePayload !== null && inlinePayload < V6_MAX_INLINE_PAYLOAD) {
    const checksum5 = computeFnv1a8(`e6a:${inlinePayload.toString(36)}`) & 0x1f
    const raw = (inlinePayload << 5n) | BigInt(checksum5)
    return formatV6Fixed9Token(raw)
  }

  const canonicalPayload = encodeEggyCreatePresetPayload(state)
  const shortToken = computeV6SubspaceBTokenFromPayload(canonicalPayload)
  storeInMemoryPresetRegistryEntry(shortToken, canonicalPayload)
  return shortToken
}

function decodeLegacyEggyV1PresetToken(trimmed: string): EggyCreatePresetState {
  const match = /^eggy1_([A-Za-z0-9_-]+)_([0-9a-f]{8})$/i.exec(trimmed)
  if (!match) {
    throw new CliError(
      "Invalid Eggy preset token format. Expected a short Base62 token (e.g. 'e09m')."
    )
  }
  const [, payloadB64 = '', checksumRaw = ''] = match
  const expectedChecksum = computeFnv1aHex8(`eggy1:${payloadB64}`)
  if (checksumRaw.toLowerCase() !== expectedChecksum) {
    throw new CliError(
      'Invalid Eggy preset token checksum. The token appears truncated or modified.'
    )
  }
  const b64 = payloadB64.replace(/-/g, '+').replace(/_/g, '/')
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
  const bytes = Buffer.from(padded, 'base64')
  let parsed: Record<string, unknown>
  try {
    const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    parsed = JSON.parse(jsonText) as Record<string, unknown>
  } catch {
    throw new CliError('Malformed legacy Eggy preset token payload.')
  }
  if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) {
    throw new CliError('Unsupported Eggy preset token version.')
  }

  const defaults = createDefaultEggyCreatePresetState()
  const pick = <T extends string>(raw: unknown, allowed: readonly T[], fb: T): T => {
    const s = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
    return (allowed.find((x) => x === s) ?? fb) as T
  }

  const clArr = Array.isArray(parsed.cl) ? parsed.cl : []
  const clBits = typeof clArr[0] === 'number' ? clArr[0] : 0b11100011
  const scArr = Array.isArray(parsed.sc) ? parsed.sc : []
  const scBits = typeof scArr[3] === 'number' ? scArr[3] : 3
  const dpArr = Array.isArray(parsed.dp) ? parsed.dp : []
  const dpBits = typeof dpArr[3] === 'number' ? dpArr[3] : 1
  const dbArr = Array.isArray(parsed.db) ? parsed.db : []
  const dbEngine = pick(dbArr[0], BACKEND_DATABASES, 'postgres')
  const compatDb = getCompatibleCreateDatabaseOptions(dbEngine)
  const rawDbProv = pick(dbArr[1], BACKEND_DATABASE_PROVIDERS, 'supabase')
  const rawDbOrm = pick(dbArr[2], BACKEND_ORMS, 'prisma')
  const dbBits = typeof dbArr[3] === 'number' ? dbArr[3] : 3
  const dmArr = Array.isArray(parsed.dm) ? parsed.dm : []
  const dmBits = typeof dmArr[2] === 'number' ? dmArr[2] : 3
  const phBits = typeof parsed.ph === 'number' ? parsed.ph : 3
  const rawSocials = Array.isArray(parsed.so) ? parsed.so : defaults.socialProviders
  const auBits = typeof parsed.au === 'number' ? parsed.au : 7
  const sfBits = typeof parsed.sf === 'number' ? parsed.sf : 31

  return {
    ...defaults,
    architecture: pick(parsed.a, ALL_CREATE_ARCHITECTURES, defaults.architecture),
    customLayers: {
      ...defaults.customLayers,
      webFrontend: Boolean(clBits & 1),
      backendApi: Boolean(clBits & 2),
      mobileApp: Boolean(clBits & 4),
      desktopApp: Boolean(clBits & 8),
      publishPackage: Boolean(clBits & 16),
      useShadcn: Boolean(clBits & 32),
      useTailwind: Boolean(clBits & 64),
      useNestJs: Boolean(clBits & 128),
      webFramework: pick(clArr[1], SHADCN_TEMPLATES, 'next'),
      mobileFramework: pick(clArr[2], CREATE_MOBILE_FRAMEWORKS, 'expo'),
      mobilePlatforms: pick(clArr[3], CREATE_MOBILE_PLATFORMS, 'both'),
      desktopFramework: pick(clArr[4], CREATE_DESKTOP_FRAMEWORKS, 'tauri'),
      shellMode: pick(clArr[5], CREATE_SHELL_MODES, 'webview')
    },
    shadcn: validateShadcnConfiguration({
      presetToken: typeof scArr[0] === 'string' ? scArr[0] : defaults.shadcn.presetCode,
      base:
        typeof scArr[1] === 'string'
          ? (scArr[1] as ShadcnUiConfiguration['base'])
          : 'base',
      template: pick(scArr[2], SHADCN_TEMPLATES, 'next'),
      pointer: Boolean(scBits & 1),
      monorepo: Boolean(scBits & 2),
      rtl: Boolean(scBits & 4)
    }),
    defaultTheme: scBits & 8 ? 'light' : 'dark',
    deployment: {
      target: pick(dpArr[0], DEPLOYMENT_TARGETS, 'vercel'),
      coolifyProvider: pick(dpArr[1], COOLIFY_CLOUD_PROVIDERS, 'google-cloud'),
      coolifyRegion: 'us-west1',
      provisionVm: Boolean(dpBits & 1),
      nestjsMau: Boolean(dpBits & 2),
      nestjsDevtools: Boolean(dpBits & 4),
      nestjsObserve: Boolean(dpBits & 8)
    },
    database: {
      engine: dbEngine,
      provider: compatDb.providers.includes(rawDbProv)
        ? rawDbProv
        : compatDb.defaultProvider,
      orm: compatDb.orms.includes(rawDbOrm) ? rawDbOrm : compatDb.defaultOrm,
      monorepo: Boolean(dbBits & 1),
      strict: Boolean(dbBits & 2)
    },
    domainConfig: {
      ...defaults.domainConfig,
      enableStaging: Boolean(dmBits & 1),
      enableDev: Boolean(dmBits & 2),
      enableApi: Boolean(dmBits & 4)
    },
    phoneChannels: {
      whatsapp: Boolean(phBits & 1),
      sms: Boolean(phBits & 2),
      telegram: Boolean(phBits & 4)
    },
    socialProviders: AUTH_OAUTH_PROVIDERS.filter((id) => rawSocials.includes(id)).slice(
      0,
      MAX_SOCIAL_AUTH_PROVIDERS
    ),
    additionalAuth: {
      passkeys: Boolean(auBits & 1),
      mfaTotp: Boolean(auBits & 2),
      credentials: Boolean(auBits & 4),
      allowUsernameLogin: Boolean(auBits & 8),
      passwordReset: true
    },
    surfaces: {
      landingPage: Boolean(sfBits & 1),
      authPages: Boolean(sfBits & 2),
      dashboard: Boolean(sfBits & 4),
      profile: Boolean(sfBits & 8),
      cookieDialog: Boolean(sfBits & 16),
      backoffice: Boolean(sfBits & 32)
    }
  }
}

function applyPresetFreeTextExt(
  state: EggyCreatePresetState,
  parsedExt: PresetFreeTextExtension
): void {
  if (Array.isArray(parsedExt.langs)) {
    state.customLayers.customProgrammingLanguages = parsedExt.langs
      .map(sanitizeCustomLanguageLabel)
      .filter(Boolean)
      .slice(0, 8)
  }
  if (Array.isArray(parsedExt.subs)) {
    const existing = state.domainConfig.additionalSubdomains ?? []
    const merged = [...existing]
    for (const s of parsedExt.subs) {
      const clean = sanitizeSubdomainLabel(s, '')
      if (clean && !merged.includes(clean)) merged.push(clean)
    }
    state.domainConfig.additionalSubdomains = merged.slice(0, 12)
  }
  if (typeof parsedExt.stg === 'string') {
    state.domainConfig.stagingSubdomain = sanitizeSubdomainLabel(parsedExt.stg, 'stg')
  }
  if (typeof parsedExt.htf === 'string') {
    state.domainConfig.hotfixSubdomain = sanitizeSubdomainLabel(parsedExt.htf, 'hot')
  }
  if (typeof parsedExt.ehtf === 'boolean') {
    state.domainConfig.enableHotfix = parsedExt.ehtf
  }
  if (typeof parsedExt.dev === 'string') {
    state.domainConfig.devSubdomain = sanitizeSubdomainLabel(parsedExt.dev, 'dev')
  }
  if (typeof parsedExt.api === 'string') {
    state.domainConfig.apiSubdomain = sanitizeSubdomainLabel(parsedExt.api, 'api')
  }
  if (typeof parsedExt.bof === 'string') {
    state.domainConfig.backofficeSubdomain = sanitizeSubdomainLabel(
      parsedExt.bof,
      'backoffice'
    )
  }
  if (typeof parsedExt.cfy === 'string') {
    state.domainConfig.coolifySubdomain = sanitizeSubdomainLabel(
      parsedExt.cfy,
      'coolify'
    )
  }
  if (
    parsedExt.pm &&
    (CREATE_PROD_SUBDOMAIN_MODES as readonly string[]).includes(parsedExt.pm)
  ) {
    state.domainConfig.prodSubdomainMode = parsedExt.pm
    if (typeof parsedExt.pc === 'string') {
      state.domainConfig.prodCustomSubdomain = sanitizeSubdomainLabel(parsedExt.pc, 'app')
    }
  }
  if (typeof parsedExt.pwr === 'boolean') {
    state.additionalAuth.passwordReset = parsedExt.pwr
  }
  if (
    typeof parsedExt.crg === 'string' &&
    /^[A-Za-z0-9._-]{1,48}$/.test(parsedExt.crg.trim())
  ) {
    state.deployment.coolifyRegion = parsedExt.crg.trim()
  }
  if (parsedExt.gov && typeof parsedExt.gov === 'object') {
    state.governance = {
      ...(state.governance ?? createDefaultGovernanceSelection()),
      ...parsedExt.gov
    }
  }
  if (parsedExt.php && typeof parsedExt.php === 'object') {
    state.phoneProviders = {
      ...(state.phoneProviders ?? createDefaultPhoneProviderSelection()),
      ...parsedExt.php
    }
  }
  if (parsedExt.tps && typeof parsedExt.tps === 'object') {
    state.thirdParties = {
      ...(state.thirdParties ?? createDefaultThirdPartySelection()),
      ...parsedExt.tps
    }
  }
  if (parsedExt.dist && typeof parsedExt.dist === 'object' && !Array.isArray(parsedExt.dist)) {
    state.distribution = sanitizeDistributionConfig(
      parsedExt.dist as Partial<EggyCreateDistributionConfig>
    )
  }
}

function decodeEggyV4Payload(payloadV4: bigint): EggyCreatePresetState {
  const state = createLegacyPreBackofficeDefaultState()
  const reader = new BitReader(payloadV4)
  const firstBit = reader.read(1)
  if (firstBit === 0) {
    if (!reader.isFinished()) {
      throw new CliError('Malformed Eggy preset token default payload.')
    }
    return state
  }

  const modeBit = reader.read(1)
  if (modeBit === 0) {
    const count = reader.read(3) + 1
    const shadcnDraft: Partial<ShadcnUiConfiguration> & { presetToken?: string } = {
      ...state.shadcn,
      presetToken: undefined
    }
    let shadcnTouched = false
    let tpBools = packThirdPartyBools(
      state.thirdParties ?? createDefaultThirdPartySelection()
    )
    let tpEnums = packThirdPartyEnums(
      state.thirdParties ?? createDefaultThirdPartySelection()
    )
    let tpTouched = false

    for (let i = 0; i < count; i += 1) {
      const fId = reader.read(5)
      const width = SPARSE_PATCH_FIELD_WIDTHS[fId]
      if (!width) {
        throw new CliError('Unsupported field ID in Eggy preset token.')
      }
      const val = reader.read(width)
      switch (fId) {
        case 0:
          state.architecture = LEGACY_CREATE_ARCHITECTURES_8[val] ?? state.architecture
          break
        case 1:
          shadcnDraft.style = SHADCN_STYLES[val] ?? state.shadcn.style
          shadcnTouched = true
          break
        case 2:
          shadcnDraft.baseColor = SHADCN_BASE_COLORS[val] ?? state.shadcn.baseColor
          shadcnTouched = true
          break
        case 3:
          shadcnDraft.theme = SHADCN_THEMES[val] ?? state.shadcn.theme
          shadcnTouched = true
          break
        case 4:
          shadcnDraft.chartColor = SHADCN_CHART_COLORS[val] ?? state.shadcn.chartColor
          shadcnTouched = true
          break
        case 5:
          shadcnDraft.heading = SHADCN_FONT_HEADINGS[val] ?? state.shadcn.heading
          shadcnTouched = true
          break
        case 6:
          shadcnDraft.font = SHADCN_FONTS[val] ?? state.shadcn.font
          shadcnTouched = true
          break
        case 7:
          shadcnDraft.iconLibrary =
            SHADCN_ICON_LIBRARIES[val] ?? state.shadcn.iconLibrary
          shadcnTouched = true
          break
        case 8:
          shadcnDraft.radius = SHADCN_RADII[val] ?? state.shadcn.radius
          shadcnTouched = true
          break
        case 9:
          shadcnDraft.menuColor = SHADCN_MENU_COLORS[val] ?? state.shadcn.menuColor
          shadcnTouched = true
          break
        case 10:
          shadcnDraft.menuAccent = SHADCN_MENU_ACCENTS[val] ?? state.shadcn.menuAccent
          shadcnTouched = true
          break
        case 11:
          shadcnDraft.template = SHADCN_TEMPLATES[val] ?? state.shadcn.template
          shadcnTouched = true
          break
        case 12:
          shadcnDraft.base = SHADCN_BASES[val] ?? state.shadcn.base
          shadcnTouched = true
          break
        case 13:
          shadcnDraft.pointer = Boolean(val & 1)
          shadcnDraft.monorepo = Boolean(val & 2)
          shadcnDraft.rtl = Boolean(val & 4)
          state.defaultTheme = val & 8 ? 'light' : 'dark'
          shadcnTouched = true
          break
        case 14:
          state.deployment.target = DEPLOYMENT_TARGETS[val] ?? 'vercel'
          break
        case 15:
          state.deployment.coolifyProvider =
            COOLIFY_CLOUD_PROVIDERS[val] ?? 'google-cloud'
          break
        case 16:
          state.deployment.provisionVm = Boolean(val & 1)
          state.deployment.nestjsMau = Boolean(val & 2)
          state.deployment.nestjsDevtools = Boolean(val & 4)
          state.deployment.nestjsObserve = Boolean(val & 8)
          break
        case 17: {
          const dbBits = val & 3
          const tuple = COMPAT_DB_TUPLES[val >> 2] ?? COMPAT_DB_TUPLES[0]!
          state.database = {
            engine: tuple.engine,
            provider: tuple.provider,
            orm: tuple.orm,
            monorepo: Boolean(dbBits & 1),
            strict: Boolean(dbBits & 2)
          }
          break
        }
        case 18:
          state.domainConfig.enableStaging = Boolean(val & 1)
          state.domainConfig.enableDev = Boolean(val & 2)
          state.domainConfig.enableApi = Boolean(val & 4)
          state.domainConfig.enableBackoffice = Boolean(val & 8)
          state.domainConfig.enableCoolify = Boolean(val & 16)
          break
        case 19: {
          const subs: string[] = []
          for (let s = 0; s < STANDARD_ADDITIONAL_SUBDOMAINS.length; s += 1) {
            if (val & (1 << s)) subs.push(STANDARD_ADDITIONAL_SUBDOMAINS[s]!)
          }
          state.domainConfig.additionalSubdomains = subs
          break
        }
        case 20:
          state.phoneChannels = {
            whatsapp: Boolean(val & 1),
            sms: Boolean(val & 2),
            telegram: Boolean(val & 4)
          }
          break
        case 21:
          state.socialProviders = [...(SOCIAL_MAX3_COMBOS[val] ?? state.socialProviders)]
          break
        case 22:
          state.additionalAuth = {
            passkeys: Boolean(val & 1),
            mfaTotp: Boolean(val & 2),
            credentials: Boolean(val & 4),
            allowUsernameLogin: Boolean(val & 8),
            passwordReset: true
          }
          break
        case 23:
          state.surfaces = {
            landingPage: Boolean(val & 1),
            authPages: Boolean(val & 2),
            dashboard: Boolean(val & 4),
            profile: Boolean(val & 8),
            cookieDialog: Boolean(val & 16),
            backoffice: Boolean(val & 32)
          }
          break
        case 24: {
          const pws: EggyCreatePaymentGatewayId[] = []
          for (let p = 0; p < CREATE_PAYMENT_GATEWAYS.length; p += 1) {
            if (val & (1 << p)) pws.push(CREATE_PAYMENT_GATEWAYS[p]!)
          }
          state.paymentGateways = pws
          break
        }
        case 25:
          state.notifications = {
            inAppCenter: Boolean(val & 1),
            webPushVapid: Boolean(val & 2),
            emailAlerts: Boolean(val & 4),
            desktopIpc: Boolean(val & 8),
            realtimeTransport: CREATE_NOTIFICATION_TRANSPORTS[val >> 4] ?? 'sse-builtin'
          }
          break
        case 26:
          tpBools = val
          tpTouched = true
          break
        case 27:
          tpEnums = val
          tpTouched = true
          break
      }
    }

    if (!reader.isFinished()) {
      throw new CliError('Malformed Eggy preset token sparse payload.')
    }
    if (shadcnTouched) {
      state.shadcn = validateShadcnConfiguration(shadcnDraft)
    }
    if (tpTouched) {
      state.thirdParties = unpackThirdParties(tpBools, tpEnums)
    }
    return state
  }

  const dirtyMask = reader.read(14)

  if (dirtyMask & (1 << 0)) {
    state.architecture = reader.readEnum(LEGACY_CREATE_ARCHITECTURES_8, state.architecture)
    const hasClDiff = reader.read(1) === 1
    if (hasClDiff) {
      const clBits = reader.read(9)
      const webFramework = reader.readEnum(SHADCN_TEMPLATES, 'next')
      const mobileFramework = reader.readEnum(CREATE_MOBILE_FRAMEWORKS, 'expo')
      const mobilePlatforms = reader.readEnum(CREATE_MOBILE_PLATFORMS, 'both')
      const desktopFramework = reader.readEnum(CREATE_DESKTOP_FRAMEWORKS, 'tauri')
      const shellMode = reader.readEnum(CREATE_SHELL_MODES, 'webview')
      const langMask = reader.read(CREATE_PROGRAMMING_LANGUAGES.length)
      const langs: EggyCreateProgrammingLanguageId[] = []
      for (let i = 0; i < CREATE_PROGRAMMING_LANGUAGES.length; i += 1) {
        if (langMask & (1 << i)) langs.push(CREATE_PROGRAMMING_LANGUAGES[i]!)
      }
      state.customLayers = {
        webFrontend: Boolean(clBits & 1),
        backendApi: Boolean(clBits & 2),
        mobileApp: Boolean(clBits & 4),
        desktopApp: Boolean(clBits & 8),
        publishPackage: Boolean(clBits & 16),
        useShadcn: Boolean(clBits & 32),
        useTailwind: Boolean(clBits & 64),
        useNestJs: Boolean(clBits & 128),
        customStack: Boolean(clBits & 256),
        webFramework,
        mobileFramework,
        mobilePlatforms,
        desktopFramework,
        shellMode,
        programmingLanguages: langs.length > 0 ? langs : ['typescript'],
        customProgrammingLanguages: []
      }
    }
  }

  if (dirtyMask & (1 << 1)) {
    const style = reader.readEnum(SHADCN_STYLES, state.shadcn.style)
    const baseColor = reader.readEnum(SHADCN_BASE_COLORS, state.shadcn.baseColor)
    const theme = reader.readEnum(SHADCN_THEMES, state.shadcn.theme)
    const chartColor = reader.readEnum(SHADCN_CHART_COLORS, state.shadcn.chartColor)
    const heading = reader.readEnum(SHADCN_FONT_HEADINGS, state.shadcn.heading)
    const font = reader.readEnum(SHADCN_FONTS, state.shadcn.font)
    const iconLibrary = reader.readEnum(SHADCN_ICON_LIBRARIES, state.shadcn.iconLibrary)
    const radius = reader.readEnum(SHADCN_RADII, state.shadcn.radius)
    const menuColor = reader.readEnum(SHADCN_MENU_COLORS, state.shadcn.menuColor)
    const menuAccent = reader.readEnum(SHADCN_MENU_ACCENTS, state.shadcn.menuAccent)
    const template = reader.readEnum(SHADCN_TEMPLATES, state.shadcn.template)
    const base = reader.readEnum(SHADCN_BASES, state.shadcn.base)
    const scBits = reader.read(4)
    state.shadcn = validateShadcnConfiguration({
      style,
      baseColor,
      theme,
      chartColor,
      heading,
      font,
      iconLibrary,
      radius,
      menuColor,
      menuAccent,
      template,
      base,
      pointer: Boolean(scBits & 1),
      monorepo: Boolean(scBits & 2),
      rtl: Boolean(scBits & 4),
      presetToken: undefined
    })
    state.defaultTheme = scBits & 8 ? 'light' : 'dark'
  }

  if (dirtyMask & (1 << 2)) {
    const target = reader.readEnum(DEPLOYMENT_TARGETS, 'vercel')
    const coolifyProvider = reader.readEnum(COOLIFY_CLOUD_PROVIDERS, 'google-cloud')
    const dpBits = reader.read(4)
    state.deployment = {
      ...state.deployment,
      target,
      coolifyProvider,
      provisionVm: Boolean(dpBits & 1),
      nestjsMau: Boolean(dpBits & 2),
      nestjsDevtools: Boolean(dpBits & 4),
      nestjsObserve: Boolean(dpBits & 8)
    }
  }

  if (dirtyMask & (1 << 3)) {
    const tupleIdx = reader.read(bitWidthOf(COMPAT_DB_TUPLES))
    const dbBits = reader.read(2)
    const tuple = COMPAT_DB_TUPLES[tupleIdx] ?? COMPAT_DB_TUPLES[0]!
    state.database = {
      engine: tuple.engine,
      provider: tuple.provider,
      orm: tuple.orm,
      monorepo: Boolean(dbBits & 1),
      strict: Boolean(dbBits & 2)
    }
  }

  if (dirtyMask & (1 << 4)) {
    const count = Math.min(6, reader.read(3))
    const extras: EggyCreateAdditionalDatabase[] = []
    for (let i = 0; i < count; i += 1) {
      const tupleIdx = reader.read(bitWidthOf(EXTRA_COMPAT_DB_TUPLES))
      const extra = EXTRA_COMPAT_DB_TUPLES[tupleIdx]
      if (extra) extras.push({ ...extra })
    }
    state.additionalDatabases = extras
  }

  if (dirtyMask & (1 << 5)) {
    const dmBits = reader.read(5)
    const stdMask = reader.read(STANDARD_ADDITIONAL_SUBDOMAINS.length)
    const additionalSubdomains: string[] = []
    for (let i = 0; i < STANDARD_ADDITIONAL_SUBDOMAINS.length; i += 1) {
      if (stdMask & (1 << i)) {
        additionalSubdomains.push(STANDARD_ADDITIONAL_SUBDOMAINS[i]!)
      }
    }
    state.domainConfig = {
      ...state.domainConfig,
      enableStaging: Boolean(dmBits & 1),
      enableDev: Boolean(dmBits & 2),
      enableApi: Boolean(dmBits & 4),
      enableBackoffice: Boolean(dmBits & 8),
      enableCoolify: Boolean(dmBits & 16),
      additionalSubdomains
    }
  }

  if (dirtyMask & (1 << 6)) {
    const phBits = reader.read(3)
    state.phoneChannels = {
      whatsapp: Boolean(phBits & 1),
      sms: Boolean(phBits & 2),
      telegram: Boolean(phBits & 4)
    }
  }

  if (dirtyMask & (1 << 7)) {
    const comboIdx = reader.read(bitWidthOf(SOCIAL_MAX3_COMBOS))
    state.socialProviders = [...(SOCIAL_MAX3_COMBOS[comboIdx] ?? state.socialProviders)]
  }

  if (dirtyMask & (1 << 8)) {
    const auBits = reader.read(4)
    state.additionalAuth = {
      passkeys: Boolean(auBits & 1),
      mfaTotp: Boolean(auBits & 2),
      credentials: Boolean(auBits & 4),
      allowUsernameLogin: Boolean(auBits & 8),
      passwordReset: true
    }
  }

  if (dirtyMask & (1 << 9)) {
    const sfBits = reader.read(6)
    state.surfaces = {
      landingPage: Boolean(sfBits & 1),
      authPages: Boolean(sfBits & 2),
      dashboard: Boolean(sfBits & 4),
      profile: Boolean(sfBits & 8),
      cookieDialog: Boolean(sfBits & 16),
      backoffice: Boolean(sfBits & 32)
    }
  }

  if (dirtyMask & (1 << 10)) {
    const tpBools = reader.read(6)
    const tpEnums = reader.read(14)
    state.thirdParties = unpackThirdParties(tpBools, tpEnums)
  }

  if (dirtyMask & (1 << 11)) {
    const notifPacked = reader.read(4 + bitWidthOf(CREATE_NOTIFICATION_TRANSPORTS))
    state.notifications = {
      inAppCenter: Boolean(notifPacked & 1),
      webPushVapid: Boolean(notifPacked & 2),
      emailAlerts: Boolean(notifPacked & 4),
      desktopIpc: Boolean(notifPacked & 8),
      realtimeTransport: CREATE_NOTIFICATION_TRANSPORTS[notifPacked >> 4] ?? 'sse-builtin'
    }
  }

  if (dirtyMask & (1 << 12)) {
    const paymentMask = reader.read(CREATE_PAYMENT_GATEWAYS.length)
    const pws: EggyCreatePaymentGatewayId[] = []
    for (let i = 0; i < CREATE_PAYMENT_GATEWAYS.length; i += 1) {
      if (paymentMask & (1 << i)) pws.push(CREATE_PAYMENT_GATEWAYS[i]!)
    }
    state.paymentGateways = pws
  }

  if (dirtyMask & (1 << 13)) {
    const byteLen = reader.read(10)
    if (byteLen > 1024) {
      throw new CliError('Malformed Eggy preset token extension.')
    }
    const extBytes = new Uint8Array(byteLen)
    for (let i = 0; i < byteLen; i += 1) {
      extBytes[i] = reader.read(8)
    }
    let parsedExt: PresetFreeTextExtension
    try {
      parsedExt = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(extBytes)
      ) as PresetFreeTextExtension
    } catch {
      throw new CliError('Malformed Eggy preset token extension payload.')
    }
    applyPresetFreeTextExt(state, parsedExt)
  }

  if (!reader.isFinished()) {
    throw new CliError('Malformed Eggy preset token group payload.')
  }
  return state
}

function decodeEggyV5Payload(payloadV5: bigint): EggyCreatePresetState {
  const state = createLegacyPreBackofficeDefaultState()
  const mode3 = Number(payloadV5 % 3n)

  if (mode3 === 0 || mode3 === 1) {
    if (payloadV5 < 3n) {
      throw new CliError('Malformed Eggy v5 combinadic preset token.')
    }
    const raw = payloadV5 / 3n - 1n
    let k: number
    let rankInK: bigint
    let valAcc: bigint

    if (mode3 === 0) {
      const tier1Space = v5Tier1CombSpace()
      let remRank = raw % tier1Space
      valAcc = raw / tier1Space
      k = 1
      while (k <= 6) {
        const c = v5Binom(V5_NUM_ATOMS, k)
        if (remRank < c) break
        remRank -= c
        k += 1
      }
      rankInK = remRank
    } else {
      k = Number(raw % 10n) + 7
      const afterK = raw / 10n
      const combSpace = v5Binom(V5_NUM_ATOMS, k)
      rankInK = afterK % combSpace
      valAcc = afterK / combSpace
    }

    const atoms = v5UnrankSubset(V5_NUM_ATOMS, k, rankInK)
    let maxValSpace = 1n
    for (const atomId of atoms) {
      maxValSpace *= BigInt(V5_ATOM_RADICES[atomId]! - 1)
    }
    if (valAcc >= maxValSpace) {
      throw new CliError('Malformed Eggy v5 combinadic value range.')
    }

    const defs = buildInitialV5AtomDefaults()
    const shadcnDraft: Partial<ShadcnUiConfiguration> & { presetToken?: string } = {
      ...state.shadcn,
      presetToken: undefined
    }
    let shadcnTouched = false
    let extraDb0: EggyCreateAdditionalDatabase | null = null
    let extraDb1: EggyCreateAdditionalDatabase | null = null
    const tp = { ...(state.thirdParties ?? createDefaultThirdPartySelection()) }
    let tpTouched = false
    let gov = { ...(state.governance ?? createDefaultGovernanceSelection()) }
    let govTouched = false

    for (const atomId of atoms) {
      const d = BigInt(V5_ATOM_RADICES[atomId]! - 1)
      const nonDefIdx = Number(valAcc % d)
      valAcc /= d
      const val = v5FromNonDefaultIndex(nonDefIdx, defs[atomId]!)

      switch (atomId) {
        case 0:
          state.architecture = ALL_CREATE_ARCHITECTURES[val] ?? state.architecture
          break
        case 1: {
          const namedStyle = SHADCN_STYLES[val - 1] ?? 'maia'
          const named = NAMED_SHADCN_PRESETS[namedStyle]
          shadcnDraft.style = named.style
          shadcnDraft.baseColor = named.baseColor
          shadcnDraft.theme = named.theme
          shadcnDraft.chartColor = named.chartColor
          shadcnDraft.iconLibrary = named.iconLibrary
          shadcnDraft.font = named.font
          shadcnDraft.heading = named.fontHeading
          shadcnDraft.menuAccent = named.menuAccent
          shadcnDraft.menuColor = named.menuColor
          shadcnDraft.radius = named.radius
          applyNamedMacroToV5Defaults(namedStyle, defs)
          shadcnTouched = true
          break
        }
        case 2:
          shadcnDraft.style = SHADCN_STYLES[val] ?? state.shadcn.style
          shadcnTouched = true
          break
        case 3:
          shadcnDraft.baseColor = SHADCN_BASE_COLORS[val] ?? state.shadcn.baseColor
          shadcnTouched = true
          break
        case 4:
          shadcnDraft.theme = SHADCN_THEMES[val] ?? state.shadcn.theme
          shadcnTouched = true
          break
        case 5:
          shadcnDraft.chartColor = SHADCN_CHART_COLORS[val] ?? state.shadcn.chartColor
          shadcnTouched = true
          break
        case 6:
          shadcnDraft.heading = SHADCN_FONT_HEADINGS[val] ?? state.shadcn.heading
          shadcnTouched = true
          break
        case 7:
          shadcnDraft.font = SHADCN_FONTS[val] ?? state.shadcn.font
          shadcnTouched = true
          break
        case 8:
          shadcnDraft.iconLibrary = SHADCN_ICON_LIBRARIES[val] ?? state.shadcn.iconLibrary
          shadcnTouched = true
          break
        case 9:
          shadcnDraft.radius = SHADCN_RADII[val] ?? state.shadcn.radius
          shadcnTouched = true
          break
        case 10:
          shadcnDraft.menuColor = SHADCN_MENU_COLORS[val] ?? state.shadcn.menuColor
          shadcnTouched = true
          break
        case 11:
          shadcnDraft.menuAccent = SHADCN_MENU_ACCENTS[val] ?? state.shadcn.menuAccent
          shadcnTouched = true
          break
        case 12:
          shadcnDraft.template = SHADCN_TEMPLATES[val] ?? state.shadcn.template
          shadcnTouched = true
          break
        case 13:
          shadcnDraft.base = SHADCN_BASES[val] ?? state.shadcn.base
          shadcnTouched = true
          break
        case 14:
          shadcnDraft.pointer = Boolean(val & 1)
          shadcnDraft.monorepo = Boolean(val & 2)
          shadcnDraft.rtl = Boolean(val & 4)
          state.defaultTheme = val & 8 ? 'light' : 'dark'
          shadcnTouched = true
          break
        case 15: {
          const provLen = COOLIFY_CLOUD_PROVIDERS.length
          const targetIdx = Math.floor(val / provLen)
          const provIdx = val % provLen
          state.deployment.target = DEPLOYMENT_TARGETS[targetIdx] ?? 'vercel'
          state.deployment.coolifyProvider =
            COOLIFY_CLOUD_PROVIDERS[provIdx] ?? 'google-cloud'
          break
        }
        case 16:
          state.deployment.provisionVm = Boolean(val & 1)
          state.deployment.nestjsMau = Boolean(val & 2)
          state.deployment.nestjsDevtools = Boolean(val & 4)
          state.deployment.nestjsObserve = Boolean(val & 8)
          break
        case 17: {
          const tuple = COMPAT_DB_TUPLES[val] ?? COMPAT_DB_TUPLES[0]!
          state.database = {
            ...state.database,
            engine: tuple.engine,
            provider: tuple.provider,
            orm: tuple.orm
          }
          break
        }
        case 18:
          state.database.monorepo = Boolean(val & 1)
          state.database.strict = Boolean(val & 2)
          break
        case 19:
          if (val > 0 && EXTRA_COMPAT_DB_TUPLES[val - 1]) {
            extraDb0 = { ...EXTRA_COMPAT_DB_TUPLES[val - 1]! }
          }
          break
        case 20:
          if (val > 0 && EXTRA_COMPAT_DB_TUPLES[val - 1]) {
            extraDb1 = { ...EXTRA_COMPAT_DB_TUPLES[val - 1]! }
          }
          break
        case 21:
          state.domainConfig.enableStaging = Boolean(val & 1)
          state.domainConfig.enableDev = Boolean(val & 2)
          state.domainConfig.enableApi = Boolean(val & 4)
          state.domainConfig.enableBackoffice = Boolean(val & 8)
          state.domainConfig.enableCoolify = Boolean(val & 16)
          state.domainConfig.prodSubdomainMode =
            CREATE_PROD_SUBDOMAIN_MODES[(val >> 5) & 3] ?? 'root'
          break
        case 22: {
          const subs: string[] = []
          for (let s = 0; s < STANDARD_ADDITIONAL_SUBDOMAINS.length; s += 1) {
            if (val & (1 << s)) subs.push(STANDARD_ADDITIONAL_SUBDOMAINS[s]!)
          }
          state.domainConfig.additionalSubdomains = subs
          break
        }
        case 23:
          state.phoneChannels = {
            whatsapp: Boolean(val & 1),
            sms: Boolean(val & 2),
            telegram: Boolean(val & 4)
          }
          break
        case 24:
          state.socialProviders = [...(SOCIAL_MAX3_COMBOS[val] ?? state.socialProviders)]
          break
        case 25:
          state.additionalAuth = {
            passkeys: Boolean(val & 1),
            mfaTotp: Boolean(val & 2),
            credentials: Boolean(val & 4),
            allowUsernameLogin: Boolean(val & 8),
            passwordReset: Boolean(val & 16)
          }
          break
        case 26:
          state.surfaces = {
            landingPage: Boolean(val & 1),
            authPages: Boolean(val & 2),
            dashboard: Boolean(val & 4),
            profile: Boolean(val & 8),
            cookieDialog: Boolean(val & 16),
            backoffice: Boolean(val & 32)
          }
          break
        case 27:
          state.paymentGateways =
            val > 0 && CREATE_PAYMENT_GATEWAYS[val - 1]
              ? [CREATE_PAYMENT_GATEWAYS[val - 1]!]
              : []
          break
        case 28:
          state.notifications = {
            inAppCenter: Boolean(val & 1),
            webPushVapid: Boolean(val & 2),
            emailAlerts: Boolean(val & 4),
            desktopIpc: Boolean(val & 8),
            realtimeTransport: CREATE_NOTIFICATION_TRANSPORTS[val >> 4] ?? 'sse-builtin'
          }
          break
        case 29:
          tp.coderabbit = Boolean(val & 1)
          tp.codecov = Boolean(val & 2)
          tp.resend = Boolean(val & 4)
          tp.turnstile = Boolean(val & 8)
          tp.cache = Boolean(val & 16)
          tp.e2e = Boolean(val & 32)
          tpTouched = true
          break
        case 30:
          tp.merger = CREATE_MERGER_PROVIDERS[val] ?? 'builtin'
          tpTouched = true
          break
        case 31:
          tp.monitoring = CREATE_MONITORING_PROVIDERS[val] ?? 'sentry'
          tpTouched = true
          break
        case 32:
          tp.uptime = CREATE_UPTIME_PROVIDERS[val] ?? 'betterstack'
          tpTouched = true
          break
        case 33:
          tp.analytics = CREATE_ANALYTICS_PROVIDERS[val] ?? 'posthog'
          tpTouched = true
          break
        case 34:
          tp.queue = CREATE_QUEUE_PROVIDERS[val] ?? 'inngest'
          tpTouched = true
          break
        case 35:
          tp.billing = CREATE_BILLING_PROVIDERS[val] ?? 'polar'
          tpTouched = true
          break
        case 36:
          tp.storage = CREATE_STORAGE_PROVIDERS[val] ?? 'cloudflare-r2'
          tpTouched = true
          break
        case 37:
          tp.aiSdk = CREATE_AI_SDK_PROVIDERS[val] ?? 'none'
          tpTouched = true
          break
        case 38:
          unpackTpRestExtras(val, tp)
          tpTouched = true
          break
        case 39:
          gov.accountType = val === 1 ? 'organization' : 'personal'
          govTouched = true
          break
        case 40:
          gov = unpackGovRestModes(val, gov)
          govTouched = true
          break
        case 41:
          state.phoneProviders = unpackPhoneProviders(val)
          break
      }
    }

    if (shadcnTouched) {
      state.shadcn = validateShadcnConfiguration(shadcnDraft)
    }
    if (extraDb0 || extraDb1) {
      state.additionalDatabases = [
        ...(extraDb0 ? [extraDb0] : []),
        ...(extraDb1 ? [extraDb1] : [])
      ]
    }
    if (tpTouched) {
      state.thirdParties = tp
    }
    if (govTouched) {
      state.governance = gov
    }
    return state
  }

  const acc = payloadV5 / 3n
  const reader = new BitReader(acc)
  const dirtyMask15 = reader.read(15)

  if (dirtyMask15 & (1 << 0)) {
    state.architecture = reader.readEnum(ALL_CREATE_ARCHITECTURES, state.architecture)
    const hasClDiff = reader.read(1) === 1
    if (hasClDiff) {
      const clBits = reader.read(12)
      const webFramework = reader.readEnum(SHADCN_TEMPLATES, 'next')
      const mobileFramework = reader.readEnum(CREATE_MOBILE_FRAMEWORKS, 'expo')
      const mobilePlatforms = reader.readEnum(CREATE_MOBILE_PLATFORMS, 'both')
      const desktopFramework = reader.readEnum(CREATE_DESKTOP_FRAMEWORKS, 'tauri')
      const shellMode = reader.readEnum(CREATE_SHELL_MODES, 'webview')
      const langMask = reader.read(CREATE_PROGRAMMING_LANGUAGES.length)
      const langs: EggyCreateProgrammingLanguageId[] = []
      for (let i = 0; i < CREATE_PROGRAMMING_LANGUAGES.length; i += 1) {
        if (langMask & (1 << i)) langs.push(CREATE_PROGRAMMING_LANGUAGES[i]!)
      }
      state.customLayers = {
        webFrontend: Boolean(clBits & 1),
        backendApi: Boolean(clBits & 2),
        mobileApp: Boolean(clBits & 4),
        desktopApp: Boolean(clBits & 8),
        publishPackage: Boolean(clBits & 16),
        useShadcn: Boolean(clBits & 32),
        useTailwind: Boolean(clBits & 64),
        useNestJs: Boolean(clBits & 128),
        customStack: Boolean(clBits & 256),
        dockerImage: Boolean(clBits & 512),
        githubApp: Boolean(clBits & 1024),
        githubAction: Boolean(clBits & 2048),
        webFramework,
        mobileFramework,
        mobilePlatforms,
        desktopFramework,
        shellMode,
        programmingLanguages: langs.length > 0 ? langs : ['typescript'],
        customProgrammingLanguages: []
      }
    }
  }

  if (dirtyMask15 & (1 << 1)) {
    const style = reader.readEnum(SHADCN_STYLES, state.shadcn.style)
    const baseColor = reader.readEnum(SHADCN_BASE_COLORS, state.shadcn.baseColor)
    const theme = reader.readEnum(SHADCN_THEMES, state.shadcn.theme)
    const chartColor = reader.readEnum(SHADCN_CHART_COLORS, state.shadcn.chartColor)
    const heading = reader.readEnum(SHADCN_FONT_HEADINGS, state.shadcn.heading)
    const font = reader.readEnum(SHADCN_FONTS, state.shadcn.font)
    const iconLibrary = reader.readEnum(SHADCN_ICON_LIBRARIES, state.shadcn.iconLibrary)
    const radius = reader.readEnum(SHADCN_RADII, state.shadcn.radius)
    const menuColor = reader.readEnum(SHADCN_MENU_COLORS, state.shadcn.menuColor)
    const menuAccent = reader.readEnum(SHADCN_MENU_ACCENTS, state.shadcn.menuAccent)
    const template = reader.readEnum(SHADCN_TEMPLATES, state.shadcn.template)
    const base = reader.readEnum(SHADCN_BASES, state.shadcn.base)
    const scBits = reader.read(4)
    state.shadcn = validateShadcnConfiguration({
      style,
      baseColor,
      theme,
      chartColor,
      heading,
      font,
      iconLibrary,
      radius,
      menuColor,
      menuAccent,
      template,
      base,
      pointer: Boolean(scBits & 1),
      monorepo: Boolean(scBits & 2),
      rtl: Boolean(scBits & 4),
      presetToken: undefined
    })
    state.defaultTheme = scBits & 8 ? 'light' : 'dark'
  }

  if (dirtyMask15 & (1 << 2)) {
    const target = reader.readEnum(DEPLOYMENT_TARGETS, 'vercel')
    const coolifyProvider = reader.readEnum(COOLIFY_CLOUD_PROVIDERS, 'google-cloud')
    const dpBits = reader.read(4)
    state.deployment = {
      ...state.deployment,
      target,
      coolifyProvider,
      provisionVm: Boolean(dpBits & 1),
      nestjsMau: Boolean(dpBits & 2),
      nestjsDevtools: Boolean(dpBits & 4),
      nestjsObserve: Boolean(dpBits & 8)
    }
  }

  if (dirtyMask15 & (1 << 3)) {
    const tupleIdx = reader.read(bitWidthOf(COMPAT_DB_TUPLES))
    const dbBits = reader.read(2)
    const tuple = COMPAT_DB_TUPLES[tupleIdx] ?? COMPAT_DB_TUPLES[0]!
    state.database = {
      engine: tuple.engine,
      provider: tuple.provider,
      orm: tuple.orm,
      monorepo: Boolean(dbBits & 1),
      strict: Boolean(dbBits & 2)
    }
  }

  if (dirtyMask15 & (1 << 4)) {
    const count = Math.min(6, reader.read(3))
    const extras: EggyCreateAdditionalDatabase[] = []
    for (let i = 0; i < count; i += 1) {
      const tupleIdx = reader.read(bitWidthOf(EXTRA_COMPAT_DB_TUPLES))
      const extra = EXTRA_COMPAT_DB_TUPLES[tupleIdx]
      if (extra) extras.push({ ...extra })
    }
    state.additionalDatabases = extras
  }

  if (dirtyMask15 & (1 << 5)) {
    const dmPacked = reader.read(7)
    const stdMask = reader.read(STANDARD_ADDITIONAL_SUBDOMAINS.length)
    const additionalSubdomains: string[] = []
    for (let i = 0; i < STANDARD_ADDITIONAL_SUBDOMAINS.length; i += 1) {
      if (stdMask & (1 << i)) {
        additionalSubdomains.push(STANDARD_ADDITIONAL_SUBDOMAINS[i]!)
      }
    }
    state.domainConfig = {
      ...state.domainConfig,
      enableStaging: Boolean(dmPacked & 1),
      enableDev: Boolean(dmPacked & 2),
      enableApi: Boolean(dmPacked & 4),
      enableBackoffice: Boolean(dmPacked & 8),
      enableCoolify: Boolean(dmPacked & 16),
      prodSubdomainMode: CREATE_PROD_SUBDOMAIN_MODES[(dmPacked >> 5) & 3] ?? 'root',
      additionalSubdomains
    }
  }

  if (dirtyMask15 & (1 << 6)) {
    const phBits = reader.read(3)
    state.phoneChannels = {
      whatsapp: Boolean(phBits & 1),
      sms: Boolean(phBits & 2),
      telegram: Boolean(phBits & 4)
    }
  }

  if (dirtyMask15 & (1 << 7)) {
    const comboIdx = reader.read(bitWidthOf(SOCIAL_MAX3_COMBOS))
    state.socialProviders = [...(SOCIAL_MAX3_COMBOS[comboIdx] ?? state.socialProviders)]
  }

  if (dirtyMask15 & (1 << 8)) {
    const auBits5 = reader.read(5)
    state.additionalAuth = {
      passkeys: Boolean(auBits5 & 1),
      mfaTotp: Boolean(auBits5 & 2),
      credentials: Boolean(auBits5 & 4),
      allowUsernameLogin: Boolean(auBits5 & 8),
      passwordReset: Boolean(auBits5 & 16)
    }
  }

  if (dirtyMask15 & (1 << 9)) {
    const sfBits = reader.read(6)
    state.surfaces = {
      landingPage: Boolean(sfBits & 1),
      authPages: Boolean(sfBits & 2),
      dashboard: Boolean(sfBits & 4),
      profile: Boolean(sfBits & 8),
      cookieDialog: Boolean(sfBits & 16),
      backoffice: Boolean(sfBits & 32)
    }
  }

  if (dirtyMask15 & (1 << 10)) {
    const tpBools = reader.read(6)
    const tpEnums = reader.read(14)
    const tpExtras = reader.read(8)
    const unpackedTp = unpackThirdParties(tpBools, tpEnums)
    unpackTpOptionalExtras(tpExtras, unpackedTp)
    state.thirdParties = unpackedTp
  }

  if (dirtyMask15 & (1 << 11)) {
    const notifPacked = reader.read(4 + bitWidthOf(CREATE_NOTIFICATION_TRANSPORTS))
    state.notifications = {
      inAppCenter: Boolean(notifPacked & 1),
      webPushVapid: Boolean(notifPacked & 2),
      emailAlerts: Boolean(notifPacked & 4),
      desktopIpc: Boolean(notifPacked & 8),
      realtimeTransport: CREATE_NOTIFICATION_TRANSPORTS[notifPacked >> 4] ?? 'sse-builtin'
    }
  }

  if (dirtyMask15 & (1 << 12)) {
    const paymentChoice = reader.read(4)
    state.paymentGateways =
      paymentChoice > 0 && CREATE_PAYMENT_GATEWAYS[paymentChoice - 1]
        ? [CREATE_PAYMENT_GATEWAYS[paymentChoice - 1]!]
        : []
  }

  if (dirtyMask15 & (1 << 13)) {
    const hasGov = reader.read(1) === 1
    if (hasGov) {
      const govPacked = reader.read(9)
      state.governance = unpackGovFlagsAndModes(
        govPacked,
        state.governance ?? createDefaultGovernanceSelection()
      )
    }
    const hasPhp = reader.read(1) === 1
    if (hasPhp) {
      const phpPacked = reader.read(12)
      state.phoneProviders = unpackPhoneProviders(phpPacked)
    }
  }

  if (dirtyMask15 & (1 << 14)) {
    const byteLen = reader.read(10)
    if (byteLen > 1024) {
      throw new CliError('Malformed Eggy preset token extension.')
    }
    const extBytes = new Uint8Array(byteLen)
    for (let i = 0; i < byteLen; i += 1) {
      extBytes[i] = reader.read(8)
    }
    let parsedExt: PresetFreeTextExtension
    try {
      parsedExt = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(extBytes)
      ) as PresetFreeTextExtension
    } catch {
      throw new CliError('Malformed Eggy preset token extension payload.')
    }
    applyPresetFreeTextExt(state, parsedExt)
  }

  if (!reader.isFinished()) {
    throw new CliError('Malformed Eggy v5 preset token group payload.')
  }
  return state
}

function decodeEggyV6InlinePayload(inlinePayload: bigint): EggyCreatePresetState {
  if (inlinePayload === 0n) {
    return createDefaultEggyCreatePresetState()
  }
  const state = createDefaultEggyCreatePresetState()
  let k: number
  let rankInK: bigint
  let valAcc: bigint

  if (inlinePayload < 1n + V6_TIER1_LIMIT) {
    const raw = inlinePayload - 1n
    const tier1Space = v6Tier1CombSpace()
    let remRank = raw % tier1Space
    valAcc = raw / tier1Space
    k = 1
    while (k <= 6) {
      const c = v5Binom(V6_NUM_ATOMS, k)
      if (remRank < c) break
      remRank -= c
      k += 1
    }
    rankInK = remRank
  } else if (inlinePayload < V6_MAX_INLINE_PAYLOAD) {
    const raw2 = inlinePayload - 1n - V6_TIER1_LIMIT
    k = Number(raw2 % 10n) + 7
    const afterK = raw2 / 10n
    const combSpace = v5Binom(V6_NUM_ATOMS, k)
    rankInK = afterK % combSpace
    valAcc = afterK / combSpace
  } else {
    throw new CliError(
      'Invalid Eggy preset token checksum. The token appears truncated or modified.'
    )
  }

  const atoms = v5UnrankSubset(V6_NUM_ATOMS, k, rankInK)
  let maxValSpace = 1n
  for (const atomId of atoms) {
    maxValSpace *= BigInt(V6_ATOM_RADICES[atomId]! - 1)
  }
  if (valAcc >= maxValSpace) {
    throw new CliError(
      'Invalid Eggy preset token checksum. The token appears truncated or modified.'
    )
  }

  const defs = buildInitialV6AtomDefaults()
  const shadcnDraft: Partial<ShadcnUiConfiguration> & {
    presetToken?: string
  } = {
    ...state.shadcn,
    presetToken: undefined
  }
  let shadcnTouched = false
  let extraDb0: EggyCreateAdditionalDatabase | null = null
  let extraDb1: EggyCreateAdditionalDatabase | null = null
  const tp = { ...(state.thirdParties ?? createDefaultThirdPartySelection()) }
  let tpTouched = false
  let gov = { ...(state.governance ?? createDefaultGovernanceSelection()) }
  let govTouched = false
  const dist = sanitizeDistributionConfig(state.distribution)
  let distTouched = false

  for (const atomId of atoms) {
    const d = BigInt(V6_ATOM_RADICES[atomId]! - 1)
    const nonDefIdx = Number(valAcc % d)
    valAcc /= d
    const val = v5FromNonDefaultIndex(nonDefIdx, defs[atomId]!)

    switch (atomId) {
      case 0:
        state.architecture = ALL_CREATE_ARCHITECTURES[val] ?? state.architecture
        break
      case 1: {
        const namedStyle = SHADCN_STYLES[val - 1] ?? 'maia'
        const named = NAMED_SHADCN_PRESETS[namedStyle]
        shadcnDraft.style = named.style
        shadcnDraft.baseColor = named.baseColor
        shadcnDraft.theme = named.theme
        shadcnDraft.chartColor = named.chartColor
        shadcnDraft.iconLibrary = named.iconLibrary
        shadcnDraft.font = named.font
        shadcnDraft.heading = named.fontHeading
        shadcnDraft.menuAccent = named.menuAccent
        shadcnDraft.menuColor = named.menuColor
        shadcnDraft.radius = named.radius
        applyNamedMacroToV5Defaults(namedStyle, defs)
        shadcnTouched = true
        break
      }
      case 2:
        shadcnDraft.style = SHADCN_STYLES[val] ?? state.shadcn.style
        shadcnTouched = true
        break
      case 3:
        shadcnDraft.baseColor = SHADCN_BASE_COLORS[val] ?? state.shadcn.baseColor
        shadcnTouched = true
        break
      case 4:
        shadcnDraft.theme = SHADCN_THEMES[val] ?? state.shadcn.theme
        shadcnTouched = true
        break
      case 5:
        shadcnDraft.chartColor = SHADCN_CHART_COLORS[val] ?? state.shadcn.chartColor
        shadcnTouched = true
        break
      case 6:
        shadcnDraft.heading = SHADCN_FONT_HEADINGS[val] ?? state.shadcn.heading
        shadcnTouched = true
        break
      case 7:
        shadcnDraft.font = SHADCN_FONTS[val] ?? state.shadcn.font
        shadcnTouched = true
        break
      case 8:
        shadcnDraft.iconLibrary =
          SHADCN_ICON_LIBRARIES[val] ?? state.shadcn.iconLibrary
        shadcnTouched = true
        break
      case 9:
        shadcnDraft.radius = SHADCN_RADII[val] ?? state.shadcn.radius
        shadcnTouched = true
        break
      case 10:
        shadcnDraft.menuColor = SHADCN_MENU_COLORS[val] ?? state.shadcn.menuColor
        shadcnTouched = true
        break
      case 11:
        shadcnDraft.menuAccent = SHADCN_MENU_ACCENTS[val] ?? state.shadcn.menuAccent
        shadcnTouched = true
        break
      case 12:
        shadcnDraft.template = SHADCN_TEMPLATES[val] ?? state.shadcn.template
        state.customLayers.webFramework = shadcnDraft.template
        shadcnTouched = true
        break
      case 13:
        shadcnDraft.base = SHADCN_BASES[val] ?? state.shadcn.base
        shadcnTouched = true
        break
      case 14:
        shadcnDraft.pointer = Boolean(val & 1)
        shadcnDraft.monorepo = Boolean(val & 2)
        shadcnDraft.rtl = Boolean(val & 4)
        state.defaultTheme = val & 8 ? 'light' : 'dark'
        shadcnTouched = true
        break
      case 15: {
        const provLen = COOLIFY_CLOUD_PROVIDERS.length
        const targetIdx = Math.floor(val / provLen)
        const provIdx = val % provLen
        state.deployment.target = DEPLOYMENT_TARGETS[targetIdx] ?? 'vercel'
        state.deployment.coolifyProvider =
          COOLIFY_CLOUD_PROVIDERS[provIdx] ?? 'google-cloud'
        break
      }
      case 16:
        state.deployment.provisionVm = Boolean(val & 1)
        state.deployment.nestjsMau = Boolean(val & 2)
        state.deployment.nestjsDevtools = Boolean(val & 4)
        state.deployment.nestjsObserve = Boolean(val & 8)
        break
      case 17: {
        const tuple = COMPAT_DB_TUPLES[val] ?? COMPAT_DB_TUPLES[0]!
        state.database = {
          ...state.database,
          engine: tuple.engine,
          provider: tuple.provider,
          orm: tuple.orm
        }
        break
      }
      case 18:
        state.database.monorepo = Boolean(val & 1)
        state.database.strict = Boolean(val & 2)
        break
      case 19:
        if (val > 0 && EXTRA_COMPAT_DB_TUPLES[val - 1]) {
          extraDb0 = { ...EXTRA_COMPAT_DB_TUPLES[val - 1]! }
        }
        break
      case 20:
        if (val > 0 && EXTRA_COMPAT_DB_TUPLES[val - 1]) {
          extraDb1 = { ...EXTRA_COMPAT_DB_TUPLES[val - 1]! }
        }
        break
      case 21:
        state.domainConfig.enableStaging = Boolean(val & 1)
        state.domainConfig.enableDev = Boolean(val & 2)
        state.domainConfig.enableApi = Boolean(val & 4)
        state.domainConfig.enableBackoffice = Boolean(val & 8)
        state.domainConfig.enableCoolify = Boolean(val & 16)
        state.domainConfig.enableHotfix = Boolean(val & 32)
        state.domainConfig.prodSubdomainMode =
          CREATE_PROD_SUBDOMAIN_MODES[(val >> 6) & 3] ?? 'root'
        break
      case 22: {
        const subs: string[] = []
        for (let s = 0; s < STANDARD_ADDITIONAL_SUBDOMAINS.length; s += 1) {
          if (val & (1 << s)) subs.push(STANDARD_ADDITIONAL_SUBDOMAINS[s]!)
        }
        state.domainConfig.additionalSubdomains = subs
        break
      }
      case 23:
        state.phoneChannels = {
          whatsapp: Boolean(val & 1),
          sms: Boolean(val & 2),
          telegram: Boolean(val & 4)
        }
        break
      case 24:
        state.socialProviders = [
          ...(SOCIAL_MAX3_COMBOS[val] ?? state.socialProviders)
        ]
        break
      case 25:
        state.additionalAuth = {
          passkeys: Boolean(val & 1),
          mfaTotp: Boolean(val & 2),
          credentials: Boolean(val & 4),
          allowUsernameLogin: Boolean(val & 8),
          passwordReset: Boolean(val & 16)
        }
        break
      case 26:
        state.surfaces = {
          landingPage: Boolean(val & 1),
          authPages: Boolean(val & 2),
          dashboard: Boolean(val & 4),
          profile: Boolean(val & 8),
          cookieDialog: Boolean(val & 16),
          backoffice: Boolean(val & 32)
        }
        break
      case 27:
        state.paymentGateways =
          val > 0 && CREATE_PAYMENT_GATEWAYS[val - 1]
            ? [CREATE_PAYMENT_GATEWAYS[val - 1]!]
            : []
        break
      case 28:
        state.notifications = {
          inAppCenter: Boolean(val & 1),
          webPushVapid: Boolean(val & 2),
          emailAlerts: Boolean(val & 4),
          desktopIpc: Boolean(val & 8),
          realtimeTransport:
            CREATE_NOTIFICATION_TRANSPORTS[val >> 4] ?? 'sse-builtin'
        }
        break
      case 29:
        tp.coderabbit = Boolean(val & 1)
        tp.codecov = Boolean(val & 2)
        tp.resend = Boolean(val & 4)
        tp.turnstile = Boolean(val & 8)
        tp.cache = Boolean(val & 16)
        tp.e2e = Boolean(val & 32)
        tpTouched = true
        break
      case 30:
        tp.merger = CREATE_MERGER_PROVIDERS[val] ?? 'builtin'
        tpTouched = true
        break
      case 31:
        tp.monitoring = CREATE_MONITORING_PROVIDERS[val] ?? 'sentry'
        tpTouched = true
        break
      case 32:
        tp.uptime = CREATE_UPTIME_PROVIDERS[val] ?? 'betterstack'
        tpTouched = true
        break
      case 33:
        tp.analytics = CREATE_ANALYTICS_PROVIDERS[val] ?? 'posthog'
        tpTouched = true
        break
      case 34:
        tp.queue = CREATE_QUEUE_PROVIDERS[val] ?? 'inngest'
        tpTouched = true
        break
      case 35:
        tp.billing = CREATE_BILLING_PROVIDERS[val] ?? 'polar'
        tpTouched = true
        break
      case 36:
        tp.storage = CREATE_STORAGE_PROVIDERS[val] ?? 'cloudflare-r2'
        tpTouched = true
        break
      case 37:
        tp.aiSdk = CREATE_AI_SDK_PROVIDERS[val] ?? 'none'
        tpTouched = true
        break
      case 38:
        unpackTpRestExtras(val, tp)
        tpTouched = true
        break
      case 39:
        gov.accountType = val === 1 ? 'organization' : 'personal'
        govTouched = true
        break
      case 40:
        gov = unpackGovRestModes(val, gov)
        govTouched = true
        break
      case 41:
        state.phoneProviders = unpackPhoneProviders(val)
        break
      case 42:
        state.customLayers.webFrontend = Boolean(val & 1)
        state.customLayers.backendApi = Boolean(val & 2)
        state.customLayers.mobileApp = Boolean(val & 4)
        state.customLayers.desktopApp = Boolean(val & 8)
        state.customLayers.publishPackage = Boolean(val & 16)
        state.customLayers.useShadcn = Boolean(val & 32)
        state.customLayers.useTailwind = Boolean(val & 64)
        state.customLayers.useNestJs = Boolean(val & 128)
        state.customLayers.customStack = Boolean(val & 256)
        state.customLayers.dockerImage = Boolean(val & 512)
        state.customLayers.githubApp = Boolean(val & 1024)
        state.customLayers.githubAction = Boolean(val & 2048)
        break
      case 43:
        unpackV6CustomFrameworks(val, state.customLayers)
        break
      case 44: {
        const langs: EggyCreateProgrammingLanguageId[] = []
        for (let i = 0; i < CREATE_PROGRAMMING_LANGUAGES.length; i += 1) {
          if (val & (1 << i)) {
            langs.push(CREATE_PROGRAMMING_LANGUAGES[i]!)
          }
        }
        state.customLayers.programmingLanguages =
          langs.length > 0 ? langs : ['typescript']
        break
      }
      case 45:
        unpackV6DistMobileDesktop(val, dist)
        distTouched = true
        break
      case 46:
        unpackV6DistNpmDocker(val, dist)
        distTouched = true
        break
      case 47:
        unpackV6DistGhCatApp(val, dist)
        distTouched = true
        break
      case 48:
        unpackV6DistGhBrand(val, dist)
        distTouched = true
        break
    }
  }

  if (shadcnTouched) {
    state.shadcn = validateShadcnConfiguration(shadcnDraft)
  }
  if (extraDb0 || extraDb1) {
    state.additionalDatabases = [
      ...(extraDb0 ? [extraDb0] : []),
      ...(extraDb1 ? [extraDb1] : [])
    ]
  }
  if (tpTouched) {
    state.thirdParties = tp
  }
  if (govTouched) {
    state.governance = gov
  }
  if (distTouched) {
    state.distribution = sanitizeDistributionConfig(dist)
  }
  return state
}

export function registerEggyPresetTokenPayload(
  shortCode: string,
  payloadToken: string,
  persistToDisk = true
): boolean {
  const cleanShort = String(shortCode ?? '').trim()
  const cleanPayload = String(payloadToken ?? '').trim()
  if (
    !/^e[0-9A-Za-z]{8}$/.test(cleanShort) ||
    cleanPayload.length < 10 ||
    cleanPayload.length > 4096
  ) {
    return false
  }
  if (!isRegistryBackedEggyPresetToken(cleanShort)) {
    return false
  }
  try {
    const decoded = decodeNonV6EggyPresetToken(cleanPayload)
    const inlineCheck = tryEncodeV6InlinePayload(decoded)
    if (inlineCheck !== null && inlineCheck < V6_MAX_INLINE_PAYLOAD) {
      return false
    }
    const canonicalPayload = encodeEggyCreatePresetPayload(decoded)
    const expectedShort = computeV6SubspaceBTokenFromPayload(canonicalPayload)
    if (expectedShort !== cleanShort) {
      return false
    }
    storeInMemoryPresetRegistryEntry(cleanShort, canonicalPayload, persistToDisk)
    return true
  } catch {
    return false
  }
}

function resolveSafePresetRegistryEndpointBase(rawBaseUrl?: string): string {
  const candidate = String(rawBaseUrl ?? 'https://api.eggy.sh').trim() || 'https://api.eggy.sh'
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw new CliError('Invalid Eggy Preset Registry URL.')
  }
  if (parsed.username || parsed.password) {
    throw new CliError('Eggy Preset Registry URL must not embed credentials.')
  }
  const host = parsed.hostname.toLowerCase()
  const isLoopback =
    host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  if (
    parsed.protocol !== 'https:' &&
    !(parsed.protocol === 'http:' && isLoopback)
  ) {
    throw new CliError('Eggy Preset Registry URL must use HTTPS.')
  }
  if (!isLoopback) {
    const bare = host.replace(/^\[|\]$/g, '').replace(/\.+$/, '')
    if (
      !bare ||
      bare === 'localhost' ||
      bare.endsWith('.localhost') ||
      bare.endsWith('.local') ||
      bare.endsWith('.localdomain') ||
      bare.endsWith('.internal') ||
      /\.(?:nip|sslip|xip|localtest|lvh)\.me$|\.(?:nip|sslip|xip)\.io$/i.test(bare) ||
      /^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(bare) ||
      bare.includes(':')
    ) {
      throw new CliError('Eggy Preset Registry URL points to a disallowed private or rebinding host.')
    }
  }
  return parsed.origin.replace(/\/+$/, '')
}

export async function syncEggyPresetTokenToRegistryAsync(
  shortCode: string,
  options?: {
    brokerUrl?: string
    fetchImpl?: typeof fetch
  }
): Promise<boolean> {
  const trimmed = String(shortCode ?? '').trim()
  if (!isRegistryBackedEggyPresetToken(trimmed)) {
    return true
  }
  const payload = getRegisteredEggyPresetTokenPayload(trimmed)
  if (!payload) return false
  const fetchFn = options?.fetchImpl ?? globalThis.fetch
  if (typeof fetchFn !== 'function') return false
  try {
    const base = resolveSafePresetRegistryEndpointBase(options?.brokerUrl)
    const res = await fetchFn(`${base}/presets/tokens`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ code: trimmed, payload }),
      redirect: 'error',
      signal: AbortSignal.timeout(8_000)
    })
    return res.ok
  } catch {
    return false
  }
}

export async function resolveEggyCreatePresetTokenAsync(
  rawToken: string,
  options?: {
    brokerUrl?: string
    fetchImpl?: typeof fetch
  }
): Promise<EggyCreatePresetState> {
  const trimmed = String(rawToken ?? '').trim()
  if (
    !isRegistryBackedEggyPresetToken(trimmed) ||
    getRegisteredEggyPresetTokenPayload(trimmed) !== null
  ) {
    return decodeEggyCreatePresetToken(trimmed)
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch
  if (typeof fetchFn === 'function') {
    try {
      const base = resolveSafePresetRegistryEndpointBase(options?.brokerUrl)
      const res = await fetchFn(
        `${base}/presets/tokens/${encodeURIComponent(trimmed)}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(8_000)
        }
      )
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as {
          payload?: unknown
        } | null
        if (
          data &&
          typeof data.payload === 'string' &&
          registerEggyPresetTokenPayload(trimmed, data.payload)
        ) {
          return decodeEggyCreatePresetToken(trimmed)
        }
      }
    } catch {
      // Fall through to deterministic checksum/registry error in decodeEggyCreatePresetToken
    }
  }

  return decodeEggyCreatePresetToken(trimmed)
}

export function decodeEggyCreatePresetToken(rawToken: string): EggyCreatePresetState {
  const trimmed = String(rawToken ?? '').trim()
  if (!trimmed) {
    throw new CliError('Eggy preset token must not be empty.')
  }
  if (trimmed.length > 4096) {
    throw new CliError('Eggy preset token exceeds maximum allowed size.')
  }
  if (/^eggy1_/i.test(trimmed)) {
    const legacyV1 = decodeLegacyEggyV1PresetToken(trimmed)
    legacyV1.paymentGateways = (legacyV1.paymentGateways ?? []).slice(
      0,
      MAX_PAYMENT_GATEWAYS
    )
    return legacyV1
  }
  if (!/^e[0-9A-Za-z]{3,2048}$/.test(trimmed)) {
    throw new CliError(
      `Invalid Eggy preset token format. Expected a 9-character Base62 token starting with 'e' (e.g. '${DEFAULT_EGGY_PRESET_TOKEN}').`
    )
  }

  if (trimmed === DEFAULT_EGGY_PRESET_TOKEN || trimmed === 'e09m') {
    return createDefaultEggyCreatePresetState()
  }

  if (trimmed.length === EGGY_PRESET_TOKEN_LENGTH) {
    const decodedV6 = tryDecodeEggyV6FixedToken(trimmed)
    if (decodedV6 !== null) {
      return decodedV6
    }
    // Legacy V2-V5 tokens can also be nine characters long. Token length alone
    // is not a version discriminator, so a token that fails every V6 checksum
    // still gets a chance to decode through the legacy grouped payload path.
    try {
      return decodeNonV6EggyPresetToken(trimmed)
    } catch {
      throw new CliError(
        'Invalid Eggy preset token checksum. The token appears truncated or modified.'
      )
    }
  }

  return decodeNonV6EggyPresetToken(trimmed)
}

/**
 * Decodes a fixed nine-character V6 token. Returns `null` when the token does
 * not pass any V6 checksum (so callers can try legacy decoders), and throws
 * when the token is a checksum-valid V6 registry reference without a payload.
 */
function tryDecodeEggyV6FixedToken(
  trimmed: string
): EggyCreatePresetState | null {
  const permuted = base62ToBigInt(trimmed.slice(1))
  const raw = v6FeistelUnpermute48(permuted)
  if (raw < V6_MAX_INLINE_PAYLOAD * 32n) {
    const checksum5 = Number(raw & 0x1fn)
    const inlinePayload = raw >> 5n
    if (
      checksum5 !==
      (computeFnv1a8(`e6a:${inlinePayload.toString(36)}`) & 0x1f)
    ) {
      return null
    }
    let decodedV6: EggyCreatePresetState
    try {
      decodedV6 = decodeEggyV6InlinePayload(inlinePayload)
    } catch {
      return null
    }
    decodedV6.paymentGateways = (decodedV6.paymentGateways ?? []).slice(
      0,
      MAX_PAYMENT_GATEWAYS
    )
    return decodedV6
  }

  if (raw >= V6_SUBSPACE_A_LIMIT) {
    const offsetB = raw - V6_SUBSPACE_A_LIMIT
    const checksum5 = Number(offsetB & 0x1fn)
    const digest38 = offsetB >> 5n
    if (
      checksum5 !==
      (computeFnv1a8(`e6b:${digest38.toString(36)}`) & 0x1f)
    ) {
      return null
    }
    const registeredPayload = getRegisteredEggyPresetTokenPayload(trimmed)
    if (!registeredPayload) {
      throw new CliError(
        'Invalid or unrecognized Eggy preset token checksum. The token appears truncated, modified, or not yet synced.'
      )
    }
    return decodeNonV6EggyPresetToken(registeredPayload)
  }

  return null
}

function decodeNonV6EggyPresetToken(trimmed: string): EggyCreatePresetState {

  const combined = base62ToBigInt(trimmed.slice(1))

  const checksum5 = Number(combined & 0x1fn)
  const payload5 = combined >> 5n
  if (
    payload5 >= 3n &&
    checksum5 === (computeFnv1a8(`e5:${payload5.toString(36)}`) & 0x1f)
  ) {
    try {
      const decodedV5 = decodeEggyV5Payload(payload5)
      decodedV5.paymentGateways = (decodedV5.paymentGateways ?? []).slice(
        0,
        MAX_PAYMENT_GATEWAYS
      )
      return decodedV5
    } catch {
      // Fall through to check legacy v4/v3/v2
    }
  }

  const checksum8 = Number(combined & 0xffn)
  const payloadV4 = combined >> 8n
  if (payloadV4 >= 2n && checksum8 === computeFnv1a8(`e4:${payloadV4.toString(36)}`)) {
    try {
      const decodedV4 = decodeEggyV4Payload(payloadV4)
      decodedV4.paymentGateways = (decodedV4.paymentGateways ?? []).slice(
        0,
        MAX_PAYMENT_GATEWAYS
      )
      return decodedV4
    } catch {
      // Fall through to check legacy v3/v2
    }
  }

  const checksum12 = Number(combined & 0xfffn)
  const payloadV3 = combined >> 12n
  const isV3Match =
    payloadV3 >= 1n && checksum12 === computeFnv1a12(`e3:${payloadV3.toString(36)}`)

  if (!isV3Match) {
    const checksum16 = Number(combined & 0xffffn)
    const payloadV2 = combined >> 16n
    if (
      trimmed.length >= 9 &&
      payloadV2 >= 1n &&
      checksum16 === computeFnv1a16(`e2:${payloadV2.toString(36)}`)
    ) {
      return createLegacyPreBackofficeDefaultState()
    }
    throw new CliError(
      'Invalid Eggy preset token checksum. The token appears truncated or modified.'
    )
  }

  const state = createLegacyPreBackofficeDefaultState()
  const reader = new BitReader(payloadV3)
  const isAllDefault = reader.read(1) === 1
  if (isAllDefault) {
    return state
  }

  const dirtyMask = reader.read(13)

  if (dirtyMask & (1 << 0)) {
    state.architecture = reader.readEnum(LEGACY_CREATE_ARCHITECTURES_8, state.architecture)
    const hasClDiff = reader.read(1) === 1
    if (hasClDiff) {
      const clBits = reader.read(9)
      const webFramework = reader.readEnum(SHADCN_TEMPLATES, 'next')
      const mobileFramework = reader.readEnum(CREATE_MOBILE_FRAMEWORKS, 'expo')
      const mobilePlatforms = reader.readEnum(CREATE_MOBILE_PLATFORMS, 'both')
      const desktopFramework = reader.readEnum(CREATE_DESKTOP_FRAMEWORKS, 'tauri')
      const shellMode = reader.readEnum(CREATE_SHELL_MODES, 'webview')
      const langMask = reader.read(CREATE_PROGRAMMING_LANGUAGES.length)
      const langs: EggyCreateProgrammingLanguageId[] = []
      for (let i = 0; i < CREATE_PROGRAMMING_LANGUAGES.length; i += 1) {
        if (langMask & (1 << i)) langs.push(CREATE_PROGRAMMING_LANGUAGES[i]!)
      }
      state.customLayers = {
        webFrontend: Boolean(clBits & 1),
        backendApi: Boolean(clBits & 2),
        mobileApp: Boolean(clBits & 4),
        desktopApp: Boolean(clBits & 8),
        publishPackage: Boolean(clBits & 16),
        useShadcn: Boolean(clBits & 32),
        useTailwind: Boolean(clBits & 64),
        useNestJs: Boolean(clBits & 128),
        customStack: Boolean(clBits & 256),
        webFramework,
        mobileFramework,
        mobilePlatforms,
        desktopFramework,
        shellMode,
        programmingLanguages: langs.length > 0 ? langs : ['typescript'],
        customProgrammingLanguages: []
      }
    }
  }

  if (dirtyMask & (1 << 1)) {
    const hasPresetDiff = reader.read(1) === 1
    let presetToken = state.shadcn.presetCode
    if (hasPresetDiff) {
      const isV1 = reader.read(1) === 1
      const charLen = Math.max(1, reader.read(4))
      const codeVal = reader.readBigInt(62)
      presetToken = `${isV1 ? 'a' : 'b'}${bigIntToBase62(codeVal, charLen)}`
    }
    const base = reader.readEnum(SHADCN_BASES, 'base')
    const template = reader.readEnum(SHADCN_TEMPLATES, 'next')
    const scBits = reader.read(4)
    state.shadcn = validateShadcnConfiguration({
      presetToken,
      base,
      template,
      pointer: Boolean(scBits & 1),
      monorepo: Boolean(scBits & 2),
      rtl: Boolean(scBits & 4)
    })
    state.defaultTheme = scBits & 8 ? 'light' : 'dark'
  }

  if (dirtyMask & (1 << 2)) {
    const target = reader.readEnum(DEPLOYMENT_TARGETS, 'vercel')
    const coolifyProvider = reader.readEnum(COOLIFY_CLOUD_PROVIDERS, 'google-cloud')
    const dpBits = reader.read(4)
    state.deployment = {
      ...state.deployment,
      target,
      coolifyProvider,
      provisionVm: Boolean(dpBits & 1),
      nestjsMau: Boolean(dpBits & 2),
      nestjsDevtools: Boolean(dpBits & 4),
      nestjsObserve: Boolean(dpBits & 8)
    }
  }

  if (dirtyMask & (1 << 3)) {
    const engine = reader.readEnum(CREATE_DATABASE_ENGINES, 'postgres')
    const compat = getCompatibleCreateDatabaseOptions(engine)
    const rawProv = reader.readEnum(CREATE_DATABASE_PROVIDERS, compat.defaultProvider)
    const rawOrm = reader.readEnum(CREATE_DATABASE_ORMS, compat.defaultOrm)
    const dbBits = reader.read(2)
    state.database = {
      engine,
      provider: compat.providers.includes(rawProv) ? rawProv : compat.defaultProvider,
      orm: compat.orms.includes(rawOrm) ? rawOrm : compat.defaultOrm,
      monorepo: Boolean(dbBits & 1),
      strict: Boolean(dbBits & 2)
    }
  }

  if (dirtyMask & (1 << 4)) {
    const count = Math.min(6, reader.read(3))
    const extras: EggyCreateAdditionalDatabase[] = []
    for (let i = 0; i < count; i += 1) {
      const engine = reader.readEnum(EXTRA_DB_ENGINES, 'redis')
      const compat = getCompatibleCreateDatabaseOptions(engine)
      const rawProv = reader.readEnum(CREATE_DATABASE_PROVIDERS, compat.defaultProvider)
      const rawOrm = reader.readEnum(CREATE_DATABASE_ORMS, compat.defaultOrm)
      const prov = compat.providers.includes(rawProv) ? rawProv : compat.defaultProvider
      const orm = compat.orms.includes(rawOrm) ? rawOrm : compat.defaultOrm
      if (prov !== 'none' && orm !== 'none') {
        extras.push({ engine, provider: prov, orm })
      }
    }
    state.additionalDatabases = extras
  }

  if (dirtyMask & (1 << 5)) {
    const dmBits = reader.read(5)
    const stdMask = reader.read(STANDARD_ADDITIONAL_SUBDOMAINS.length)
    const additionalSubdomains: string[] = []
    for (let i = 0; i < STANDARD_ADDITIONAL_SUBDOMAINS.length; i += 1) {
      if (stdMask & (1 << i)) {
        additionalSubdomains.push(STANDARD_ADDITIONAL_SUBDOMAINS[i]!)
      }
    }
    state.domainConfig = {
      ...state.domainConfig,
      enableStaging: Boolean(dmBits & 1),
      enableDev: Boolean(dmBits & 2),
      enableApi: Boolean(dmBits & 4),
      enableBackoffice: Boolean(dmBits & 8),
      enableCoolify: Boolean(dmBits & 16),
      additionalSubdomains
    }
  }

  if (dirtyMask & (1 << 6)) {
    const phBits = reader.read(3)
    state.phoneChannels = {
      whatsapp: Boolean(phBits & 1),
      sms: Boolean(phBits & 2),
      telegram: Boolean(phBits & 4)
    }
  }

  if (dirtyMask & (1 << 7)) {
    const socialMask = reader.read(AUTH_OAUTH_PROVIDERS.length)
    const socials: AuthOAuthProvider[] = []
    for (let i = 0; i < AUTH_OAUTH_PROVIDERS.length; i += 1) {
      if (socialMask & (1 << i)) socials.push(AUTH_OAUTH_PROVIDERS[i]!)
    }
    state.socialProviders = socials.slice(0, MAX_SOCIAL_AUTH_PROVIDERS)
  }

  if (dirtyMask & (1 << 8)) {
    const auBits = reader.read(4)
    state.additionalAuth = {
      passkeys: Boolean(auBits & 1),
      mfaTotp: Boolean(auBits & 2),
      credentials: Boolean(auBits & 4),
      allowUsernameLogin: Boolean(auBits & 8),
      passwordReset: true
    }
  }

  if (dirtyMask & (1 << 9)) {
    const sfBits = reader.read(6)
    state.surfaces = {
      landingPage: Boolean(sfBits & 1),
      authPages: Boolean(sfBits & 2),
      dashboard: Boolean(sfBits & 4),
      profile: Boolean(sfBits & 8),
      cookieDialog: Boolean(sfBits & 16),
      backoffice: Boolean(sfBits & 32)
    }
  }

  if (dirtyMask & (1 << 10)) {
    state.thirdParties = {
      coderabbit: reader.read(1) === 1,
      codecov: reader.read(1) === 1,
      merger: reader.readEnum(CREATE_MERGER_PROVIDERS, 'builtin'),
      resend: reader.read(1) === 1,
      monitoring: reader.readEnum(CREATE_MONITORING_PROVIDERS, 'sentry'),
      turnstile: reader.read(1) === 1,
      uptime: reader.readEnum(CREATE_UPTIME_PROVIDERS, 'betterstack'),
      analytics: reader.readEnum(CREATE_ANALYTICS_PROVIDERS, 'posthog'),
      cache: reader.read(1) === 1,
      queue: reader.readEnum(CREATE_QUEUE_PROVIDERS, 'inngest'),
      billing: reader.readEnum(CREATE_BILLING_PROVIDERS, 'polar'),
      storage: reader.readEnum(CREATE_STORAGE_PROVIDERS, 'cloudflare-r2'),
      e2e: reader.read(1) === 1
    }
  }

  if (dirtyMask & (1 << 11)) {
    const notifBits = reader.read(4)
    const realtimeTransport = reader.readEnum(
      CREATE_NOTIFICATION_TRANSPORTS,
      'sse-builtin'
    )
    state.notifications = {
      inAppCenter: Boolean(notifBits & 1),
      webPushVapid: Boolean(notifBits & 2),
      emailAlerts: Boolean(notifBits & 4),
      desktopIpc: Boolean(notifBits & 8),
      realtimeTransport
    }
  }

  if (dirtyMask & (1 << 12)) {
    const byteLen = reader.read(10)
    if (byteLen > 1024) {
      throw new CliError('Malformed Eggy preset token extension.')
    }
    const extBytes = new Uint8Array(byteLen)
    for (let i = 0; i < byteLen; i += 1) {
      extBytes[i] = reader.read(8)
    }
    let parsedExt: PresetFreeTextExtension
    try {
      parsedExt = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(extBytes)
      ) as PresetFreeTextExtension
    } catch {
      throw new CliError('Malformed Eggy preset token extension payload.')
    }
    applyPresetFreeTextExt(state, parsedExt)
  }

  return state
}
