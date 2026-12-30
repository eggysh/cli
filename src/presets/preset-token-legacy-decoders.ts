/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import * as E from '../enums/index.js'
import { validateShadcnConfiguration, type ShadcnUiConfiguration } from '../shadcn-preset.js'
import { MAX_SOCIAL_AUTH_PROVIDERS, type EggyCreateAdditionalDatabase, type EggyCreatePresetState } from './preset-catalogs.js'
import { createDefaultEggyCreatePresetState, getCompatibleCreateDatabaseOptions, sanitizeCustomLanguageLabel, sanitizeSubdomainLabel } from './preset-state-and-matrix.js'

export interface LegacyPresetBitReader {
  read(width: number): number
  readBigInt(width: number): bigint
  readEnum<T>(arr: readonly T[], fallback: T): T
}

interface LegacyV3Ext {
  langs?: string[]; subs?: string[]; stg?: string; dev?: string; api?: string
  bof?: string; cfy?: string; pm?: E.EggyCreateProdSubdomainMode; pc?: string
}

const ALL_CREATE_ARCHITECTURES: readonly E.EggyCreateArchitecturePresetId[] = [...E.EGGY_PRIMARY_PROJECT_TYPES, 'custom']
const LEGACY_CREATE_ARCHITECTURES_8: readonly E.EggyCreateArchitecturePresetId[] = ['fullstack', 'frontend', 'backend', 'mobile', 'desktop', 'cli', 'npm-library', 'custom']
const DEPLOYMENT_TARGETS = ['vercel', 'coolify', 'none'] as const
const EXTRA_DB_ENGINES: ReadonlyArray<Exclude<E.EggyCreateDatabaseEngine, 'none'>> = ['postgres', 'redis', 'mongodb', 'mysql', 'sqlite', 'cockroachdb', 'sqlserver']
const BASE62_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

function bigIntToBase62(num: bigint, minLength = 1): string {
  if (num <= 0n) return '0'.repeat(Math.max(1, minLength))
  let n = num, out = ''
  while (n > 0n) { out = BASE62_ALPHABET[Number(n % 62n)]! + out; n /= 62n }
  return out.length < minLength ? out.padStart(minLength, '0') : out
}

function fnv1aU32(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) hash = Math.imul(hash ^ input.charCodeAt(i), 0x01000193)
  return hash >>> 0
}

export function computeLegacyPresetFnv1aHex8(input: string): string { return fnv1aU32(input).toString(16).padStart(8, '0') }
export function computeLegacyPresetFnv1a12(input: string): number { const u = fnv1aU32(input); return ((u >>> 12) ^ (u & 0xfff)) & 0xfff }
export function computeLegacyPresetFnv1a16(input: string): number { const u = fnv1aU32(input); return ((u >>> 16) ^ (u & 0xffff)) & 0xffff }

function createLegacyPreBackofficeDefaultState(): EggyCreatePresetState {
  const state = createDefaultEggyCreatePresetState()
  state.domainConfig.enableBackoffice = false
  state.surfaces.backoffice = false
  return state
}

