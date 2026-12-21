import { CliError } from '../auth.js'
import type {
  BackendDatabase,
  BackendDatabaseProvider,
  BackendOrm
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
  EGGY_CREATE_ARCHITECTURE_PRESET_IDS,
  EGGY_PRIMARY_PROJECT_TYPES,
  MARKETPLACE_ICON_MIME_TYPES,
  STANDARD_ADDITIONAL_SUBDOMAINS,
  type AuthOAuthProvider,
  type CoolifyCloudProvider,
  type EggyCreateAiModelId,
  type EggyCreateAiThinkingLevel,
  type EggyCreateAndroidPlayTrack,
  type EggyCreateArchitecturePresetId,
  type EggyCreateDatabaseEngine,
  type EggyCreateDatabaseOrm,
  type EggyCreateDatabaseProvider,
  type EggyCreateDefaultTheme,
  type EggyCreateDesktopFramework,
  type EggyCreateDesktopLinuxStores,
  type EggyCreateDesktopTargetOs,
  type EggyCreateDockerBaseRuntime,
  type EggyCreateDockerPlatform,
  type EggyCreateDockerRegistryTarget,
  type EggyCreateGitHubActionBrandingColor,
  type EggyCreateGitHubActionBrandingIcon,
  type EggyCreateGitHubAppPermissionPreset,
  type EggyCreateGitHubMarketplaceCategory,
  type EggyCreateGitHubMarketplaceSecondaryCategory,
  type EggyCreateIosReleaseTrack,
  type EggyCreateMobileBuildEngine,
  type EggyCreateMobileFramework,
  type EggyCreateMobilePlatform,
  type EggyCreateNotificationTransport,
  type EggyCreateNpmRegistryTarget,
  type EggyCreatePaymentGatewayId,
  type EggyCreateProdSubdomainMode,
  type EggyCreateProgrammingLanguageId,
  type EggyCreateShellMode,
  type EggyPrimaryProjectType,
  type EggyProjectType,
  type MarketplaceIconMimeType,
  type ShadcnTemplate
} from '../enums/index.js'
import {
  createDefaultShadcnConfiguration,
  type ShadcnUiConfiguration
} from '../shadcn-preset.js'

export {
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
  EGGY_CREATE_ARCHITECTURE_PRESET_IDS,
  MARKETPLACE_ICON_MIME_TYPES,
  STANDARD_ADDITIONAL_SUBDOMAINS,
  type AuthOAuthProvider,
  type CoolifyCloudProvider,
  type EggyCreateAiModelId,
  type EggyCreateAiThinkingLevel,
  type EggyCreateAndroidPlayTrack,
  type EggyCreateArchitecturePresetId,
  type EggyCreateDatabaseEngine,
  type EggyCreateDatabaseOrm,
  type EggyCreateDatabaseProvider,
  type EggyCreateDefaultTheme,
  type EggyCreateDesktopFramework,
  type EggyCreateDesktopLinuxStores,
  type EggyCreateDesktopTargetOs,
  type EggyCreateDockerBaseRuntime,
  type EggyCreateDockerPlatform,
  type EggyCreateDockerRegistryTarget,
  type EggyCreateGitHubActionBrandingColor,
  type EggyCreateGitHubActionBrandingIcon,
  type EggyCreateGitHubAppPermissionPreset,
  type EggyCreateGitHubMarketplaceCategory,
  type EggyCreateGitHubMarketplaceSecondaryCategory,
  type EggyCreateIosReleaseTrack,
  type EggyCreateMobileBuildEngine,
  type EggyCreateMobileFramework,
  type EggyCreateMobilePlatform,
  type EggyCreateNotificationTransport,
  type EggyCreateNpmRegistryTarget,
  type EggyCreatePaymentGatewayId,
  type EggyCreateProdSubdomainMode,
  type EggyCreateProgrammingLanguageId,
  type EggyCreateShellMode,
  type EggyPrimaryProjectType,
  type EggyProjectType,
  type MarketplaceIconMimeType,
  type ShadcnTemplate
}

export const DESKTOP_ONLY_CLI_WARNING_TEXT = 'available on Eggy desktop app'
export const MAX_SOCIAL_AUTH_PROVIDERS = 3
export const MAX_PAYMENT_GATEWAYS = 1

export interface EggyCreateAdditionalDatabase {
  engine: Exclude<EggyCreateDatabaseEngine, 'none'>
  provider: Exclude<EggyCreateDatabaseProvider, 'none'>
  orm: Exclude<EggyCreateDatabaseOrm, 'none'>
}

export interface EggyCreateCustomLayers {
  webFrontend: boolean
  backendApi: boolean
  mobileApp: boolean
  desktopApp: boolean
  publishPackage: boolean
  dockerImage?: boolean
  githubApp?: boolean
  githubAction?: boolean
  customStack?: boolean
  useShadcn: boolean
  useTailwind: boolean
  webFramework: ShadcnTemplate
  useNestJs: boolean
  mobileFramework: EggyCreateMobileFramework
  mobilePlatforms: EggyCreateMobilePlatform
  desktopFramework: EggyCreateDesktopFramework
  shellMode: EggyCreateShellMode
  programmingLanguages?: EggyCreateProgrammingLanguageId[]
  customProgrammingLanguages?: string[]
}

export interface EggyCreateMobileDistributionConfig {
  appBundleId: string
  buildEngine: EggyCreateMobileBuildEngine
  androidPlayStoreEnabled: boolean
  androidPlayTrack: EggyCreateAndroidPlayTrack
  androidPlayStoreUrl: string
  iosAppStoreEnabled: boolean
  iosReleaseTrack: EggyCreateIosReleaseTrack
  appleTeamId: string
  iosAppStoreId: string
}

export interface EggyCreateDesktopDistributionConfig {
  desktopAppId: string
  targetOs: EggyCreateDesktopTargetOs
  autoUpdater: boolean
  directDownloadUrl: string
  githubReleases: boolean
  macAppStore: boolean
  microsoftStore: boolean
  linuxStores: EggyCreateDesktopLinuxStores
  homebrewTap: boolean
}

export interface EggyCreateNpmDistributionConfig {
  registryTarget: EggyCreateNpmRegistryTarget
  packageName: string
  access: 'public' | 'restricted'
  oidcProvenance: boolean
}

export const GITHUB_MARKETPLACE_CATEGORY_LABELS: Readonly<
  Record<EggyCreateGitHubMarketplaceCategory, string>
> = {
  'continuous-integration': 'Continuous integration',
  'code-quality': 'Code quality',
  'code-review': 'Code review',
  deployment: 'Deployment',
  security: 'Security',
  testing: 'Testing',
  'ai-assisted': 'AI-Assisted',
  'dependency-management': 'Dependency management',
  monitoring: 'Monitoring',
  'project-management': 'Project management',
  publishing: 'Publishing',
  utilities: 'Utilities',
  'api-management': 'API management',
  chat: 'Chat',
  'id-and-access-management': 'ID and access management',
  mobile: 'Mobile',
  localization: 'Localization',
  support: 'Support',
  learning: 'Learning'
}

export const GITHUB_ACTION_BRANDING_COLOR_META: Readonly<
  Record<
    EggyCreateGitHubActionBrandingColor,
    { label: string; bgHex: string; fgHex: string }
  >
> = {
  purple: { label: 'Purple', bgHex: '#6f42c1', fgHex: '#ffffff' },
  blue: { label: 'Blue', bgHex: '#0366d6', fgHex: '#ffffff' },
  green: { label: 'Green', bgHex: '#28a745', fgHex: '#ffffff' },
  orange: { label: 'Orange', bgHex: '#f66a0a', fgHex: '#ffffff' },
  red: { label: 'Red', bgHex: '#d73a49', fgHex: '#ffffff' },
  yellow: { label: 'Yellow', bgHex: '#ffd33d', fgHex: '#24292e' },
  'gray-dark': { label: 'Gray Dark', bgHex: '#24292e', fgHex: '#ffffff' },
  white: { label: 'White', bgHex: '#f6f8fa', fgHex: '#24292e' }
}

export interface EggyCreateGitHubMarketplaceDistributionConfig {
  primaryCategory: EggyCreateGitHubMarketplaceCategory
  secondaryCategory: EggyCreateGitHubMarketplaceSecondaryCategory
  actionBrandingIcon: EggyCreateGitHubActionBrandingIcon
  actionBrandingColor: EggyCreateGitHubActionBrandingColor
  appPermissionPreset: EggyCreateGitHubAppPermissionPreset
  appWebhookEvents: string
  syncFloatingMajorMinorTags: boolean
  slsaProvenance: boolean
  cosignOidcSign: boolean
  publishSignedGitHubPackage: boolean
}

export const MAX_MARKETPLACE_ICON_BYTES = 256 * 1024

export interface MarketplaceIconUploadPayload {
  fileName: string
  mimeType: MarketplaceIconMimeType
  contentBase64: string
}

export interface ValidatedMarketplaceIconUpload {
  valid: boolean
  error?: string
  extension?: 'svg' | 'png' | 'webp'
  assetPath?:
    | 'assets/marketplace-icon.svg'
    | 'assets/marketplace-icon.png'
    | 'assets/marketplace-icon.webp'
  mimeType?: MarketplaceIconMimeType
  isBinary?: boolean
  sanitizedUtf8?: string
  sanitizedBase64?: string
  byteLength?: number
  width?: number
  height?: number
}

export interface EggyCreateDockerDistributionConfig {
  registryTarget: EggyCreateDockerRegistryTarget
  imageNamespace: string
  baseRuntime: EggyCreateDockerBaseRuntime
  platforms: EggyCreateDockerPlatform
  cosignOidcSign: boolean
}

export interface EggyCreateDistributionConfig {
  mobile: EggyCreateMobileDistributionConfig
  desktop: EggyCreateDesktopDistributionConfig
  npm: EggyCreateNpmDistributionConfig
  docker: EggyCreateDockerDistributionConfig
  githubMarketplace: EggyCreateGitHubMarketplaceDistributionConfig
}

export function isValidReverseDnsAppId(raw: string | undefined | null): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean || clean.length > 128) return false
  return /^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_-]*)+$/.test(clean)
}

export function isValidAppleTeamId(raw: string | undefined | null): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean) return false
  return /^[A-Z0-9]{10}$/.test(clean)
}

export function isValidIosAppStoreNumericId(raw: string | undefined | null): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean) return false
  return /^\d{6,16}$/.test(clean)
}

export function isValidNpmPackageName(raw: string | undefined | null): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean || clean.length > 214) return false
  return /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/.test(clean)
}

export function isValidDockerImageNamespace(raw: string | undefined | null): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean || clean.length > 160) return false
  return /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)?$/.test(clean)
}

export function deriveDefaultReverseDnsBundleId(
  owner: string,
  repoName: string,
  suffix?: string
): string {
  const safeOwner =
    String(owner ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .replace(/^[0-9]+/, '') || 'eggy'
  const safeRepo =
    String(repoName ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .replace(/^[0-9]+/, '') || 'app'
  const base = `com.${safeOwner}.${safeRepo}`
  return suffix ? `${base}.${suffix}` : base
}

function sanitizeOptionalPublicHttpsUrl(raw: unknown): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed || trimmed.length > 256 || /[\x00-\x20\x7f]/.test(trimmed)) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return ''
    const host = parsed.hostname.toLowerCase()
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      !host.includes('.') ||
      host.startsWith('[') ||
      /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
    ) {
      return ''
    }
    return parsed.toString()
  } catch {
    return ''
  }
}

export function sanitizeGitHubWebhookEventsCsv(raw: unknown): string {
  const fallback = 'pull_request,issue_comment,push,release'
  if (typeof raw !== 'string') return fallback
  const parts = raw
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter((p) => /^[a-z][a-z0-9_]{1,48}$/.test(p))
  const unique = [...new Set(parts)].slice(0, 20)
  return unique.length > 0 ? unique.join(',') : fallback
}

function decodeBase64ToBytesPortable(rawBase64: string): Uint8Array | null {
  const stripped = rawBase64
    .trim()
    .replace(/^data:[^;,]+;base64,/i, '')
    .replace(/\s+/g, '')
  if (!stripped || !/^[A-Za-z0-9+/_=-]+$/.test(stripped)) return null
  const std = stripped.replace(/-/g, '+').replace(/_/g, '/')
  const padded = std + '='.repeat((4 - (std.length % 4)) % 4)
  try {
    const buf = Buffer.from(padded, 'base64')
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  } catch {
    return null
  }
}

function encodeBytesToBase64Portable(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64')
}