export function decodeLegacyEggyV1PresetToken(trimmed: string): EggyCreatePresetState {
  const match = /^eggy1_([A-Za-z0-9_-]+)_([0-9a-f]{8})$/i.exec(trimmed)
  if (!match) {
    throw new Error("Invalid Eggy preset token format. Expected a short Base62 token (e.g. 'e3Kp').")
  }
  const [, payloadB64 = '', checksumRaw = ''] = match
  if (checksumRaw.toLowerCase() !== computeLegacyPresetFnv1aHex8(`eggy1:${payloadB64}`)) {
    throw new Error('Invalid Eggy preset token checksum. The token appears truncated or modified.')
  }
  const b64 = payloadB64.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
  const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as Record<string, unknown>
  if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) {
    throw new Error('Unsupported Eggy preset token version.')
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
  const dbEngine = pick(dbArr[0], E.BACKEND_DATABASES, 'postgres')
  const compatDb = getCompatibleCreateDatabaseOptions(dbEngine)
  const rawDbProv = pick(dbArr[1], E.BACKEND_DATABASE_PROVIDERS, 'supabase')
  const rawDbOrm = pick(dbArr[2], E.BACKEND_ORMS, 'prisma')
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
      webFrontend: Boolean(clBits & 1), backendApi: Boolean(clBits & 2),
      mobileApp: Boolean(clBits & 4), desktopApp: Boolean(clBits & 8),
      publishPackage: Boolean(clBits & 16), useShadcn: Boolean(clBits & 32),
      useTailwind: Boolean(clBits & 64), useNestJs: Boolean(clBits & 128),
      webFramework: pick(clArr[1], E.SHADCN_TEMPLATES, 'next'),
      mobileFramework: pick(clArr[2], E.CREATE_MOBILE_FRAMEWORKS, 'expo'),
      mobilePlatforms: pick(clArr[3], E.CREATE_MOBILE_PLATFORMS, 'both'),
      desktopFramework: pick(clArr[4], E.CREATE_DESKTOP_FRAMEWORKS, 'tauri'),
      shellMode: pick(clArr[5], E.CREATE_SHELL_MODES, 'webview'),
    },
    shadcn: validateShadcnConfiguration({
      presetToken: typeof scArr[0] === 'string' ? scArr[0] : defaults.shadcn.presetCode,
      base: typeof scArr[1] === 'string' ? (scArr[1] as ShadcnUiConfiguration['base']) : 'base',
      template: pick(scArr[2], E.SHADCN_TEMPLATES, 'next'),
      pointer: Boolean(scBits & 1), monorepo: Boolean(scBits & 2), rtl: Boolean(scBits & 4),
    }),
    defaultTheme: scBits & 8 ? 'light' : 'dark',
    deployment: {
      target: pick(dpArr[0], DEPLOYMENT_TARGETS, 'vercel'),
      coolifyProvider: pick(dpArr[1], E.COOLIFY_CLOUD_PROVIDERS, 'google-cloud'),
      coolifyRegion: 'us-west1',
      provisionVm: Boolean(dpBits & 1), nestjsMau: Boolean(dpBits & 2),
      nestjsDevtools: Boolean(dpBits & 4), nestjsObserve: Boolean(dpBits & 8),
    },
    database: {
      engine: dbEngine,
      provider: compatDb.providers.includes(rawDbProv) ? rawDbProv : compatDb.defaultProvider,
      orm: compatDb.orms.includes(rawDbOrm) ? rawDbOrm : compatDb.defaultOrm,
      monorepo: Boolean(dbBits & 1), strict: Boolean(dbBits & 2),
    },
    domainConfig: {
      ...defaults.domainConfig,
      enableStaging: Boolean(dmBits & 1), enableDev: Boolean(dmBits & 2), enableApi: Boolean(dmBits & 4),
    },
    phoneChannels: { whatsapp: Boolean(phBits & 1), sms: Boolean(phBits & 2), telegram: Boolean(phBits & 4) },
    socialProviders: E.SOCIAL_IDENTITY_PROVIDERS.filter((id) => rawSocials.includes(id)).slice(0, MAX_SOCIAL_AUTH_PROVIDERS),
    additionalAuth: {
      passkeys: Boolean(auBits & 1), mfaTotp: Boolean(auBits & 2),
      credentials: Boolean(auBits & 4), allowUsernameLogin: Boolean(auBits & 8),
    },
    surfaces: {
      landingPage: Boolean(sfBits & 1), authPages: Boolean(sfBits & 2), dashboard: Boolean(sfBits & 4),
      profile: Boolean(sfBits & 8), cookieDialog: Boolean(sfBits & 16), backoffice: Boolean(sfBits & 32),
    },
  }
}