export function validateAndSanitizeMarketplaceIconUpload(
  input: MarketplaceIconUploadPayload | null | undefined
): ValidatedMarketplaceIconUpload {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Missing Marketplace icon upload payload.' }
  }
  const mime = String(input.mimeType ?? '').trim().toLowerCase()
  if (mime !== 'image/svg+xml' && mime !== 'image/png' && mime !== 'image/webp') {
    return {
      valid: false,
      error: 'Unsupported icon format. Upload an SVG, PNG, or WebP image.'
    }
  }
  const rawB64 = typeof input.contentBase64 === 'string' ? input.contentBase64 : ''
  if (!rawB64 || rawB64.length > MAX_MARKETPLACE_ICON_BYTES * 2) {
    return {
      valid: false,
      error: 'Marketplace icon file must be non-empty and at most 256 KiB.'
    }
  }
  const bytes = decodeBase64ToBytesPortable(rawB64)
  if (!bytes || bytes.length < 24 || bytes.length > MAX_MARKETPLACE_ICON_BYTES) {
    return {
      valid: false,
      error: 'Marketplace icon file must be between 24 bytes and 256 KiB.'
    }
  }

  if (mime === 'image/png') {
    const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    const ihdrSig = [0x49, 0x48, 0x44, 0x52]
    const sigOk = pngSig.every((b, idx) => bytes[idx] === b)
    const ihdrOk = ihdrSig.every((b, idx) => bytes[12 + idx] === b)
    if (!sigOk || !ihdrOk) {
      return {
        valid: false,
        error: 'Invalid PNG signature. Upload a valid square PNG icon.'
      }
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const width = view.getUint32(16, false)
    const height = view.getUint32(20, false)
    if (width < 64 || width > 2048 || height < 64 || height > 2048) {
      return {
        valid: false,
        error: `PNG icon dimensions (${width}x${height}) must be between 64x64 and 2048x2048 pixels (512x512 square recommended).`
      }
    }
    return {
      valid: true,
      extension: 'png',
      assetPath: 'assets/marketplace-icon.png',
      mimeType: 'image/png',
      isBinary: true,
      sanitizedBase64: encodeBytesToBase64Portable(bytes),
      byteLength: bytes.length,
      width,
      height
    }
  }

  if (mime === 'image/webp') {
    const isRiff =
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    const isWebp =
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    if (!isRiff || !isWebp || bytes.length < 30) {
      return {
        valid: false,
        error: 'Invalid WebP signature. Upload a valid WebP, PNG, or SVG icon.'
      }
    }
    const fourCc = String.fromCharCode(
      bytes[12] ?? 0,
      bytes[13] ?? 0,
      bytes[14] ?? 0,
      bytes[15] ?? 0
    )
    let width = 0
    let height = 0
    if (fourCc === 'VP8X') {
      width = 1 + ((bytes[24] ?? 0) | ((bytes[25] ?? 0) << 8) | ((bytes[26] ?? 0) << 16))
      height = 1 + ((bytes[27] ?? 0) | ((bytes[28] ?? 0) << 8) | ((bytes[29] ?? 0) << 16))
    } else if (fourCc === 'VP8L' && bytes[20] === 0x2f) {
      width = 1 + (((bytes[21] ?? 0) | ((bytes[22] ?? 0) << 8)) & 0x3fff)
      height =
        1 +
        ((((bytes[22] ?? 0) >> 6) | ((bytes[23] ?? 0) << 2) | ((bytes[24] ?? 0) << 10)) &
          0x3fff)
    } else if (
      fourCc === 'VP8 ' &&
      bytes[23] === 0x9d &&
      bytes[24] === 0x01 &&
      bytes[25] === 0x2a
    ) {
      width = ((bytes[26] ?? 0) | ((bytes[27] ?? 0) << 8)) & 0x3fff
      height = ((bytes[28] ?? 0) | ((bytes[29] ?? 0) << 8)) & 0x3fff
    } else {
      return {
        valid: false,
        error: 'Invalid WebP bitstream header. Upload a valid VP8/VP8L/VP8X WebP icon.'
      }
    }
    if (width < 64 || width > 2048 || height < 64 || height > 2048) {
      return {
        valid: false,
        error: `WebP icon dimensions (${width}x${height}) must be between 64x64 and 2048x2048 pixels (512x512 square recommended).`
      }
    }
    return {
      valid: true,
      extension: 'webp',
      assetPath: 'assets/marketplace-icon.webp',
      mimeType: 'image/webp',
      isBinary: true,
      sanitizedBase64: encodeBytesToBase64Portable(bytes),
      byteLength: bytes.length,
      width,
      height
    }
  }

  let svgText: string
  try {
    svgText = new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .replace(/^\uFEFF/, '')
      .trim()
  } catch {
    return { valid: false, error: 'SVG icon must be valid UTF-8 XML.' }
  }

  if (
    !/<svg[\s>]/i.test(svgText) ||
    (!/<\/svg\s*>/i.test(svgText) && !/<svg[^>]*\/>/i.test(svgText))
  ) {
    return { valid: false, error: 'SVG icon must contain a valid root <svg> element.' }
  }

  const forbiddenPatterns: ReadonlyArray<{ rx: RegExp; reason: string }> = [
    { rx: /<!DOCTYPE/i, reason: 'SVG must not contain <!DOCTYPE> declarations (XXE protection).' },
    { rx: /<!ENTITY/i, reason: 'SVG must not contain <!ENTITY> declarations (XXE protection).' },
    { rx: /<\?xml-stylesheet/i, reason: 'SVG must not load external XML stylesheets.' },
    {
      rx: /<\s*\/?\s*(?:script|foreignObject|iframe|embed|object|applet|audio|video|meta|link|base)\b/i,
      reason: 'SVG contains forbidden active elements (<script>, <foreignObject>, <iframe>, or <embed>).'
    },
    { rx: /\bon[a-z0-9_-]+\s*=/i, reason: 'SVG must not contain inline JavaScript event handlers (on*=).' },
    {
      rx: /(?:javascript|vbscript)\s*:/i,
      reason: 'SVG must not contain javascript: or vbscript: URIs.'
    },
    {
      rx: /data\s*:\s*(?:text\/html|image\/svg)/i,
      reason: 'SVG must not embed nested HTML or SVG data: URIs.'
    },
    {
      rx: /\b(?:xlink:href|href|src)\s*=\s*["']\s*(?:https?:)?\/\//i,
      reason: 'SVG must be self-contained without external http(s):// references.'
    },
    {
      rx: /url\(\s*["']?\s*(?:https?:)?\/\//i,
      reason: 'SVG styles must not load external http(s):// URLs.'
    }
  ]

  for (const rule of forbiddenPatterns) {
    if (rule.rx.test(svgText)) {
      return { valid: false, error: rule.reason }
    }
  }

  let normalizedSvg = svgText
  if (!/\bxmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/i.test(normalizedSvg)) {
    normalizedSvg = normalizedSvg.replace(
      /<svg\b/i,
      '<svg xmlns="http://www.w3.org/2000/svg"'
    )
  }
  const cleanBytes = new TextEncoder().encode(`${normalizedSvg}\n`)
  return {
    valid: true,
    extension: 'svg',
    assetPath: 'assets/marketplace-icon.svg',
    mimeType: 'image/svg+xml',
    isBinary: false,
    sanitizedUtf8: `${normalizedSvg}\n`,
    sanitizedBase64: encodeBytesToBase64Portable(cleanBytes),
    byteLength: cleanBytes.length
  }
}

export function createDefaultDistributionConfig(): EggyCreateDistributionConfig {
  return {
    mobile: {
      appBundleId: '',
      buildEngine: 'eas-cloud',
      androidPlayStoreEnabled: true,
      androidPlayTrack: 'internal-until-v1',
      androidPlayStoreUrl: '',
      iosAppStoreEnabled: true,
      iosReleaseTrack: 'testflight-until-v1',
      appleTeamId: '',
      iosAppStoreId: ''
    },
    desktop: {
      desktopAppId: '',
      targetOs: 'all',
      autoUpdater: true,
      directDownloadUrl: '',
      githubReleases: true,
      macAppStore: false,
      microsoftStore: false,
      linuxStores: 'appimage-deb',
      homebrewTap: false
    },
    npm: {
      registryTarget: 'npmjs-and-github',
      packageName: '',
      access: 'public',
      oidcProvenance: true
    },
    docker: {
      registryTarget: 'dockerhub-and-ghcr',
      imageNamespace: '',
      baseRuntime: 'node24-alpine',
      platforms: 'linux/amd64,linux/arm64',
      cosignOidcSign: true
    },
    githubMarketplace: {
      primaryCategory: 'continuous-integration',
      secondaryCategory: 'security',
      actionBrandingIcon: 'shield',
      actionBrandingColor: 'purple',
      appPermissionPreset: 'checks-and-prs',
      appWebhookEvents: 'pull_request,issue_comment,push,release',
      syncFloatingMajorMinorTags: true,
      slsaProvenance: true,
      cosignOidcSign: true,
      publishSignedGitHubPackage: true
    }
  }
}

export function sanitizeDistributionConfig(
  raw: Partial<{
    mobile?: Partial<EggyCreateMobileDistributionConfig>
    desktop?: Partial<EggyCreateDesktopDistributionConfig>
    npm?: Partial<EggyCreateNpmDistributionConfig>
    docker?: Partial<EggyCreateDockerDistributionConfig>
    githubMarketplace?: Partial<EggyCreateGitHubMarketplaceDistributionConfig>
  }> | null | undefined
): EggyCreateDistributionConfig {
  const def = createDefaultDistributionConfig()
  if (!raw || typeof raw !== 'object') return def
  const m = raw.mobile ?? {}
  const d = raw.desktop ?? {}
  const n = raw.npm ?? {}
  const c = raw.docker ?? {}
  const g = raw.githubMarketplace ?? {}

  const primaryCategory: EggyCreateGitHubMarketplaceCategory = (
    CREATE_GITHUB_MARKETPLACE_CATEGORIES as readonly string[]
  ).includes(String(g.primaryCategory ?? ''))
    ? (g.primaryCategory as EggyCreateGitHubMarketplaceCategory)
    : def.githubMarketplace.primaryCategory

  const rawSecondary = (
    CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES as readonly string[]
  ).includes(String(g.secondaryCategory ?? ''))
    ? (g.secondaryCategory as EggyCreateGitHubMarketplaceSecondaryCategory)
    : def.githubMarketplace.secondaryCategory
  const secondaryCategory: EggyCreateGitHubMarketplaceSecondaryCategory =
    rawSecondary === primaryCategory ? 'none' : rawSecondary

  return {
    mobile: {
      appBundleId:
        typeof m.appBundleId === 'string' && isValidReverseDnsAppId(m.appBundleId)
          ? m.appBundleId.trim()
          : '',
      buildEngine: (CREATE_MOBILE_BUILD_ENGINES as readonly string[]).includes(
        String(m.buildEngine ?? '')
      )
        ? (m.buildEngine as EggyCreateMobileBuildEngine)
        : def.mobile.buildEngine,
      androidPlayStoreEnabled:
        typeof m.androidPlayStoreEnabled === 'boolean'
          ? m.androidPlayStoreEnabled
          : def.mobile.androidPlayStoreEnabled,
      androidPlayTrack: (CREATE_ANDROID_PLAY_TRACKS as readonly string[]).includes(
        String(m.androidPlayTrack ?? '')
      )
        ? (m.androidPlayTrack as EggyCreateAndroidPlayTrack)
        : def.mobile.androidPlayTrack,
      androidPlayStoreUrl: sanitizeOptionalPublicHttpsUrl(m.androidPlayStoreUrl),
      iosAppStoreEnabled:
        typeof m.iosAppStoreEnabled === 'boolean'
          ? m.iosAppStoreEnabled
          : def.mobile.iosAppStoreEnabled,
      iosReleaseTrack: (CREATE_IOS_RELEASE_TRACKS as readonly string[]).includes(
        String(m.iosReleaseTrack ?? '')
      )
        ? (m.iosReleaseTrack as EggyCreateIosReleaseTrack)
        : def.mobile.iosReleaseTrack,
      appleTeamId:
        typeof m.appleTeamId === 'string' &&
        isValidAppleTeamId(m.appleTeamId.trim().toUpperCase())
          ? m.appleTeamId.trim().toUpperCase()
          : '',
      iosAppStoreId:
        typeof m.iosAppStoreId === 'string' && isValidIosAppStoreNumericId(m.iosAppStoreId)
          ? m.iosAppStoreId.trim()
          : ''
    },
    desktop: {
      desktopAppId:
        typeof d.desktopAppId === 'string' && isValidReverseDnsAppId(d.desktopAppId)
          ? d.desktopAppId.trim()
          : '',
      targetOs: (CREATE_DESKTOP_TARGET_OS as readonly string[]).includes(String(d.targetOs ?? ''))
        ? (d.targetOs as EggyCreateDesktopTargetOs)
        : def.desktop.targetOs,
      autoUpdater:
        typeof d.autoUpdater === 'boolean' ? d.autoUpdater : def.desktop.autoUpdater,
      directDownloadUrl: sanitizeOptionalPublicHttpsUrl(d.directDownloadUrl),
      githubReleases:
        typeof d.githubReleases === 'boolean'
          ? d.githubReleases
          : def.desktop.githubReleases,
      macAppStore:
        typeof d.macAppStore === 'boolean' ? d.macAppStore : def.desktop.macAppStore,
      microsoftStore:
        typeof d.microsoftStore === 'boolean'
          ? d.microsoftStore
          : def.desktop.microsoftStore,
      linuxStores: (CREATE_DESKTOP_LINUX_STORES as readonly string[]).includes(
        String(d.linuxStores ?? '')
      )
        ? (d.linuxStores as EggyCreateDesktopLinuxStores)
        : def.desktop.linuxStores,
      homebrewTap:
        typeof d.homebrewTap === 'boolean' ? d.homebrewTap : def.desktop.homebrewTap
    },
    npm: {
      registryTarget: (CREATE_NPM_REGISTRY_TARGETS as readonly string[]).includes(
        String(n.registryTarget ?? '')
      )
        ? (n.registryTarget as EggyCreateNpmRegistryTarget)
        : def.npm.registryTarget,
      packageName:
        typeof n.packageName === 'string' &&
        isValidNpmPackageName(n.packageName.trim().toLowerCase())
          ? n.packageName.trim().toLowerCase()
          : '',
      access: n.access === 'restricted' ? 'restricted' : 'public',
      oidcProvenance:
        typeof n.oidcProvenance === 'boolean'
          ? n.oidcProvenance
          : def.npm.oidcProvenance
    },
    docker: {
      registryTarget: (CREATE_DOCKER_REGISTRY_TARGETS as readonly string[]).includes(
        String(c.registryTarget ?? '')
      )
        ? (c.registryTarget as EggyCreateDockerRegistryTarget)
        : def.docker.registryTarget,
      imageNamespace:
        typeof c.imageNamespace === 'string' &&
        isValidDockerImageNamespace(c.imageNamespace.trim().toLowerCase())
          ? c.imageNamespace.trim().toLowerCase()
          : '',
      baseRuntime: (CREATE_DOCKER_BASE_RUNTIMES as readonly string[]).includes(
        String(c.baseRuntime ?? '')
      )
        ? (c.baseRuntime as EggyCreateDockerBaseRuntime)
        : def.docker.baseRuntime,
      platforms: (CREATE_DOCKER_PLATFORMS as readonly string[]).includes(
        String(c.platforms ?? '')
      )
        ? (c.platforms as EggyCreateDockerPlatform)
        : def.docker.platforms,
      cosignOidcSign:
        typeof c.cosignOidcSign === 'boolean'
          ? c.cosignOidcSign
          : def.docker.cosignOidcSign
    },
    githubMarketplace: {
      primaryCategory,
      secondaryCategory,
      actionBrandingIcon: (
        CREATE_GITHUB_ACTION_BRANDING_ICONS as readonly string[]
      ).includes(String(g.actionBrandingIcon ?? ''))
        ? (g.actionBrandingIcon as EggyCreateGitHubActionBrandingIcon)
        : def.githubMarketplace.actionBrandingIcon,
      actionBrandingColor: (
        CREATE_GITHUB_ACTION_BRANDING_COLORS as readonly string[]
      ).includes(String(g.actionBrandingColor ?? ''))
        ? (g.actionBrandingColor as EggyCreateGitHubActionBrandingColor)
        : def.githubMarketplace.actionBrandingColor,
      appPermissionPreset: (
        CREATE_GITHUB_APP_PERMISSION_PRESETS as readonly string[]
      ).includes(String(g.appPermissionPreset ?? ''))
        ? (g.appPermissionPreset as EggyCreateGitHubAppPermissionPreset)
        : def.githubMarketplace.appPermissionPreset,
      appWebhookEvents: sanitizeGitHubWebhookEventsCsv(g.appWebhookEvents),
      syncFloatingMajorMinorTags:
        typeof g.syncFloatingMajorMinorTags === 'boolean'
          ? g.syncFloatingMajorMinorTags
          : def.githubMarketplace.syncFloatingMajorMinorTags,
      slsaProvenance:
        typeof g.slsaProvenance === 'boolean'
          ? g.slsaProvenance
          : def.githubMarketplace.slsaProvenance,
      cosignOidcSign:
        typeof g.cosignOidcSign === 'boolean'
          ? g.cosignOidcSign
          : def.githubMarketplace.cosignOidcSign,
      publishSignedGitHubPackage:
        typeof g.publishSignedGitHubPackage === 'boolean'
          ? g.publishSignedGitHubPackage
          : def.githubMarketplace.publishSignedGitHubPackage
    }
  }
}

export interface EggyCreateDomainSubdomainConfig {
  rootDomain: string
  enableStaging: boolean
  stagingSubdomain: string
  enableHotfix?: boolean
  hotfixSubdomain?: string
  enableDev: boolean
  devSubdomain: string
  enableApi?: boolean
  apiSubdomain: string
  enableBackoffice?: boolean
  backofficeSubdomain?: string
  enableCoolify?: boolean
  coolifySubdomain: string
  additionalSubdomains?: string[]
  prodSubdomainMode?: EggyCreateProdSubdomainMode
  prodCustomSubdomain?: string
}

export interface EggyCreatePhoneChannelSelection {
  whatsapp: boolean
  sms: boolean
  telegram: boolean
}

export interface EggyCreateSurfaceSelection {
  landingPage: boolean
  authPages: boolean
  dashboard: boolean
  profile: boolean
  cookieDialog: boolean
  backoffice: boolean
}

export interface EggyCreateAdditionalAuthSelection {
  passkeys: boolean
  mfaTotp: boolean
  credentials: boolean
  allowUsernameLogin: boolean
  passwordReset?: boolean
}

export interface EggyCreatePhoneProviderSelection {
  routing: 'geo-smart' | 'whatsapp-first' | 'sms-first'
  whatsappGateway: 'meta-cloud' | 'twilio-whatsapp' | 'custom-webhook' | 'none'
  smsGateway:
    | 'auto'
    | 'twilio'
    | 'zenziva'
    | 'telnyx'
    | 'vonage'
    | 'aws-sms'
    | 'custom-webhook'
    | 'none'
  telegramGateway: 'telegram-bot' | 'telegram-gateway' | 'custom-webhook' | 'none'
  securityAlerts: boolean
  backupMfa: boolean
  releaseAlerts: boolean
}

export interface EggyCreateGovernanceSelection {
  accountType: 'personal' | 'organization'
  workflowMode: 'split-actions' | 'unified-action' | 'app'
  eggyAppSlug: string
  hashAlgorithm: 'sha-1' | 'sha-256'
  mainBranch: string
  devBranch: string
  releaseBranch?: string
  hotfixBranch: string
  syncFloatingTags: boolean
  publishGithubPackages: boolean
  commitMessage: string
  commitDescription: string
  botAssignee: string
  brokerUrl: string
  revokeOnPost: boolean
  coolifyNetworkSecurity: 'tailscale' | 'ufw-only'
  coolifyIngress: 'traefik' | 'cloudflare-tunnel'
  coolifySshUser: string
  coolifySshPort: number
}

export interface EggyCreateNotificationSelection {
  inAppCenter: boolean
  webPushVapid: boolean
  emailAlerts: boolean
  desktopIpc: boolean
  realtimeTransport: EggyCreateNotificationTransport
}

export interface EggyCreateAiPromptConfig {
  model: EggyCreateAiModelId
  thinkingLevel: EggyCreateAiThinkingLevel
  prompt: string
}

export interface PaymentGatewayCatalogMeta {
  id: EggyCreatePaymentGatewayId
  name: string
  region: 'indonesia' | 'global'
  feeBadge: string
  summary: string
  pricingUrl: string
  consoleUrl: string
}

export const CREATE_PAYMENT_GATEWAY_CATALOG: readonly PaymentGatewayCatalogMeta[] = [
  {
    id: 'xendit',
    name: 'Xendit',
    region: 'indonesia',
    feeBadge: 'Pay-per-tx',
    summary:
      'QRIS, Virtual Account (BCA, Mandiri, BNI, BRI, Permata), OVO, DANA, ShopeePay, LinkAja, & Cards.',
    pricingUrl: 'https://www.xendit.co/id/biaya/',
    consoleUrl: 'https://dashboard.xendit.co/settings/developers#api-keys'
  },
  {
    id: 'midtrans',
    name: 'Midtrans',
    region: 'indonesia',
    feeBadge: 'Pay-per-tx',
    summary:
      'Snap Checkout, GoPay, QRIS, Indonesian Bank Virtual Accounts, ShopeePay, Retail Outlets, & Cards.',
    pricingUrl: 'https://midtrans.com/id/biaya',
    consoleUrl: 'https://dashboard.midtrans.com/settings/config_info'
  },
  {
    id: 'doku',
    name: 'DOKU',
    region: 'indonesia',
    feeBadge: 'Pay-per-tx',
    summary:
      'Jokul Checkout, QRIS, Virtual Account Bank Indonesia, E-Wallet, Retail, & Direct Debit with HMAC-SHA256.',
    pricingUrl: 'https://www.doku.com/id-ID/harga',
    consoleUrl: 'https://dashboard.doku.com/'
  },
  {
    id: 'stripe',
    name: 'Stripe',
    region: 'global',
    feeBadge: 'Pay-per-tx',
    summary: 'Global Cards, Apple Pay, Google Pay, Subscriptions, Customer Portal, & signed webhooks.',
    pricingUrl: 'https://stripe.com/pricing',
    consoleUrl: 'https://dashboard.stripe.com/apikeys'
  },
  {
    id: 'polar',
    name: 'Polar.sh',
    region: 'global',
    feeBadge: 'Merchant of Record',
    summary: 'Developer-first Merchant of Record for SaaS subscriptions, license keys, & global tax/VAT.',
    pricingUrl: 'https://polar.sh/resources/pricing',
    consoleUrl: 'https://polar.sh/dashboard'
  },
  {
    id: 'lemonsqueezy',
    name: 'Lemon Squeezy',
    region: 'global',
    feeBadge: 'Merchant of Record',
    summary: 'Global SaaS subscriptions & digital checkout with worldwide sales-tax/VAT compliance.',
    pricingUrl: 'https://www.lemonsqueezy.com/pricing',
    consoleUrl: 'https://app.lemonsqueezy.com/settings/api'
  },
  {
    id: 'paddle',
    name: 'Paddle',
    region: 'global',
    feeBadge: 'Merchant of Record',
    summary: 'B2B & SaaS Merchant of Record with localized checkout, invoicing, dunning, & global tax.',
    pricingUrl: 'https://www.paddle.com/pricing',
    consoleUrl: 'https://vendors.paddle.com/authentication-v2'
  },
  {
    id: 'paypal',
    name: 'PayPal',
    region: 'global',
    feeBadge: 'Pay-per-tx',
    summary: 'PayPal Checkout, Pay Later, & international digital wallet acceptance across 200+ markets.',
    pricingUrl: 'https://www.paypal.com/us/webapps/mpp/merchant-fees',
    consoleUrl: 'https://developer.paypal.com/dashboard/applications'
  }
]

export interface EggyCreateThirdPartySelection {
  coderabbit: boolean
  codecov: boolean
  merger: (typeof CREATE_MERGER_PROVIDERS)[number]
  resend: boolean
  monitoring: (typeof CREATE_MONITORING_PROVIDERS)[number]
  turnstile: boolean
  uptime: (typeof CREATE_UPTIME_PROVIDERS)[number]
  analytics: (typeof CREATE_ANALYTICS_PROVIDERS)[number]
  cache: boolean
  queue: (typeof CREATE_QUEUE_PROVIDERS)[number]
  billing: (typeof CREATE_BILLING_PROVIDERS)[number]
  storage: (typeof CREATE_STORAGE_PROVIDERS)[number]
  e2e: boolean
  aiSdk?: (typeof CREATE_AI_SDK_PROVIDERS)[number]
  chatops?: (typeof CREATE_CHATOPS_PROVIDERS)[number]
  projectManagement?: (typeof CREATE_PM_PROVIDERS)[number]
  containerRegistry?: (typeof CREATE_CONTAINER_REGISTRIES)[number]
  coderabbitPlan?: 'free' | 'pro'
  coderabbitReviewDrafts?: boolean
  codecovPlan?: 'free' | 'pro'
  codecovUseOidc?: boolean
  codecovPatchTarget?: number
  resendPlan?: 'free' | 'pro'
  resendOutbound?: boolean
  resendInbound?: boolean
  resendSandbox?: boolean
  monitoringPlan?: 'free' | 'team'
  monitoringTracing?: boolean
  monitoringHealthCheck?: boolean
}

export interface EggyCreatePresetState {
  version: 1
  architecture: EggyCreateArchitecturePresetId
  customLayers: EggyCreateCustomLayers
  shadcn: ShadcnUiConfiguration
  defaultTheme: EggyCreateDefaultTheme
  deployment: {
    target: 'vercel' | 'coolify' | 'none'
    coolifyProvider: CoolifyCloudProvider
    coolifyRegion: string
    provisionVm: boolean
    nestjsMau: boolean
    nestjsDevtools: boolean
    nestjsObserve: boolean
  }
  database: {
    engine: EggyCreateDatabaseEngine
    provider: EggyCreateDatabaseProvider
    orm: EggyCreateDatabaseOrm
    monorepo: boolean
    strict: boolean
  }
  additionalDatabases?: EggyCreateAdditionalDatabase[]
  domainConfig: EggyCreateDomainSubdomainConfig
  phoneChannels: EggyCreatePhoneChannelSelection
  phoneProviders?: EggyCreatePhoneProviderSelection
  socialProviders: AuthOAuthProvider[]
  additionalAuth: EggyCreateAdditionalAuthSelection
  surfaces: EggyCreateSurfaceSelection
  notifications?: EggyCreateNotificationSelection
  paymentGateways?: EggyCreatePaymentGatewayId[]
  thirdParties?: EggyCreateThirdPartySelection
  governance?: EggyCreateGovernanceSelection
  distribution?: EggyCreateDistributionConfig
}

export interface CompatibleBackendDatabaseOptions {
  providers: readonly BackendDatabaseProvider[]
  defaultProvider: BackendDatabaseProvider
  orms: readonly BackendOrm[]
  defaultOrm: BackendOrm
}

export interface CompatibleCreateDatabaseOptions {
  providers: readonly EggyCreateDatabaseProvider[]
  defaultProvider: EggyCreateDatabaseProvider
  orms: readonly EggyCreateDatabaseOrm[]
  defaultOrm: EggyCreateDatabaseOrm
}

export function getCompatibleBackendDatabaseOptions(
  database: BackendDatabase
): CompatibleBackendDatabaseOptions {
  switch (database) {
    case 'postgres':
      return {
        providers: ['supabase', 'neon', 'railway', 'rds', 'cloud-sql', 'self-hosted'],
        defaultProvider: 'supabase',
        orms: ['prisma', 'drizzle', 'typeorm'],
        defaultOrm: 'prisma'
      }
    case 'mongodb':
      return {
        providers: ['mongodb-atlas', 'railway', 'self-hosted'],
        defaultProvider: 'mongodb-atlas',
        orms: ['prisma', 'mongoose', 'typeorm'],
        defaultOrm: 'prisma'
      }
    case 'mysql':
      return {
        providers: ['railway', 'rds', 'cloud-sql', 'self-hosted'],
        defaultProvider: 'railway',
        orms: ['prisma', 'drizzle', 'typeorm'],
        defaultOrm: 'prisma'
      }
    case 'sqlite':
      return {
        providers: ['self-hosted'],
        defaultProvider: 'self-hosted',
        orms: ['prisma', 'drizzle', 'typeorm'],
        defaultOrm: 'prisma'
      }
    case 'cockroachdb':
      return {
        providers: ['railway', 'self-hosted'],
        defaultProvider: 'railway',
        orms: ['prisma', 'typeorm'],
        defaultOrm: 'prisma'
      }
    case 'sqlserver':
      return {
        providers: ['rds', 'cloud-sql', 'self-hosted'],
        defaultProvider: 'rds',
        orms: ['prisma', 'typeorm'],
        defaultOrm: 'prisma'
      }
    case 'redis':
      return {
        providers: ['upstash-redis', 'redis-cloud', 'railway', 'self-hosted'],
        defaultProvider: 'upstash-redis',
        orms: ['ioredis', 'upstash-sdk', 'node-redis'],
        defaultOrm: 'ioredis'
      }
    case 'none':
    default:
      return {
        providers: ['none'],
        defaultProvider: 'none',
        orms: ['none'],
        defaultOrm: 'none'
      }
  }
}

export function getCompatibleCreateDatabaseOptions(
  engine: EggyCreateDatabaseEngine
): CompatibleCreateDatabaseOptions {
  if (engine === 'redis') {
    return {
      providers: ['upstash-redis', 'redis-cloud', 'railway', 'self-hosted'],
      defaultProvider: 'upstash-redis',
      orms: ['ioredis', 'upstash-sdk', 'node-redis'],
      defaultOrm: 'ioredis'
    }
  }
  return getCompatibleBackendDatabaseOptions(engine)
}

export function resolveMappedProjectTypeForArchitecture(
  architecture: EggyCreateArchitecturePresetId,
  customLayers: EggyCreateCustomLayers
): EggyProjectType {
  if (architecture !== 'custom') {
    if (architecture === 'frontend') return 'web-frontend'
    return architecture
  }
  if (customLayers.desktopApp) return 'desktop'
  if (customLayers.mobileApp) return 'mobile'
  if (customLayers.webFrontend && customLayers.backendApi) return 'fullstack'
  if (customLayers.webFrontend) return 'web-frontend'
  if (customLayers.backendApi) return 'backend'
  if (customLayers.publishPackage) return 'cli'
  if (customLayers.dockerImage) return 'docker'
  if (customLayers.githubApp) return 'github-app'
  if (customLayers.githubAction) return 'github-action'
  return 'general'
}

export function createDefaultCustomLayers(): EggyCreateCustomLayers {
  return {
    webFrontend: true,
    backendApi: true,
    mobileApp: false,
    desktopApp: false,
    publishPackage: false,
    dockerImage: false,
    githubApp: false,
    githubAction: false,
    customStack: false,
    useShadcn: true,
    useTailwind: true,
    webFramework: 'next',
    useNestJs: true,
    mobileFramework: 'expo',
    mobilePlatforms: 'both',
    desktopFramework: 'tauri',
    shellMode: 'webview',
    programmingLanguages: ['typescript'],
    customProgrammingLanguages: []
  }
}

export function createDefaultCustomProjectLayers(
  base?: Partial<EggyCreateCustomLayers>
): EggyCreateCustomLayers {
  return {
    ...createDefaultCustomLayers(),
    ...(base ?? {}),
    webFrontend: true,
    backendApi: true,
    mobileApp: true,
    desktopApp: true,
    publishPackage: false,
    dockerImage: false,
    githubApp: false,
    githubAction: false,
    customStack: false
  }
}

export function createDefaultDomainSubdomainConfig(): EggyCreateDomainSubdomainConfig {
  return {
    rootDomain: '',
    prodSubdomainMode: 'root',
    prodCustomSubdomain: 'app',
    enableStaging: true,
    stagingSubdomain: 'stg',
    enableHotfix: true,
    hotfixSubdomain: 'hot',
    enableDev: true,
    devSubdomain: 'dev',
    enableApi: true,
    apiSubdomain: 'api',
    enableBackoffice: false,
    backofficeSubdomain: 'backoffice',
    enableCoolify: true,
    coolifySubdomain: 'coolify',
    additionalSubdomains: []
  }
}

export function createDefaultSurfaceSelection(): EggyCreateSurfaceSelection {
  return {
    landingPage: true,
    authPages: true,
    dashboard: true,
    profile: true,
    cookieDialog: true,
    backoffice: false
  }
}

export function createDefaultPhoneChannelSelection(): EggyCreatePhoneChannelSelection {
  return {
    whatsapp: true,
    sms: true,
    telegram: false
  }
}

export function createDefaultNotificationSelection(): EggyCreateNotificationSelection {
  return {
    inAppCenter: true,
    webPushVapid: true,
    emailAlerts: true,
    desktopIpc: false,
    realtimeTransport: 'sse-builtin'
  }
}

export function createDefaultPhoneProviderSelection(): EggyCreatePhoneProviderSelection {
  return {
    routing: 'geo-smart',
    whatsappGateway: 'meta-cloud',
    smsGateway: 'auto',
    telegramGateway: 'telegram-bot',
    securityAlerts: false,
    backupMfa: false,
    releaseAlerts: false
  }
}

export function createDefaultGovernanceSelection(): EggyCreateGovernanceSelection {
  return {
    accountType: 'personal',
    workflowMode: 'app',
    eggyAppSlug: 'eggysh',
    hashAlgorithm: 'sha-1',
    mainBranch: 'main',
    devBranch: 'dev',
    releaseBranch: 'release/v*',
    hotfixBranch: 'hotfix/v*',
    syncFloatingTags: true,
    publishGithubPackages: true,
    commitMessage: 'chore: init commit',
    commitDescription: 'Initial commit.',
    botAssignee: '',
    brokerUrl: 'https://api.eggy.sh',
    revokeOnPost: true,
    coolifyNetworkSecurity: 'tailscale',
    coolifyIngress: 'traefik',
    coolifySshUser: 'root',
    coolifySshPort: 22
  }
}

export function createDefaultPaymentGatewaySelection(): EggyCreatePaymentGatewayId[] {
  return []
}

export function createDefaultThirdPartySelection(): EggyCreateThirdPartySelection {
  return {
    coderabbit: true,
    codecov: true,
    merger: 'builtin',
    resend: true,
    monitoring: 'sentry',
    turnstile: true,
    uptime: 'betterstack',
    analytics: 'posthog',
    cache: true,
    queue: 'inngest',
    billing: 'polar',
    storage: 'cloudflare-r2',
    e2e: true,
    aiSdk: 'none',
    chatops: 'none',
    projectManagement: 'none',
    containerRegistry: 'none',
    coderabbitPlan: 'free',
    coderabbitReviewDrafts: false,
    codecovPlan: 'free',
    codecovUseOidc: true,
    codecovPatchTarget: 80,
    resendPlan: 'free',
    resendOutbound: true,
    resendInbound: true,
    resendSandbox: true,
    monitoringPlan: 'free',
    monitoringTracing: true,
    monitoringHealthCheck: true
  }
}

export function createDefaultEggyCreatePresetState(): EggyCreatePresetState {
  return {
    version: 1,
    architecture: 'fullstack',
    customLayers: createDefaultCustomLayers(),
    shadcn: createDefaultShadcnConfiguration(),
    defaultTheme: 'dark',
    deployment: {
      target: 'vercel',
      coolifyProvider: 'google-cloud',
      coolifyRegion: 'us-west1',
      provisionVm: true,
      nestjsMau: false,
      nestjsDevtools: false,
      nestjsObserve: false
    },
    database: {
      engine: 'postgres',
      provider: 'supabase',
      orm: 'prisma',
      monorepo: true,
      strict: true
    },
    additionalDatabases: [],
    domainConfig: createDefaultDomainSubdomainConfig(),
    phoneChannels: createDefaultPhoneChannelSelection(),
    phoneProviders: createDefaultPhoneProviderSelection(),
    socialProviders: ['google', 'apple', 'microsoft'],
    additionalAuth: {
      passkeys: true,
      mfaTotp: true,
      credentials: true,
      allowUsernameLogin: false,
      passwordReset: true
    },
    surfaces: createDefaultSurfaceSelection(),
    notifications: createDefaultNotificationSelection(),
    paymentGateways: createDefaultPaymentGatewaySelection(),
    thirdParties: createDefaultThirdPartySelection(),
    governance: createDefaultGovernanceSelection()
  }
}

export function buildRecommendedInitialAiPrompt(params: {
  repoName: string
  architecture: EggyCreateArchitecturePresetId
  shadcnPresetCode?: string
  useShadcn?: boolean
  databases?: string[]
  surfaces?: EggyCreateSurfaceSelection
  notifications?: EggyCreateNotificationSelection
  paymentGateways?: readonly EggyCreatePaymentGatewayId[]
}): string {
  const repo = params.repoName.trim() || 'my-app'

  if (params.architecture === 'github-action' || params.architecture === 'github-app') {
    const isAction = params.architecture === 'github-action'
    return [
      `Build the initial core capabilities for "${repo}" (${isAction ? 'Zero-Dependency Node 24 GitHub Action' : 'Hardened GitHub App + Marketplace Webhook Service'}) on branch 'feat/init-feat'.`,
      '',
      'What Eggy has ALREADY scaffolded (do NOT weaken or remove):',
      isAction
        ? '- Marketplace-ready action.yml (Node 24 runtime, branding icon & color, <=125-char description) + hardened src/main.mjs (::add-mask::, sanitizeMessage, redirect: "error", AbortSignal.timeout)'
        : '- Hardened GitHub App webhook server (constant-time timingSafeEqual X-Hub-Signature-256 HMAC, X-GitHub-Delivery replay guard, RS256 App JWT, marketplace_purchase billing handler, & 1-click /api/github/manifest registration)',
      '- Cryptographically Verified Signed Tags (exact SemVer + floating major/minor via GitHub Git Data API), Verified GitHub Releases, SLSA v1.0 Build Provenance, Keyless Sigstore Cosign OIDC bundles, & Signed GitHub Packages',
      "- GitHub Marketplace readiness gate ('scripts/verify-marketplace-readiness.mjs', 'MARKETPLACE.md', and 'assets/marketplace-icon.*')",
      "- GitOps governance & verification ('npm test' must pass 100%)",
      '',
      "Your mission for 'feat/init-feat':",
      isAction
        ? '1. Action Domain Logic: [Describe what your GitHub Action automates — e.g. PR policy check, security scanner, preview deployer, or release verifier].'
        : '1. App Domain Automation: [Describe what your GitHub App automates across installed repositories — e.g. automated PR review/checks, compliance bot, or Marketplace workflow].',
      '2. Security First: Keep zero runtime npm dependencies where possible, never checkout untrusted fork code without isolation, enforce redirect: "error" + AbortSignal.timeout on every fetch, and mask all tokens.',
      "3. Marketplace Polish: Document all inputs/outputs or webhook permissions clearly in README.md and MARKETPLACE.md, and ensure 'npm test' + 'node scripts/verify-marketplace-readiness.mjs' pass 100%."
    ].join('\n')
  }

  const dbList =
    params.databases && params.databases.length > 0
      ? params.databases.join(' + ')
      : 'PostgreSQL (Prisma 7)'
  const activeSurfaces = params.surfaces
    ? [
        params.surfaces.landingPage ? 'Landing Page' : null,
        params.surfaces.authPages ? 'Auth (/login & /signup)' : null,
        params.surfaces.dashboard ? 'Dashboard Shell' : null,
        params.surfaces.profile ? 'User Profile & Security Settings' : null,
        params.surfaces.cookieDialog ? 'Non-blocking Cookie Consent' : null,
        params.surfaces.backoffice ? 'RBAC Backoffice (/admin)' : null
      ]
        .filter(Boolean)
        .join(', ')
    : 'Landing Page, Auth, Dashboard, Profile, Cookie Consent'

  const designRule =
    params.useShadcn !== false
      ? `- Keep 100% strict compliance with the locked shadcn/ui preset (${params.shadcnPresetCode || 'b44FiwNyC'}): use only @workspace/ui components and semantic tokens (never raw HTML controls or raw Tailwind color palettes).`
      : '- Keep clean, accessible, responsive component architecture.'

  const notifRule = params.notifications?.inAppCenter
    ? `- Emit real-time user notifications (${params.notifications.realtimeTransport}${params.notifications.webPushVapid ? ' + Web Push VAPID' : ''}) for important domain events.`
    : '- Keep clean structured audit logging for state mutations.'

  const paymentLine =
    params.paymentGateways && params.paymentGateways.length > 0
      ? `- Payment gateways ready for checkout & signed webhooks: ${params.paymentGateways.join(', ')}`
      : null

  return [
    `Build the initial core product features for "${repo}" (${params.architecture}) on branch 'feat/init-feat'.`,
    '',
    'What Eggy has ALREADY scaffolded (do NOT rebuild or overwrite):',
    `- Ready surfaces: ${activeSurfaces}`,
    '- Hardened authentication (OAuth PKCE social login, Passkeys, 2FA TOTP, & Phone OTP gateway)',
    `- Data layer: ${dbList}`,
    ...(paymentLine ? [paymentLine] : []),
    "- GitOps governance & verification ('pnpm verify' must pass 100%)",
    '',
    "Your mission for 'feat/init-feat':",
    "1. Domain Product Goal: [Describe your app's main idea, target users, and primary workflow here — e.g. multi-tenant booking, AI SaaS workspace, or e-commerce catalog].",
    '2. Data Schema & API: Design the core database models, validation, and rate-limited API endpoints with strict tenant/user authorization.',
    '3. Interactive Dashboard UI: Replace the starter empty dashboard state with real CRUD views, optimistic toggles, empty/loading states, and search/filtering.',
    designRule,
    notifRule,
    "6. Verification: Add unit + E2E tests for every new endpoint and UI flow, and ensure 'pnpm verify' passes with zero warnings."
  ].join('\n')
}

export function sanitizeSubdomainLabel(raw: string | undefined, fallback: string): string {
  const replaced = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
  let start = 0
  let end = replaced.length
  while (start < end && replaced.charCodeAt(start) === 45) start += 1
  while (end > start && replaced.charCodeAt(end - 1) === 45) end -= 1
  const clean = replaced.slice(start, end).slice(0, 32)
  return clean || fallback
}

export function sanitizeCustomLanguageLabel(raw: string): string {
  return String(raw ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, '')
    .trim()
    .slice(0, 32)
}

export interface ResolvedAdditionalSubdomainEntry {
  prefix: string
  host: string
  url: string
}

export interface ResolvedCustomDomainSubdomains {
  root: string
  prodHost: string
  prod: string
  stgHost: string | null
  stg: string | null
  hotfixHost?: string | null
  hotfix?: string | null
  devHost: string | null
  dev: string | null
  apiHost: string | null
  api: string | null
  backofficeHost: string | null
  backoffice: string | null
  coolifyHost: string | null
  coolify: string | null
  additional: ResolvedAdditionalSubdomainEntry[]
  allHosts: string[]
}

const REGISTRABLE_MULTI_LABEL_TLDS = new Set([
  'co.id',
  'or.id',
  'ac.id',
  'go.id',
  'web.id',
  'my.id',
  'biz.id',
  'sch.id',
  'co.uk',
  'org.uk',
  'gov.uk',
  'ac.uk',
  'me.uk',
  'com.au',
  'net.au',
  'org.au',
  'edu.au',
  'co.nz',
  'org.nz',
  'co.jp',
  'ne.jp',
  'or.jp',
  'ac.jp',
  'com.br',
  'org.br',
  'net.br',
  'gov.br',
  'edu.br',
  'com.cn',
  'net.cn',
  'org.cn',
  'gov.cn',
  'ac.cn',
  'edu.cn',
  'com.sg',
  'org.sg',
  'net.sg',
  'gov.sg',
  'edu.sg',
  'com.my',
  'org.my',
  'net.my',
  'gov.my',
  'edu.my',
  'com.hk',
  'org.hk',
  'edu.hk',
  'gov.hk',
  'com.tw',
  'org.tw',
  'edu.tw',
  'gov.tw',
  'co.kr',
  'or.kr',
  'ne.kr',
  'go.kr',
  'ac.kr',
  'co.in',
  'net.in',
  'org.in',
  'ac.in',
  'edu.in',
  'gov.in',
  'co.za',
  'org.za',
  'net.za',
  'gov.za',
  'ac.za',
  'com.mx',
  'org.mx',
  'gob.mx',
  'edu.mx',
  'com.tr',
  'org.tr',
  'net.tr',
  'gov.tr',
  'edu.tr',
  'com.vn',
  'net.vn',
  'org.vn',
  'edu.vn',
  'gov.vn',
  'com.ph',
  'org.ph',
  'net.ph',
  'edu.ph',
  'gov.ph',
  'co.th',
  'in.th',
  'ac.th',
  'go.th',
  'or.th',
  'com.ar',
  'org.ar',
  'net.ar',
  'gob.ar',
  'edu.ar',
  'com.co',
  'org.co',
  'net.co',
  'gov.co',
  'edu.co',
  'com.pe',
  'org.pe',
  'net.pe',
  'gob.pe',
  'edu.pe',
  'co.il',
  'org.il',
  'net.il',
  'gov.il',
  'ac.il',
  'com.eg',
  'org.eg',
  'net.eg',
  'gov.eg',
  'edu.eg',
  'com.ng',
  'org.ng',
  'net.ng',
  'gov.ng',
  'edu.ng',
  'com.ua',
  'org.ua',
  'net.ua',
  'gov.ua',
  'com.pl',
  'net.pl',
  'org.pl',
  'gov.pl',
  'com.es',
  'nom.es',
  'org.es',
  'gob.es',
  'edu.es',
  'co.ke',
  'or.ke',
  'ac.ke',
  'go.ke',
  'me.ke',
  'ne.ke',
  'sc.ke',
  'com.pk',
  'org.pk',
  'net.pk',
  'edu.pk',
  'gov.pk',
  'gop.pk',
  'gos.pk',
  'co.tz',
  'or.tz',
  'ac.tz',
  'go.tz',
  'co.ug',
  'or.ug',
  'ac.ug',
  'go.ug',
  'com.bd',
  'org.bd',
  'net.bd',
  'edu.bd',
  'gov.bd',
  'com.np',
  'org.np',
  'edu.np',
  'gov.np',
  'com.lk',
  'org.lk',
  'edu.lk',
  'gov.lk',
  'com.gh',
  'org.gh',
  'edu.gh',
  'gov.gh',
  'com.sa',
  'org.sa',
  'edu.sa',
  'gov.sa',
  'com.ae',
  'org.ae',
  'net.ae',
  'ac.ae',
  'gov.ae',
  'com.qa',
  'com.kw',
  'com.bh',
  'com.om',
  'com.jo',
  'com.lb',
  'com.ec',
  'com.uy',
  'com.py',
  'com.bo',
  'com.ve',
  'com.gt',
  'com.pa',
  'com.do',
  'com.sv',
  'com.hn',
  'com.ni',
  'co.cr',
  'or.cr'
])

const HOSTING_MULTI_LABEL_SUFFIXES = new Set([
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'railway.app',
  'onrender.com',
  'fly.dev',
  'sslip.io',
  'nip.io',
  'github.io'
])

const US_STATE_AND_TERRITORY_CODES = new Set([
  'ak', 'al', 'ar', 'as', 'az', 'ca', 'co', 'ct', 'dc', 'de', 'fl', 'ga', 'gu',
  'hi', 'ia', 'id', 'il', 'in', 'ks', 'ky', 'la', 'ma', 'md', 'me', 'mi', 'mn',
  'mo', 'mp', 'ms', 'mt', 'nc', 'nd', 'ne', 'nh', 'nj', 'nm', 'nv', 'ny', 'oh',
  'ok', 'or', 'pa', 'pr', 'ri', 'sc', 'sd', 'tn', 'tx', 'ut', 'va', 'vi', 'vt',
  'wa', 'wi', 'wv', 'wy'
])

const US_PUBLIC_LOCALITY_LABELS = new Set(['k12', 'cc', 'lib', 'state', 'gen', 'dni'])

function getPublicSuffixLabelCount(parts: string[]): number {
  if (parts.length >= 4) {
    const tld = parts[parts.length - 1] ?? ''
    const state = parts[parts.length - 2] ?? ''
    const third = parts[parts.length - 3] ?? ''
    if (
      tld === 'us' &&
      US_STATE_AND_TERRITORY_CODES.has(state) &&
      US_PUBLIC_LOCALITY_LABELS.has(third)
    ) {
      return 3
    }
  }
  if (parts.length >= 3) {
    const lastTwo = parts.slice(-2).join('.')
    if (
      REGISTRABLE_MULTI_LABEL_TLDS.has(lastTwo) ||
      HOSTING_MULTI_LABEL_SUFFIXES.has(lastTwo)
    ) {
      return 2
    }
  }
  return 1
}

export function deriveRegistrableRootDomain(rawHost: string): string {
  let s = String(rawHost ?? '')
    .trim()
    .toLowerCase()
  if (s.startsWith('https://')) s = s.slice(8)
  else if (s.startsWith('http://')) s = s.slice(7)
  const slashIdx = s.indexOf('/')
  if (slashIdx !== -1) s = s.slice(0, slashIdx)
  const colonIdx = s.indexOf(':')
  if (colonIdx !== -1) s = s.slice(0, colonIdx)
  let hostEnd = s.length
  while (hostEnd > 0 && s.charCodeAt(hostEnd - 1) === 46) hostEnd -= 1
  const clean = s.slice(0, hostEnd)
  if (!clean) return ''
  const parts = clean.split('.').filter(Boolean)
  if (parts.length <= 2) return parts.join('.')
  const suffixLabels = getPublicSuffixLabelCount(parts)
  const rootLabels = suffixLabels + 1
  return parts.length >= rootLabels ? parts.slice(-rootLabels).join('.') : clean
}

function normalizeServiceSubdomainLabel(raw: string): string {
  const lower = String(raw ?? '').toLowerCase()
  let out = ''
  let prevNonAlnumSep = false
  for (let i = 0; i < lower.length; i += 1) {
    const code = lower.charCodeAt(i)
    const isAlnum = (code >= 97 && code <= 122) || (code >= 48 && code <= 57)
    if (isAlnum) {
      out += lower[i]!
      prevNonAlnumSep = false
    } else if (code === 45) {
      if (out.length > 0) {
        out += '-'
      }
      prevNonAlnumSep = false
    } else if (out.length > 0 && !prevNonAlnumSep && !out.endsWith('-')) {
      out += '-'
      prevNonAlnumSep = true
    }
  }
  let start = 0
  let end = out.length
  while (start < end && out.charCodeAt(start) === 45) start += 1
  while (end > start && out.charCodeAt(end - 1) === 45) end -= 1
  return out.slice(start, end)
}

export interface FourStageCustomDomains {
  root: string
  production: string
  staging: string
  hotfix: string
  development: string
}

const STRICT_CUSTOM_FQDN_RE =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

export function resolveFourStageCustomDomains(
  rawInput?: string | null
): FourStageCustomDomains | null {
  let s = String(rawInput ?? '')
    .trim()
    .toLowerCase()
  if (!s) return null
  if (s.startsWith('https://')) s = s.slice(8)
  else if (s.startsWith('http://')) s = s.slice(7)
  const slashIdx = s.indexOf('/')
  if (slashIdx !== -1) s = s.slice(0, slashIdx)
  const colonIdx = s.indexOf(':')
  if (colonIdx !== -1) s = s.slice(0, colonIdx)
  const hostOnly = s.trim()
  let hostEnd = hostOnly.length
  while (hostEnd > 0 && hostOnly.charCodeAt(hostEnd - 1) === 46) hostEnd -= 1
  const clean = hostOnly.slice(0, hostEnd)
  if (!clean || !STRICT_CUSTOM_FQDN_RE.test(clean)) {
    return null
  }
  const root = deriveRegistrableRootDomain(clean)
  if (!root) return null

  if (clean === root) {
    return {
      root,
      production: root,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`
    }
  }

  const suffix = `.${root}`
  const prefix = clean.endsWith(suffix) ? clean.slice(0, -suffix.length) : ''
  if (!prefix) {
    return {
      root,
      production: clean,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`
    }
  }

  if (prefix === 'www' || prefix === 'app') {
    return {
      root,
      production: clean,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`
    }
  }

  if (prefix === 'stg' || prefix === 'hot' || prefix === 'dev') {
    return {
      root,
      production: root,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`
    }
  }

  const strippedStagePrefix =
    prefix.endsWith('-stg') || prefix.endsWith('-hot') || prefix.endsWith('-dev')
      ? prefix.slice(0, -4)
      : prefix
  const candidateLabel = normalizeServiceSubdomainLabel(strippedStagePrefix || prefix)
  if (!candidateLabel) {
    return {
      root,
      production: clean,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`
    }
  }
  // DNS labels are capped at 63 characters; appending `-stg`/`-hot`/`-dev` (4 chars) requires <= 59 chars.
  // Reject longer service labels rather than truncating and colliding distinct services.
  if (candidateLabel.length > 59) {
    return null
  }
  const prodHost =
    prefix === strippedStagePrefix ? clean : `${candidateLabel}.${root}`
  return {
    root,
    production: prodHost,
    staging: `${candidateLabel}-stg.${root}`,
    hotfix: `${candidateLabel}-hot.${root}`,
    development: `${candidateLabel}-dev.${root}`
  }
}

export function resolveMultiStageDomainPreview(rawDomain: string): {
  root: string
  prod: string
  stg: string
  dev: string
} | null {
  const four = resolveFourStageCustomDomains(rawDomain)
  if (!four) return null
  const isApexAlias =
    four.production === `www.${four.root}` || four.production === `app.${four.root}`
  const prodHost = isApexAlias ? four.root : four.production
  return {
    root: four.root,
    prod: `https://${prodHost}`,
    stg: `https://${four.staging}`,
    dev: `https://${four.development}`
  }
}

export function resolveCustomDomainSubdomainsPreview(
  input: Partial<EggyCreateDomainSubdomainConfig>,
  options: { hasBackend?: boolean; isCoolify?: boolean } = {}
): ResolvedCustomDomainSubdomains | null {
  const four = resolveFourStageCustomDomains(input.rootDomain ?? '')
  if (!four) return null
  const root = four.root
  const prodMode = input.prodSubdomainMode ?? 'root'
  const inputHasServicePrefix =
    four.production !== root &&
    four.production !== `www.${root}` &&
    four.production !== `app.${root}` &&
    four.production.endsWith(`.${root}`)
  const inputServiceLabel = inputHasServicePrefix
    ? four.production.slice(0, -(root.length + 1))
    : ''
  const prodPrefix =
    prodMode === 'app'
      ? 'app'
      : prodMode === 'www'
        ? 'www'
        : prodMode === 'custom'
          ? sanitizeSubdomainLabel(input.prodCustomSubdomain, 'app')
          : inputServiceLabel
  const prodHost = prodPrefix ? `${prodPrefix}.${root}` : root

  const useFourStageDefaults = prodMode === 'root' && inputHasServicePrefix
  const rawStageServicePrefix =
    prodMode === 'custom' && prodPrefix && prodPrefix !== 'app' && prodPrefix !== 'www'
      ? prodPrefix
      : ''
  const stageServicePrefix = rawStageServicePrefix.length <= 59 ? rawStageServicePrefix : ''
  const defaultStgPrefix = useFourStageDefaults
    ? four.staging.slice(0, -(root.length + 1))
    : stageServicePrefix
      ? `${stageServicePrefix}-stg`
      : 'stg'
  const defaultHotPrefix = useFourStageDefaults
    ? four.hotfix.slice(0, -(root.length + 1))
    : stageServicePrefix
      ? `${stageServicePrefix}-hot`
      : 'hot'
  const defaultDevPrefix = useFourStageDefaults
    ? four.development.slice(0, -(root.length + 1))
    : stageServicePrefix
      ? `${stageServicePrefix}-dev`
      : 'dev'

  const enableStaging = input.enableStaging ?? true
  const rawStgOverride =
    inputHasServicePrefix && input.stagingSubdomain === 'stg' ? undefined : input.stagingSubdomain
  const stgPrefix = sanitizeSubdomainLabel(rawStgOverride, defaultStgPrefix)
  const stgHost = enableStaging ? `${stgPrefix}.${root}` : null
  const enableHotfix = input.enableHotfix ?? true
  const rawHotOverride =
    inputHasServicePrefix && input.hotfixSubdomain === 'hot' ? undefined : input.hotfixSubdomain
  const hotfixPrefix = sanitizeSubdomainLabel(rawHotOverride, defaultHotPrefix)
  const hotfixHost = enableHotfix ? `${hotfixPrefix}.${root}` : null
  const enableDev = input.enableDev ?? true
  const rawDevOverride =
    inputHasServicePrefix && input.devSubdomain === 'dev' ? undefined : input.devSubdomain
  const devPrefix = sanitizeSubdomainLabel(rawDevOverride, defaultDevPrefix)
  const devHost = enableDev ? `${devPrefix}.${root}` : null

  const enableApi =
    input.enableApi !== undefined ? Boolean(input.enableApi) : Boolean(options.hasBackend)
  const apiPrefix = sanitizeSubdomainLabel(input.apiSubdomain, 'api')
  const explicitApiHost = enableApi ? `${apiPrefix}.${root}` : null

  const enableBackoffice = Boolean(input.enableBackoffice)
  const backofficePrefix = sanitizeSubdomainLabel(input.backofficeSubdomain, 'backoffice')
  const backofficeHost = enableBackoffice ? `${backofficePrefix}.${root}` : null

  const enableCoolify = Boolean(options.isCoolify) && (input.enableCoolify ?? true)
  const coolifyPrefix = sanitizeSubdomainLabel(input.coolifySubdomain, 'coolify')
  const coolifyHost = enableCoolify ? `${coolifyPrefix}.${root}` : null

  const reservedPrefixes = new Set(
    [
      stgHost ? stgPrefix : '',
      hotfixHost ? hotfixPrefix : '',
      devHost ? devPrefix : '',
      explicitApiHost ? apiPrefix : '',
      backofficeHost ? backofficePrefix : '',
      coolifyHost ? coolifyPrefix : ''
    ].filter(Boolean)
  )

  const rawAdditional = Array.isArray(input.additionalSubdomains)
    ? input.additionalSubdomains
    : []
  const cleanedAdditionalPrefixes: string[] = []
  for (const item of rawAdditional) {
    const clean = sanitizeSubdomainLabel(item, '')
    if (
      clean &&
      !reservedPrefixes.has(clean) &&
      !cleanedAdditionalPrefixes.includes(clean)
    ) {
      cleanedAdditionalPrefixes.push(clean)
    }
  }

  const additional: ResolvedAdditionalSubdomainEntry[] = cleanedAdditionalPrefixes.map(
    (prefix) => {
      const host = `${prefix}.${root}`
      return { prefix, host, url: `https://${host}` }
    }
  )

  const extraApi = additional.find(
    (a) => a.prefix === 'api' || a.prefix.startsWith('api-')
  )
  const apiHost = explicitApiHost ?? extraApi?.host ?? null

  const seen = new Set<string>()
  const allHosts: string[] = []
  for (const h of [
    prodHost,
    stgHost,
    hotfixHost,
    devHost,
    explicitApiHost,
    backofficeHost,
    ...additional.map((a) => a.host),
    coolifyHost
  ]) {
    if (h && !seen.has(h)) {
      seen.add(h)
      allHosts.push(h)
    }
  }

  return {
    root,
    prodHost,
    prod: `https://${prodHost}`,
    stgHost,
    stg: stgHost ? `https://${stgHost}` : null,
    hotfixHost,
    hotfix: hotfixHost ? `https://${hotfixHost}` : null,
    devHost,
    dev: devHost ? `https://${devHost}` : null,
    apiHost,
    api: apiHost ? `https://${apiHost}` : null,
    backofficeHost,
    backoffice: backofficeHost ? `https://${backofficeHost}` : null,
    coolifyHost,
    coolify: coolifyHost ? `https://${coolifyHost}` : null,
    additional,
    allHosts
  }
}

export function resolveZeroDomainFallbackPreview(
  repoSlug: string,
  input: Partial<EggyCreateDomainSubdomainConfig> = {},
  options: {
    target?: 'vercel' | 'coolify' | 'none'
    hasBackend?: boolean
    sslipBaseIp?: string
  } = {}
): ResolvedCustomDomainSubdomains {
  const cleanBaseSlug = sanitizeSubdomainLabel(repoSlug, 'my-app')
  const target = options.target ?? 'vercel'
  const enableStaging = input.enableStaging ?? true
  const stgPrefix = sanitizeSubdomainLabel(input.stagingSubdomain, 'stg')
  const enableHotfix = input.enableHotfix ?? true
  const hotfixPrefix = sanitizeSubdomainLabel(input.hotfixSubdomain, 'hot')
  const enableDev = input.enableDev ?? true
  const devPrefix = sanitizeSubdomainLabel(input.devSubdomain, 'dev')
  const enableApi =
    input.enableApi !== undefined ? Boolean(input.enableApi) : Boolean(options.hasBackend)
  const apiPrefix = sanitizeSubdomainLabel(input.apiSubdomain, 'api')
  const enableBackoffice = Boolean(input.enableBackoffice)
  const backofficePrefix = sanitizeSubdomainLabel(input.backofficeSubdomain, 'backoffice')
  const enableCoolify = target === 'coolify' && (input.enableCoolify ?? true)
  const coolifyPrefix = sanitizeSubdomainLabel(input.coolifySubdomain, 'coolify')

  const buildZeroHost = (prefix: string | null, root: string): string => {
    if (target === 'coolify') {
      return prefix ? `${prefix}.${root}` : root
    }
    if (!prefix) return `${cleanBaseSlug}.vercel.app`
    const maxBase = Math.max(1, 63 - prefix.length - 1)
    const clamped = cleanBaseSlug.slice(0, maxBase).replace(/-+$/g, '') || 'app'
    return `${clamped}-${prefix}.vercel.app`
  }

  const ipSlug = String(options.sslipBaseIp || '203-0-113-10')
    .trim()
    .replace(/\./g, '-')
    .replace(/[^a-z0-9-]/gi, '-')
  const root = target === 'coolify' ? `${ipSlug}.sslip.io` : `${cleanBaseSlug}.vercel.app`
  const prodHost = buildZeroHost(null, root)
  const stgHost = enableStaging ? buildZeroHost(stgPrefix, root) : null
  const hotfixHost = enableHotfix ? buildZeroHost(hotfixPrefix, root) : null
  const devHost = enableDev ? buildZeroHost(devPrefix, root) : null
  const apiHost = enableApi ? buildZeroHost(apiPrefix, root) : null
  const backofficeHost = enableBackoffice ? buildZeroHost(backofficePrefix, root) : null
  const coolifyHost = enableCoolify ? buildZeroHost(coolifyPrefix, root) : null

  const reservedPrefixes = new Set(
    [
      stgHost ? stgPrefix : '',
      hotfixHost ? hotfixPrefix : '',
      devHost ? devPrefix : '',
      apiHost ? apiPrefix : '',
      backofficeHost ? backofficePrefix : '',
      coolifyHost ? coolifyPrefix : ''
    ].filter(Boolean)
  )
  const rawAdditional = Array.isArray(input.additionalSubdomains)
    ? input.additionalSubdomains
    : []
  const cleanedAdditionalPrefixes: string[] = []
  for (const item of rawAdditional) {
    const clean = sanitizeSubdomainLabel(item, '')
    if (clean && !reservedPrefixes.has(clean) && !cleanedAdditionalPrefixes.includes(clean)) {
      cleanedAdditionalPrefixes.push(clean)
    }
  }
  const additional: ResolvedAdditionalSubdomainEntry[] = cleanedAdditionalPrefixes.map(
    (prefix) => {
      const host = buildZeroHost(prefix, root)
      return { prefix, host, url: `https://${host}` }
    }
  )

  const seen = new Set<string>()
  const allHosts: string[] = []
  for (const h of [
    prodHost,
    stgHost,
    hotfixHost,
    devHost,
    apiHost,
    backofficeHost,
    ...additional.map((a) => a.host),
    coolifyHost
  ]) {
    if (h && !seen.has(h)) {
      seen.add(h)
      allHosts.push(h)
    }
  }

  return {
    root,
    prodHost,
    prod: `https://${prodHost}`,
    stgHost,
    stg: stgHost ? `https://${stgHost}` : null,
    hotfixHost,
    hotfix: hotfixHost ? `https://${hotfixHost}` : null,
    devHost,
    dev: devHost ? `https://${devHost}` : null,
    apiHost,
    api: apiHost ? `https://${apiHost}` : null,
    backofficeHost,
    backoffice: backofficeHost ? `https://${backofficeHost}` : null,
    coolifyHost,
    coolify: coolifyHost ? `https://${coolifyHost}` : null,
    additional,
    allHosts
  }
}

// ============================================================================
// CLI Flag Parsers & Validators for Web <-> CLI Preset Parity
// ============================================================================

export const EXTRA_DB_ENGINES: ReadonlyArray<Exclude<EggyCreateDatabaseEngine, 'none'>> = [
  'postgres',
  'redis',
  'mongodb',
  'mysql',
  'sqlite',
  'cockroachdb',
  'sqlserver'
]

export function parseAdditionalDatabaseSpec(raw: string): EggyCreateAdditionalDatabase {
  const clean = String(raw ?? '').trim().toLowerCase()
  if (!clean) {
    throw new CliError(
      "Empty --add-db value. Expected '<engine>[:<orm>[:<provider>]]' (e.g. 'redis:ioredis:upstash-redis' or 'mongodb:mongoose:mongodb-atlas')."
    )
  }
  const parts = clean.split(':').map((p) => p.trim()).filter(Boolean)
  if (parts.length < 1 || parts.length > 3) {
    throw new CliError(
      `Invalid --add-db '${raw}'. Expected '<engine>[:<orm>[:<provider>]]' (e.g. 'redis:ioredis:upstash-redis').`
    )
  }
  const engineCandidate = parts[0]!
  if (!(EXTRA_DB_ENGINES as readonly string[]).includes(engineCandidate)) {
    throw new CliError(
      `Unsupported --add-db engine '${engineCandidate}'. Allowed engines: ${EXTRA_DB_ENGINES.join(', ')}.`
    )
  }
  const engine = engineCandidate as Exclude<EggyCreateDatabaseEngine, 'none'>
  const compat = getCompatibleCreateDatabaseOptions(engine)
  let orm = compat.defaultOrm
  let provider = compat.defaultProvider

  if (parts.length >= 2) {
    const p1 = parts[1]!
    const p2 = parts[2]
    if ((compat.orms as readonly string[]).includes(p1)) {
      orm = p1 as EggyCreateDatabaseOrm
      if (p2 !== undefined) {
        if (!(compat.providers as readonly string[]).includes(p2)) {
          throw new CliError(
            `Incompatible database provider '${p2}' for engine '${engine}'. Allowed providers: ${compat.providers.join(', ')}.`
          )
        }
        provider = p2 as EggyCreateDatabaseProvider
      }
    } else if ((compat.providers as readonly string[]).includes(p1)) {
      provider = p1 as EggyCreateDatabaseProvider
      if (p2 !== undefined) {
        if (!(compat.orms as readonly string[]).includes(p2)) {
          throw new CliError(
            `Incompatible ORM/SDK '${p2}' for engine '${engine}'. Allowed ORMs/SDKs: ${compat.orms.join(', ')}.`
          )
        }
        orm = p2 as EggyCreateDatabaseOrm
      }
    } else {
      throw new CliError(
        `Invalid ORM or provider '${p1}' for --add-db engine '${engine}'. Allowed ORMs: ${compat.orms.join(', ')}; allowed providers: ${compat.providers.join(', ')}.`
      )
    }
  }

  if (provider === 'none' || orm === 'none') {
    throw new CliError(`Additional database '${engine}' requires a non-'none' ORM and provider.`)
  }
  return { engine, orm, provider }
}

export function parsePaymentGatewaysCsv(raw: string): EggyCreatePaymentGatewayId[] {
  const trimmed = String(raw ?? '').trim().toLowerCase()
  if (!trimmed || trimmed === 'none') return []
  const items = trimmed.split(',').map((x) => x.trim()).filter(Boolean)
  const out: EggyCreatePaymentGatewayId[] = []
  for (const item of items) {
    const normalized = item === 'mitrans' ? 'midtrans' : item
    if (!(CREATE_PAYMENT_GATEWAYS as readonly string[]).includes(normalized)) {
      throw new CliError(
        `Invalid payment gateway '${item}'. Allowed gateways: ${CREATE_PAYMENT_GATEWAYS.join(', ')} (or 'none').`
      )
    }
    const id = normalized as EggyCreatePaymentGatewayId
    if (!out.includes(id)) out.push(id)
  }
  if (out.length > MAX_PAYMENT_GATEWAYS) {
    throw new CliError(
      `--payment-gateways accepts at most ${MAX_PAYMENT_GATEWAYS} payment gateway (got ${out.length}).`
    )
  }
  return out
}

export function parseProgrammingLanguagesCsv(raw: string): EggyCreateProgrammingLanguageId[] {
  const trimmed = String(raw ?? '').trim().toLowerCase()
  if (!trimmed) return ['typescript']
  const items = trimmed.split(',').map((x) => x.trim()).filter(Boolean)
  const out: EggyCreateProgrammingLanguageId[] = []
  for (const item of items) {
    const alias =
      item === 'ts'
        ? 'typescript'
        : item === 'js'
          ? 'javascript'
          : item === 'golang'
            ? 'go'
            : item === 'c#' || item === 'dotnet'
              ? 'csharp'
              : item === 'c++' || item === 'c'
                ? 'cpp'
                : item
    if (!(CREATE_PROGRAMMING_LANGUAGES as readonly string[]).includes(alias)) {
      throw new CliError(
        `Invalid programming language '${item}'. Allowed built-in languages: ${CREATE_PROGRAMMING_LANGUAGES.join(', ')} (use --custom-languages for arbitrary language labels).`
      )
    }
    const id = alias as EggyCreateProgrammingLanguageId
    if (!out.includes(id)) out.push(id)
  }
  return out.length > 0 ? out : ['typescript']
}

export function parseSurfacesCsv(raw: string): EggyCreateSurfaceSelection {
  const trimmed = String(raw ?? '').trim().toLowerCase()
  if (!trimmed || trimmed === 'none') {
    return {
      landingPage: false,
      authPages: false,
      dashboard: false,
      profile: false,
      cookieDialog: false,
      backoffice: false
    }
  }
  if (trimmed === 'all') {
    return {
      landingPage: true,
      authPages: true,
      dashboard: true,
      profile: true,
      cookieDialog: true,
      backoffice: true
    }
  }
  const out: EggyCreateSurfaceSelection = {
    landingPage: false,
    authPages: false,
    dashboard: false,
    profile: false,
    cookieDialog: false,
    backoffice: false
  }
  for (const part of trimmed.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part === 'landing' || part === 'landing-page' || part === 'landingpage') {
      out.landingPage = true
    } else if (part === 'auth' || part === 'auth-pages' || part === 'authpages') {
      out.authPages = true
    } else if (part === 'dashboard') {
      out.dashboard = true
    } else if (part === 'profile') {
      out.profile = true
    } else if (part === 'cookie' || part === 'cookie-dialog' || part === 'cookiedialog') {
      out.cookieDialog = true
    } else if (part === 'backoffice' || part === 'admin') {
      out.backoffice = true
    } else {
      throw new CliError(
        `Invalid --surfaces entry '${part}'. Allowed surfaces: landing, auth, dashboard, profile, cookie-dialog, backoffice (or 'all' / 'none').`
      )
    }
  }
  return out
}