export function decodeLegacyEggyV2OrV3Token(params: {
  trimmed: string
  combined: bigint
  createReader: (withSentinel: bigint) => LegacyPresetBitReader
}): EggyCreatePresetState {
  const { trimmed, combined, createReader } = params
  const checksum12 = Number(combined & 0xfffn)
  const payloadV3 = combined >> 12n
  const isV3Match = payloadV3 >= 1n && checksum12 === computeLegacyPresetFnv1a12(`e3:${payloadV3.toString(36)}`)

  if (!isV3Match) {
    const checksum16 = Number(combined & 0xffffn)
    const payloadV2 = combined >> 16n
    if (trimmed.length >= 9 && payloadV2 >= 1n && checksum16 === computeLegacyPresetFnv1a16(`e2:${payloadV2.toString(36)}`)) {
      return createLegacyPreBackofficeDefaultState()
    }
    throw new Error('Invalid Eggy preset token checksum. The token appears truncated or modified.')
  }

  const state = createLegacyPreBackofficeDefaultState()
  const reader = createReader(payloadV3)
  if (reader.read(1) === 1) return state
  const dirtyMask = reader.read(13)

  if (dirtyMask & (1 << 0)) {
    state.architecture = reader.readEnum(LEGACY_CREATE_ARCHITECTURES_8, state.architecture)
    if (reader.read(1) === 1) {
      const clBits = reader.read(9)
      const webFramework = reader.readEnum(E.SHADCN_TEMPLATES, 'next')
      const mobileFramework = reader.readEnum(E.CREATE_MOBILE_FRAMEWORKS, 'expo')
      const mobilePlatforms = reader.readEnum(E.CREATE_MOBILE_PLATFORMS, 'both')
      const desktopFramework = reader.readEnum(E.CREATE_DESKTOP_FRAMEWORKS, 'tauri')
      const shellMode = reader.readEnum(E.CREATE_SHELL_MODES, 'webview')
      const langMask = reader.read(E.CREATE_PROGRAMMING_LANGUAGES.length)
      const langs = E.CREATE_PROGRAMMING_LANGUAGES.filter((_, i) => Boolean(langMask & (1 << i))) as E.EggyCreateProgrammingLanguageId[]
      state.customLayers = {
        webFrontend: Boolean(clBits & 1), backendApi: Boolean(clBits & 2), mobileApp: Boolean(clBits & 4),
        desktopApp: Boolean(clBits & 8), publishPackage: Boolean(clBits & 16), useShadcn: Boolean(clBits & 32),
        useTailwind: Boolean(clBits & 64), useNestJs: Boolean(clBits & 128), customStack: Boolean(clBits & 256),
        webFramework, mobileFramework, mobilePlatforms, desktopFramework, shellMode,
        programmingLanguages: langs.length > 0 ? langs : ['typescript'], customProgrammingLanguages: [],
      }
    }
  }
  if (dirtyMask & (1 << 1)) {
    let presetToken = state.shadcn.presetCode
    if (reader.read(1) === 1) {
      const isV1 = reader.read(1) === 1
      const charLen = Math.max(1, reader.read(4))
      presetToken = `${isV1 ? 'a' : 'b'}${bigIntToBase62(reader.readBigInt(62), charLen)}`
    }
    const base = reader.readEnum(E.SHADCN_BASES, 'base')
    const template = reader.readEnum(E.SHADCN_TEMPLATES, 'next')
    const scBits = reader.read(4)
    state.shadcn = validateShadcnConfiguration({
      presetToken, base, template, pointer: Boolean(scBits & 1), monorepo: Boolean(scBits & 2), rtl: Boolean(scBits & 4),
    })
    state.defaultTheme = scBits & 8 ? 'light' : 'dark'
  }
  if (dirtyMask & (1 << 2)) {
    const target = reader.readEnum(DEPLOYMENT_TARGETS, 'vercel')
    const coolifyProvider = reader.readEnum(E.COOLIFY_CLOUD_PROVIDERS, 'google-cloud')
    const dpBits = reader.read(4)
    state.deployment = {
      ...state.deployment, target, coolifyProvider,
      provisionVm: Boolean(dpBits & 1), nestjsMau: Boolean(dpBits & 2),
      nestjsDevtools: Boolean(dpBits & 4), nestjsObserve: Boolean(dpBits & 8),
    }
  }
  if (dirtyMask & (1 << 3)) {
    const engine = reader.readEnum(E.CREATE_DATABASE_ENGINES, 'postgres')
    const compat = getCompatibleCreateDatabaseOptions(engine)
    const rawProv = reader.readEnum(E.CREATE_DATABASE_PROVIDERS, compat.defaultProvider)
    const rawOrm = reader.readEnum(E.CREATE_DATABASE_ORMS, compat.defaultOrm)
    const dbBits = reader.read(2)
    state.database = {
      engine,
      provider: compat.providers.includes(rawProv) ? rawProv : compat.defaultProvider,
      orm: compat.orms.includes(rawOrm) ? rawOrm : compat.defaultOrm,
      monorepo: Boolean(dbBits & 1), strict: Boolean(dbBits & 2),
    }
  }
  if (dirtyMask & (1 << 4)) {
    const count = Math.min(6, reader.read(3))
    const extras: EggyCreateAdditionalDatabase[] = []
    for (let i = 0; i < count; i += 1) {
      const engine = reader.readEnum(EXTRA_DB_ENGINES, 'redis')
      const compat = getCompatibleCreateDatabaseOptions(engine)
      const rawProv = reader.readEnum(E.CREATE_DATABASE_PROVIDERS, compat.defaultProvider)
      const rawOrm = reader.readEnum(E.CREATE_DATABASE_ORMS, compat.defaultOrm)
      const prov = compat.providers.includes(rawProv) ? rawProv : compat.defaultProvider
      const orm = compat.orms.includes(rawOrm) ? rawOrm : compat.defaultOrm
      if (prov !== 'none' && orm !== 'none') extras.push({ engine, provider: prov, orm })
    }
    state.additionalDatabases = extras
  }
  if (dirtyMask & (1 << 5)) {
    const dmBits = reader.read(5)
    const stdMask = reader.read(E.STANDARD_ADDITIONAL_SUBDOMAINS.length)
    state.domainConfig = {
      ...state.domainConfig,
      enableStaging: Boolean(dmBits & 1), enableDev: Boolean(dmBits & 2), enableApi: Boolean(dmBits & 4),
      enableBackoffice: Boolean(dmBits & 8), enableCoolify: Boolean(dmBits & 16),
      additionalSubdomains: E.STANDARD_ADDITIONAL_SUBDOMAINS.filter((_, i) => Boolean(stdMask & (1 << i))),
    }
  }
  if (dirtyMask & (1 << 6)) {
    const phBits = reader.read(3)
    state.phoneChannels = { whatsapp: Boolean(phBits & 1), sms: Boolean(phBits & 2), telegram: Boolean(phBits & 4) }
  }
  if (dirtyMask & (1 << 7)) {
    const socialMask = reader.read(E.SOCIAL_IDENTITY_PROVIDERS.length)
    state.socialProviders = (E.SOCIAL_IDENTITY_PROVIDERS.filter((_, i) => Boolean(socialMask & (1 << i))) as E.SocialIdentityProviderId[]).slice(0, MAX_SOCIAL_AUTH_PROVIDERS)
  }
  if (dirtyMask & (1 << 8)) {
    const auBits = reader.read(4)
    state.additionalAuth = { passkeys: Boolean(auBits & 1), mfaTotp: Boolean(auBits & 2), credentials: Boolean(auBits & 4), allowUsernameLogin: Boolean(auBits & 8) }
  }
  if (dirtyMask & (1 << 9)) {
    const sfBits = reader.read(6)
    state.surfaces = { landingPage: Boolean(sfBits & 1), authPages: Boolean(sfBits & 2), dashboard: Boolean(sfBits & 4), profile: Boolean(sfBits & 8), cookieDialog: Boolean(sfBits & 16), backoffice: Boolean(sfBits & 32) }
  }
  if (dirtyMask & (1 << 10)) {
    state.thirdParties = {
      coderabbit: reader.read(1) === 1, codecov: reader.read(1) === 1,
      merger: reader.readEnum(E.CREATE_MERGER_PROVIDERS, 'builtin'), resend: reader.read(1) === 1,
      monitoring: reader.readEnum(E.CREATE_MONITORING_PROVIDERS, 'sentry'), turnstile: reader.read(1) === 1,
      uptime: reader.readEnum(E.CREATE_UPTIME_PROVIDERS, 'betterstack'),
      analytics: reader.readEnum(E.CREATE_ANALYTICS_PROVIDERS, 'posthog'), cache: reader.read(1) === 1,
      queue: reader.readEnum(E.CREATE_QUEUE_PROVIDERS, 'inngest'),
      billing: reader.readEnum(E.CREATE_BILLING_PROVIDERS, 'polar'),
      storage: reader.readEnum(E.CREATE_STORAGE_PROVIDERS, 'cloudflare-r2'), e2e: reader.read(1) === 1,
    }
  }
  if (dirtyMask & (1 << 11)) {
    const notifBits = reader.read(4)
    state.notifications = {
      inAppCenter: Boolean(notifBits & 1), webPushVapid: Boolean(notifBits & 2),
      emailAlerts: Boolean(notifBits & 4), desktopIpc: Boolean(notifBits & 8),
      realtimeTransport: reader.readEnum(E.CREATE_NOTIFICATION_TRANSPORTS, 'sse-builtin'),
    }
  }
  if (dirtyMask & (1 << 12)) {
    const byteLen = reader.read(10)
    if (byteLen > 1024) throw new Error('Malformed Eggy preset token extension.')
    const extBytes = new Uint8Array(byteLen)
    for (let i = 0; i < byteLen; i += 1) extBytes[i] = reader.read(8)
    let parsedExt: LegacyV3Ext
    try {
      parsedExt = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(extBytes)) as LegacyV3Ext
    } catch {
      throw new Error('Malformed Eggy preset token extension payload.')
    }
    if (Array.isArray(parsedExt.langs)) {
      state.customLayers.customProgrammingLanguages = parsedExt.langs.map(sanitizeCustomLanguageLabel).filter(Boolean).slice(0, 8)
    }
    if (Array.isArray(parsedExt.subs)) {
      const merged = [...(state.domainConfig.additionalSubdomains ?? [])]
      for (const s of parsedExt.subs) {
        const clean = sanitizeSubdomainLabel(s, '')
        if (clean && !merged.includes(clean)) merged.push(clean)
      }
      state.domainConfig.additionalSubdomains = merged.slice(0, 12)
    }
    if (typeof parsedExt.stg === 'string') state.domainConfig.stagingSubdomain = sanitizeSubdomainLabel(parsedExt.stg, 'stg')
    if (typeof parsedExt.dev === 'string') state.domainConfig.devSubdomain = sanitizeSubdomainLabel(parsedExt.dev, 'dev')
    if (typeof parsedExt.api === 'string') state.domainConfig.apiSubdomain = sanitizeSubdomainLabel(parsedExt.api, 'api')
    if (typeof parsedExt.bof === 'string') state.domainConfig.backofficeSubdomain = sanitizeSubdomainLabel(parsedExt.bof, 'backoffice')
    if (typeof parsedExt.cfy === 'string') state.domainConfig.coolifySubdomain = sanitizeSubdomainLabel(parsedExt.cfy, 'coolify')
    if (parsedExt.pm && (E.CREATE_PROD_SUBDOMAIN_MODES as readonly string[]).includes(parsedExt.pm)) {
      state.domainConfig.prodSubdomainMode = parsedExt.pm
      if (typeof parsedExt.pc === 'string') state.domainConfig.prodCustomSubdomain = sanitizeSubdomainLabel(parsedExt.pc, 'app')
    }
  }
  return state
}
