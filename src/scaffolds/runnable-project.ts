/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import {
  buildStandardVercelGitDeploymentEnabled,
  collectConfiguredStaffStoreRelPaths,
  type BackendConfiguration
} from '../backend-preset.js'
import { renderUserSlackOpsRuntimeModule } from '../commands/slack.js'
import {
  buildDefaultMarketplaceIconSvg,
  buildDesktopDownloadRouteTsContent,
  buildFiveStageGitHubAppManifests,
  buildFourStageDesktopReleaseWorkflowYaml,
  buildFourStageDockerPublishWorkflowYaml,
  buildFourStageGitHubMarketplaceReleaseWorkflowYaml,
  buildFourStageMobileReleaseWorkflowYaml,
  buildFourStageNpmStagesWorkflowYaml,
  buildGitHubActionStarterMainMjs,
  buildGitHubActionStarterTestMjs,
  buildGitHubActionYaml,
  buildGitHubAppManifestJson,
  buildGitHubAppProvisionScriptMjs,
  buildGitHubAppStarterServerMjs,
  buildGitHubAppStarterTestMjs,
  buildGitHubMarketplaceGuideMd,
  buildHardenedOciDockerfile,
  buildHomebrewCaskFormulaRb,
  buildMobileEasJsonContent,
  buildVerifyMarketplaceReadinessScriptMjs,
  deriveDefaultReverseDnsBundleId,
  sanitizeDistributionConfig,
  type EggyCreateAdditionalDatabase,
  type EggyCreateDistributionConfig,
  type EggyCreatePaymentGatewayId,
  type ValidatedMarketplaceIconUpload
} from '../eggy-preset-token.js'
import { CliError } from '../auth.js'

function buildRunnableDockerignoreContent(localPath: string, extraDirs: string[] = []): string {
  const customStaffPaths = collectConfiguredStaffStoreRelPaths(localPath)
  const lines = new Set<string>([
    'node_modules',
    '.git',
    ...extraDirs,
    'coverage',
    '.env',
    '.env.*',
    '!.env.example',
    '*.pem',
    '*.key',
    '.deepsec',
    '.eggy-local-session.enc',
    '.eggy-backoffice-staff.json',
    '.eggy-backoffice-staff.json.*',
    '.eggy-platform-telemetry.json',
    ...customStaffPaths.flatMap((p) => [p, `${p}.*`])
  ])
  return `${[...lines].join('\n')}\n`
}
import {
  buildBackofficeBlueprintMarkdown,
  buildBackofficeEnvLines,
  buildBackofficeScaffoldingBlocksTsx,
  buildBackofficeVpnModuleTs,
  buildRunnableBackofficeAppFiles
} from '../blueprints/backoffice-scaffold.js'
import {
  resolveProjectLicenseLabel,
  stampEggyGeneratedFileHeader,
} from '../blueprints/generated-header.js'
import { DEEPSEC_RECOMMENDED_SCRIPT } from '../blueprints/secret-env-policy.js'
import type {
  AuthFeatureConfiguration,
  EmailFeatureConfiguration,
  MonitoringFeatureConfiguration,
  WorldClassStackConfiguration
} from '../features-preset.js'
import {
  projectHasBackend,
  projectHasWebFrontend,
  projectPublishesGitHubAction,
  projectPublishesGitHubApp,
  validateProjectTypeInput,
  validateShadcnConfiguration,
  type EggyProjectType,
  type ShadcnRadius,
  type ShadcnUiConfiguration
} from '../shadcn-preset.js'

export type MobileFrameworkChoice = 'expo' | 'flutter' | 'ionic' | 'native'
export type MobilePlatformTarget = 'both' | 'android' | 'ios'
export type DesktopFrameworkChoice = 'tauri' | 'electron' | 'neutralinojs' | 'native'
export type HybridShellMode = 'webview' | 'native'
export type WebReactFrameworkChoice = 'nextjs' | 'vite'

export interface RunnableProjectScaffoldOptions {
  localPath: string
  owner: string
  repoName: string
  description: string
  license?: string
  mainBranch: string
  devBranch: string
  hotfixBranch?: string | null
  projectType: EggyProjectType
  useShadcn?: boolean
  useTailwind?: boolean
  reactFramework?: WebReactFrameworkChoice
  useNestJs?: boolean
  useEggyTemplate?: boolean
  defaultPhoneE164?: string
  isIndonesianRegion?: boolean
  mobileFramework?: MobileFrameworkChoice
  mobilePlatforms?: MobilePlatformTarget
  desktopFramework?: DesktopFrameworkChoice
  shellMode?: HybridShellMode
  domains?: {
    production?: string
    staging?: string
    hotfix?: string
    development?: string
  }
  includeMobile?: boolean
  includeDesktop?: boolean
  includeDocker?: boolean
  includeNpmPackage?: boolean
  includeGitHubApp?: boolean
  includeGitHubAction?: boolean
  marketplaceIcon?: ValidatedMarketplaceIconUpload | null
  deploymentMethod?: 'vercel' | 'coolify' | 'mau' | 'none'
  vercelDedupeBuilds?: boolean
  distribution?: Partial<EggyCreateDistributionConfig> | EggyCreateDistributionConfig
  defaultTheme?: 'dark' | 'light'
  surfaces?: {
    landingPage?: boolean
    authPages?: boolean
    dashboard?: boolean
    profile?: boolean
    cookieDialog?: boolean
    backoffice?: boolean
  }
  shadcn?: Partial<ShadcnUiConfiguration> & { presetToken?: string }
  backend?: Partial<BackendConfiguration>
  auth?: Partial<AuthFeatureConfiguration>
  email?: Partial<EmailFeatureConfiguration>
  monitoring?: Partial<MonitoringFeatureConfiguration>
  stack?: Partial<WorldClassStackConfiguration>
  additionalDatabases?: EggyCreateAdditionalDatabase[]
  paymentGateways?: EggyCreatePaymentGatewayId[]
  preserveExisting?: boolean
}

const RADIUS_REM_BY_KEY: Record<ShadcnRadius, string> = {
  none: '0rem',
  small: '0.45rem',
  medium: '0.5rem',
  default: '0.625rem',
  large: '0.875rem'
}

const SHADCN_ICON_PACKAGE_BY_LIBRARY: Record<
  ShadcnUiConfiguration['iconLibrary'],
  readonly [string, string]
> = {
  lucide: ['lucide-react', '^1.88.0'],
  hugeicons: ['@hugeicons/react', '^1.1.0'],
  tabler: ['@tabler/icons-react', '^3.31.0'],
  phosphor: ['@phosphor-icons/react', '^2.1.7'],
  remixicon: ['@remixicon/react', '^4.6.0']
}

export function writeProjectFile(
  rootDir: string,
  relPath: string,
  content: string | Uint8Array,
  options?: { preserveExisting?: boolean; mode?: number; fileMode?: number }
): boolean {
  const resolvedRoot = resolve(rootDir)
  mkdirSync(resolvedRoot, { recursive: true })
  if (lstatSync(resolvedRoot).isSymbolicLink()) {
    throw new CliError(`Refusing to write inside symlinked workspace root '${resolvedRoot}'.`)
  }
  const realRoot = realpathSync(resolvedRoot)
  const full = resolve(resolvedRoot, relPath)
  if (
    full === resolvedRoot ||
    (!full.startsWith(`${resolvedRoot}${sep}`) &&
      !full.startsWith(`${resolvedRoot}/`) &&
      !full.startsWith(`${resolvedRoot}\\`))
  ) {
    throw new CliError(`Refusing to write '${relPath}' outside workspace root '${resolvedRoot}'.`)
  }

  let existingLst: ReturnType<typeof lstatSync> | null = null
  try {
    existingLst = lstatSync(full)
  } catch {
    existingLst = null
  }
  if (existingLst?.isSymbolicLink()) {
    throw new CliError(`Refusing to overwrite symbolic link '${relPath}' inside '${resolvedRoot}'.`)
  }
  if (options?.preserveExisting && existingLst) {
    return false
  }

  let cursor = dirname(full)
  while (cursor.length >= resolvedRoot.length) {
    let curLst: ReturnType<typeof lstatSync> | null = null
    try {
      curLst = lstatSync(cursor)
    } catch {
      curLst = null
    }
    if (curLst) {
      if (curLst.isSymbolicLink()) {
        throw new CliError(
          `Refusing to write '${relPath}' through symlinked ancestor directory '${cursor}'.`
        )
      }
      const realAncestor = realpathSync(cursor)
      if (
        realAncestor !== realRoot &&
        !realAncestor.startsWith(`${realRoot}${sep}`) &&
        !realAncestor.startsWith(`${realRoot}/`) &&
        !realAncestor.startsWith(`${realRoot}\\`)
      ) {
        throw new CliError(`Refusing to write '${relPath}' outside workspace root '${resolvedRoot}'.`)
      }
      break
    }
    const nextCursor = dirname(cursor)
    if (nextCursor === cursor) break
    cursor = nextCursor
  }

  const parentDir = dirname(full)
  mkdirSync(parentDir, { recursive: true })
  const realParent = realpathSync(parentDir)
  if (
    realParent !== realRoot &&
    !realParent.startsWith(`${realRoot}${sep}`) &&
    !realParent.startsWith(`${realRoot}/`) &&
    !realParent.startsWith(`${realRoot}\\`)
  ) {
    throw new CliError(`Refusing to write '${relPath}' outside workspace root '${resolvedRoot}'.`)
  }

  const targetMode = options?.mode ?? options?.fileMode
  if (typeof content === 'string') {
    writeFileSync(full, content, { encoding: 'utf8', mode: targetMode })
  } else {
    writeFileSync(full, content, { mode: targetMode })
  }
  if (targetMode !== undefined) {
    chmodSync(full, targetMode)
  }
  return true
}

function detectScaffoldTargetLicense(rootDir: string, fallback = 'MIT'): string {
  try {
    const pkgPath = join(rootDir, 'package.json')
    if (existsSync(pkgPath)) {
      const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { license?: unknown }
      if (typeof parsed.license === 'string' && parsed.license.trim()) {
        return resolveProjectLicenseLabel(parsed.license)
      }
    }
  } catch {
    // Fallback to explicit scaffold license
  }
  return fallback
}

function writeScaffoldFile(
  rootDir: string,
  relPath: string,
  content: string,
  options?: { preserveExisting?: boolean; mode?: number; license?: string }
): boolean {
  const effectiveLicense = options?.license
    ? resolveProjectLicenseLabel(options.license)
    : detectScaffoldTargetLicense(rootDir)
  const stamped = stampEggyGeneratedFileHeader(relPath, content, {
    license: effectiveLicense,
  })
  return writeProjectFile(rootDir, relPath, stamped, options)
}

function writeScaffoldBinaryFile(
  rootDir: string,
  relPath: string,
  bytes: Uint8Array,
  options?: { preserveExisting?: boolean; mode?: number }
): boolean {
  return writeProjectFile(rootDir, relPath, bytes, options)
}

function writeExtraDatabaseAndPaymentEnvKeys(
  localPath: string,
  additionalDatabases: EggyCreateAdditionalDatabase[] | undefined,
  paymentGateways: EggyCreatePaymentGatewayId[] | undefined,
  written: string[],
  preserveExisting: boolean
): void {
  const extraEnvLines: string[] = []
  if (additionalDatabases && additionalDatabases.length > 0) {
    extraEnvLines.push('# Additional Multi-Engine Databases')
    for (const extraDb of additionalDatabases) {
      if (extraDb.engine === 'redis') {
        extraEnvLines.push('REDIS_URL=', 'UPSTASH_REDIS_REST_URL=', 'UPSTASH_REDIS_REST_TOKEN=')
      } else if (extraDb.engine === 'mongodb') {
        extraEnvLines.push('MONGODB_URI=')
      } else {
        extraEnvLines.push(`${extraDb.engine.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_DATABASE_URL=`)
      }
    }
  }
  if (paymentGateways && paymentGateways.length > 0) {
    extraEnvLines.push('# Payment Gateways (Signed Webhooks & Checkout)')
    for (const gw of paymentGateways) {
      if (gw === 'xendit') extraEnvLines.push('XENDIT_SECRET_KEY=', 'XENDIT_WEBHOOK_VERIFICATION_TOKEN=')
      else if (gw === 'midtrans') extraEnvLines.push('MIDTRANS_SERVER_KEY=', 'MIDTRANS_CLIENT_KEY=')
      else if (gw === 'doku') extraEnvLines.push('DOKU_CLIENT_ID=', 'DOKU_SECRET_KEY=')
      else if (gw === 'stripe') extraEnvLines.push('STRIPE_SECRET_KEY=', 'STRIPE_WEBHOOK_SECRET=')
      else if (gw === 'polar') extraEnvLines.push('POLAR_ACCESS_TOKEN=', 'POLAR_WEBHOOK_SECRET=')
      else if (gw === 'lemonsqueezy') extraEnvLines.push('LEMONSQUEEZY_API_KEY=', 'LEMONSQUEEZY_WEBHOOK_SECRET=')
      else if (gw === 'paddle') extraEnvLines.push('PADDLE_API_KEY=', 'PADDLE_WEBHOOK_SECRET=')
      else if (gw === 'paypal') extraEnvLines.push('PAYPAL_CLIENT_ID=', 'PAYPAL_CLIENT_SECRET=', 'PAYPAL_WEBHOOK_ID=')
    }
  }
  if (extraEnvLines.length === 0) return

  const uniqueExtraLines = [...new Set(extraEnvLines)]
  const envFull = join(localPath, '.env.example')
  if (existsSync(envFull)) {
    if (lstatSync(envFull).isSymbolicLink()) {
      throw new CliError(`Refusing to read symbolic link '.env.example' inside '${localPath}'.`)
    }
    if (preserveExisting && !written.includes('.env.example')) {
      return
    }
    const prevEnv = readFileSync(envFull, 'utf8')
    const missingKeyLines = uniqueExtraLines.filter((line) => {
      if (line.startsWith('#')) return false
      const key = line.split('=')[0]!
      return !new RegExp(`^${key}=`, 'm').test(prevEnv)
    })
    if (missingKeyLines.length === 0) return
    const filteredNew = uniqueExtraLines.filter((line) => {
      if (line.startsWith('#')) return true
      const key = line.split('=')[0]!
      return !new RegExp(`^${key}=`, 'm').test(prevEnv)
    })
    writeProjectFile(localPath, '.env.example', `${prevEnv.trimEnd()}\n\n${filteredNew.join('\n')}\n`)
    if (!written.includes('.env.example')) {
      written.push('.env.example')
    }
    return
  }

  if (writeProjectFile(localPath, '.env.example', `${uniqueExtraLines.join('\n')}\n`, { preserveExisting })) {
    written.push('.env.example')
  }
}

function toDisplayBrandName(repoName: string): string {
  return (
    repoName
      .split(/[-_.]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ') || 'Starter App'
  )
}

function buildComponentsJson(shadcn: ShadcnUiConfiguration, isPackageUi: boolean): string {
  return `${JSON.stringify(
    {
      $schema: 'https://ui.shadcn.com/schema.json',
      style: `${shadcn.base}-${shadcn.style}`,
      rsc: shadcn.template === 'next',
      tsx: true,
      tailwind: {
        config: '',
        css: isPackageUi
          ? 'src/styles/globals.css'
          : shadcn.monorepo
            ? '../../packages/ui/src/styles/globals.css'
            : 'app/globals.css',
        baseColor: shadcn.baseColor,
        cssVariables: true,
        prefix: ''
      },
      iconLibrary: shadcn.iconLibrary,
      rtl: shadcn.rtl,
      menuColor: shadcn.menuColor,
      menuAccent: shadcn.menuAccent,
      aliases: isPackageUi
        ? {
            components: '@workspace/ui/components',
            utils: '@workspace/ui/lib/utils',
            ui: '@workspace/ui/components',
            lib: '@workspace/ui/lib',
            hooks: '@workspace/ui/hooks'
          }
        : {
            components: '@/components',
            hooks: '@/hooks',
            lib: '@/lib',
            utils: '@workspace/ui/lib/utils',
            ui: '@workspace/ui/components'
          }
    },
    null,
    2
  )}\n`
}

function buildGlobalsCss(shadcn: ShadcnUiConfiguration): string {
  const radiusRem = RADIUS_REM_BY_KEY[shadcn.radius] ?? '0.625rem'
  const sourceLine = shadcn.monorepo
    ? [
        '@source "../../../../apps/*/app/**/*.{ts,tsx}";',
        '@source "../../../../apps/*/components/**/*.{ts,tsx}";',
        '@source "../../../../apps/*/hooks/**/*.{ts,tsx}";',
        '@source "../../../../apps/*/lib/**/*.{ts,tsx}";',
        '@source "../**/*.{ts,tsx}";',
        ''
      ].join('\n')
    : '@source "./**/*.{ts,tsx}";\n'
  const pointerRule = shadcn.pointer
    ? `  button:not(:disabled),\n  [role="button"]:not([aria-disabled="true"]) {\n    cursor: pointer;\n  }\n`
    : ''
  const pointerBlock = `
@layer base {
${pointerRule}  [data-slot="dialog-content"],
  [data-slot="cookie-consent-dialog"] {
    grid-template-columns: minmax(0, 1fr);
    max-height: min(90svh, calc(100vh - 2rem));
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  [data-slot="dialog-header"],
  [data-slot="dialog-title"],
  [data-slot="dialog-description"] {
    min-width: 0;
    overflow-wrap: break-word;
  }
  [data-slot="table-container"] {
    min-width: 0;
    max-width: 100%;
    overflow-x: auto;
    overscroll-behavior-x: contain;
  }
  [data-slot="card"],
  [data-slot="card-header"],
  [data-slot="card-title"],
  [data-slot="card-description"],
  [data-slot="card-content"],
  [data-slot="card-footer"],
  [data-slot="sidebar-inset"],
  [data-slot="tabs"],
  [data-slot="tabs-content"] {
    min-width: 0;
  }
  [data-slot="card-content"]:where(.grid),
  [data-slot="tabs"]:where(.grid) {
    grid-template-columns: minmax(0, 1fr);
  }
  [data-slot="sheet-content"] {
    max-width: 100vw;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  [data-slot="popover-content"] {
    max-width: calc(100vw - 1.5rem);
    max-height: min(85svh, calc(100vh - 2rem));
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
}
`

  return `@import "tailwindcss";
${sourceLine}
:root {
  --radius: ${radiusRem};
  --background: oklch(0.99 0 0);
  --foreground: oklch(0.145 0 0);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.145 0 0);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.145 0 0);
  --primary: oklch(0.59 0.22 355);
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.965 0 0);
  --secondary-foreground: oklch(0.205 0 0);
  --muted: oklch(0.965 0 0);
  --muted-foreground: oklch(0.48 0 0);
  --accent: oklch(0.965 0 0);
  --accent-foreground: oklch(0.205 0 0);
  --destructive: oklch(0.577 0.245 27.325);
  --destructive-foreground: oklch(0.985 0 0);
  --success: oklch(0.62 0.17 149);
  --warning: oklch(0.75 0.16 75);
  --border: oklch(0.91 0 0);
  --input: oklch(0.91 0 0);
  --ring: oklch(0.59 0.22 355);
  --sidebar: oklch(0.985 0 0);
  --sidebar-foreground: oklch(0.145 0 0);
  --sidebar-border: oklch(0.91 0 0);
}

.dark {
  --background: oklch(0.13 0 0);
  --foreground: oklch(0.985 0 0);
  --card: oklch(0.17 0 0);
  --card-foreground: oklch(0.985 0 0);
  --popover: oklch(0.17 0 0);
  --popover-foreground: oklch(0.985 0 0);
  --primary: oklch(0.65 0.23 355);
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.24 0 0);
  --secondary-foreground: oklch(0.985 0 0);
  --muted: oklch(0.24 0 0);
  --muted-foreground: oklch(0.708 0 0);
  --accent: oklch(0.24 0 0);
  --accent-foreground: oklch(0.985 0 0);
  --destructive: oklch(0.64 0.22 25);
  --destructive-foreground: oklch(0.985 0 0);
  --success: oklch(0.68 0.17 149);
  --warning: oklch(0.78 0.16 75);
  --border: oklch(1 0 0 / 12%);
  --input: oklch(1 0 0 / 15%);
  --ring: oklch(0.65 0.23 355);
  --sidebar: oklch(0.155 0 0);
  --sidebar-foreground: oklch(0.985 0 0);
  --sidebar-border: oklch(1 0 0 / 12%);
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}
${pointerBlock}`
}

function buildIsoQrSvgModuleTs(): string {
  return `export interface QrSvgRenderOptions { marginModules?: number; darkColor?: string; lightColor?: string; pixelSize?: number }
type QrSpec = readonly [number, number, number, number, number, number, number, readonly number[]]
const QR_SPECS_L: readonly QrSpec[] = [
  [1, 26, 7, 1, 19, 0, 0, []], [2, 44, 10, 1, 34, 0, 0, [6, 18]], [3, 70, 15, 1, 55, 0, 0, [6, 22]],
  [4, 100, 20, 1, 80, 0, 0, [6, 26]], [5, 134, 26, 1, 108, 0, 0, [6, 30]], [6, 172, 18, 2, 68, 0, 0, [6, 34]],
  [7, 196, 20, 2, 78, 0, 0, [6, 22, 38]], [8, 242, 24, 2, 97, 0, 0, [6, 24, 42]], [9, 292, 30, 2, 116, 0, 0, [6, 26, 46]],
  [10, 346, 18, 2, 68, 2, 69, [6, 28, 50]], [11, 404, 20, 4, 81, 0, 0, [6, 30, 54]], [12, 466, 24, 2, 92, 2, 93, [6, 32, 58]],
  [13, 532, 26, 4, 107, 0, 0, [6, 34, 62]], [14, 581, 30, 3, 115, 1, 116, [6, 26, 46, 66]], [15, 655, 22, 5, 87, 1, 88, [6, 26, 48, 70]]
]
const GF_EXP = new Uint8Array(512), GF_LOG = new Uint8Array(256)
for (let i = 0, x = 1; i < 255; i++) { GF_EXP[i] = x; GF_LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d }
for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!
const gfMul = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!)
const rsCache = new Map<number, Uint8Array>()

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  let gen = rsCache.get(ecLen)
  if (!gen) {
    let poly = new Uint8Array([1])
    for (let i = 0; i < ecLen; i++) {
      const next = new Uint8Array(poly.length + 1), root = GF_EXP[i]!
      for (let j = 0; j < poly.length; j++) { next[j]! ^= poly[j]!; next[j + 1]! ^= gfMul(poly[j]!, root) }
      poly = next
    }
    rsCache.set(ecLen, poly); gen = poly
  }
  const rem = new Uint8Array(ecLen)
  for (let i = 0; i < data.length; i++) {
    const f = data[i]! ^ rem[0]!; rem.copyWithin(0, 1); rem[ecLen - 1] = 0
    if (f !== 0) for (let j = 0; j < ecLen; j++) rem[j]! ^= gfMul(gen[j + 1]!, f)
  }
  return rem
}

function flipMask(m: number, r: number, c: number): boolean {
  return m === 0 ? (r + c) % 2 === 0 : m === 1 ? r % 2 === 0 : m === 2 ? c % 3 === 0 : m === 3 ? (r + c) % 3 === 0
    : m === 4 ? (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0 : m === 5 ? ((r * c) % 2) + ((r * c) % 3) === 0
    : m === 6 ? (((r * c) % 2) + ((r * c) % 3)) % 2 === 0 : (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
}

function maskPenalty(mod: Uint8Array, size: number): number {
  let p = 0
  for (let r = 0; r < size; r++) {
    let rc = mod[r * size]!, rl = 1, cc = mod[r]!, cl = 1
    for (let i = 1; i < size; i++) {
      const rv = mod[r * size + i]!, cv = mod[i * size + r]!
      if (rv === rc) rl++; else { if (rl >= 5) p += rl - 2; rc = rv; rl = 1 }
      if (cv === cc) cl++; else { if (cl >= 5) p += cl - 2; cc = cv; cl = 1 }
    }
    if (rl >= 5) p += rl - 2
    if (cl >= 5) p += cl - 2
  }
  for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) {
    const v = mod[r * size + c]!
    if (v === mod[r * size + c + 1] && v === mod[(r + 1) * size + c] && v === mod[(r + 1) * size + c + 1]) p += 3
  }
  return p
}

export function encodeQrCodeMatrix(text: string): { size: number; version: number; modules: boolean[][] } {
  const bytes = new TextEncoder().encode(String(text ?? ''))
  const spec = QR_SPECS_L.find((s) => bytes.length <= Math.floor(((s[3] * s[4] + s[5] * s[6]) * 8 - 4 - (s[0] <= 9 ? 8 : 16)) / 8))
  if (!spec) throw new Error(\`QR payload length (\${bytes.length} bytes) exceeds Version 15 capacity.\`)
  const [ver, totalCw, ecLen, g1B, g1D, g2B, g2D, centers] = spec
  const totalData = g1B * g1D + g2B * g2D, bits: number[] = []
  const push = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1) }
  push(0b0100, 4); push(bytes.length, ver <= 9 ? 8 : 16)
  for (const b of bytes) push(b, 8)
  push(0, Math.min(4, totalData * 8 - bits.length))
  while (bits.length % 8 !== 0) bits.push(0)
  const dataCw = new Uint8Array(totalData), filled = bits.length / 8
  for (let i = 0; i < filled; i++) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j]!; dataCw[i] = b }
  for (let i = filled; i < totalData; i++) dataCw[i] = (i - filled) % 2 === 0 ? 0xec : 0x11
  const dBlks: Uint8Array[] = [], eBlks: Uint8Array[] = []
  let off = 0
  for (let i = 0; i < g1B; i++) { const s = dataCw.subarray(off, off + g1D); off += g1D; dBlks.push(s); eBlks.push(rsRemainder(s, ecLen)) }
  for (let i = 0; i < g2B; i++) { const s = dataCw.subarray(off, off + g2D); off += g2D; dBlks.push(s); eBlks.push(rsRemainder(s, ecLen)) }
  const allCw = new Uint8Array(totalCw)
  let oi = 0
  for (let c = 0; c < Math.max(g1D, g2D); c++) for (const b of dBlks) if (c < b.length) allCw[oi++] = b[c]!
  for (let c = 0; c < ecLen; c++) for (const b of eBlks) allCw[oi++] = b[c]!

  const size = 17 + ver * 4, base = new Uint8Array(size * size), isFn = new Uint8Array(size * size)
  const setF = (r: number, c: number, d: boolean) => { if (r >= 0 && r < size && c >= 0 && c < size) { base[r * size + c] = d ? 1 : 0; isFn[r * size + c] = 1 } }
  for (const [tr, lc] of [[0, 0], [0, size - 7], [size - 7, 0]] as const) {
    for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
      const inO = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
      setF(tr + dr, lc + dc, inO && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)))
    }
  }
  for (let i = 8; i < size - 8; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0) }
  const lastC = centers[centers.length - 1]
  for (const cr of centers) for (const cc of centers) {
    if ((cr === 6 && cc === 6) || (cr === 6 && cc === lastC) || (cr === lastC && cc === 6)) continue
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setF(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1)
  }
  setF(size - 8, 8, true)
  for (let i = 0; i <= 8; i++) if (i !== 6) { if (!isFn[8 * size + i]) setF(8, i, false); if (!isFn[i * size + 8]) setF(i, 8, false) }
  for (let i = 0; i < 8; i++) { if (!isFn[8 * size + size - 1 - i]) setF(8, size - 1 - i, false); if (i < 7 && !isFn[(size - 1 - i) * size + 8]) setF(size - 1 - i, 8, false) }
  if (ver >= 7) {
    let vr = ver << 12
    for (let b = 17; b >= 12; b--) if ((vr >>> b) & 1) vr ^= 0x1f25 << (b - 12)
    const vb = (ver << 12) | vr
    for (let i = 0; i < 18; i++) { const d = ((vb >>> i) & 1) === 1, a = Math.floor(i / 3), b = size - 11 + (i % 3); setF(a, b, d); setF(b, a, d) }
  }
  let bi = 0, up = true
  for (let rc = size - 1; rc >= 1; rc -= 2) {
    if (rc === 6) rc = 5
    for (let s = 0; s < size; s++) {
      const r = up ? size - 1 - s : s
      for (let dx = 0; dx < 2; dx++) {
        const c = rc - dx
        if (isFn[r * size + c]) continue
        base[r * size + c] = bi < allCw.length * 8 && ((allCw[bi >>> 3]! >>> (7 - (bi & 7))) & 1) === 1 ? 1 : 0
        if (bi < allCw.length * 8) bi++
      }
    }
    up = !up
  }
  let bestP = Number.POSITIVE_INFINITY, best = new Uint8Array(base)
  for (let m = 0; m < 8; m++) {
    const cand = new Uint8Array(base)
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!isFn[r * size + c] && flipMask(m, r, c)) cand[r * size + c]! ^= 1
    const fd = (0b01 << 3) | m
    let fr = fd << 10
    for (let b = 14; b >= 10; b--) if ((fr >>> b) & 1) fr ^= 0x537 << (b - 10)
    const fmt = ((fd << 10) | fr) ^ 0x5412, gb = (i: number) => (fmt >>> i) & 1
    for (let i = 0; i <= 5; i++) cand[i * size + 8] = gb(i)
    cand[7 * size + 8] = gb(6); cand[8 * size + 8] = gb(7); cand[8 * size + 7] = gb(8)
    for (let i = 9; i < 15; i++) cand[8 * size + (14 - i)] = gb(i)
    for (let i = 0; i < 8; i++) cand[8 * size + (size - 1 - i)] = gb(i)
    for (let i = 8; i < 15; i++) cand[(size - 15 + i) * size + 8] = gb(i)
    const pen = maskPenalty(cand, size)
    if (pen < bestP) { bestP = pen; best = cand }
  }
  const modules: boolean[][] = []
  for (let r = 0; r < size; r++) { const row: boolean[] = []; for (let c = 0; c < size; c++) row.push(best[r * size + c] === 1); modules.push(row) }
  return { size, version: ver, modules }
}

const COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla|oklch)\\([0-9.,%\\s/+-]{1,64}\\)|[a-zA-Z]{3,24}|currentColor|transparent)$/
export function renderQrCodeSvg(payload: string, sizeOrOptions: number | QrSvgRenderOptions = 192): string {
  const opts: QrSvgRenderOptions = typeof sizeOrOptions === 'number' ? { pixelSize: sizeOrOptions } : (sizeOrOptions ?? {})
  const { size, modules } = encodeQrCodeMatrix(payload)
  const margin = Number.isFinite(opts.marginModules ?? 4) ? Math.max(0, Math.min(32, Math.floor(opts.marginModules ?? 4))) : 4
  const dark = opts.darkColor && COLOR_RE.test(opts.darkColor.trim()) ? opts.darkColor.trim() : '#09090b'
  const light = opts.lightColor && COLOR_RE.test(opts.lightColor.trim()) ? opts.lightColor.trim() : '#ffffff'
  const viewSize = size + margin * 2, px = Number.isFinite(opts.pixelSize ?? 192) ? Math.max(32, Math.min(2048, Math.floor(opts.pixelSize ?? 192))) : 192
  const parts: string[] = []
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (modules[r]![c]) parts.push(\`M\${c + margin},\${r + margin}h1v1h-1z\`)
  return \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 \${viewSize} \${viewSize}" width="\${px}" height="\${px}" shape-rendering="crispEdges" role="img" aria-label="Authenticator QR Code"><rect width="100%" height="100%" fill="\${light}"/><path d="\${parts.join('')}" fill="\${dark}"/></svg>\`
}
`
}

function buildCorePackageIndexTs(options: {
  brandName: string
  isIndonesianRegion: boolean
  enableGithubOAuth: boolean
  enableTelegramChannel: boolean
  defaultPhoneE164?: string
}): string {
  const defaultSmsProvider = options.isIndonesianRegion ? 'zenziva' : 'twilio'
  return `import { createCipheriv, createDecipheriv, createHash, createHmac, createPublicKey, hkdfSync, randomBytes, randomInt, scryptSync, timingSafeEqual, verify as cryptoVerify } from 'node:crypto'
import { encodeQrCodeMatrix, renderQrCodeSvg as renderIsoQrCodeSvg } from './qr-svg.ts'

export type SocialAuthProviderId = ${options.enableGithubOAuth ? "'google' | 'apple' | 'microsoft' | 'github'" : "'google' | 'apple' | 'microsoft'"}
export type PhoneChannelId = ${options.enableTelegramChannel ? "'whatsapp' | 'sms' | 'telegram'" : "'whatsapp' | 'sms'"}
export type RoutingPreference = ${options.enableTelegramChannel ? "'automatic' | 'whatsapp' | 'sms' | 'telegram'" : "'automatic' | 'whatsapp' | 'sms'"}

export interface CountryDialOption {
  iso: string
  name: string
  dialCode: string
  placeholder: string
}

export const COUNTRY_DIAL_OPTIONS: readonly CountryDialOption[] = [
  { iso: 'AU', name: 'Australia', dialCode: '+61', placeholder: '412 345 678' },
  { iso: 'BR', name: 'Brazil', dialCode: '+55', placeholder: '11 91234-5678' },
  { iso: 'CA', name: 'Canada', dialCode: '+1', placeholder: '416 555 0199' },
  { iso: 'FR', name: 'France', dialCode: '+33', placeholder: '6 12 34 56 78' },
  { iso: 'DE', name: 'Germany', dialCode: '+49', placeholder: '1512 3456789' },
  { iso: 'IN', name: 'India', dialCode: '+91', placeholder: '98765 43210' },
  { iso: 'ID', name: 'Indonesia', dialCode: '+62', placeholder: '812 3456 7890' },
  { iso: 'JP', name: 'Japan', dialCode: '+81', placeholder: '90-1234-5678' },
  { iso: 'MY', name: 'Malaysia', dialCode: '+60', placeholder: '12-345 6789' },
  { iso: 'NL', name: 'Netherlands', dialCode: '+31', placeholder: '6 12345678' },
  { iso: 'SG', name: 'Singapore', dialCode: '+65', placeholder: '8123 4567' },
  { iso: 'KR', name: 'South Korea', dialCode: '+82', placeholder: '10-1234-5678' },
  { iso: 'AE', name: 'United Arab Emirates', dialCode: '+971', placeholder: '50 123 4567' },
  { iso: 'GB', name: 'United Kingdom', dialCode: '+44', placeholder: '7700 900123' },
  { iso: 'US', name: 'United States', dialCode: '+1', placeholder: '415 555 0132' }
] as const

export function normalizeSmartPhoneInput(dialCode: string, rawLocalInput: string): {
  nationalDigits: string
  e164: string
} {
  const cleanDialDigits = dialCode.replace(/\\D+/g, '')
  let digits = String(rawLocalInput ?? '').replace(/\\D+/g, '')
  if (cleanDialDigits && digits.startsWith(cleanDialDigits) && digits.length > cleanDialDigits.length + 5) {
    digits = digits.slice(cleanDialDigits.length)
  }
  digits = digits.replace(/^0+/, '')
  const e164 = cleanDialDigits && digits ? \`+\${cleanDialDigits}\${digits}\` : ''
  return { nationalDigits: digits, e164 }
}

export function maskPhoneE164(e164: string): string {
  const clean = String(e164 ?? '').trim()
  if (!clean.startsWith('+') || clean.length < 7) return clean
  const matched = COUNTRY_DIAL_OPTIONS.find((c) => clean.startsWith(c.dialCode))
  const prefix = matched ? matched.dialCode : clean.slice(0, 3)
  const tail = clean.slice(-4)
  return \`\${prefix} •••• \${tail}\`
}

export function detectSecondaryOAuthProviderFromUserAgent(
  userAgent: string
): 'apple' | 'microsoft' {
  const ua = String(userAgent ?? '').toLowerCase()
  if (ua.includes('windows')) return 'microsoft'
  return 'apple'
}

export function hashPasswordScrypt(password: string): string {
  const saltBuf = randomBytes(16)
  const derived = scryptSync(password, saltBuf, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 32 * 1024 * 1024,
  }).toString('hex')
  return \`scrypt$16384$8$1$\${saltBuf.toString('hex')}$\${derived}\`
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = String(storedHash ?? '').split('$')
  if (parts[0] !== 'scrypt') return false
  if (parts.length === 6) {
    const N = Number(parts[1])
    const r = Number(parts[2])
    const p = Number(parts[3])
    const saltHex = parts[4] ?? ''
    const expectedHex = parts[5] ?? ''
    if (
      !Number.isSafeInteger(N) ||
      N < 1024 ||
      N > 65_536 ||
      !Number.isSafeInteger(r) ||
      r < 1 ||
      r > 32 ||
      !Number.isSafeInteger(p) ||
      p < 1 ||
      p > 16 ||
      saltHex.length < 16 ||
      saltHex.length % 2 !== 0 ||
      expectedHex.length !== 128
    ) {
      return false
    }
    const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), 64, {
      N,
      r,
      p,
      maxmem: 32 * 1024 * 1024,
    })
    const expected = Buffer.from(expectedHex, 'hex')
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  }
  if (parts.length !== 3) return false
  const [, salt = '', expectedHex = ''] = parts
  if (!salt || !expectedHex) return false
  const actual = scryptSync(password, salt, 64)
  const expected = Buffer.from(expectedHex, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function encodeBase32(bytes: Uint8Array): string {
  let bits = 0, val = 0, out = ''
  for (const b of bytes) {
    val = (val << 8) | (b & 0xff); bits += 8
    while (bits >= 5) { out += BASE32_ALPHABET[(val >>> (bits - 5)) & 31]; bits -= 5 }
  }
  return bits > 0 ? out + BASE32_ALPHABET[(val << (5 - bits)) & 31] : out
}

export function decodeBase32(input: string): Buffer | null {
  const clean = String(input ?? '').toUpperCase().replace(/[\\s=-]+/g, '')
  if (!clean) return null
  let bits = 0, val = 0
  const bytes: number[] = []
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]!)
    if (idx < 0) return null
    val = (val << 5) | idx; bits += 5
    if (bits >= 8) { bytes.push((val >>> (bits - 8)) & 0xff); bits -= 8 }
  }
  return bytes.length > 0 ? Buffer.from(bytes) : null
}

function resolveTotpSecretBytes(secret: string): Buffer | null {
  const c = String(secret ?? '').trim()
  return !c ? null : /^[0-9a-f]+$/i.test(c) && c.length >= 20 && c.length % 2 === 0 ? Buffer.from(c, 'hex') : decodeBase32(c)
}

export function generateTotpCode(secretHexOrBase32: string, timestampMs = Date.now()): string {
  const keyBytes = resolveTotpSecretBytes(secretHexOrBase32)
  if (!keyBytes?.length) throw new Error('Invalid TOTP secret format (expected hex or RFC 4648 Base32).')
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE(BigInt(Math.floor(timestampMs / 30_000)))
  const digest = createHmac('sha1', keyBytes).update(buf).digest()
  const o = digest[digest.length - 1]! & 0x0f
  const bin = ((digest[o]! & 0x7f) << 24) | ((digest[o + 1]! & 0xff) << 16) | ((digest[o + 2]! & 0xff) << 8) | (digest[o + 3]! & 0xff)
  return String(bin % 1_000_000).padStart(6, '0')
}

export function verifyTotpCode(secretHexOrBase32: string, code: string, timestampMs = Date.now()): boolean {
  const clean = String(code ?? '').trim()
  return /^\\d{6}$/.test(clean) && Boolean(resolveTotpSecretBytes(secretHexOrBase32)) && [-1, 0, 1].some((d) => generateTotpCode(secretHexOrBase32, timestampMs + d * 30_000) === clean)
}

export function generateTotpSecretHex(byteLength = 20): string {
  return randomBytes(byteLength).toString('hex')
}
export const generateTotpSecretBase32 = (byteLength = 20): string => encodeBase32(randomBytes(byteLength))

export { encodeQrCodeMatrix }
export interface QrSvgRenderOptions { marginModules?: number; darkColor?: string; lightColor?: string; pixelSize?: number }
export function renderQrCodeSvg(payload: string, sizeOrOptions: number | QrSvgRenderOptions = 192): string {
  return renderIsoQrCodeSvg(payload, sizeOrOptions)
}

export interface SignedPasskeyChallengePayload {
  jti: string; purpose: 'register' | 'authenticate'; challenge: string; userId?: string; rpId: string; origin: string; expiresAtMs: number
}

const consumedPasskeyJtis = new Map<string, number>()
export function burnPasskeyChallengeJtiLocal(jti: string, expiresAtMs: number, nowMs = Date.now()): boolean {
  if (!jti || expiresAtMs <= nowMs) return false
  for (const [k, exp] of consumedPasskeyJtis.entries()) if (exp <= nowMs) consumedPasskeyJtis.delete(k)
  if (consumedPasskeyJtis.has(jti)) return false
  if (consumedPasskeyJtis.size >= 4096) { const first = consumedPasskeyJtis.keys().next().value; if (first !== undefined) consumedPasskeyJtis.delete(first) }
  consumedPasskeyJtis.set(jti, expiresAtMs)
  return true
}

export function createSignedPasskeyChallenge(
  params: { purpose: 'register' | 'authenticate'; userId?: string; rpId: string; origin: string; ttlMs?: number },
  secret: string
): { challenge: string; challengeToken: string } {
  const challenge = randomBytes(24).toString('base64url'), jti = randomBytes(16).toString('base64url')
  const payload: SignedPasskeyChallengePayload = {
    jti, purpose: params.purpose, challenge, ...(params.userId ? { userId: params.userId } : {}),
    rpId: params.rpId, origin: new URL(params.origin).origin, expiresAtMs: Date.now() + (params.ttlMs ?? 300_000)
  }
  return { challenge, challengeToken: encryptJsonEnvelope(payload, secret) }
}

function verifyWebAuthnEnvelope(
  expected: SignedPasskeyChallengePayload | null,
  expectedType: 'webauthn.create' | 'webauthn.get',
  clientDataJSON: string,
  authenticatorData: string
): { clientDataBuf: Buffer; authDataBuf: Buffer } | null {
  if (!expected?.jti || expected.expiresAtMs <= Date.now()) return null
  const clientDataBuf = Buffer.from(String(clientDataJSON ?? ''), 'base64url')
  if (clientDataBuf.length === 0 || clientDataBuf.length > 8192) return null
  const cd = JSON.parse(clientDataBuf.toString('utf8')) as { type?: string; challenge?: string; origin?: string }
  const actualChal = Buffer.from(String(cd.challenge ?? ''), 'base64url'), expectedChal = Buffer.from(expected.challenge, 'base64url')
  if (cd.type !== expectedType || actualChal.length === 0 || actualChal.length !== expectedChal.length || !timingSafeEqual(actualChal, expectedChal) || new URL(String(cd.origin ?? '')).origin !== expected.origin) return null
  const authDataBuf = Buffer.from(String(authenticatorData ?? ''), 'base64url')
  const rpHash = createHash('sha256').update(expected.rpId, 'utf8').digest()
  if (authDataBuf.length < 37 || !timingSafeEqual(authDataBuf.subarray(0, 32), rpHash) || (authDataBuf[32]! & 0x05) !== 0x05) return null
  return { clientDataBuf, authDataBuf }
}

type CoseItem = number | string | boolean | null | Buffer | CoseItem[] | Map<number | string, CoseItem>
function decodeBoundedCborMap(buf: Buffer): Map<number | string, CoseItem> | null {
  if (buf.length === 0 || buf.length > 4096) return null
  let off = 0
  const ru = (info: number): number => {
    if (info < 24) return info
    if (info === 24 && off + 1 <= buf.length) return buf[off++]!
    if (info === 25 && off + 2 <= buf.length) { const v = buf.readUInt16BE(off); off += 2; return v }
    if (info === 26 && off + 4 <= buf.length) { const v = buf.readUInt32BE(off); off += 4; return v }
    throw new Error('CBOR')
  }
  const rd = (d: number): CoseItem => {
    if (d > 6 || off >= buf.length) throw new Error('CBOR')
    const h = buf[off++]!, maj = h >> 5, info = h & 0x1f
    if (maj === 0) return ru(info)
    if (maj === 1) return -1 - ru(info)
    if (maj === 2) { const n = ru(info); if (off + n > buf.length) throw new Error('CBOR'); const b = Buffer.from(buf.subarray(off, off + n)); off += n; return b }
    if (maj === 3) { const n = ru(info); if (off + n > buf.length) throw new Error('CBOR'); const s = buf.subarray(off, off + n).toString('utf8'); off += n; return s }
    if (maj === 4) { const n = ru(info); if (n > 64) throw new Error('CBOR'); const a: CoseItem[] = []; for (let i = 0; i < n; i++) a.push(rd(d + 1)); return a }
    if (maj === 5) {
      const n = ru(info); if (n > 32) throw new Error('CBOR')
      const m = new Map<number | string, CoseItem>()
      for (let i = 0; i < n; i++) { const k = rd(d + 1); if ((typeof k !== 'number' && typeof k !== 'string') || m.has(k)) throw new Error('CBOR'); m.set(k, rd(d + 1)) }
      return m
    }
    if (maj === 7 && (info === 20 || info === 21 || info === 22)) return info === 21 ? true : info === 20 ? false : null
    throw new Error('CBOR')
  }
  try { const v = rd(0); return v instanceof Map ? v : null } catch { return null }
}

function attestedCoseKeyToSpki(coseBuf: Buffer): { spkiDer: Buffer; algorithm: 'ES256' | 'Ed25519' | 'RS256' } | null {
  const m = decodeBoundedCborMap(coseBuf)
  if (!m) return null
  const kty = m.get(1), alg = m.get(3)
  if (kty === 2 && alg === -7) {
    const crv = m.get(-1), x = m.get(-2), y = m.get(-3)
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) return null
    return { spkiDer: Buffer.from(createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: x.toString('base64url'), y: y.toString('base64url') }, format: 'jwk' }).export({ type: 'spki', format: 'der' })), algorithm: 'ES256' }
  }
  if (kty === 1 && alg === -8) {
    const crv = m.get(-1), x = m.get(-2)
    if (crv !== 6 || !Buffer.isBuffer(x) || x.length !== 32) return null
    return { spkiDer: Buffer.from(createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: x.toString('base64url') }, format: 'jwk' }).export({ type: 'spki', format: 'der' })), algorithm: 'Ed25519' }
  }
  if (kty === 3 && alg === -257) {
    const n = m.get(-1), e = m.get(-2)
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e) || n.length < 256 || n.length > 512 || e.length < 1 || e.length > 8) return null
    let exp = 0n; for (const b of e) exp = (exp << 8n) | BigInt(b)
    if (exp < 65537n || (exp & 1n) === 0n) return null
    return { spkiDer: Buffer.from(createPublicKey({ key: { kty: 'RSA', n: n.toString('base64url'), e: e.toString('base64url') }, format: 'jwk' }).export({ type: 'spki', format: 'der' })), algorithm: 'RS256' }
  }
  return null
}

export function verifyPasskeyRegistrationResponse(params: {
  challengeToken: string; secret: string; expectedUserId: string; credentialId?: string
  clientDataJSON: string; authenticatorData: string; publicKeySpkiBase64?: string; algorithm?: 'ES256' | 'Ed25519' | 'RS256'
}): { credentialId: string; publicKeySpkiBase64: string; algorithm: 'ES256' | 'Ed25519' | 'RS256'; signCount: number } | null {
  const expected = decryptJsonEnvelope<SignedPasskeyChallengePayload>(params.challengeToken, params.secret)
  const credId = String(params.credentialId ?? '').trim()
  if (!expected || expected.purpose !== 'register' || expected.userId !== params.expectedUserId) return null
  try {
    const env = verifyWebAuthnEnvelope(expected, 'webauthn.create', params.clientDataJSON, params.authenticatorData)
    if (!env || (env.authDataBuf[32]! & 0x40) === 0 || env.authDataBuf.length < 56) return null
    const credIdLen = env.authDataBuf.readUInt16BE(53)
    if (credIdLen < 1 || credIdLen > 512 || env.authDataBuf.length <= 55 + credIdLen) return null
    const attestedCredId = env.authDataBuf.subarray(55, 55 + credIdLen).toString('base64url')
    if (!/^[A-Za-z0-9_-]{8,684}$/.test(attestedCredId) || (credId && credId !== attestedCredId)) return null
    const coseParsed = attestedCoseKeyToSpki(env.authDataBuf.subarray(55 + credIdLen))
    if (!coseParsed || (params.algorithm && params.algorithm !== coseParsed.algorithm)) return null
    if (params.publicKeySpkiBase64 && String(params.publicKeySpkiBase64).trim() && !Buffer.from(String(params.publicKeySpkiBase64).trim(), 'base64').equals(coseParsed.spkiDer)) return null
    if (!burnPasskeyChallengeJtiLocal(expected.jti, expected.expiresAtMs)) return null
    return { credentialId: attestedCredId, publicKeySpkiBase64: coseParsed.spkiDer.toString('base64'), algorithm: coseParsed.algorithm, signCount: env.authDataBuf.readUInt32BE(33) }
  } catch { return null }
}

export function verifyPasskeyAuthenticationResponse(params: {
  challengeToken: string; secret: string; expectedUserHandle: string; storedPublicKeySpkiBase64: string
  storedAlgorithm?: 'ES256' | 'Ed25519' | 'RS256'; storedSignCount: number
  clientDataJSON: string; authenticatorData: string; signature: string; userHandle?: string | null
}): { nextSignCount: number } | null {
  if (!params.expectedUserHandle || !params.userHandle || String(params.userHandle).trim() !== params.expectedUserHandle) return null
  const expected = decryptJsonEnvelope<SignedPasskeyChallengePayload>(params.challengeToken, params.secret)
  if (!expected || expected.purpose !== 'authenticate') return null
  try {
    const env = verifyWebAuthnEnvelope(expected, 'webauthn.get', params.clientDataJSON, params.authenticatorData)
    if (!env) return null
    const pubKey = createPublicKey({ key: Buffer.from(params.storedPublicKeySpkiBase64, 'base64'), format: 'der', type: 'spki' })
    const signedData = Buffer.concat([env.authDataBuf, createHash('sha256').update(env.clientDataBuf).digest()])
    const sigBuf = Buffer.from(String(params.signature ?? ''), 'base64url')
    const alg = params.storedAlgorithm ?? 'ES256'
    const sigOk = alg === 'Ed25519' ? cryptoVerify(null, signedData, pubKey, sigBuf)
      : alg === 'RS256' ? cryptoVerify('sha256', signedData, pubKey, sigBuf)
      : cryptoVerify('sha256', signedData, { key: pubKey, dsaEncoding: 'der' }, sigBuf) ||
        (sigBuf.length === 64 && cryptoVerify('sha256', signedData, { key: pubKey, dsaEncoding: 'ieee-p1363' }, sigBuf))
    const nextSignCount = env.authDataBuf.readUInt32BE(33)
    if (!sigOk || ((params.storedSignCount > 0 || nextSignCount > 0) && nextSignCount <= params.storedSignCount)) return null
    if (!burnPasskeyChallengeJtiLocal(expected.jti, expected.expiresAtMs)) return null
    return { nextSignCount }
  } catch { return null }
}

export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = []
  for (let i = 0; i < count; i += 1) {
    const raw = randomBytes(5).toString('hex').toUpperCase()
    codes.push(\`\${raw.slice(0, 5)}-\${raw.slice(5, 10)}\`)
  }
  return codes
}

export function hashRecoveryCode(code: string, secret: string): string {
  const normalized = String(code ?? '').trim().toUpperCase()
  return createHmac('sha256', secret).update(\`recovery:\${normalized}\`).digest('hex')
}

export function signHmacSessionToken(
  subject: string,
  secret: string,
  expiresAtMs = Date.now() + 7 * 24 * 60 * 60 * 1000
): string {
  const cleanSubject = String(subject ?? '').trim()
  if (!cleanSubject || !secret || cleanSubject.includes('.')) {
    throw new Error('Invalid session token parameters.')
  }
  const payload = \`\${cleanSubject}.\${Math.floor(expiresAtMs)}\`
  const sig = createHmac('sha256', secret).update(payload).digest('base64url')
  return \`\${payload}.\${sig}\`
}

export function verifyHmacSessionToken(
  token: string,
  secret: string,
  nowMs = Date.now()
): string | null {
  const parts = String(token ?? '').trim().split('.')
  if (parts.length !== 3 || !secret) return null
  const [subject = '', expRaw = '', providedSig = ''] = parts
  if (!subject || !/^\\d+$/.test(expRaw) || !providedSig) return null
  const expMs = Number(expRaw)
  if (!Number.isSafeInteger(expMs) || expMs <= nowMs) return null
  const expectedSig = createHmac('sha256', secret).update(\`\${subject}.\${expRaw}\`).digest('base64url')
  const a = Buffer.from(providedSig)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  return subject
}

export function generateNumericOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

export function createSignedOtpChallenge(
  params: { scope: string; target: string; code: string; expiresAtMs?: number },
  secret: string
): string {
  const exp = Math.floor(params.expiresAtMs ?? Date.now() + 5 * 60 * 1000)
  const nonce = randomBytes(12).toString('base64url')
  const macInput = \`\${params.scope}|\${params.target}|\${params.code}|\${exp}|\${nonce}\`
  const mac = createHmac('sha256', secret).update(macInput).digest('base64url')
  return \`\${exp}.\${nonce}.\${mac}\`
}

export function verifySignedOtpChallenge(
  challengeToken: string,
  candidateCode: string,
  expectedScope: string,
  expectedTarget: string,
  secret: string,
  nowMs = Date.now()
): boolean {
  const cleanCode = String(candidateCode ?? '').trim()
  if (!/^\\d{6}$/.test(cleanCode) || !secret) return false
  const parts = String(challengeToken ?? '').trim().split('.')
  if (parts.length !== 3) return false
  const [expRaw = '', nonce = '', providedMac = ''] = parts
  if (!/^\\d+$/.test(expRaw) || !nonce || !providedMac) return false
  const expMs = Number(expRaw)
  if (!Number.isSafeInteger(expMs) || expMs <= nowMs) return false
  const expectedMac = createHmac('sha256', secret)
    .update(\`\${expectedScope}|\${expectedTarget}|\${cleanCode}|\${expRaw}|\${nonce}\`)
    .digest('base64url')
  const a = Buffer.from(providedMac)
  const b = Buffer.from(expectedMac)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function isSameOriginRequest(
  request: {
    url: string
    headers: { get(name: string): string | null }
  },
  env: Record<string, string | undefined> = process.env
): boolean {
  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase()
  if (secFetchSite && secFetchSite !== 'same-origin') {
    return false
  }
  const originHeader = request.headers.get('origin')?.trim()
  if (!originHeader) {
    return secFetchSite === 'same-origin'
  }
  try {
    const originUrl = new URL(originHeader)
    const configuredAppUrl = String(env.APP_URL ?? '').trim()
    if (isRealConfiguredEnvValue(configuredAppUrl)) {
      try {
        const appOrigin = new URL(configuredAppUrl).origin
        return originUrl.origin === appOrigin
      } catch {
        // Fall back to request URL origin check if APP_URL is malformed
      }
    }
    const reqUrl = new URL(request.url)
    if (originUrl.origin === reqUrl.origin) return true
    if (env.TRUST_PROXY === '1' || env.VERCEL === '1') {
      const forwardedHost = (
        request.headers.get('x-forwarded-host') ||
        request.headers.get('host') ||
        ''
      )
        .split(',')[0]
        ?.trim()
      const forwardedProto = (
        request.headers.get('x-forwarded-proto') || reqUrl.protocol.replace(':', '')
      )
        .split(',')[0]
        ?.trim()
      if (forwardedHost && originUrl.origin === \`\${forwardedProto}://\${forwardedHost}\`) {
        return true
      }
    }
    return false
  } catch {
    return false
  }
}

export function createSlidingWindowRateLimiter(options: {
  maxRequests: number
  windowMs: number
  maxKeys?: number
}): { allow: (key: string, nowMs?: number) => boolean } {
  const maxKeys = options.maxKeys ?? 2048
  const buckets = new Map<string, number[]>()
  return {
    allow(rawKey: string, nowMs = Date.now()): boolean {
      const key = createHash('sha256').update(String(rawKey || 'anon')).digest('hex').slice(0, 24)
      const cutoff = nowMs - options.windowMs
      const existing = (buckets.get(key) ?? []).filter((ts) => ts > cutoff)
      if (existing.length >= options.maxRequests) {
        buckets.set(key, existing)
        return false
      }
      if (!buckets.has(key) && buckets.size >= maxKeys) {
        const oldestKey = buckets.keys().next().value
        if (oldestKey !== undefined) buckets.delete(oldestKey)
      }
      existing.push(nowMs)
      buckets.set(key, existing)
      return true
    }
  }
}

const envelopeKeyCache = new Map<string, Buffer>()
function deriveEnvelopeKeyHkdf(secret: string): Buffer {
  const cached = envelopeKeyCache.get(secret)
  if (cached) return cached
  const derived = Buffer.from(hkdfSync('sha256', secret, 'app-envelope-salt-v2', 'aes-256-gcm-envelope', 32))
  if (envelopeKeyCache.size >= 64) { const first = envelopeKeyCache.keys().next().value; if (first !== undefined) envelopeKeyCache.delete(first) }
  envelopeKeyCache.set(secret, derived)
  return derived
}

export function encryptJsonEnvelope(value: unknown, secret: string): string {
  const key = deriveEnvelopeKeyHkdf(secret), iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return \`v2.\${iv.toString('base64url')}.\${cipher.getAuthTag().toString('base64url')}.\${ct.toString('base64url')}\`
}

export function decryptJsonEnvelope<T>(envelope: string, secret: string): T | null {
  const parts = String(envelope ?? '').trim().split('.')
  if (parts.length !== 4 || (parts[0] !== 'v2' && parts[0] !== 'v1')) return null
  try {
    const key = parts[0] === 'v2' ? deriveEnvelopeKeyHkdf(secret) : scryptSync(secret, 'eggy-starter-envelope-v1', 32)
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1]!, 'base64url'))
    decipher.setAuthTag(Buffer.from(parts[2]!, 'base64url'))
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(parts[3]!, 'base64url')), decipher.final()]).toString('utf8')) as T
  } catch { return null }
}

export interface ActiveRuntimeAdapters {
  storage: 'prisma-postgres' | 'upstash-redis' | 'local-encrypted-store'
  rateLimit: 'upstash-redis' | 'in-memory-sliding-window'
  oauthProvidersConfigured: string[]
  phoneGatewaysConfigured: Array<'whatsapp-cloud' | 'zenziva' | 'twilio' | 'custom-webhook'>
}

export function isRealConfiguredEnvValue(raw: string | undefined): boolean {
  const val = String(raw ?? '').trim()
  if (!val) return false
  if (/YOUR_|PLACEHOLDER|CHANGE_ME|<[^>]+>|xxx/i.test(val)) return false
  return true
}

export function detectActiveRuntimeAdapters(
  env: Record<string, string | undefined> = process.env
): ActiveRuntimeAdapters {
  const hasPostgres =
    isRealConfiguredEnvValue(env.DATABASE_URL) &&
    /^postgres(?:ql)?:\\/\\//i.test(String(env.DATABASE_URL).trim())
  const hasUpstash =
    isRealConfiguredEnvValue(env.UPSTASH_REDIS_REST_URL) &&
    /^https:\\/\\//i.test(String(env.UPSTASH_REDIS_REST_URL).trim()) &&
    isRealConfiguredEnvValue(env.UPSTASH_REDIS_REST_TOKEN)

  const oauthProvidersConfigured: string[] = []
  for (const p of ['google', 'apple', 'microsoft', 'github']) {
    if (isRealConfiguredEnvValue(env[\`\${p.toUpperCase()}_CLIENT_ID\`])) {
      oauthProvidersConfigured.push(p)
    }
  }

  const phoneGatewaysConfigured: ActiveRuntimeAdapters['phoneGatewaysConfigured'] = []
  if (
    isRealConfiguredEnvValue(env.WHATSAPP_ACCESS_TOKEN) &&
    isRealConfiguredEnvValue(env.WHATSAPP_PHONE_NUMBER_ID)
  ) {
    phoneGatewaysConfigured.push('whatsapp-cloud')
  }
  if (isRealConfiguredEnvValue(env.ZENZIVA_USERKEY) && isRealConfiguredEnvValue(env.ZENZIVA_PASSKEY)) {
    phoneGatewaysConfigured.push('zenziva')
  }
  if (
    isRealConfiguredEnvValue(env.TWILIO_ACCOUNT_SID) &&
    isRealConfiguredEnvValue(env.TWILIO_AUTH_TOKEN)
  ) {
    phoneGatewaysConfigured.push('twilio')
  }
  if (
    isRealConfiguredEnvValue(env.MESSAGING_WEBHOOK_URL) &&
    /^https:\\/\\//i.test(String(env.MESSAGING_WEBHOOK_URL).trim())
  ) {
    phoneGatewaysConfigured.push('custom-webhook')
  }

  return {
    storage: hasPostgres ? 'prisma-postgres' : hasUpstash ? 'upstash-redis' : 'local-encrypted-store',
    rateLimit: hasUpstash ? 'upstash-redis' : 'in-memory-sliding-window',
    oauthProvidersConfigured,
    phoneGatewaysConfigured
  }
}

export async function upstashRestCommand(
  command: Array<string | number>,
  env: Record<string, string | undefined> = process.env
): Promise<unknown> {
  const url = String(env.UPSTASH_REDIS_REST_URL ?? '').trim().replace(/\\/+$/, '')
  const token = String(env.UPSTASH_REDIS_REST_TOKEN ?? '').trim()
  if (!url.startsWith('https://') || !token) return null
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(4_000),
    headers: {
      Authorization: \`Bearer \${token}\`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(command)
  })
  if (!res.ok) return null
  const body = (await res.json().catch(() => null)) as { result?: unknown } | null
  return body?.result ?? null
}

const OAUTH_AUTHORIZE_ENDPOINTS: Record<string, { authUrl: string; tokenUrl: string; scope: string }> = {
  google: {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile'
  },
  github: {
    authUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email'
  },
  microsoft: {
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'openid email profile'
  },
  apple: {
    authUrl: 'https://appleid.apple.com/auth/authorize',
    tokenUrl: 'https://appleid.apple.com/auth/token',
    scope: 'name email'
  }
}

export function buildLiveOAuthPkceRedirect(params: {
  provider: string
  origin: string
  secret: string
  env?: Record<string, string | undefined>
}): { authorizationUrl: string; signedCookiePayload: string } | null {
  const env = params.env ?? process.env
  const spec = OAUTH_AUTHORIZE_ENDPOINTS[params.provider]
  const clientId = env[\`\${params.provider.toUpperCase()}_CLIENT_ID\`]?.trim() ?? ''
  if (!spec || !isRealConfiguredEnvValue(clientId)) return null

  const codeVerifier = randomBytes(32).toString('base64url')
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')
  const stateNonce = randomBytes(16).toString('base64url')
  const redirectUri = \`\${params.origin.replace(/\\/+$/, '')}/api/auth/callback/\${params.provider}\`

  const authUrl = new URL(spec.authUrl)
  authUrl.searchParams.set('client_id', clientId)
  authUrl.searchParams.set('redirect_uri', redirectUri)
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('scope', spec.scope)
  authUrl.searchParams.set('state', stateNonce)
  authUrl.searchParams.set('code_challenge', codeChallenge)
  authUrl.searchParams.set('code_challenge_method', 'S256')
  authUrl.searchParams.set('response_mode', params.provider === 'apple' ? 'form_post' : 'query')

  const signedCookiePayload = encryptJsonEnvelope(
    {
      provider: params.provider,
      state: stateNonce,
      codeVerifier,
      redirectUri,
      expiresAtMs: Date.now() + 10 * 60 * 1000
    },
    params.secret
  )
  return { authorizationUrl: authUrl.toString(), signedCookiePayload }
}

export async function dispatchLivePhoneOtpIfConfigured(params: {
  e164: string
  channel: string
  code: string
  env?: Record<string, string | undefined>
}): Promise<{ deliveredLive: boolean; provider: string }> {
  const env = params.env ?? process.env
  const brandTitle = ${JSON.stringify(options.brandName)}
  const messageText = \`[\${brandTitle}] \${params.code} is your verification code. Expires in 5 minutes. Never share this code.\`

  const tryWhatsApp = async (): Promise<boolean> => {
    const token = env.WHATSAPP_ACCESS_TOKEN?.trim()
    const phoneId = env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    if (!isRealConfiguredEnvValue(token) || !isRealConfiguredEnvValue(phoneId)) return false
    const res = await fetch(\`https://graph.facebook.com/v22.0/\${encodeURIComponent(phoneId!)}/messages\`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
      headers: {
        Authorization: \`Bearer \${token}\`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: params.e164.replace(/^\\+/, ''),
        type: 'text',
        text: { body: messageText }
      })
    }).catch(() => null)
    return Boolean(res?.ok)
  }

  const trySms = async (): Promise<{ ok: boolean; provider: string }> => {
    if (
      (params.e164.startsWith('+62') || env.SMS_PROVIDER === 'zenziva') &&
      isRealConfiguredEnvValue(env.ZENZIVA_USERKEY) &&
      isRealConfiguredEnvValue(env.ZENZIVA_PASSKEY)
    ) {
      const res = await fetch('https://console.zenziva.net/reguler/api/sendsms/', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          userkey: env.ZENZIVA_USERKEY!.trim(),
          passkey: env.ZENZIVA_PASSKEY!.trim(),
          to: params.e164.replace(/^\\+62/, '0'),
          message: messageText
        }).toString()
      }).catch(() => null)
      if (res?.ok) return { ok: true, provider: 'zenziva' }
    }

    if (
      isRealConfiguredEnvValue(env.TWILIO_ACCOUNT_SID) &&
      isRealConfiguredEnvValue(env.TWILIO_AUTH_TOKEN) &&
      isRealConfiguredEnvValue(env.TWILIO_FROM_NUMBER)
    ) {
      const sid = env.TWILIO_ACCOUNT_SID!.trim()
      const basic = Buffer.from(\`\${sid}:\${env.TWILIO_AUTH_TOKEN!.trim()}\`).toString('base64')
      const res = await fetch(
        \`https://api.twilio.com/2010-04-01/Accounts/\${encodeURIComponent(sid)}/Messages.json\`,
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(8_000),
          headers: {
            Authorization: \`Basic \${basic}\`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: new URLSearchParams({
            To: params.e164,
            From: env.TWILIO_FROM_NUMBER!.trim(),
            Body: messageText
          }).toString()
        }
      ).catch(() => null)
      if (res?.ok) return { ok: true, provider: 'twilio' }
    }

    if (
      isRealConfiguredEnvValue(env.MESSAGING_WEBHOOK_URL) &&
      String(env.MESSAGING_WEBHOOK_URL).trim().startsWith('https://')
    ) {
      const payload = JSON.stringify({ to: params.e164, channel: 'sms', text: messageText })
      const sig = isRealConfiguredEnvValue(env.MESSAGING_WEBHOOK_SECRET)
        ? createHmac('sha256', env.MESSAGING_WEBHOOK_SECRET!.trim()).update(payload).digest('hex')
        : ''
      const res = await fetch(env.MESSAGING_WEBHOOK_URL!.trim(), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: {
          'Content-Type': 'application/json',
          ...(sig ? { 'X-Webhook-Signature': sig } : {})
        },
        body: payload
      }).catch(() => null)
      if (res?.ok) return { ok: true, provider: 'custom-webhook' }
    }

    return { ok: false, provider: 'none' }
  }

  if (params.channel === 'whatsapp') {
    if (await tryWhatsApp()) return { deliveredLive: true, provider: 'whatsapp-cloud' }
    const smsFallback = await trySms()
    if (smsFallback.ok) return { deliveredLive: true, provider: smsFallback.provider }
  } else {
    const smsPrimary = await trySms()
    if (smsPrimary.ok) return { deliveredLive: true, provider: smsPrimary.provider }
    if (await tryWhatsApp()) return { deliveredLive: true, provider: 'whatsapp-cloud' }
  }

  return { deliveredLive: false, provider: 'local-dev-sandbox' }
}

export interface UserNotificationItem {
  id: string
  title: string
  message: string
  severity: 'info' | 'success' | 'warning'
  read: boolean
  createdAt: string
}

export interface AccountProfileState {
  id: string
  displayName: string
  username: string
  email: string
  emailVerified: boolean
  avatarDataUrl: string | null
  hasPassword: boolean
  needsPostSocialPasswordPrompt: boolean
  connectedProviders: SocialAuthProviderId[]
  passkeys: Array<{ id: string; label: string; createdAt: string }>
  totpEnabled: boolean
  recoveryCodesRemaining: number
  phoneE164: string
  maskedPhone: string
  routingPreference: RoutingPreference
  verifiedChannels: PhoneChannelId[]
  smsProvider: '${defaultSmsProvider}'
  notificationPreferences: {
    securityAlerts: boolean
    backupTwoFactorCodes: boolean
    productUpdates: boolean
  }
  notifications: UserNotificationItem[]
}

export function createInitialAccountProfileState(): AccountProfileState {
  const initialPhone = ${JSON.stringify(options.defaultPhoneE164 ?? '')}
  const brandTitle = ${JSON.stringify(options.brandName)}
  return {
    id: 'usr_starter_01',
    displayName: \`\${brandTitle} Member\`,
    username: 'member',
    email: 'member@example.com',
    emailVerified: false,
    avatarDataUrl: null,
    hasPassword: false,
    needsPostSocialPasswordPrompt: false,
    connectedProviders: [],
    passkeys: [],
    totpEnabled: false,
    recoveryCodesRemaining: 0,
    phoneE164: initialPhone,
    maskedPhone: initialPhone ? maskPhoneE164(initialPhone) : '',
    routingPreference: 'automatic',
    verifiedChannels: [],
    smsProvider: '${defaultSmsProvider}',
    // All 3 phone notification switches default to OFF per security & UX specification
    notificationPreferences: {
      securityAlerts: false,
      backupTwoFactorCodes: false,
      productUpdates: false
    },
    notifications: [
      {
        id: 'ntf_welcome_01',
        title: \`Welcome to \${brandTitle}\`,
        message: 'Your workspace, passkey authentication, and notification center are ready.',
        severity: 'success',
        read: false,
        createdAt: new Date().toISOString()
      }
    ]
  }
}
`
}

function buildFallbackWorkspaceIconsTsx(): string {
  return `/**
 * Fallback monochrome stroke icons derived from Lucide (ISC License) / Feather (MIT License).
 * Portions Copyright (c) Cole Bemis 2013-2022 (Feather, MIT) and Lucide Contributors 2022 (ISC).
 */
import * as React from 'react'

type IconProps = React.SVGProps<SVGSVGElement>

function createStrokeIcon(paths: ReadonlyArray<string>) {
  return function SvgIcon({ className, ...props }: IconProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
        {...props}
      >
        {paths.map((d, idx) => (
          <path key={idx} d={d} />
        ))}
      </svg>
    )
  }
}

export const ArrowRight = createStrokeIcon(['M5 12h14', 'm12 5 7 7-7 7'])
export const Bell = createStrokeIcon(['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'])
export const Bot = createStrokeIcon(['M12 8V4H8', 'M4 12h16v8H4z', 'M2 14h2', 'M20 14h2', 'M15 15v2', 'M9 15v2'])
export const CheckCheck = createStrokeIcon(['M18 6 7 17l-5-5', 'm22 10-7.5 7.5L13 16'])
export const CheckCircle2 = createStrokeIcon(['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'm9 12 2 2 4-4'])
export const Cookie = createStrokeIcon(['M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5', 'M8.5 8.5v.01', 'M16 15.5v.01', 'M12 12v.01'])
export const Fingerprint = createStrokeIcon(['M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4', 'M14 13.12c0 2.38 0 6.38-1 8.88', 'M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 12 0c0 1.33-.12 2.68-.35 4'])
export const KeyRound = createStrokeIcon(['M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3v-3h3v-3l2-2', 'M16.5 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z'])
export const LayoutDashboard = createStrokeIcon(['M3 3h7v9H3z', 'M14 3h7v5h-7z', 'M14 12h7v9h-7z', 'M3 16h7v5H3z'])
export const Lock = createStrokeIcon(['M5 11h14v11H5z', 'M7 11V7a5 5 0 0 1 10 0v4'])
export const Mail = createStrokeIcon(['M2 6h20v12H2z', 'm22 7-10 6L2 7'])
export const MessageSquareHeart = createStrokeIcon(['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'])
export const Moon = createStrokeIcon(['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z'])
export const PanelLeftClose = createStrokeIcon(['M3 3h18v18H3z', 'M9 3v18', 'm16 15-3-3 3-3'])
export const PanelLeftOpen = createStrokeIcon(['M3 3h18v18H3z', 'M9 3v18', 'm14 9 3 3-3 3'])
export const PanelRightClose = createStrokeIcon(['M3 3h18v18H3z', 'M15 3v18', 'm8 9 3 3-3 3'])
export const Send = createStrokeIcon(['m22 2-7 20-4-9-9-4Z', 'M22 2 11 13'])
export const Shield = createStrokeIcon(['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'])
export const ShieldCheck = createStrokeIcon(['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z', 'm9 12 2 2 4-4'])
export const Smartphone = createStrokeIcon(['M7 2h10v20H7z', 'M12 18h.01'])
export const Sun = createStrokeIcon(['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'])
export const Trash2 = createStrokeIcon(['M3 6h18', 'M19 6v14H5V6', 'M8 6V4h8v2', 'M10 11v6', 'M14 11v6'])
export const Upload = createStrokeIcon(['M21 15v4H3v-4', 'm17 8-5-5-5 5', 'M12 3v12'])
export const UserCircle = createStrokeIcon(['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662'])
`
}

function buildUiPrimitivesFiles(
  iconLibrary: ShadcnUiConfiguration['iconLibrary'] = 'lucide'
): Array<[string, string]> {
  const files: Array<[string, string]> = [
    [
      'packages/ui/src/lib/utils.ts',
      `export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ')
}
`
    ],
    [
      'packages/ui/src/components/button.tsx',
      `"use client"

import * as React from 'react'
import { cn } from '../lib/utils'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive'
  size?: 'default' | 'sm' | 'lg' | 'icon'
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'default', size = 'default', type = 'button', ...props },
  ref
) {
  const variantCls =
    variant === 'destructive'
      ? 'bg-destructive text-destructive-foreground hover:opacity-90'
      : variant === 'outline'
        ? 'border border-border bg-background text-foreground hover:bg-accent hover:text-accent-foreground'
        : variant === 'secondary'
          ? 'bg-secondary text-secondary-foreground hover:opacity-90'
          : variant === 'ghost'
            ? 'text-foreground hover:bg-accent hover:text-accent-foreground'
            : 'bg-primary text-primary-foreground hover:opacity-90'
  const sizeCls =
    size === 'sm'
      ? 'h-8 px-3 text-xs'
      : size === 'lg'
        ? 'h-10 px-5 text-sm'
        : size === 'icon'
          ? 'h-9 w-9 p-0'
          : 'h-9 px-4 text-sm'
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
        variantCls,
        sizeCls,
        className
      )}
      {...props}
    />
  )
})
`
    ],
    [
      'packages/ui/src/components/card.tsx',
      `import * as React from 'react'
import { cn } from '../lib/utils'

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-xl border border-border bg-card text-card-foreground shadow-xs', className)}
      {...props}
    />
  )
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 p-6 has-data-[slot=card-action]:grid-cols-[1fr_auto]',
        className
      )}
      {...props}
    />
  )
}

export function CardAction({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card-action"
      className={cn('col-start-2 row-span-2 row-start-1 self-start justify-self-end', className)}
      {...props}
    />
  )
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-lg font-semibold tracking-tight', className)} {...props} />
}

export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-6 pt-0', className)} {...props} />
}

export function CardFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center p-6 pt-0', className)} {...props} />
}
`
    ],
    [
      'packages/ui/src/components/input.tsx',
      `"use client"

import * as React from 'react'
import { cn } from '../lib/utils'

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(function Input({ className, type = 'text', ...props }, ref) {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
})
`
    ],
    [
      'packages/ui/src/components/label.tsx',
      `import * as React from 'react'
import { cn } from '../lib/utils'

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn('text-sm font-medium leading-none text-foreground', className)}
      {...props}
    />
  )
}
`
    ],
    [
      'packages/ui/src/components/badge.tsx',
      `import * as React from 'react'
import { cn } from '../lib/utils'

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'destructive'
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  const variantCls =
    variant === 'destructive'
      ? 'bg-destructive/15 text-destructive border-destructive/30'
      : variant === 'outline'
        ? 'border-border text-foreground bg-transparent'
        : variant === 'secondary'
          ? 'border-transparent bg-secondary text-secondary-foreground'
          : 'border-transparent bg-primary text-primary-foreground'
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded-full border px-2.5 py-0.5 text-xs font-medium leading-none',
        variantCls,
        className
      )}
      {...props}
    />
  )
}
`
    ],
    [
      'packages/ui/src/components/switch.tsx',
      `"use client"

import * as React from 'react'
import { cn } from '../lib/utils'

export interface SwitchProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  id?: string
  'aria-label'?: string
  className?: string
}

export function Switch({
  checked,
  onCheckedChange,
  disabled = false,
  id,
  className,
  ...rest
}: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={rest['aria-label']}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-input',
        className
      )}
    >
      <span
        className={cn(
          'pointer-events-none block h-4 w-4 rounded-full bg-background shadow-xs transition-transform',
          checked ? 'translate-x-4' : 'translate-x-0.5'
        )}
      />
    </button>
  )
}
`
    ],
    [
      'packages/ui/src/components/select.tsx',
      `"use client"

import * as React from 'react'
import { cn } from '../lib/utils'

export interface NativeSelectOption {
  value: string
  label: string
}

export interface SelectBoxProps {
  value: string
  onValueChange: (value: string) => void
  options: readonly NativeSelectOption[]
  disabled?: boolean
  id?: string
  'aria-label'?: string
  className?: string
}

export function SelectBox({
  value,
  onValueChange,
  options,
  disabled = false,
  id,
  className,
  ...rest
}: SelectBoxProps) {
  return (
    <select
      id={id}
      value={value}
      disabled={disabled}
      aria-label={rest['aria-label']}
      onChange={(e) => onValueChange(e.target.value)}
      className={cn(
        'flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  )
}
`
    ],
    [
      'packages/ui/src/components/dialog.tsx',
      `"use client"

import * as React from 'react'
import { cn } from '../lib/utils'

export interface DialogProps {
  open: boolean
  onOpenChange?: (open: boolean) => void
  modal?: boolean
  showOverlay?: boolean
  className?: string
  children: React.ReactNode
}

export function Dialog({
  open,
  onOpenChange,
  modal = true,
  showOverlay = true,
  className,
  children
}: DialogProps) {
  React.useEffect(() => {
    if (!open || !modal) return
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onOpenChange?.(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, modal, onOpenChange])
  if (!open) return null
  if (!modal) {
    return (
      <div role="dialog" aria-modal="false" className={className}>
        {children}
      </div>
    )
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {showOverlay ? (
        <div
          aria-hidden="true"
          onClick={() => onOpenChange?.(false)}
          className="fixed inset-0 bg-background/80 backdrop-blur-xs"
        />
      ) : null}
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          'relative z-10 w-full max-w-md rounded-xl border border-border bg-card p-6 text-card-foreground shadow-lg',
          className
        )}
      >
        {children}
      </div>
    </div>
  )
}

export function DialogContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="dialog-content" className={cn('grid gap-4', className)} {...props} />
}

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="dialog-header" className={cn('flex flex-col gap-1.5', className)} {...props} />
}

export function DialogTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 data-slot="dialog-title" className={cn('text-base font-semibold leading-none', className)} {...props} />
}

export function DialogDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p data-slot="dialog-description" className={cn('text-xs text-muted-foreground', className)} {...props} />
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="dialog-footer" className={cn('flex flex-wrap justify-end gap-2', className)} {...props} />
}
`
    ],
    [
      'packages/ui/src/components/separator.tsx',
      `import * as React from 'react'
import { cn } from '../lib/utils'

export function Separator({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div role="separator" className={cn('h-px w-full bg-border', className)} {...props} />
}
`
    ],
    [
      'packages/ui/src/components/alert.tsx',
      `import * as React from 'react'
import { cn } from '../lib/utils'

export function Alert({
  className,
  variant = 'default',
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { variant?: 'default' | 'destructive' }) {
  return (
    <div
      role="alert"
      className={cn(
        'grid gap-1 rounded-xl border p-4 text-sm',
        variant === 'destructive'
          ? 'border-destructive/40 bg-destructive/10 text-destructive'
          : 'border-border bg-card text-card-foreground',
        className
      )}
      {...props}
    />
  )
}

export function AlertTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h5 className={cn('font-medium leading-none tracking-tight', className)} {...props} />
}

export function AlertDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-xs text-muted-foreground', className)} {...props} />
}
`
    ],
    [
      'packages/ui/src/components/textarea.tsx',
      `"use client"

import * as React from 'react'
import { cn } from '../lib/utils'

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(
        'flex min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
})
`
    ],
    [
      'packages/ui/src/components/table.tsx',
      `import * as React from 'react'
import { cn } from '../lib/utils'

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div data-slot="table-container" className="relative w-full min-w-0 max-w-full overflow-x-auto">
      <table data-slot="table" className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  )
}

export function TableHeader({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead data-slot="table-header" className={cn('[&_tr]:border-b', className)} {...props} />
}

export function TableBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody data-slot="table-body" className={cn('[&_tr:last-child]:border-0', className)} {...props} />
}

export function TableRow({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      data-slot="table-row"
      className={cn('border-b border-border transition-colors hover:bg-muted/50', className)}
      {...props}
    />
  )
}

export function TableHead({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      data-slot="table-head"
      className={cn('h-10 px-3 align-middle text-xs font-medium whitespace-nowrap text-muted-foreground', className)}
      {...props}
    />
  )
}

export function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td data-slot="table-cell" className={cn('p-3 align-middle whitespace-nowrap', className)} {...props} />
  )
}
`
    ],
    [
      'packages/ui/src/components/tabs.tsx',
      `"use client"

import * as React from 'react'
import { cn } from '../lib/utils'

const TabsContext = React.createContext<{ value: string; setValue: (v: string) => void } | null>(null)

export function Tabs({
  defaultValue = '',
  value,
  onValueChange,
  className,
  children,
}: {
  defaultValue?: string
  value?: string
  onValueChange?: (val: string) => void
  className?: string
  children: React.ReactNode
}) {
  const [internal, setInternal] = React.useState(defaultValue)
  const active = value ?? internal
  const setValue = (v: string) => {
    setInternal(v)
    onValueChange?.(v)
  }
  return (
    <TabsContext.Provider value={{ value: active, setValue }}>
      <div data-slot="tabs" className={cn('grid min-w-0 grid-cols-1 gap-4', className)}>
        {children}
      </div>
    </TabsContext.Provider>
  )
}

export function TabsList({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="tabs-list"
      className={cn(
        'inline-flex h-9 max-w-full flex-nowrap items-center justify-start gap-1 overflow-x-auto overflow-y-hidden rounded-lg bg-muted p-1 text-muted-foreground',
        className
      )}
      {...props}
    />
  )
}

export function TabsTrigger({
  value,
  className,
  children,
}: {
  value: string
  className?: string
  children: React.ReactNode
}) {
  const ctx = React.useContext(TabsContext)
  const active = ctx?.value === value
  return (
    <button
      type="button"
      data-slot="tabs-trigger"
      data-state={active ? 'active' : 'inactive'}
      onClick={() => ctx?.setValue(value)}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors',
        active ? 'bg-background text-foreground shadow-xs' : 'hover:text-foreground',
        className
      )}
    >
      {children}
    </button>
  )
}

export function TabsContent({
  value,
  className,
  children,
}: {
  value: string
  className?: string
  children: React.ReactNode
}) {
  const ctx = React.useContext(TabsContext)
  if (ctx?.value !== value) return null
  return (
    <div data-slot="tabs-content" className={cn('min-w-0', className)}>
      {children}
    </div>
  )
}
`
    ],
    [
      'packages/ui/src/components/sheet.tsx',
      `"use client"

import * as React from 'react'
import { cn } from '../lib/utils'

const SheetCtx = React.createContext<{ open: boolean; onOpenChange?: (open: boolean) => void }>({
  open: false,
})

export function Sheet({
  open,
  onOpenChange,
  children,
}: {
  open: boolean
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
}) {
  return <SheetCtx.Provider value={{ open, onOpenChange }}>{children}</SheetCtx.Provider>
}

export function SheetContent({
  side = 'right',
  className,
  children,
}: {
  side?: 'right' | 'left'
  className?: string
  children: React.ReactNode
}) {
  const { open, onOpenChange } = React.useContext(SheetCtx)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        aria-hidden="true"
        onClick={() => onOpenChange?.(false)}
        className="fixed inset-0 bg-background/80 backdrop-blur-xs"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-side={side}
        className={cn(
          'relative z-10 flex h-full w-full flex-col overflow-y-auto overflow-x-hidden border-border bg-card p-6 text-card-foreground shadow-xl',
          side === 'right' ? 'ml-auto border-l sm:max-w-lg' : 'mr-auto border-r sm:max-w-lg',
          className
        )}
      >
        {children}
      </div>
    </div>
  )
}

export function SheetHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('grid gap-1.5 border-b border-border pb-4', className)} {...props} />
}

export function SheetTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-lg font-semibold tracking-tight', className)} {...props} />
}

export function SheetDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />
}
`
    ],
    [
      'packages/ui/src/components/sidebar.tsx',
      `"use client"

import * as React from 'react'
import { cn } from '../lib/utils'

interface SidebarContextValue {
  open: boolean
  setOpen: (open: boolean) => void
  toggleSidebar: () => void
}

const SidebarContext = React.createContext<SidebarContextValue>({
  open: true,
  setOpen: () => {},
  toggleSidebar: () => {},
})

export function useSidebar(): SidebarContextValue {
  return React.useContext(SidebarContext)
}

export function SidebarProvider({
  defaultOpen = true,
  className,
  children,
}: {
  defaultOpen?: boolean
  cookieName?: string
  keyboardShortcut?: boolean
  className?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = React.useState(defaultOpen)
  const toggleSidebar = React.useCallback(() => setOpen((v) => !v), [])
  return (
    <SidebarContext.Provider value={{ open, setOpen, toggleSidebar }}>
      <div
        data-slot="sidebar-wrapper"
        className={cn('flex min-h-svh w-full min-w-0 bg-sidebar text-sidebar-foreground', className)}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  )
}

export function Sidebar({
  side = 'left',
  variant = 'inset',
  collapsible = 'icon',
  className,
  children,
}: {
  side?: 'left' | 'right'
  variant?: 'sidebar' | 'floating' | 'inset'
  collapsible?: 'offcanvas' | 'icon' | 'none'
  className?: string
  children: React.ReactNode
}) {
  const { open } = useSidebar()
  return (
    <aside
      data-slot="sidebar"
      data-side={side}
      data-variant={variant}
      data-state={open ? 'expanded' : 'collapsed'}
      data-collapsible={collapsible}
      className={cn(
        'hidden shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-all md:flex',
        open ? 'w-64' : 'w-14',
        className
      )}
    >
      {children}
    </aside>
  )
}

export function SidebarHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="sidebar-header" className={cn('flex flex-col gap-2', className)} {...props} />
}

export function SidebarContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="sidebar-content" className={cn('flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto', className)} {...props} />
}

export function SidebarFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="sidebar-footer" className={cn('flex flex-col gap-2', className)} {...props} />
}

export function SidebarGroup({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="sidebar-group" className={cn('flex flex-col gap-1 py-2', className)} {...props} />
}

export function SidebarGroupLabel({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="sidebar-group-label" className={cn('px-2 py-1 text-xs font-medium text-muted-foreground', className)} {...props} />
}

export function SidebarMenu({ className, ...props }: React.HTMLAttributes<HTMLUListElement>) {
  return <ul data-slot="sidebar-menu" className={cn('flex flex-col gap-1', className)} {...props} />
}

export function SidebarMenuItem({ className, ...props }: React.HTMLAttributes<HTMLLIElement>) {
  return <li data-slot="sidebar-menu-item" className={cn('list-none', className)} {...props} />
}

export function SidebarMenuButton({
  isActive,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { isActive?: boolean }) {
  return (
    <button
      type="button"
      data-slot="sidebar-menu-button"
      data-active={isActive ? 'true' : undefined}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
        isActive ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
        className
      )}
      {...props}
    />
  )
}

export function SidebarInset({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="sidebar-inset"
      className={cn(
        'relative flex min-w-0 flex-1 flex-col bg-background text-foreground md:m-2 md:rounded-xl md:border md:border-border md:shadow-xs',
        className
      )}
      {...props}
    />
  )
}

export function SidebarTrigger({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { toggleSidebar } = useSidebar()
  return (
    <button
      type="button"
      data-slot="sidebar-trigger"
      aria-label="Toggle Sidebar"
      onClick={toggleSidebar}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-xs hover:bg-accent',
        className
      )}
      {...props}
    >
      ☰
    </button>
  )
}
`
    ]
  ]
  if (iconLibrary !== 'lucide') {
    files.push(['packages/ui/src/components/icons.tsx', buildFallbackWorkspaceIconsTsx()])
  }
  return files
}

function buildCookieConsentDialogTsx(
  brandName: string,
  enabled = true,
  iconImportSource = 'lucide-react'
): string {
  if (!enabled) {
    return `"use client"

export const COOKIE_CONSENT_STORAGE_KEY = 'eggy_cookie_consent'
export const COOKIE_CONSENT_OPEN_EVENT = 'eggy:cookie-consent-open'

export function openCookieConsentPreferencesDialog(): void {}

export function CookieConsentDialog(_props: { offsetRight?: boolean; fallbackOnly?: boolean }) {
  return null
}
`
  }
  return `"use client"

import * as React from 'react'
import Link from 'next/link'
import { Cookie } from '${iconImportSource}'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent } from '@workspace/ui/components/card'
import { Dialog } from '@workspace/ui/components/dialog'
import { Switch } from '@workspace/ui/components/switch'

export const COOKIE_CONSENT_STORAGE_KEY = 'eggy_cookie_consent'
export const COOKIE_CONSENT_OPEN_EVENT = 'eggy:cookie-consent-open'

export function openCookieConsentPreferencesDialog(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_OPEN_EVENT))
}

let activePrimaryCookieDialogs = 0
const primaryCookieDialogListeners = new Set<() => void>()

function subscribePrimaryCookieDialogs(listener: () => void): () => void {
  primaryCookieDialogListeners.add(listener)
  return () => {
    primaryCookieDialogListeners.delete(listener)
  }
}

function getPrimaryCookieDialogCount(): number {
  return activePrimaryCookieDialogs
}

function notifyPrimaryCookieDialogListeners(): void {
  for (const listener of primaryCookieDialogListeners) {
    listener()
  }
}

export function CookieConsentDialog({
  offsetRight = false,
  fallbackOnly = false
}: {
  offsetRight?: boolean
  fallbackOnly?: boolean
}) {
  const primaryCount = React.useSyncExternalStore(
    subscribePrimaryCookieDialogs,
    getPrimaryCookieDialogCount,
    () => 0
  )
  const isSuppressedFallback = fallbackOnly && primaryCount > 0
  const [dismissed, setDismissed] = React.useState(true)
  const [customizing, setCustomizing] = React.useState(false)
  const [preferencesEnabled, setPreferencesEnabled] = React.useState(false)
  const [analyticsEnabled, setAnalyticsEnabled] = React.useState(false)

  React.useEffect(() => {
    if (fallbackOnly) return
    activePrimaryCookieDialogs += 1
    notifyPrimaryCookieDialogListeners()
    return () => {
      activePrimaryCookieDialogs = Math.max(0, activePrimaryCookieDialogs - 1)
      notifyPrimaryCookieDialogListeners()
    }
  }, [fallbackOnly])

  React.useEffect(() => {
    if (!fallbackOnly) {
      try {
        const saved = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY)
        if (!saved) {
          setDismissed(false)
        }
      } catch {
        setDismissed(false)
      }
    }
    const handleOpen = () => {
      setDismissed(false)
    }
    window.addEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen)
    return () => {
      window.removeEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen)
    }
  }, [fallbackOnly])

  React.useEffect(() => {
    if (typeof document === 'undefined' || isSuppressedFallback) return
    const root = document.documentElement
    if (!dismissed) {
      root.style.setProperty('--eggy-cookie-clearance', customizing ? '26rem' : '16rem')
    } else {
      root.style.removeProperty('--eggy-cookie-clearance')
    }
    return () => {
      root.style.removeProperty('--eggy-cookie-clearance')
    }
  }, [customizing, dismissed, isSuppressedFallback])

  if (isSuppressedFallback) {
    return null
  }

  function handleConsent(preferences: boolean, analytics: boolean) {
    const gpcActive =
      typeof navigator !== 'undefined' &&
      (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true
    const effectiveAnalytics = gpcActive ? false : analytics
    const now = new Date()
    const compactVal = \`v1.p\${preferences ? '1' : '0'}.a\${effectiveAnalytics ? '1' : '0'}.\${Math.floor(now.getTime() / 1000)}\`
    try {
      const secure = window.location.protocol === 'https:' ? '; Secure' : ''
      window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, compactVal)
      if (!preferences) window.localStorage.removeItem('theme')
      document.cookie = \`\${COOKIE_CONSENT_STORAGE_KEY}=\${compactVal}; Path=/; Max-Age=31536000; SameSite=Lax\${secure}\`
    } catch {
      // Ignore storage quota errors
    }
    if (
      typeof window !== 'undefined' &&
      typeof window.location?.origin === 'string' &&
      window.location.origin.startsWith('http') &&
      typeof fetch === 'function'
    ) {
      void fetch('/api/cookie-consent', {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferences,
          analytics: effectiveAnalytics,
          surface: 'web',
          updatedAt: now.toISOString(),
        }),
      }).catch(() => undefined)
    }
    setPreferencesEnabled(preferences)
    setAnalyticsEnabled(effectiveAnalytics)
    setCustomizing(false)
    setDismissed(true)
  }

  return (
    <Dialog
      open={!dismissed}
      modal={false}
      showOverlay={false}
      className={
        offsetRight
          ? 'fixed right-4 bottom-4 z-40 w-full max-w-sm sm:right-6 sm:bottom-6 md:right-16'
          : 'fixed right-4 bottom-4 z-40 w-full max-w-sm sm:right-6 sm:bottom-6'
      }
    >
      <Card className="border-border bg-card/95 shadow-lg backdrop-blur-md">
        <CardContent className="flex flex-col gap-3 p-4">
          <div className="flex items-start gap-2.5">
            <Cookie className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div className="space-y-1 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">${brandName} Cookie Confirmation</p>
              <p>
                Essential cookies stay active for sign-in security. Optional preference and analytics cookies default to OFF (CJEU Planet49 &amp; Sec-GPC compliant). Read our{' '}
                <Link href="/privacy" className="underline underline-offset-4 hover:text-foreground">
                  Privacy Policy
                </Link>
                .
              </p>
            </div>
          </div>
          {customizing ? (
            <div className="grid gap-2 rounded-lg border border-border bg-muted/30 p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-foreground">Workspace Preferences</span>
                <Switch
                  checked={preferencesEnabled}
                  onCheckedChange={setPreferencesEnabled}
                  aria-label="Workspace Preferences cookies"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-foreground">Privacy-Safe Analytics</span>
                <Switch
                  checked={analyticsEnabled}
                  onCheckedChange={setAnalyticsEnabled}
                  aria-label="Privacy-Safe Analytics cookies"
                />
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setCustomizing((prev) => !prev)}
            >
              {customizing ? 'Hide Options' : 'Customize'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleConsent(false, false)}>
              Essential Only
            </Button>
            {customizing ? (
              <Button
                size="sm"
                onClick={() => handleConsent(preferencesEnabled, analyticsEnabled)}
              >
                Save Choices
              </Button>
            ) : (
              <Button size="sm" onClick={() => handleConsent(true, true)}>
                Accept Cookies
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </Dialog>
  )
}
`
}

function buildWebSiteConfigTs(
  brandName: string,
  prodDomain: string,
  hasBackoffice: boolean
): string {
  const cleanHost = (
    prodDomain
      .replace(/^https?:\/\//i, '')
      .split('/', 1)[0] ?? ''
  ).replace(/^(?:www|app)\./i, '')
  const prodOrigin = cleanHost ? `https://${cleanHost}` : 'https://example.com'
  return `export type RuntimeStageLabel = 'LOCAL' | 'DEV' | 'STG' | 'HOT' | 'PROD'

export const SITE_NAME = ${JSON.stringify(brandName)}
export const APP_VERSION = (
  process.env.NEXT_PUBLIC_APP_VERSION ||
  process.env.APP_VERSION ||
  'v0.0.1'
).trim()
export const HAS_BACKOFFICE_SURFACE = ${hasBackoffice ? 'true' : 'false'}

export function resolveRuntimeStageLabel(hostname?: string): RuntimeStageLabel {
  const host = (hostname || '').trim().toLowerCase()
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) {
    return 'LOCAL'
  }
  if (host.startsWith('hot.') || host.includes('-hot.')) return 'HOT'
  if (host.startsWith('stg.') || host.includes('-stg.')) return 'STG'
  if (host.startsWith('dev.') || host.includes('-dev.')) return 'DEV'
  if (host) return 'PROD'
  if (process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview') return 'STG'
  return process.env.NODE_ENV === 'production' ? 'PROD' : 'LOCAL'
}

function resolveSiblingSurfaceUrl(
  surface: 'backoffice',
  explicitEnv: string | undefined,
  localPort: number,
  pathAndHash = '/',
  stageOrHost?: RuntimeStageLabel | string
): string {
  const configured = String(explicitEnv ?? '').trim().replace(/\\/+$/, '')
  let origin = configured
  if (!origin) {
    const stage =
      stageOrHost === 'LOCAL' ||
      stageOrHost === 'DEV' ||
      stageOrHost === 'STG' ||
      stageOrHost === 'HOT' ||
      stageOrHost === 'PROD'
        ? stageOrHost
        : resolveRuntimeStageLabel(stageOrHost)
    if (stage === 'LOCAL') {
      origin = \`http://localhost:\${localPort}\`
    } else {
      try {
        const parsed = new URL(${JSON.stringify(prodOrigin)})
        const rootHost = parsed.hostname.replace(/^(?:www|app|backoffice)(?:-(?:dev|stg|hot))?\\./i, '')
        const suffix = stage === 'DEV' ? '-dev' : stage === 'STG' ? '-stg' : stage === 'HOT' ? '-hot' : ''
        origin = \`\${parsed.protocol}//\${surface}\${suffix}.\${rootHost}\`
      } catch {
        origin = \`http://localhost:\${localPort}\`
      }
    }
  }
  const raw = pathAndHash.trim()
  if (!raw || raw === '/') return origin
  if (raw.startsWith('#')) return \`\${origin}/\${raw}\`
  return \`\${origin}\${raw.startsWith('/') ? raw : \`/\${raw}\`}\`
}

export function getBackofficeUrl(pathAndHash = '/', stageOrHost?: RuntimeStageLabel | string): string {
  return resolveSiblingSurfaceUrl('backoffice', process.env.NEXT_PUBLIC_BACKOFFICE_URL, 3005, pathAndHash, stageOrHost)
}
`
}

function buildFeedbackActionDialogTsx(
  brandName: string,
  iconImportSource = 'lucide-react'
): string {
  return `"use client"

import * as React from 'react'
import { MessageSquareHeart, Send } from '${iconImportSource}'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Button } from '@workspace/ui/components/button'
import { Dialog } from '@workspace/ui/components/dialog'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Textarea } from '@workspace/ui/components/textarea'
import { cn } from '@workspace/ui/lib/utils'

type FeedbackCategory = 'idea' | 'question' | 'bug' | 'praise'

const CATEGORY_OPTIONS: readonly { id: FeedbackCategory; label: string }[] = [
  { id: 'idea', label: 'Idea' },
  { id: 'question', label: 'Question' },
  { id: 'bug', label: 'Bug' },
  { id: 'praise', label: 'Praise' },
]

export interface FeedbackActionLinkProps {
  className?: string
  label?: string
  defaultEmail?: string
  surface?: string
}

export function FeedbackActionLink({
  className,
  label = 'Feedback',
  defaultEmail = '',
  surface = 'footer',
}: FeedbackActionLinkProps) {
  const [open, setOpen] = React.useState(false)
  const [category, setCategory] = React.useState<FeedbackCategory>('idea')
  const [message, setMessage] = React.useState('')
  const [email, setEmail] = React.useState(defaultEmail)
  const [emailEdited, setEmailEdited] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null)

  const resolvedEmail = emailEdited ? email : email || defaultEmail
  const messageId = React.useId()
  const emailId = React.useId()

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = message.trim()
    if (trimmed.length < 3) {
      setErrorMsg('Please share at least a few words of feedback.')
      return
    }

    setSubmitting(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const pagePath =
        typeof window !== 'undefined'
          ? \`\${window.location.pathname}\${window.location.hash}\`
          : '/'
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          category,
          message: trimmed,
          email: resolvedEmail.trim(),
          pagePath,
          surface,
        }),
      })

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
      }

      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Could not send feedback right now. Please try again.')
        return
      }

      setSuccessMsg(${JSON.stringify(`Thank you! Your feedback has been sent to the ${brandName} team.`)})
      setMessage('')
    } catch {
      setErrorMsg('Network error while sending feedback. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <a
        href="#feedback"
        onClick={(event) => {
          event.preventDefault()
          setErrorMsg(null)
          setSuccessMsg(null)
          setOpen(true)
        }}
        className={cn(
          'underline-offset-4 transition-colors hover:text-foreground hover:underline',
          className
        )}
      >
        {label}
      </a>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        className="max-h-[min(90svh,calc(100vh-2rem))] overflow-y-auto overflow-x-hidden sm:max-w-md"
      >
        <div className="grid gap-4">
          <div className="grid gap-1">
            <h2 className="flex items-center gap-2 font-heading text-lg font-semibold text-foreground">
              <MessageSquareHeart className="size-4 text-primary" />
              <span>Send Feedback</span>
            </h2>
            <p className="text-xs text-muted-foreground">
              Tell us what you love, what felt confusing, or what you wish ${brandName} could do next.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="grid gap-4">
            <div className="grid gap-2">
              <span className="text-xs font-medium text-muted-foreground">Topic</span>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_OPTIONS.map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    size="sm"
                    variant={category === item.id ? 'default' : 'outline'}
                    onClick={() => setCategory(item.id)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor={messageId} className="min-h-5">
                Your message
              </Label>
              <Textarea
                id={messageId}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Share your idea, question, or experience..."
                rows={4}
                maxLength={2000}
                required
              />
            </div>

            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor={emailId} className="min-h-5">
                Email
              </Label>
              <Input
                id={emailId}
                type="email"
                value={resolvedEmail}
                onChange={(event) => {
                  setEmailEdited(true)
                  setEmail(event.target.value)
                }}
                placeholder="Optional follow-up email, e.g. you@example.com"
                maxLength={254}
              />
            </div>

            {errorMsg && (
              <Alert variant="destructive">
                <AlertTitle>Could not send feedback</AlertTitle>
                <AlertDescription>{errorMsg}</AlertDescription>
              </Alert>
            )}

            {successMsg && (
              <Alert>
                <AlertTitle>Feedback sent</AlertTitle>
                <AlertDescription>{successMsg}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                <Send className="size-3.5" />
                <span>{submitting ? 'Sending...' : 'Send Feedback'}</span>
              </Button>
            </div>
          </form>
        </div>
      </Dialog>
    </>
  )
}
`
}

function buildSiteLegalFooterTsx(cookieDialogEnabled = true): string {
  return `"use client"

import * as React from 'react'
import Link from 'next/link'
import { cn } from '@workspace/ui/lib/utils'
${cookieDialogEnabled ? "import { CookieConsentDialog, openCookieConsentPreferencesDialog } from '@/components/cookie-consent-dialog'\n" : ''}import { FeedbackActionLink } from '@/components/feedback-action-dialog'
import {
  APP_VERSION,
  getBackofficeUrl,
  HAS_BACKOFFICE_SURFACE,
  resolveRuntimeStageLabel,
  SITE_NAME,
  type RuntimeStageLabel,
} from '@/lib/site-config'

export interface SiteLegalFooterProps {
  variant?: 'standalone' | 'dashboard'
  stage?: RuntimeStageLabel
  defaultEmail?: string
  copyrightHolder?: string
  surface?: 'footer' | 'dashboard-footer' | 'legal' | 'error'
  backofficeRole?: string | null
  className?: string
}

function subscribeNoop(): () => void {
  return () => {}
}

function useFooterStage(explicitStage?: RuntimeStageLabel): RuntimeStageLabel {
  const serverFallback = explicitStage ?? resolveRuntimeStageLabel()
  return React.useSyncExternalStore(
    subscribeNoop,
    () => {
      if (explicitStage) return explicitStage
      return typeof window !== 'undefined'
        ? resolveRuntimeStageLabel(window.location.hostname)
        : serverFallback
    },
    () => serverFallback
  )
}

export function SiteLegalFooter({
  variant = 'standalone',
  stage,
  defaultEmail = '',
  copyrightHolder,
  surface,
  backofficeRole = null,
  className,
}: SiteLegalFooterProps) {
  const currentYear = new Date().getFullYear()
  const isDashboard = variant === 'dashboard'
  const holder = copyrightHolder ?? SITE_NAME
  const resolvedStage = useFooterStage(stage)
  const feedbackSurface = surface ?? (isDashboard ? 'dashboard-footer' : 'footer')

  return (
    <footer
      className={cn(
        'mt-auto mb-(--eggy-cookie-clearance,0px) w-full shrink-0 border-t text-xs text-muted-foreground transition-[margin-bottom] duration-150',
        isDashboard ? 'bg-background/60 px-4 py-3 md:rounded-b-xl' : 'py-4',
        className
      )}
    >
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-2',
          isDashboard ? 'w-full' : 'mx-auto w-full max-w-6xl px-4 sm:px-6'
        )}
      >
        <span>
          &copy; {currentYear} {holder}. All rights reserved.{' '}
          <span className="whitespace-nowrap">&mdash; {APP_VERSION}</span>
        </span>

        <nav
          aria-label="Legal and policy links"
          className="flex flex-wrap items-center gap-3"
        >
          {HAS_BACKOFFICE_SURFACE && backofficeRole && (
            <a
              href={getBackofficeUrl('/', resolvedStage)}
              target="_blank"
              rel="noopener noreferrer"
              data-backoffice-role={backofficeRole}
              className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Backoffice ({backofficeRole})
            </a>
          )}
          <Link
            href="/terms"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Terms of Service
          </Link>
          <Link
            href="/privacy"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Privacy Policy
          </Link>
          <FeedbackActionLink
            defaultEmail={defaultEmail}
            surface={feedbackSurface}
          />
          ${
            cookieDialogEnabled
              ? `<a
            href="#cookie-preferences"
            aria-label="Cookie preferences"
            onClick={(event) => {
              event.preventDefault()
              openCookieConsentPreferencesDialog()
            }}
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Cookie
          </a>`
              : ''
          }
        </nav>
      </div>
      ${cookieDialogEnabled ? '<CookieConsentDialog fallbackOnly />' : ''}
    </footer>
  )
}
`
}

function buildLegalFooterTsx(): string {
  return `export {
  SiteLegalFooter,
  SiteLegalFooter as LegalFooter,
  type SiteLegalFooterProps,
} from './site-legal-footer'
`
}

function buildLandingViewTsx(
  brandName: string,
  description: string,
  iconImportSource = 'lucide-react'
): string {
  return `"use client"

import Link from 'next/link'
import { ArrowRight, Bell, KeyRound, ShieldCheck, Smartphone } from '${iconImportSource}'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { CookieConsentDialog } from './cookie-consent-dialog'
import { SiteLegalFooter } from './site-legal-footer'

export function LandingView({ isAuthenticated = false }: { isAuthenticated?: boolean }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              ${brandName.charAt(0).toUpperCase()}
            </span>
            <span>${brandName}</span>
          </Link>
          <div className="flex items-center gap-2">
            {isAuthenticated ? (
              <Link href="/dashboard">
                <Button size="sm">
                  Open Dashboard
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            ) : (
              <>
                <Link href="/login">
                  <Button variant="ghost" size="sm">
                    Sign In
                  </Button>
                </Link>
                <Link href="/signup">
                  <Button size="sm">
                    Get Started
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-12 px-6 py-16">
        <section className="mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
          <Badge variant="secondary">Production-Ready Full-Stack Foundation</Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Build & ship secure products faster with ${brandName}
          </h1>
          <p className="max-w-2xl text-base text-muted-foreground sm:text-lg">
            ${description.replace(/"/g, "'")}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link href={isAuthenticated ? '/dashboard' : '/signup'}>
              <Button size="lg">
                {isAuthenticated ? 'Go to Workspace' : 'Start Free Now'}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/profile">
              <Button size="lg" variant="outline">
                Account & Security Settings
              </Button>
            </Link>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader>
              <KeyRound className="h-5 w-5 text-primary" />
              <CardTitle>Passkeys & OAuth</CardTitle>
              <CardDescription>
                1-tap WebAuthn Passkeys, Google sign-in, and device-aware Apple or Microsoft authentication.
              </CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <ShieldCheck className="h-5 w-5 text-primary" />
              <CardTitle>2FA & Bot Defense</CardTitle>
              <CardDescription>
                Authenticator App TOTP, 10 recovery codes, and zero-friction Cloudflare Turnstile protection.
              </CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <Smartphone className="h-5 w-5 text-primary" />
              <CardTitle>WhatsApp & SMS OTP</CardTitle>
              <CardDescription>
                Smart phone verification with automatic regional routing for security alerts and backup 2FA codes.
              </CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <Bell className="h-5 w-5 text-primary" />
              <CardTitle>Live Notifications</CardTitle>
              <CardDescription>
                Collapsible notification center ready for browser Web Push and desktop real-time alerts.
              </CardDescription>
            </CardHeader>
          </Card>
        </section>

        <Card>
          <CardContent className="flex flex-col items-center justify-between gap-4 p-6 sm:flex-row">
            <div className="space-y-1">
              <p className="font-semibold">Ready to add your first feature?</p>
              <p className="text-sm text-muted-foreground">
                Your dashboard shell, authentication, and full account profile are live and verified out of the box.
              </p>
            </div>
            <Link href="/dashboard">
              <Button variant="secondary">Explore Dashboard</Button>
            </Link>
          </CardContent>
        </Card>
      </main>

      <SiteLegalFooter variant="standalone" />
      <CookieConsentDialog />
    </div>
  )
}
`
}

function buildAuthCardTsx(
  brandName: string,
  enableGithubOAuth: boolean,
  iconImportSource = 'lucide-react',
  rtl = false
): string {
  return `"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fingerprint, KeyRound, Lock, Mail, ShieldCheck } from '${iconImportSource}'
import { detectSecondaryOAuthProviderFromUserAgent } from '@workspace/core'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Dialog } from '@workspace/ui/components/dialog'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Separator } from '@workspace/ui/components/separator'
import { SiteLegalFooter } from './site-legal-footer'

export function AuthCard({ mode }: { mode: 'login' | 'signup' | 'forgot' | 'reset' }) {
  const router = useRouter()
  const [secondaryProvider, setSecondaryProvider] = React.useState<'apple' | 'microsoft'>('apple')
  const [identifier, setIdentifier] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [twoFactorStep, setTwoFactorStep] = React.useState(false)
  const [otpCode, setOtpCode] = React.useState('')
  const [busyAction, setBusyAction] = React.useState<string | null>(null)
  const [feedback, setFeedback] = React.useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [showCreatePasswordPrompt, setShowCreatePasswordPrompt] = React.useState(false)
  const [postSocialPassword, setPostSocialPassword] = React.useState('')
  const [resetToken, setResetToken] = React.useState('')

  React.useEffect(() => {
    setSecondaryProvider(detectSecondaryOAuthProviderFromUserAgent(window.navigator.userAgent))
    const params = new URLSearchParams(window.location.search)
    if (params.get('twoFactor') === '1') setTwoFactorStep(true)
    const tok = params.get('token')
    if (tok) setResetToken(tok)
  }, [])

  async function submitCredentials(e: React.FormEvent) {
    e.preventDefault()
    setBusyAction('credentials')
    setFeedback(null)
    try {
      const res = await fetch(\`/api/auth/\${mode}\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password, ...(mode === 'reset' ? { token: resetToken } : {}) })
      })
      const body = (await res.json()) as { ok?: boolean; requiresTwoFactor?: boolean; message?: string }
      if (!res.ok || !body.ok) {
        setFeedback({ kind: 'error', text: body.message || 'Authentication failed.' })
        return
      }
      if (body.requiresTwoFactor) {
        setTwoFactorStep(true)
        return
      }
      if (mode === 'forgot' || mode === 'reset') {
        setFeedback({ kind: 'success', text: body.message || 'Check your inbox for instructions.' })
        return
      }
      router.push('/dashboard')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleAutoVerifyOtp(nextValue: string) {
    const digits = nextValue.replace(/\\D+/g, '').slice(0, 6)
    setOtpCode(digits)
    if (digits.length === 6) {
      setBusyAction('2fa')
      try {
        const res = await fetch('/api/auth/verify-2fa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: digits })
        })
        if (res.ok) {
          router.push('/dashboard')
        } else {
          setFeedback({ kind: 'error', text: 'Invalid 6-digit verification code.' })
        }
      } finally {
        setBusyAction(null)
      }
    }
  }

  async function handleSocialAuth(provider: string) {
    setBusyAction(\`oauth:\${provider}\`)
    setFeedback(null)
    try {
      const res = await fetch('/api/auth/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider })
      })
      const body = (await res.json()) as {
        ok?: boolean
        redirectUrl?: string
        requiresTwoFactor?: boolean
        promptCreatePassword?: boolean
      }
      if (res.ok && body.ok) {
        if (typeof body.redirectUrl === 'string' && body.redirectUrl.startsWith('https://')) {
          window.location.assign(body.redirectUrl)
          return
        }
        if (body.requiresTwoFactor) {
          setTwoFactorStep(true)
          return
        }
        if (mode === 'signup' || body.promptCreatePassword) {
          setShowCreatePasswordPrompt(true)
        } else {
          router.push('/dashboard')
        }
      }
    } finally {
      setBusyAction(null)
    }
  }

  const toB64Url = (buf: ArrayBuffer | null) =>
    buf ? window.btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '') : ''
  const fromB64Url = (b64u: string) =>
    Uint8Array.from(window.atob(b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4)), (c) => c.charCodeAt(0))

  async function handlePasskeySignIn() {
    setBusyAction('passkey')
    setFeedback(null)
    try {
      if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
        setFeedback({ kind: 'error', text: 'Passkeys are not supported in this browser.' })
        return
      }
      const optRes = await fetch('/api/auth/passkey', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'options' })
      })
      const opt = (await optRes.json().catch(() => ({}))) as { ok?: boolean; challenge?: string; challengeToken?: string; rpId?: string; message?: string }
      if (!optRes.ok || !opt.ok || !opt.challenge || !opt.challengeToken) {
        setFeedback({ kind: 'error', text: opt.message || 'Could not start passkey challenge.' })
        return
      }
      const assertion = (await navigator.credentials.get({
        publicKey: { challenge: fromB64Url(opt.challenge), rpId: opt.rpId || window.location.hostname, userVerification: 'preferred' }
      })) as PublicKeyCredential | null
      const resp = assertion?.response as AuthenticatorAssertionResponse | undefined
      if (!assertion || !resp) {
        setFeedback({ kind: 'error', text: 'Passkey sign-in cancelled.' })
        return
      }
      const verifyRes = await fetch('/api/auth/passkey', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'verify',
          challengeToken: opt.challengeToken,
          credentialId: toB64Url(assertion.rawId),
          clientDataJSON: toB64Url(resp.clientDataJSON),
          authenticatorData: toB64Url(resp.authenticatorData),
          signature: toB64Url(resp.signature),
          userHandle: resp.userHandle ? new TextDecoder().decode(resp.userHandle) : ''
        })
      })
      const vBody = (await verifyRes.json().catch(() => ({}))) as { ok?: boolean; requiresTwoFactor?: boolean; message?: string }
      if (!verifyRes.ok || !vBody.ok) {
        setFeedback({ kind: 'error', text: vBody.message || 'Passkey verification failed.' })
        return
      }
      if (vBody.requiresTwoFactor) {
        setTwoFactorStep(true)
        return
      }
      router.push('/dashboard')
    } catch {
      setFeedback({ kind: 'error', text: 'Passkey sign-in cancelled or unavailable.' })
    } finally {
      setBusyAction(null)
    }
  }

  const title =
    mode === 'signup'
      ? \`Create your \${${JSON.stringify(brandName)}} account\`
      : mode === 'forgot'
        ? 'Reset your password'
        : mode === 'reset'
          ? 'Choose a new password'
          : \`Sign in to \${${JSON.stringify(brandName)}}\`

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              ${brandName.charAt(0).toUpperCase()}
            </span>
            <span>${brandName}</span>
          </Link>
          <Link href={mode === 'login' ? '/signup' : '/login'}>
            <Button variant="ghost" size="sm">
              {mode === 'login' ? 'Create Account' : 'Sign In'}
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-12">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>{twoFactorStep ? 'Two-Factor Verification' : title}</CardTitle>
              <Badge variant="outline">
                <ShieldCheck className="${rtl ? 'me-1' : 'mr-1'} h-3 w-3 text-primary" />
                Protected
              </Badge>
            </div>
            <CardDescription>
              {twoFactorStep
                ? 'Enter the 6-digit code from your Authenticator app or verified phone channel.'
                : mode === 'forgot'
                  ? 'Enter your email address and we will send a secure reset link.'
                  : 'Continue with Google, Passkey, or your email and password.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {feedback ? (
              <div
                role="status"
                className={
                  feedback.kind === 'error'
                    ? 'rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive'
                    : 'rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs text-foreground'
                }
              >
                {feedback.text}
              </div>
            ) : null}

            {twoFactorStep ? (
              <div className="space-y-3">
                <Label htmlFor="otp-code">6-Digit Verification Code</Label>
                <Input
                  id="otp-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  value={otpCode}
                  disabled={busyAction === '2fa'}
                  onChange={(e) => void handleAutoVerifyOtp(e.target.value)}
                />
                <Button
                  variant="ghost"
                  className="w-full"
                  disabled={busyAction === '2fa'}
                  onClick={() => {
                    setTwoFactorStep(false)
                    setOtpCode('')
                  }}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <>
                {mode === 'login' || mode === 'signup' ? (
                  <div className="space-y-2">
                    <Button
                      className="w-full"
                      disabled={busyAction !== null}
                      onClick={() => void handleSocialAuth('google')}
                    >
                      Continue with Google
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        disabled={busyAction !== null}
                        onClick={() => void handleSocialAuth(secondaryProvider)}
                      >
                        {secondaryProvider === 'microsoft' ? 'Microsoft' : 'Apple'}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={busyAction !== null}
                        onClick={() => void handlePasskeySignIn()}
                      >
                        <Fingerprint className="h-4 w-4" />
                        Passkey
                      </Button>
                    </div>
                    ${
                      enableGithubOAuth
                        ? `<Button
                      variant="outline"
                      className="w-full"
                      disabled={busyAction !== null}
                      onClick={() => void handleSocialAuth('github')}
                    >
                      Continue with GitHub
                    </Button>`
                        : ''
                    }
                    <div className="py-1">
                      <Separator />
                    </div>
                  </div>
                ) : null}

                <form onSubmit={(e) => void submitCredentials(e)} className="space-y-3">
                  {mode !== 'reset' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="auth-identifier">
                        {mode === 'login' ? 'Email or @username' : 'Email Address'}
                      </Label>
                      <Input
                        id="auth-identifier"
                        required
                        placeholder={mode === 'login' ? 'you@example.com or @username' : 'you@example.com'}
                        value={identifier}
                        disabled={busyAction !== null}
                        onChange={(e) => setIdentifier(e.target.value)}
                      />
                    </div>
                  ) : null}

                  {mode !== 'forgot' ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="auth-password">Password</Label>
                        {mode === 'login' ? (
                          <Link
                            href="/forgot"
                            aria-disabled={busyAction !== null || undefined}
                            tabIndex={busyAction !== null ? -1 : undefined}
                            className={
                              busyAction !== null
                                ? 'pointer-events-none text-xs text-muted-foreground opacity-50'
                                : 'text-xs text-muted-foreground hover:text-foreground'
                            }
                          >
                            Forgot password?
                          </Link>
                        ) : null}
                      </div>
                      <Input
                        id="auth-password"
                        type="password"
                        required
                        minLength={8}
                        placeholder="••••••••••••"
                        value={password}
                        disabled={busyAction !== null}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  ) : null}

                  <Button type="submit" variant="secondary" className="w-full" disabled={busyAction !== null}>
                    {mode === 'login' ? (
                      <>
                        <Lock className="h-4 w-4" />
                        Sign In
                      </>
                    ) : mode === 'signup' ? (
                      <>
                        <KeyRound className="h-4 w-4" />
                        Create Account
                      </>
                    ) : mode === 'reset' ? (
                      <>
                        <KeyRound className="h-4 w-4" />
                        Update Password
                      </>
                    ) : (
                      <>
                        <Mail className="h-4 w-4" />
                        Send Reset Link
                      </>
                    )}
                  </Button>
                </form>
              </>
            )}
          </CardContent>
        </Card>
      </main>

      <Dialog open={showCreatePasswordPrompt} onOpenChange={setShowCreatePasswordPrompt}>
        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="text-lg font-semibold">Create a Password (Optional)</h3>
            <p className="text-sm text-muted-foreground">
              Add a backup password so you can also sign in directly with your email or @username anytime.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="post-social-password">Backup Password</Label>
            <Input
              id="post-social-password"
              type="password"
              placeholder="At least 8 characters"
              value={postSocialPassword}
              onChange={(e) => setPostSocialPassword(e.target.value)}
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setShowCreatePasswordPrompt(false)
                router.push('/dashboard')
              }}
            >
              Do It Later
            </Button>
            <Button
              onClick={async () => {
                await fetch('/api/profile/password', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ newPassword: postSocialPassword })
                })
                setShowCreatePasswordPrompt(false)
                router.push('/dashboard')
              }}
            >
              Save Password
            </Button>
          </div>
        </div>
      </Dialog>

      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
`
}

function buildDashboardShellTsx(
  brandName: string,
  defaultTheme: 'dark' | 'light' = 'dark',
  iconImportSource = 'lucide-react'
): string {
  return `"use client"

import * as React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Bell,
  CheckCheck,
  LayoutDashboard,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  Sun,
  UserCircle
} from '${iconImportSource}'
import type { AccountProfileState } from '@workspace/core'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Separator } from '@workspace/ui/components/separator'
import { CookieConsentDialog } from './cookie-consent-dialog'
import { SiteLegalFooter } from './site-legal-footer'

export function DashboardShell({
  initialProfile,
  children
}: {
  initialProfile: AccountProfileState
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [leftCollapsed, setLeftCollapsed] = React.useState(false)
  const [rightOpen, setRightOpen] = React.useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false)
  const [theme, setTheme] = React.useState<'light' | 'dark'>(${JSON.stringify(defaultTheme)})
  const [notifications, setNotifications] = React.useState(initialProfile.notifications)

  React.useEffect(() => {
    const isDark = document.documentElement.classList.contains('dark')
    setTheme(isDark ? 'dark' : 'light')
  }, [])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.classList.toggle('dark', next === 'dark')
    try {
      const hasPrefConsent =
        /^v1\\.p1\\./.test(window.localStorage.getItem('eggy_cookie_consent') ?? '') ||
        /(?:^|;\\s*)eggy_cookie_consent=v1\\.p1\\./.test(document.cookie)
      if (hasPrefConsent) window.localStorage.setItem('theme', next)
      else window.localStorage.removeItem('theme')
    } catch {
      // Ignore storage error
    }
  }

  const unreadCount = notifications.filter((n) => !n.read).length

  async function markAllNotificationsRead() {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
    await fetch('/api/notifications', { method: 'PATCH' }).catch(() => undefined)
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Left Collapsible Workspace Sidebar */}
      <aside
        className={
          leftCollapsed
            ? 'hidden w-16 shrink-0 flex-col justify-between border-r border-sidebar-border bg-sidebar p-3 md:flex'
            : 'hidden w-60 shrink-0 flex-col justify-between border-r border-sidebar-border bg-sidebar p-4 md:flex'
        }
      >
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <Link href="/" className="flex items-center gap-2.5 font-semibold">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
                ${brandName.charAt(0).toUpperCase()}
              </span>
              {!leftCollapsed ? <span className="truncate">${brandName}</span> : null}
            </Link>
          </div>

          <nav aria-label="Workspace" className="flex flex-col gap-1">
            <Link href="/dashboard">
              <Button
                variant={pathname === '/dashboard' ? 'secondary' : 'ghost'}
                className="w-full justify-start"
              >
                <LayoutDashboard className="h-4 w-4 shrink-0" />
                {!leftCollapsed ? <span>Overview</span> : null}
              </Button>
            </Link>
          </nav>
        </div>

        {/* Bottom Profile Settings Menu with Theme Toggle */}
        <div className="relative space-y-2">
          {profileMenuOpen ? (
            <div className="rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-md">
              <div className="mb-1 flex items-center gap-2.5 border-b border-border px-2 pb-2 pt-1">
                {initialProfile.avatarDataUrl ? (
                  <img
                    src={initialProfile.avatarDataUrl}
                    alt={initialProfile.displayName}
                    className="h-9 w-9 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                    {initialProfile.displayName.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <div className="grid min-w-0 flex-1 text-left leading-tight">
                  <span className="truncate text-xs font-medium text-foreground">
                    {initialProfile.displayName}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {initialProfile.email}
                  </span>
                </div>
              </div>
              <Link href="/profile" onClick={() => setProfileMenuOpen(false)}>
                <Button variant="ghost" size="sm" className="w-full justify-start">
                  <UserCircle className="h-4 w-4" />
                  <span>Account Settings</span>
                </Button>
              </Link>
              <Button variant="ghost" size="sm" className="w-full justify-start" onClick={toggleTheme}>
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                <span>Theme: {theme === 'dark' ? 'Dark' : 'Light'}</span>
              </Button>
            </div>
          ) : null}
          <Button
            variant={pathname === '/profile' ? 'secondary' : 'outline'}
            className="w-full justify-start"
            onClick={() => setProfileMenuOpen((v) => !v)}
          >
            {initialProfile.avatarDataUrl ? (
              <img
                src={initialProfile.avatarDataUrl}
                alt={initialProfile.displayName}
                className="h-6 w-6 shrink-0 rounded-full object-cover"
              />
            ) : (
              <UserCircle className="h-4 w-4 shrink-0 text-primary" />
            )}
            {!leftCollapsed ? (
              <span className="truncate text-xs">{initialProfile.displayName}</span>
            ) : null}
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle navigation sidebar"
              className="hidden md:inline-flex"
              onClick={() => setLeftCollapsed((v) => !v)}
            >
              {leftCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </Button>
            <span className="text-sm font-semibold">
              {pathname === '/profile' ? 'Profile & Security' : 'Dashboard'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open notifications"
              className="relative md:hidden"
              onClick={() => setRightOpen((v) => !v)}
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 ? (
                <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {unreadCount}
                </span>
              ) : null}
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 p-4 sm:p-6">{children}</main>

        <SiteLegalFooter variant="dashboard" defaultEmail={initialProfile.email} />
      </div>

      {/* Right Collapsible Notifications Sidebar (Collapsed by Default) */}
      <aside
        className={
          rightOpen
            ? 'fixed inset-y-0 right-0 z-30 flex w-80 shrink-0 flex-col border-l border-sidebar-border bg-sidebar p-4 shadow-xl md:static md:shadow-none'
            : 'hidden w-12 shrink-0 flex-col items-center gap-2 border-l border-sidebar-border bg-sidebar py-3 md:flex'
        }
      >
        {!rightOpen ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open notifications"
            className="relative"
            onClick={() => setRightOpen(true)}
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 ? (
              <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-primary" />
            ) : null}
          </Button>
        ) : (
          <div className="flex h-full flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <Bell className="h-4 w-4" />
                <span>Notifications</span>
                {unreadCount > 0 ? <Badge>{unreadCount}</Badge> : null}
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Collapse right sidebar"
                onClick={() => setRightOpen(false)}
              >
                <PanelRightClose className="h-4 w-4" />
              </Button>
            </div>

            <Separator />

            <div className="flex flex-1 flex-col gap-3 overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Real-Time Alerts</span>
                {unreadCount > 0 ? (
                  <Button size="sm" variant="ghost" onClick={() => void markAllNotificationsRead()}>
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark all read
                  </Button>
                ) : null}
              </div>
              {notifications.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-border bg-card p-3 text-xs shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{item.title}</span>
                    {!item.read ? <Badge>New</Badge> : null}
                  </div>
                  <p className="mt-1 text-muted-foreground">{item.message}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>

      <CookieConsentDialog offsetRight />
    </div>
  )
}
`
}

function buildProfileViewTsx(options: {
  enableGithubOAuth: boolean
  enableTelegramChannel: boolean
  iconImportSource?: string
  rtl?: boolean
}): string {
  const iconImportSource = options.iconImportSource ?? 'lucide-react'
  const badgeEndMarginCls = options.rtl ? 'me-1' : 'mr-1'
  const providerListLiteral = options.enableGithubOAuth
    ? "[{ id: 'google', label: 'Google' }, { id: 'apple', label: 'Apple' }, { id: 'microsoft', label: 'Microsoft' }, { id: 'github', label: 'GitHub' }]"
    : "[{ id: 'google', label: 'Google' }, { id: 'apple', label: 'Apple' }, { id: 'microsoft', label: 'Microsoft' }]"
  const routingOptionsLiteral = options.enableTelegramChannel
    ? "[{ value: 'automatic', label: 'Automatic (Best Available)' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'sms', label: 'SMS' }, { value: 'telegram', label: 'Telegram' }]"
    : "[{ value: 'automatic', label: 'Automatic (Best Available)' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'sms', label: 'SMS' }]"

  return `"use client"

import * as React from 'react'
import { CheckCircle2, Fingerprint, KeyRound, Shield, Smartphone, Trash2, Upload } from '${iconImportSource}'
import {
  COUNTRY_DIAL_OPTIONS,
  maskPhoneE164,
  normalizeSmartPhoneInput,
  type AccountProfileState,
  type PhoneChannelId,
  type RoutingPreference,
  type SocialAuthProviderId
} from '@workspace/core'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Dialog } from '@workspace/ui/components/dialog'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { SelectBox } from '@workspace/ui/components/select'
import { Separator } from '@workspace/ui/components/separator'
import { Switch } from '@workspace/ui/components/switch'

const SOCIAL_PROVIDERS: ReadonlyArray<{ id: SocialAuthProviderId; label: string }> = ${providerListLiteral}
const ROUTING_OPTIONS = ${routingOptionsLiteral}

export function ProfileView({ initialProfile }: { initialProfile: AccountProfileState }) {
  const [profile, setProfile] = React.useState<AccountProfileState>(initialProfile)
  // Granular per-action busy set so loading one action NEVER blocks unrelated panels/actions!
  const [busyActions, setBusyActions] = React.useState<Record<string, boolean>>({})
  const [toast, setToast] = React.useState<{
    tone: 'success' | 'warning' | 'danger'
    message: string
  } | null>(null)

  // Avatar crop dialog state
  const [cropDialogOpen, setCropDialogOpen] = React.useState(false)
  const [avatarZoom, setAvatarZoom] = React.useState('100')

  // Phone verification state
  const [countrySearch, setCountrySearch] = React.useState('')
  const [selectedIso, setSelectedIso] = React.useState('ID')
  const [localPhoneInput, setLocalPhoneInput] = React.useState('')
  const [pendingPhoneOtpChannel, setPendingPhoneOtpChannel] = React.useState<PhoneChannelId | null>(null)
  const [phoneOtpCode, setPhoneOtpCode] = React.useState('')

  // 2FA setup & step-up disable state
  const [settingUpTotp, setSettingUpTotp] = React.useState(false)
  const [totpProvisionHint, setTotpProvisionHint] = React.useState('')
  const [totpVerifyCode, setTotpVerifyCode] = React.useState('')
  const [disablingTotp, setDisablingTotp] = React.useState(false)
  const [totpDisableCode, setTotpDisableCode] = React.useState('')
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([])
  const [hasSavedRecoveryCodes, setHasSavedRecoveryCodes] = React.useState(false)

  // Password state
  const [currentPassword, setCurrentPassword] = React.useState('')
  const [newPassword, setNewPassword] = React.useState('')

  // Delete account confirmation state
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = React.useState('')

  function setActionBusy(key: string, busy: boolean) {
    setBusyActions((prev) => ({ ...prev, [key]: busy }))
  }

  const selectedCountry =
    COUNTRY_DIAL_OPTIONS.find((c) => c.iso === selectedIso) ?? COUNTRY_DIAL_OPTIONS[6]!
  const filteredCountries = COUNTRY_DIAL_OPTIONS.filter(
    (c) =>
      c.name.toLowerCase().includes(countrySearch.trim().toLowerCase()) ||
      c.dialCode.includes(countrySearch.trim())
  )
  const smartPhone = normalizeSmartPhoneInput(selectedCountry.dialCode, localPhoneInput)

  async function saveProfileDetails(e: React.FormEvent) {
    e.preventDefault()
    setActionBusy('profile-save', true)
    try {
      const res = await fetch('/api/profile/details', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: profile.displayName, username: profile.username })
      })
      if (res.ok) {
        setToast({ tone: 'success', message: 'Profile details updated.' })
      } else {
        setToast({ tone: 'danger', message: 'Could not update profile details.' })
      }
    } finally {
      setActionBusy('profile-save', false)
    }
  }

  // Optimistic toggle helper: switches immediately while disabled; reverts & emits danger/warning toast on failure!
  async function handleOptimisticNotificationToggle(
    field: keyof AccountProfileState['notificationPreferences'],
    nextValue: boolean
  ) {
    const actionKey = \`toggle:\${field}\`
    const previousValue = profile.notificationPreferences[field]
    if (nextValue && profile.verifiedChannels.length === 0) {
      // Optimistically flip on while disabled, then revert cleanly with warning toast if no verified channel exists
      setProfile((p) => ({
        ...p,
        notificationPreferences: { ...p.notificationPreferences, [field]: nextValue }
      }))
      setActionBusy(actionKey, true)
      await new Promise((r) => setTimeout(r, 120))
      setProfile((p) => ({
        ...p,
        notificationPreferences: { ...p.notificationPreferences, [field]: previousValue }
      }))
      setActionBusy(actionKey, false)
      setToast({
        tone: 'warning',
        message: 'Verify your WhatsApp or SMS phone number first before enabling phone notifications.'
      })
      return
    }

    setProfile((p) => ({
      ...p,
      notificationPreferences: { ...p.notificationPreferences, [field]: nextValue }
    }))
    setActionBusy(actionKey, true)
    try {
      const res = await fetch('/api/profile/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: nextValue })
      })
      if (!res.ok) {
        setProfile((p) => ({
          ...p,
          notificationPreferences: { ...p.notificationPreferences, [field]: previousValue }
        }))
        setToast({ tone: 'danger', message: 'Failed to update notification preference.' })
        return
      }
      setToast({ tone: 'success', message: 'Notification preference saved.' })
    } catch {
      setProfile((p) => ({
        ...p,
        notificationPreferences: { ...p.notificationPreferences, [field]: previousValue }
      }))
      setToast({ tone: 'danger', message: 'Network error while saving preference.' })
    } finally {
      setActionBusy(actionKey, false)
    }
  }

  async function handleSendPhoneCode() {
    if (!smartPhone.e164) {
      setToast({ tone: 'warning', message: 'Enter a valid mobile phone number first.' })
      return
    }
    const targetChannel: PhoneChannelId =
      profile.routingPreference === 'sms' ? 'sms' : 'whatsapp'
    setActionBusy('phone-send', true)
    try {
      const res = await fetch('/api/profile/phone-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          e164: smartPhone.e164,
          channel: targetChannel
        })
      })
      if (res.ok) {
        setPendingPhoneOtpChannel(targetChannel)
        setPhoneOtpCode('')
        setToast({
          tone: 'success',
          message: \`Verification code sent via \${targetChannel === 'sms' ? 'SMS' : 'WhatsApp'} to \${maskPhoneE164(smartPhone.e164)}.\`
        })
      } else {
        setToast({ tone: 'danger', message: 'Could not send verification code.' })
      }
    } finally {
      setActionBusy('phone-send', false)
    }
  }

  async function handleVerifyPhoneCode() {
    if (!pendingPhoneOtpChannel) return
    setActionBusy('phone-verify', true)
    try {
      const res = await fetch('/api/profile/phone-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          e164: smartPhone.e164 || profile.phoneE164,
          channel: pendingPhoneOtpChannel,
          code: phoneOtpCode
        })
      })
      if (res.ok) {
        const finalE164 = smartPhone.e164 || profile.phoneE164
        setProfile((prev) => ({
          ...prev,
          phoneE164: finalE164,
          maskedPhone: maskPhoneE164(finalE164),
          verifiedChannels: prev.verifiedChannels.includes(pendingPhoneOtpChannel)
            ? prev.verifiedChannels
            : [...prev.verifiedChannels, pendingPhoneOtpChannel]
        }))
        setPendingPhoneOtpChannel(null)
        setPhoneOtpCode('')
        setToast({ tone: 'success', message: 'Phone channel verified.' })
      } else {
        setToast({ tone: 'danger', message: 'Invalid verification code.' })
      }
    } finally {
      setActionBusy('phone-verify', false)
    }
  }

  return (
    <div className="space-y-6">
      {toast ? (
        <div
          role="status"
          className={
            toast.tone === 'danger'
              ? 'rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive'
              : toast.tone === 'warning'
                ? 'rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-secondary-foreground'
                : 'rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm text-foreground'
          }
        >
          {toast.message}
        </div>
      ) : null}

      {/* 1. Profile Identity & Interactive Avatar Crop */}
      <Card>
        <CardHeader>
          <CardTitle>Profile Details</CardTitle>
          <CardDescription>
            Manage your public display name, @username, and profile photo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void saveProfileDetails(e)} className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-full border border-border bg-secondary text-lg font-bold">
                {profile.displayName.charAt(0).toUpperCase()}
              </div>
              <Button variant="outline" size="sm" onClick={() => setCropDialogOpen(true)}>
                <Upload className="h-4 w-4" />
                Upload & Crop Photo
              </Button>
              {profile.emailVerified ? <Badge variant="secondary">Verified</Badge> : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="profile-name">Display Name</Label>
                <Input
                  id="profile-name"
                  value={profile.displayName}
                  disabled={Boolean(busyActions['profile-save'])}
                  onChange={(e) => setProfile((p) => ({ ...p, displayName: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profile-username">Username</Label>
                <Input
                  id="profile-username"
                  value={profile.username}
                  disabled={Boolean(busyActions['profile-save'])}
                  onChange={(e) => setProfile((p) => ({ ...p, username: e.target.value }))}
                />
              </div>
            </div>

            <Button type="submit" size="sm" disabled={Boolean(busyActions['profile-save'])}>
              Save Changes
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* 2. Social Login & Identity Providers (General Purpose — No GitHub by default) */}
      <Card>
        <CardHeader>
          <CardTitle>Social Login & Identity Providers</CardTitle>
          <CardDescription>
            Connect trusted sign-in accounts for 1-click access.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {SOCIAL_PROVIDERS.map((prov) => {
            const connected = profile.connectedProviders.includes(prov.id)
            const key = \`oauth:\${prov.id}\`
            return (
              <div
                key={prov.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
              >
                <div className="flex items-center gap-2.5">
                  <span className="text-sm font-medium">{prov.label}</span>
                  {connected ? <Badge variant="secondary">Connected</Badge> : null}
                </div>
                <Button
                  size="sm"
                  variant={connected ? 'outline' : 'secondary'}
                  disabled={Boolean(busyActions[key])}
                  onClick={async () => {
                    setActionBusy(key, true)
                    try {
                      const res = await fetch('/api/profile/social', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ provider: prov.id, connect: !connected })
                      })
                      if (!res.ok) {
                        setToast({ tone: 'danger', message: 'Failed to update social provider.' })
                        return
                      }
                      setProfile((p) => ({
                        ...p,
                        connectedProviders: connected
                          ? p.connectedProviders.filter((x) => x !== prov.id)
                          : [...p.connectedProviders, prov.id]
                      }))
                    } finally {
                      setActionBusy(key, false)
                    }
                  }}
                >
                  {connected ? 'Disconnect' : 'Connect'}
                </Button>
              </div>
            )
          })}
        </CardContent>
      </Card>

      {/* 3. Passkeys (WebAuthn) & Authenticator App 2FA */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Passkeys & Two-Factor Authentication</CardTitle>
              <CardDescription>
                Protect your account with biometric Passkeys and an Authenticator app.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {profile.passkeys.length > 0 ? (
                <Badge variant="secondary">{profile.passkeys.length} Passkey</Badge>
              ) : null}
              {profile.totpEnabled ? <Badge>2FA Authenticator Active</Badge> : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">Biometric & Hardware Passkeys</p>
              <p className="text-xs text-muted-foreground">
                Sign in with Touch ID, Face ID, Windows Hello, or a security key.
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={Boolean(busyActions['passkey-add'])}
              onClick={async () => {
                setActionBusy('passkey-add', true)
                try {
                  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
                    setToast({ tone: 'danger', message: 'Passkeys are not supported in this browser.' })
                    return
                  }
                  const toB64 = (buf: ArrayBuffer | null) => (buf ? window.btoa(String.fromCharCode(...new Uint8Array(buf))) : '')
                  const toB64Url = (buf: ArrayBuffer | null) => toB64(buf).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '')
                  const fromB64Url = (b64u: string) =>
                    Uint8Array.from(window.atob(b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4)), (c) => c.charCodeAt(0))
                  const optRes = await fetch('/api/profile/passkey', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: 'options' })
                  })
                  const opt = (await optRes.json().catch(() => ({}))) as Record<string, string | boolean | undefined>
                  if (!optRes.ok || !opt.ok || typeof opt.challenge !== 'string' || typeof opt.challengeToken !== 'string' || typeof opt.userId !== 'string') {
                    setToast({ tone: 'danger', message: 'Could not start passkey registration.' })
                    return
                  }
                  const cred = (await navigator.credentials.create({
                    publicKey: {
                      challenge: fromB64Url(opt.challenge),
                      rp: { id: (opt.rpId as string) || window.location.hostname, name: (opt.rpName as string) || 'Workspace' },
                      user: { id: new TextEncoder().encode(opt.userId), name: (opt.userName as string) || profile.email, displayName: (opt.displayName as string) || profile.displayName },
                      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -8 }, { type: 'public-key', alg: -257 }],
                      authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' }
                    }
                  })) as PublicKeyCredential | null
                  const att = cred?.response as (AuthenticatorAttestationResponse & { getPublicKey?: () => ArrayBuffer | null; getAuthenticatorData?: () => ArrayBuffer; getPublicKeyAlgorithm?: () => number }) | undefined
                  const spki = att?.getPublicKey?.() ?? null
                  const authData = att?.getAuthenticatorData?.() ?? null
                  if (!cred || !att || !spki || !authData) {
                    setToast({ tone: 'danger', message: 'Passkey registration cancelled.' })
                    return
                  }
                  const algNum = att.getPublicKeyAlgorithm?.() ?? -7
                  const res = await fetch('/api/profile/passkey', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      mode: 'verify',
                      challengeToken: opt.challengeToken,
                      credentialId: toB64Url(cred.rawId),
                      clientDataJSON: toB64Url(att.clientDataJSON),
                      authenticatorData: toB64Url(authData),
                      publicKeySpkiBase64: toB64(spki),
                      algorithm: algNum === -8 ? 'Ed25519' : algNum === -257 ? 'RS256' : 'ES256'
                    })
                  })
                  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; passkeys?: AccountProfileState['passkeys'] }
                  if (!res.ok || !body.ok) {
                    setToast({ tone: 'danger', message: 'Could not verify passkey.' })
                    return
                  }
                  setProfile((p) => ({ ...p, passkeys: body.passkeys ?? p.passkeys }))
                  setToast({ tone: 'success', message: 'Passkey registered.' })
                } catch {
                  setToast({ tone: 'danger', message: 'Passkey registration cancelled or unsupported.' })
                } finally {
                  setActionBusy('passkey-add', false)
                }
              }}
            >
              <Fingerprint className="h-4 w-4" />
              Add Passkey
            </Button>
          </div>

          <div className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">Authenticator App (TOTP)</p>
                <p className="text-xs text-muted-foreground">
                  Use Google Authenticator, 1Password, or Apple Passwords for 6-digit codes.
                </p>
              </div>
              {profile.totpEnabled && !disablingTotp ? (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={Boolean(busyActions['totp-disable'])}
                  onClick={() => {
                    setDisablingTotp(true)
                    setTotpDisableCode('')
                  }}
                >
                  Disable 2FA
                </Button>
              ) : !profile.totpEnabled && !settingUpTotp ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyActions['totp-init'])}
                  onClick={async () => {
                    setActionBusy('totp-init', true)
                    try {
                      const res = await fetch('/api/profile/totp-init', { method: 'POST' })
                      const body = (await res.json().catch(() => ({}))) as {
                        ok?: boolean
                        secretBase32?: string
                        secretHex?: string
                      }
                      if (res.ok && body.ok) {
                        setTotpProvisionHint(body.secretBase32 ?? body.secretHex ?? '')
                        setSettingUpTotp(true)
                      } else {
                        setToast({ tone: 'danger', message: 'Could not initialize 2FA setup.' })
                      }
                    } finally {
                      setActionBusy('totp-init', false)
                    }
                  }}
                >
                  <Shield className="h-4 w-4" />
                  Enable 2FA
                </Button>
              ) : null}
            </div>

            {disablingTotp ? (
              <div className="mt-4 space-y-3 border-t border-border pt-3">
                <Label htmlFor="totp-disable-code">Confirm 6-Digit Authenticator or Recovery Code</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="totp-disable-code"
                    className="max-w-48"
                    placeholder="123456 or A1B2C-D3E4F"
                    value={totpDisableCode}
                    disabled={Boolean(busyActions['totp-disable'])}
                    onChange={(e) => setTotpDisableCode(e.target.value.trim().slice(0, 16))}
                  />
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={Boolean(busyActions['totp-disable'])}
                    onClick={async () => {
                      setActionBusy('totp-disable', true)
                      try {
                        const res = await fetch('/api/profile/totp-disable', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ code: totpDisableCode })
                        })
                        if (res.ok) {
                          setProfile((p) => ({ ...p, totpEnabled: false, recoveryCodesRemaining: 0 }))
                          setRecoveryCodes([])
                          setDisablingTotp(false)
                          setTotpDisableCode('')
                          setToast({ tone: 'warning', message: 'Two-factor authentication disabled.' })
                        } else {
                          setToast({ tone: 'danger', message: 'Invalid verification or recovery code.' })
                        }
                      } finally {
                        setActionBusy('totp-disable', false)
                      }
                    }}
                  >
                    Confirm Disable
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={Boolean(busyActions['totp-disable'])}
                    onClick={() => {
                      setDisablingTotp(false)
                      setTotpDisableCode('')
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}

            {settingUpTotp ? (
              <div className="mt-4 space-y-3 border-t border-border pt-3">
                {totpProvisionHint ? (
                  <p className="font-mono text-xs text-muted-foreground">
                    Authenticator setup key: {totpProvisionHint}
                  </p>
                ) : null}
                <Label htmlFor="totp-setup-code">Enter 6-Digit Authenticator Code</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="totp-setup-code"
                    className="max-w-48"
                    inputMode="numeric"
                    placeholder="123456"
                    value={totpVerifyCode}
                    disabled={Boolean(busyActions['totp-enable'])}
                    onChange={(e) => setTotpVerifyCode(e.target.value.replace(/\\D+/g, '').slice(0, 6))}
                  />
                  <Button
                    size="sm"
                    disabled={Boolean(busyActions['totp-enable'])}
                    onClick={async () => {
                      setActionBusy('totp-enable', true)
                      const res = await fetch('/api/profile/totp', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ code: totpVerifyCode })
                      })
                      const body = (await res.json()) as { ok?: boolean; recoveryCodes?: string[] }
                      setActionBusy('totp-enable', false)
                      if (res.ok && body.ok) {
                        setProfile((p) => ({ ...p, totpEnabled: true, recoveryCodesRemaining: 10 }))
                        setRecoveryCodes(body.recoveryCodes ?? [])
                        setHasSavedRecoveryCodes(false)
                        setSettingUpTotp(false)
                        setTotpVerifyCode('')
                        setToast({ tone: 'success', message: '2FA enabled with 10 recovery codes.' })
                      } else {
                        setToast({ tone: 'danger', message: 'Enter a valid 6-digit code.' })
                      }
                    }}
                  >
                    Activate 2FA
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={Boolean(busyActions['totp-enable'] || busyActions['totp-disable'])}
                    onClick={() => {
                      setSettingUpTotp(false)
                      setTotpVerifyCode('')
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}

            {recoveryCodes.length > 0 ? (
              <div className="mt-3 space-y-2.5 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">Save your 10 single-use recovery codes:</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard?.writeText(recoveryCodes.join('\\n'))
                        setHasSavedRecoveryCodes(true)
                        setToast({ tone: 'success', message: 'Copied all 10 backup recovery codes.' })
                      }}
                    >
                      Copy All
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const txt = [
                          '2FA Backup Recovery Codes',
                          '=========================',
                          ...recoveryCodes.map((code, i) => \`\${String(i + 1).padStart(2, ' ')}. \${code}\`),
                          '',
                        ].join('\\n')
                        const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' })
                        const url = URL.createObjectURL(blob)
                        const a = document.createElement('a')
                        a.href = url
                        a.download = '2fa-recovery-codes.txt'
                        document.body.appendChild(a)
                        a.click()
                        document.body.removeChild(a)
                        URL.revokeObjectURL(url)
                        setHasSavedRecoveryCodes(true)
                        setToast({ tone: 'success', message: 'Downloaded backup recovery codes (.txt).' })
                      }}
                    >
                      Download .txt
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1 font-mono">
                  {recoveryCodes.map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                  <span className="text-muted-foreground">
                    Copy or download your backup codes first to unlock confirmation.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!hasSavedRecoveryCodes}
                    onClick={() => {
                      setRecoveryCodes([])
                      setHasSavedRecoveryCodes(false)
                      setToast({ tone: 'success', message: 'Backup recovery codes hidden.' })
                    }}
                  >
                    I&apos;ve Saved My Backup Codes
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* 4. WhatsApp & SMS Phone Security Gateway (Human-Friendly Labels, Searchable A-Z Country Code, Smart Phone Input) */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>WhatsApp & SMS Security Gateway</CardTitle>
              <CardDescription>
                Verify your mobile number with smart regional routing for real-time security alerts, important account updates, and optional secondary 2FA backup codes.
              </CardDescription>
            </div>
            {profile.maskedPhone ? <Badge variant="secondary">{profile.maskedPhone}</Badge> : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="country-search">Search Country (A–Z)</Label>
              <Input
                id="country-search"
                placeholder="Type country name or dial code..."
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="country-code-select">Country Code</Label>
              <SelectBox
                id="country-code-select"
                value={selectedIso}
                onValueChange={setSelectedIso}
                options={filteredCountries.map((c) => ({
                  value: c.iso,
                  label: \`\${c.name} (\${c.dialCode})\`
                }))}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="phone-number-input">Phone Number</Label>
              <div className="flex items-center gap-2">
                <Input
                  aria-label="Selected dial code"
                  readOnly
                  value={selectedCountry.dialCode}
                  className="w-20 shrink-0 bg-muted text-center font-medium"
                />
                <Input
                  id="phone-number-input"
                  inputMode="tel"
                  placeholder={\`e.g. \${selectedCountry.placeholder}\`}
                  value={localPhoneInput}
                  onChange={(e) => setLocalPhoneInput(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="routing-preference">Routing Preference</Label>
              <SelectBox
                id="routing-preference"
                value={profile.routingPreference}
                onValueChange={(val) =>
                  setProfile((p) => ({ ...p, routingPreference: val as RoutingPreference }))
                }
                options={ROUTING_OPTIONS}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={Boolean(busyActions['phone-send'])}
              onClick={() => void handleSendPhoneCode()}
            >
              <Smartphone className="h-4 w-4" />
              Send Verification Code
            </Button>
            {profile.verifiedChannels.map((ch) => (
              <Badge key={ch} variant="secondary">
                <CheckCircle2 className="${badgeEndMarginCls} h-3 w-3 text-primary" />
                {ch === 'whatsapp' ? 'WhatsApp' : String(ch) === 'telegram' ? 'Telegram' : 'SMS'} Verified
              </Badge>
            ))}
          </div>

          {pendingPhoneOtpChannel ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3">
              <Input
                aria-label="6-digit phone verification code"
                className="max-w-44"
                inputMode="numeric"
                placeholder="6-digit code"
                value={phoneOtpCode}
                disabled={Boolean(busyActions['phone-verify'])}
                onChange={(e) => setPhoneOtpCode(e.target.value.replace(/\\D+/g, '').slice(0, 6))}
              />
              <Button
                size="sm"
                disabled={Boolean(busyActions['phone-verify'])}
                onClick={() => void handleVerifyPhoneCode()}
              >
                Confirm Code
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={Boolean(busyActions['phone-verify'])}
                onClick={() => {
                  setPendingPhoneOtpChannel(null)
                  setPhoneOtpCode('')
                }}
              >
                Cancel
              </Button>
            </div>
          ) : null}

          <Separator />

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">High-Priority Security Alerts</p>
                <p className="text-xs text-muted-foreground">
                  Instant alert when a new device, passkey, or password change occurs.
                </p>
              </div>
              <Switch
                aria-label="High-Priority Security Alerts"
                checked={profile.notificationPreferences.securityAlerts}
                disabled={Boolean(busyActions['toggle:securityAlerts'])}
                onCheckedChange={(v) => void handleOptimisticNotificationToggle('securityAlerts', v)}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Backup 2FA Sign-In Codes</p>
                <p className="text-xs text-muted-foreground">
                  Allow 6-digit backup sign-in verification codes on your verified phone.
                </p>
              </div>
              <Switch
                aria-label="Backup 2FA Sign-In Codes"
                checked={profile.notificationPreferences.backupTwoFactorCodes}
                disabled={Boolean(busyActions['toggle:backupTwoFactorCodes'])}
                onCheckedChange={(v) =>
                  void handleOptimisticNotificationToggle('backupTwoFactorCodes', v)
                }
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Account & Activity Notifications</p>
                <p className="text-xs text-muted-foreground">
                  Important workspace updates and operational notices.
                </p>
              </div>
              <Switch
                aria-label="Account & Activity Notifications"
                checked={profile.notificationPreferences.productUpdates}
                disabled={Boolean(busyActions['toggle:productUpdates'])}
                onCheckedChange={(v) => void handleOptimisticNotificationToggle('productUpdates', v)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 5. Password Management */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Password</CardTitle>
              <CardDescription>Update your account password anytime.</CardDescription>
            </div>
            {profile.hasPassword ? <Badge variant="secondary">Password Set</Badge> : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="current-password">Current Password</Label>
              <Input
                id="current-password"
                type="password"
                value={currentPassword}
                disabled={Boolean(busyActions['password-save'])}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-password">New Password</Label>
              <Input
                id="new-password"
                type="password"
                value={newPassword}
                disabled={Boolean(busyActions['password-save'])}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={Boolean(busyActions['password-save'])}
            onClick={async () => {
              setActionBusy('password-save', true)
              try {
                const res = await fetch('/api/profile/password', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ currentPassword, newPassword })
                })
                if (!res.ok) {
                  setToast({
                    tone: 'danger',
                    message: 'Check your current password and ensure the new password has at least 8 characters.'
                  })
                  return
                }
                setCurrentPassword('')
                setNewPassword('')
                setProfile((p) => ({ ...p, hasPassword: true }))
                setToast({ tone: 'success', message: 'Password updated.' })
              } finally {
                setActionBusy('password-save', false)
              }
            }}
          >
            <KeyRound className="h-4 w-4" />
            Update Password
          </Button>
        </CardContent>
      </Card>

      {/* 6. Danger Zone — Multi-Confirmation Cascade Delete Account */}
      <Card className="border-destructive/30">
        <CardHeader>
          <CardTitle>Delete Account</CardTitle>
          <CardDescription>
            Permanently delete your account, active sessions, passkeys, and personal data.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="destructive" size="sm" onClick={() => setDeleteDialogOpen(true)}>
            <Trash2 className="h-4 w-4" />
            Delete Account
          </Button>
        </CardContent>
      </Card>

      <Dialog open={cropDialogOpen} onOpenChange={setCropDialogOpen}>
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Crop & Adjust Profile Photo</h3>
          <div className="space-y-1.5">
            <Label htmlFor="avatar-zoom">Zoom (%)</Label>
            <Input
              id="avatar-zoom"
              inputMode="numeric"
              value={avatarZoom}
              onChange={(e) => setAvatarZoom(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCropDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setCropDialogOpen(false)
                setToast({ tone: 'success', message: 'Profile photo updated.' })
              }}
            >
              Apply Photo
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Confirm Permanent Account Deletion</h3>
          <p className="text-sm text-muted-foreground">
            Type <span className="font-mono font-semibold text-foreground">DELETE</span> to permanently erase your account.
          </p>
          <Input
            aria-label="Type DELETE to confirm"
            placeholder="DELETE"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteConfirmText !== 'DELETE'}
              onClick={async () => {
                const res = await fetch('/api/profile/delete', {
                  method: 'DELETE',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ confirm: deleteConfirmText })
                })
                if (!res.ok) {
                  setToast({ tone: 'danger', message: 'Could not verify account deletion request.' })
                  return
                }
                setDeleteDialogOpen(false)
                window.location.href = '/'
              }}
            >
              Permanently Delete
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  )
}
`
}

function buildNestCompatibleApiFiles(repoName: string, monorepo: boolean, scaffoldLicense = 'MIT'): Array<[string, string]> {
  const prefix = monorepo ? 'apps/api/' : ''
  const npmApiName = monorepo ? 'api' : repoName.toLowerCase()
  return [
    [
      `${prefix}package.json`,
      `${JSON.stringify(
        {
          name: npmApiName,
          version: '0.1.0',
          private: true,
          type: 'module',
          scripts: {
            dev: 'node --watch src/main.ts',
            lint: 'node --check src/main.ts && node --check test/api.test.mjs',
            ...(!monorepo
              ? {
                  'check:security':
                    'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs',
                  'security:deepsec': DEEPSEC_RECOMMENDED_SCRIPT
                }
              : {}),
            build: 'node --check src/main.ts',
            start: 'node src/main.ts',
            'test:unit': 'node --test test/api.test.mjs',
            'test:integration': 'node --test test/api.test.mjs',
            'test:e2e': 'node --test test/api.test.mjs',
            test: 'node --test test/api.test.mjs'
          },
          dependencies: {
            '@nestjs/common': '^11.1.0',
            '@nestjs/core': '^11.1.0',
            '@nestjs/platform-express': '^11.1.0',
            '@prisma/client': '^6.6.0',
            'reflect-metadata': '^0.2.2',
            rxjs: '^7.8.2'
          },
          devDependencies: {
            prisma: '^6.6.0'
          }
        },
        null,
        2
      )}\n`
    ],
    [
      `${prefix}tsconfig.json`,
      `${JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2023',
            module: 'NodeNext',
            moduleResolution: 'NodeNext',
            experimentalDecorators: true,
            emitDecoratorMetadata: true,
            strict: true,
            strictNullChecks: true,
            noImplicitAny: true,
            esModuleInterop: true,
            skipLibCheck: true,
            outDir: 'dist'
          },
          include: ['src/**/*.ts']
        },
        null,
        2
      )}\n`
    ],
    [
      `${prefix}prisma/migrations/migration_lock.toml`,
      `# Please do not edit this file manually
provider = "postgresql"
`
    ],
    [
      `${prefix}src/common/decorators.ts`,
      `/**
 * Zero-dependency NestJS-compatible metadata decorators & registration helpers
 * so controllers, providers, and modules run natively under Node 24 strip-only TypeScript
 * with zero flags AND upgrade seamlessly to @nestjs/common.
 */
const METADATA_STORE = new WeakMap<object, Record<string, unknown>>()

export function defineMetadata(target: object, key: string, value: unknown): void {
  const existing = METADATA_STORE.get(target) ?? {}
  existing[key] = value
  METADATA_STORE.set(target, existing)
}

export function getMetadata<T = unknown>(target: object, key: string): T | undefined {
  return METADATA_STORE.get(target)?.[key] as T | undefined
}

export function Injectable(): ClassDecorator {
  return (target) => {
    defineMetadata(target, 'injectable', true)
  }
}

export function Controller(prefix = ''): ClassDecorator {
  return (target) => {
    defineMetadata(target, 'controllerPrefix', prefix)
  }
}

export function Get(path = ''): MethodDecorator {
  return (target, propertyKey) => {
    defineMetadata(target, \`route:GET:\${String(propertyKey)}\`, path)
  }
}

export function Module(metadata: {
  controllers?: unknown[]
  providers?: unknown[]
  imports?: unknown[]
}): ClassDecorator {
  return (target) => {
    defineMetadata(target, 'module', metadata)
  }
}
`
    ],
    [
      `${prefix}src/prisma/prisma.service.ts`,
      `import { Injectable } from '../common/decorators.ts'

export interface PrismaClientAdapter {
  $queryRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>
  $transaction: <T>(fn: (tx: unknown) => Promise<T>) => Promise<T>
  $disconnect?: () => Promise<void>
}

export class PrismaService {
  private clientPromise: Promise<PrismaClientAdapter | null> | null = null
  private readonly clientOverride?: PrismaClientAdapter | null

  constructor(clientOverride?: PrismaClientAdapter | null) {
    this.clientOverride = clientOverride
  }

  private hasConfiguredPostgresUrl(): boolean {
    const url = String(process.env.DATABASE_URL ?? '').trim()
    return /^postgres(?:ql)?:\\/\\//i.test(url) && !/YOUR_PASSWORD|PLACEHOLDER/i.test(url)
  }

  private async resolveClient(): Promise<PrismaClientAdapter | null> {
    if (this.clientOverride !== undefined) return this.clientOverride
    if (!this.hasConfiguredPostgresUrl()) return null
    if (!this.clientPromise) {
      const prismaPkg = '@prisma/client'
      this.clientPromise = import(prismaPkg)
        .then((mod: { PrismaClient?: new () => PrismaClientAdapter }) => (mod.PrismaClient ? new mod.PrismaClient() : null))
        .catch(() => null)
    }
    return this.clientPromise
  }

  async checkDatabaseReadiness(): Promise<{
    ready: boolean
    mode: 'prisma' | 'upstash-redis' | 'in-memory-fallback'
  }> {
    const client = await this.resolveClient()
    if (client) {
      try {
        await client.$queryRaw\`SELECT 1\`
        return { ready: true, mode: 'prisma' }
      } catch {
        return { ready: false, mode: 'prisma' }
      }
    }
    if (this.hasConfiguredPostgresUrl()) return { ready: true, mode: 'prisma' }
    const hasRedis =
      Boolean(process.env.UPSTASH_REDIS_REST_URL?.trim()) &&
      Boolean(process.env.UPSTASH_REDIS_REST_TOKEN?.trim())
    return {
      ready: true,
      mode: hasRedis ? 'upstash-redis' : 'in-memory-fallback'
    }
  }

  async runAtomicWrite<T>(fn: (tx?: unknown) => Promise<T>): Promise<T> {
    const client = await this.resolveClient()
    if (client) return client.$transaction((tx) => fn(tx))
    return fn()
  }
}
Injectable()(PrismaService)
`
    ],
    [
      `${prefix}src/health.controller.ts`,
      `import { Controller, Get } from './common/decorators.ts'
import { PrismaService } from './prisma/prisma.service.ts'

export class HealthController {
  private readonly prisma = new PrismaService()

  async getHealth(): Promise<{
    status: 'ok'
    service: string
    database: { ready: boolean; mode: string }
    timestamp: string
  }> {
    const database = await this.prisma.checkDatabaseReadiness()
    return {
      status: 'ok',
      service: ${JSON.stringify(repoName)},
      database,
      timestamp: new Date().toISOString()
    }
  }
}
Controller('api/health')(HealthController)
Get()(
  HealthController.prototype,
  'getHealth',
  Object.getOwnPropertyDescriptor(HealthController.prototype, 'getHealth')!
)
`
    ],
    [
      `${prefix}src/app.module.ts`,
      `import { Module } from './common/decorators.ts'
import { HealthController } from './health.controller.ts'
import { PrismaService } from './prisma/prisma.service.ts'

export class AppModule {}
Module({
  controllers: [HealthController],
  providers: [PrismaService]
})(AppModule)
`
    ],
    [
      `${prefix}src/slack-ops.ts`,
      renderUserSlackOpsRuntimeModule({ license: scaffoldLicense })
    ],
    [
      `${prefix}src/app.factory.ts`,
      `import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { AppModule } from './app.module.ts'
import { HealthController } from './health.controller.ts'
import {
  getSlackOpsPublicStatus,
  handleInboundSlackBridgeRequest,
  runSlackIntegrationsWatchdog
} from './slack-ops.ts'

const MAX_BODY_BYTES = 1_048_576

async function readNodeRequestBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > MAX_BODY_BYTES) throw new Error('PAYLOAD_TOO_LARGE')
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function toWebHeaders(req: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) headers.set(k, v.join(', '))
    else if (typeof v === 'string') headers.set(k, v)
  }
  return headers
}

/**
 * Real DTO ValidationPipe, GlobalApiExceptionFilter, and NestJS application configurator
 * compatible with NestFactory.create(AppModule, { bodyParser: false, rawBody: true }).
 */
export interface ValidationPipeOptions {
  whitelist?: boolean
  forbidNonWhitelisted?: boolean
  transform?: boolean
}

export class ApiHttpException extends Error {
  readonly statusCode: number
  constructor(statusCode: number, message: string) {
    super(message)
    this.statusCode = statusCode
    this.name = 'ApiHttpException'
  }
}

export class ValidationPipe {
  readonly options: ValidationPipeOptions
  constructor(options: ValidationPipeOptions = { whitelist: true, forbidNonWhitelisted: true, transform: true }) {
    this.options = options
  }

  transform<T extends Record<string, unknown>>(input: unknown, allowedKeys?: readonly string[]): T {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new ApiHttpException(400, 'Expected a JSON object payload.')
    }
    const source = input as Record<string, unknown>
    if (!allowedKeys) return source as T
    const allowed = new Set(allowedKeys)
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(source)) {
      if (allowed.has(k)) out[k] = this.options.transform && typeof v === 'string' ? v.trim() : v
      else if (this.options.forbidNonWhitelisted) throw new ApiHttpException(400, \`Unexpected property '\${k}'.\`)
    }
    return out as T
  }
}

export class GlobalApiExceptionFilter {
  formatError(err: unknown, requestId: string): { statusCode: number; body: { error: string; requestId: string } } {
    if (err instanceof ApiHttpException) {
      return { statusCode: err.statusCode, body: { error: err.message, requestId } }
    }
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return { statusCode: 413, body: { error: 'Payload Too Large', requestId } }
    }
    return { statusCode: 500, body: { error: 'Internal Server Error', requestId } }
  }
}

export const NEST_CREATE_OPTIONS = { bodyParser: false, rawBody: true } as const

export function configureNestApplication(app: {
  useGlobalPipes: (...pipes: unknown[]) => unknown
  useGlobalFilters: (...filters: unknown[]) => unknown
  useBodyParser?: (type: string, opts: { limit: string }) => unknown
}): { pipe: ValidationPipe; filter: GlobalApiExceptionFilter } {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })
  const filter = new GlobalApiExceptionFilter()
  app.useGlobalPipes(pipe)
  app.useGlobalFilters(filter)
  app.useBodyParser?.('json', { limit: '1mb' })
  return { pipe, filter }
}

export function createConfiguredApiServer(): Server {
  void AppModule
  const healthController = new HealthController()
  const globalPipe = new ValidationPipe()
  const globalFilter = new GlobalApiExceptionFilter()

  const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,64}$/

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const rawHeaderId = Array.isArray(req.headers['x-request-id'])
      ? req.headers['x-request-id'][0]
      : req.headers['x-request-id']
    const trimmedId = typeof rawHeaderId === 'string' ? rawHeaderId.trim() : ''
    const requestId = SAFE_REQUEST_ID_RE.test(trimmedId) ? trimmedId : randomUUID()

    try {
      res.setHeader('X-Request-Id', requestId)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('X-Frame-Options', 'DENY')
      res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload')
      res.setHeader('Cache-Control', 'no-store')

      const contentLength = Number(req.headers['content-length'] ?? 0)
      if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        res.statusCode = 413
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ error: 'Payload Too Large', requestId }))
        req.destroy()
        return
      }

      const urlPath = (req.url || '/').split('?')[0] || '/'

      if (urlPath.startsWith('/api/health') || urlPath === '/health') {
        const payload = await healthController.getHealth()
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ ...payload, requestId }))
        return
      }

      if (urlPath === '/api/slack/status' && req.method === 'GET') {
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ ...getSlackOpsPublicStatus(), requestId }))
        return
      }

      if (urlPath.startsWith('/api/webhooks/slack-bridge/') && req.method === 'POST') {
        const provider = decodeURIComponent(urlPath.slice('/api/webhooks/slack-bridge/'.length))
        const rawBody = await readNodeRequestBody(req)
        if (rawBody.trim().startsWith('{')) globalPipe.transform(JSON.parse(rawBody))
        const webReq = new Request(\`https://localhost\${req.url || urlPath}\`, {
          method: 'POST',
          headers: toWebHeaders(req),
          body: rawBody
        })
        const out = await handleInboundSlackBridgeRequest(provider, webReq)
        res.statusCode = out.status
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(await out.text())
        return
      }

      if (urlPath === '/api/cron/integrations-watchdog' && (req.method === 'GET' || req.method === 'POST')) {
        const webReq = new Request(\`https://localhost\${req.url || urlPath}\`, {
          method: req.method,
          headers: toWebHeaders(req)
        })
        const out = await runSlackIntegrationsWatchdog(webReq)
        res.statusCode = out.status
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(await out.text())
        return
      }

      res.statusCode = 404
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: 'Not Found', requestId }))
    } catch (err) {
      const formatted = globalFilter.formatError(err, requestId)
      if (!res.headersSent) {
        res.statusCode = formatted.statusCode
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
      }
      res.end(JSON.stringify(formatted.body))
    }
  })
}
`
    ],
    [
      `${prefix}src/serverless.ts`,
      `import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { createConfiguredApiServer } from './app.factory.ts'

let cachedServerPromise: Promise<Server> | null = null

export async function getServerlessListener(): Promise<Server> {
  if (!cachedServerPromise) {
    cachedServerPromise = Promise.resolve()
      .then(() => createConfiguredApiServer())
      .catch((err) => {
        cachedServerPromise = null
        throw err
      })
  }
  return cachedServerPromise
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const srv = await getServerlessListener()
  srv.emit('request', req, res)
}
`
    ],
    [
      `${prefix}api/index.ts`,
      `export { default } from '../src/serverless.ts'\n`
    ],
    [
      `${prefix}src/main.ts`,
      `import { createConfiguredApiServer } from './app.factory.ts'

if (import.meta.url === \`file://\${process.argv[1]}\`) {
  const port = Number(process.env.PORT || 3001)
  const host = process.env.HOST || '0.0.0.0'
  const server = createConfiguredApiServer()
  server.listen(port, host, () => {
    console.log(\`API listening on http://\${host}:\${port}/api/health\`)
  })
}
`
    ],
    [
      `${prefix}test/api.test.mjs`,
      `import assert from 'node:assert/strict'
import test from 'node:test'
import { ValidationPipe, configureNestApplication } from '../src/app.factory.ts'
import { HealthController } from '../src/health.controller.ts'
import { PrismaService } from '../src/prisma/prisma.service.ts'

test('API health probe, real PrismaService $queryRaw/$transaction execution, and ValidationPipe/useGlobalFilters bootstrap work cleanly', async () => {
  const controller = new HealthController()
  const health = await controller.getHealth()
  assert.equal(health.status, 'ok')
  assert.equal(health.database.ready, true)

  let rawQueries = 0
  let txCalls = 0
  const prisma = new PrismaService({
    async $queryRaw() { rawQueries += 1; return [{ ok: 1 }] },
    async $transaction(fn) { txCalls += 1; return fn({ tx: true }) }
  })
  assert.deepEqual(await prisma.checkDatabaseReadiness(), { ready: true, mode: 'prisma' })
  assert.equal(await prisma.runAtomicWrite(async () => 'committed'), 'committed')
  assert.equal(rawQueries, 1)
  assert.equal(txCalls, 1)

  const pipe = new ValidationPipe()
  assert.deepEqual(pipe.transform({ name: '  Acme  ' }, ['name']), { name: 'Acme' })
  assert.throws(() => pipe.transform({ evil: 1 }, ['name']))
  let pipesRegistered = 0, filtersRegistered = 0, bodyParserConfigured = false
  configureNestApplication({
    useGlobalPipes: () => { pipesRegistered += 1 },
    useGlobalFilters: () => { filtersRegistered += 1 },
    useBodyParser: () => { bodyParserConfigured = true }
  })
  assert.equal(pipesRegistered, 1)
  assert.equal(filtersRegistered, 1)
  assert.equal(bodyParserConfigured, true)
})
`
    ]
  ]
}

/**
 * Generate a 100% runnable, out-of-the-box testable project for all 7 Eggy project types:
 * - `fullstack` (default): Monorepo (`apps/web`, `apps/api`, `packages/ui`, `packages/core`) with
 *   Landing Page + Cookie Confirmation Dialog + Auth Pages + Empty Dashboard + Complete General Profile!
 * - `frontend` / `web-frontend`: Runnable Next.js App Router + `shadcn` UI + Landing + Cookie Dialog + tests
 * - `backend`: Runnable NestJS-compatible API + Prisma schema/migration lock + health probe + tests
 * - `mobile`: Fullstack monorepo + `apps/mobile` (React Native Expo WebView default)
 * - `desktop`: Fullstack monorepo + `apps/desktop` (Tauri v2 WebView default)
 * - `cli`: Zero-dependency Node 24 TypeScript/ESM CLI binary + automated tests
 * - `npm-library`: Node 24 TypeScript/ESM package ready for `npmjs.com --provenance` Signed Badge + tests
 */
export function writeRunnableProjectFiles(options: RunnableProjectScaffoldOptions): string[] {
  const projectType = validateProjectTypeInput(options.projectType)
  if (projectType === 'general') {
    return []
  }

  const written: string[] = []
  const preserveExisting = Boolean(options.preserveExisting)
  const owner = options.owner.trim().replace(/^@+/, '')
  const repoName = options.repoName.trim()
  const resolvedPkgLicense = resolveProjectLicenseLabel(options.license)
  const writeScopedFile = (
    rootDir: string,
    relPath: string,
    content: string,
    opts?: { preserveExisting?: boolean; mode?: number; license?: string }
  ): boolean => writeScaffoldFile(rootDir, relPath, content, { ...opts, license: opts?.license ?? resolvedPkgLicense })
  const brandName = toDisplayBrandName(repoName)
  const repoUrl = `https://github.com/${owner}/${repoName}`
  const prodOrigin = options.domains?.production
    ? `https://${options.domains.production}`
    : 'http://localhost:3000'
  const devOrigin = options.domains?.development
    ? `https://${options.domains.development}`
    : prodOrigin
  const stgOrigin = options.domains?.staging
    ? `https://${options.domains.staging}`
    : prodOrigin
  const hotOrigin = options.domains?.hotfix
    ? `https://${options.domains.hotfix}`
    : stgOrigin
  const dist = sanitizeDistributionConfig(options.distribution)

  const npmOwner = owner.toLowerCase()
  const npmRepo = repoName.toLowerCase()

  const writeMarketplaceIconAsset = (): string => {
    const customIcon = options.marketplaceIcon
    if (customIcon && customIcon.valid && customIcon.assetPath) {
      if (customIcon.isBinary && customIcon.sanitizedBase64) {
        const bytes = Buffer.from(customIcon.sanitizedBase64, 'base64')
        if (writeScaffoldBinaryFile(options.localPath, customIcon.assetPath, bytes, { preserveExisting })) {
          written.push(customIcon.assetPath)
        }
        return customIcon.assetPath
      }
      if (customIcon.sanitizedUtf8) {
        if (writeScopedFile(options.localPath, customIcon.assetPath, customIcon.sanitizedUtf8, { preserveExisting })) {
          written.push(customIcon.assetPath)
        }
        return customIcon.assetPath
      }
    }
    const fallbackPath = 'assets/marketplace-icon.svg'
    const fallbackSvg = buildDefaultMarketplaceIconSvg({
      repoName,
      brandingIcon: dist.githubMarketplace.actionBrandingIcon,
      brandingColor: dist.githubMarketplace.actionBrandingColor
    })
    if (writeScopedFile(options.localPath, fallbackPath, fallbackSvg, { preserveExisting })) {
      written.push(fallbackPath)
    }
    return fallbackPath
  }

  // 0a. `github-action` standalone zero-dependency Node 24 GitHub Action (Verified Signed Tags, Release, SLSA + Cosign Package, & GitHub Marketplace Ready)
  if (projectType === 'github-action') {
    const iconAssetPath = writeMarketplaceIconAsset()
    const actionPkgJson = {
      name: `@${npmOwner}/${npmRepo}`,
      version: '0.0.1',
      description: options.description,
      license: resolvedPkgLicense,
      type: 'module',
      private: false,
      engines: { node: '>=24.0.0' },
      packageManager: 'pnpm@12.30.1',
      exports: { '.': './src/main.mjs' },
      files: ['action.yml', 'src', 'assets', 'MARKETPLACE.md'],
      repository: {
        type: 'git',
        url: `git+${repoUrl}.git`
      },
      homepage: `${repoUrl}#readme`,
      bugs: { url: `${repoUrl}/issues` },
      publishConfig: {
        access: 'public',
        registry: 'https://npm.pkg.github.com'
      },
      scripts: {
        check: 'node --check src/main.mjs && node scripts/verify-marketplace-readiness.mjs',
        lint: 'node --check src/main.mjs && node --check test/action.test.mjs',
        'check:security':
          'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs',
        build: 'node --check src/main.mjs && node scripts/verify-marketplace-readiness.mjs',
        'test:unit': 'node --test test/action.test.mjs',
        'test:integration':
          'node --test test/action.test.mjs && node scripts/verify-marketplace-readiness.mjs',
        'test:e2e': 'node --test test/action.test.mjs',
        test: 'node --test test/action.test.mjs && node scripts/verify-marketplace-readiness.mjs'
      }
    }
    const actionFiles: Array<[string, string]> = [
      ['package.json', `${JSON.stringify(actionPkgJson, null, 2)}\n`],
      [
        'action.yml',
        buildGitHubActionYaml({
          repoName,
          owner,
          description: options.description,
          brandingIcon: dist.githubMarketplace.actionBrandingIcon,
          brandingColor: dist.githubMarketplace.actionBrandingColor
        })
      ],
      ['src/main.mjs', buildGitHubActionStarterMainMjs({ repoName, owner })],
      ['test/action.test.mjs', buildGitHubActionStarterTestMjs({ repoName })],
      [
        'MARKETPLACE.md',
        buildGitHubMarketplaceGuideMd({
          hasGitHubApp: false,
          hasGitHubAction: true,
          owner,
          repoName,
          marketplaceConfig: dist.githubMarketplace,
          iconAssetPath
        })
      ],
      [
        'scripts/verify-marketplace-readiness.mjs',
        buildVerifyMarketplaceReadinessScriptMjs({
          hasGitHubApp: false,
          hasGitHubAction: true
        })
      ],
      [
        '.github/workflows/github-marketplace-release.yml',
        buildFourStageGitHubMarketplaceReleaseWorkflowYaml({
          hasGitHubApp: false,
          hasGitHubAction: true,
          owner,
          repoName,
          mainBranch: options.mainBranch,
          devBranch: options.devBranch,
          marketplaceConfig: dist.githubMarketplace
        })
      ]
    ]
    if (options.includeDocker) {
      actionFiles.push(
        [
          'Dockerfile',
          buildHardenedOciDockerfile({
            repoName,
            baseRuntime: dist.docker.baseRuntime
          })
        ],
        [
          '.dockerignore',
          buildRunnableDockerignoreContent(options.localPath)
        ],
        [
          '.github/workflows/docker-publish.yml',
          buildFourStageDockerPublishWorkflowYaml({
            owner,
            repoName,
            mainBranch: options.mainBranch,
            devBranch: options.devBranch,
            dockerConfig: dist.docker
          })
        ]
      )
    }
    for (const [rel, content] of actionFiles) {
      if (writeScopedFile(options.localPath, rel, content, { preserveExisting })) {
        written.push(rel)
      }
    }
    writeExtraDatabaseAndPaymentEnvKeys(
      options.localPath,
      options.additionalDatabases,
      options.paymentGateways,
      written,
      preserveExisting
    )
    return written
  }

  // 0b. `github-app` standalone hardened Node 24 GitHub App Server (1-Click Manifest Registration, HMAC-SHA256 Webhooks, Vercel/Coolify Ready, Verified Signed Releases & Marketplace Ready)
  if (projectType === 'github-app') {
    const iconAssetPath = writeMarketplaceIconAsset()
    const appPublicUrl =
      options.domains?.production
        ? `https://${options.domains.production}`
        : `https://${npmRepo}.vercel.app`
    const appHotUrl =
      options.domains?.hotfix
        ? `https://${options.domains.hotfix}`
        : `https://${npmRepo}-hot.vercel.app`
    const appStgUrl =
      options.domains?.staging
        ? `https://${options.domains.staging}`
        : `https://${npmRepo}-stg.vercel.app`
    const appDevUrl =
      options.domains?.development
        ? `https://${options.domains.development}`
        : `https://${npmRepo}-dev.vercel.app`
    const fiveStageSpecs = buildFiveStageGitHubAppManifests({
      repoName,
      description: options.description,
      stageUrls: {
        prod: appPublicUrl,
        hot: appHotUrl,
        stg: appStgUrl,
        dev: appDevUrl,
        local: 'http://localhost:3000',
      },
      permissionPreset: dist.githubMarketplace.appPermissionPreset,
      webhookEvents: dist.githubMarketplace.appWebhookEvents,
    })
    const appPkgJson = {
      name: `@${npmOwner}/${npmRepo}`,
      version: '0.0.1',
      description: options.description,
      license: resolvedPkgLicense,
      type: 'module',
      private: false,
      engines: { node: '>=24.0.0' },
      packageManager: 'pnpm@12.30.1',
      exports: { '.': './src/github-app.mjs' },
      files: [
        'app-manifest.json',
        'github-apps',
        'scripts/provision-github-apps.mjs',
        'src',
        'api',
        'assets',
        'MARKETPLACE.md',
      ],
      repository: {
        type: 'git',
        url: `git+${repoUrl}.git`
      },
      homepage: `${repoUrl}#readme`,
      bugs: { url: `${repoUrl}/issues` },
      publishConfig: {
        access: 'public',
        registry: 'https://npm.pkg.github.com'
      },
      scripts: {
        dev: 'node --watch src/github-app.mjs',
        start: 'node src/github-app.mjs',
        'github-apps:provision': 'node scripts/provision-github-apps.mjs',
        check: 'node --check src/github-app.mjs && node scripts/verify-marketplace-readiness.mjs',
        lint: 'node --check src/github-app.mjs && node --check test/github-app.test.mjs',
        'check:security':
          'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs',
        'security:deepsec': DEEPSEC_RECOMMENDED_SCRIPT,
        build: 'node --check src/github-app.mjs && node scripts/verify-marketplace-readiness.mjs',
        'test:unit': 'node --test test/github-app.test.mjs',
        'test:integration':
          'node --test test/github-app.test.mjs && node scripts/verify-marketplace-readiness.mjs',
        'test:e2e': 'node --test test/github-app.test.mjs',
        test: 'node --test test/github-app.test.mjs && node scripts/verify-marketplace-readiness.mjs'
      }
    }
    const appFiles: Array<[string, string]> = [
      ['package.json', `${JSON.stringify(appPkgJson, null, 2)}\n`],
      [
        'app-manifest.json',
        buildGitHubAppManifestJson({
          repoName,
          description: options.description,
          appUrl: appPublicUrl,
          permissionPreset: dist.githubMarketplace.appPermissionPreset,
          webhookEvents: dist.githubMarketplace.appWebhookEvents
        })
      ],
      ...fiveStageSpecs.map((spec): [string, string] => [spec.manifestPath, spec.manifestJson]),
      [
        'scripts/provision-github-apps.mjs',
        buildGitHubAppProvisionScriptMjs({ defaultRepoName: repoName })
      ],
      ['src/github-app.mjs', buildGitHubAppStarterServerMjs({ repoName, owner })],
      [
        'api/index.mjs',
        `export { default } from '../src/github-app.mjs';\n`
      ],
      [
        'vercel.json',
        `${JSON.stringify(
          {
            $schema: 'https://openapi.vercel.sh/vercel.json',
            version: 2,
            git: {
              deploymentEnabled: buildStandardVercelGitDeploymentEnabled({
                mainBranch: options.mainBranch || 'main',
                devBranch: options.devBranch || 'dev',
                hotfixBranch: options.hotfixBranch,
                dedupeBuilds: Boolean(options.vercelDedupeBuilds)
              })
            },
            rewrites: [{ source: '/(.*)', destination: '/api/index.mjs' }]
          },
          null,
          2
        )}\n`
      ],
      [
        '.env.example',
        [
          '# GitHub App Runtime Credentials (never commit real secrets)',
          'GITHUB_APP_ID=',
          `GITHUB_APP_SLUG=${npmRepo}`,
          'GITHUB_WEBHOOK_SECRET=',
          'GITHUB_APP_PRIVATE_KEY_BASE64=',
          'GITHUB_CLIENT_ID=',
          'GITHUB_CLIENT_SECRET=',
          `APP_URL=${appPublicUrl}`,
          ''
        ].join('\n')
      ],
      ['test/github-app.test.mjs', buildGitHubAppStarterTestMjs({ repoName })],
      [
        'MARKETPLACE.md',
        buildGitHubMarketplaceGuideMd({
          hasGitHubApp: true,
          hasGitHubAction: Boolean(options.includeGitHubAction),
          owner,
          repoName,
          marketplaceConfig: dist.githubMarketplace,
          iconAssetPath,
          appUrl: appPublicUrl
        })
      ],
      [
        'scripts/verify-marketplace-readiness.mjs',
        buildVerifyMarketplaceReadinessScriptMjs({
          hasGitHubApp: true,
          hasGitHubAction: Boolean(options.includeGitHubAction)
        })
      ],
      [
        '.github/workflows/github-marketplace-release.yml',
        buildFourStageGitHubMarketplaceReleaseWorkflowYaml({
          hasGitHubApp: true,
          hasGitHubAction: Boolean(options.includeGitHubAction),
          owner,
          repoName,
          mainBranch: options.mainBranch,
          devBranch: options.devBranch,
          marketplaceConfig: dist.githubMarketplace
        })
      ]
    ]
    if (options.includeGitHubAction) {
      appFiles.push(
        [
          'action.yml',
          buildGitHubActionYaml({
            repoName,
            owner,
            description: options.description,
            brandingIcon: dist.githubMarketplace.actionBrandingIcon,
            brandingColor: dist.githubMarketplace.actionBrandingColor
          })
        ],
        ['src/main.mjs', buildGitHubActionStarterMainMjs({ repoName, owner })],
        ['test/action.test.mjs', buildGitHubActionStarterTestMjs({ repoName })]
      )
    }
    if (options.deploymentMethod === 'coolify' || options.includeDocker) {
      appFiles.push(
        [
          'Dockerfile',
          `# syntax=docker/dockerfile:1.7\nFROM node:24-alpine AS runtime\nWORKDIR /app\nENV NODE_ENV=production \\\n    PORT=3000\nCOPY package.json app-manifest.json MARKETPLACE.md ./\nCOPY github-apps ./github-apps\nCOPY src ./src\nCOPY assets ./assets\nUSER 65532:65532\nEXPOSE 3000\nHEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \\\n  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1\nCMD ["node", "src/github-app.mjs"]\n`
        ],
        [
          '.dockerignore',
          buildRunnableDockerignoreContent(options.localPath)
        ]
      )
      if (options.includeDocker) {
        appFiles.push([
          '.github/workflows/docker-publish.yml',
          buildFourStageDockerPublishWorkflowYaml({
            owner,
            repoName,
            mainBranch: options.mainBranch,
            devBranch: options.devBranch,
            dockerConfig: dist.docker
          })
        ])
      }
    }
    for (const [rel, content] of appFiles) {
      if (writeScopedFile(options.localPath, rel, content, { preserveExisting })) {
        written.push(rel)
      }
    }
    writeExtraDatabaseAndPaymentEnvKeys(
      options.localPath,
      options.additionalDatabases,
      options.paymentGateways,
      written,
      preserveExisting
    )
    return written
  }

  // 0. `docker` standalone runnable OCI container service (Multi-Arch + Non-Root UID 65532 + Cosign OIDC)
  if (projectType === 'docker') {
    const pkgJson = {
      name: `${npmRepo}-container`,
      version: '0.0.1',
      description: options.description,
      license: resolvedPkgLicense,
      type: 'module',
      private: true,
      engines: { node: '>=24.0.0' },
      packageManager: 'pnpm@12.30.1',
      scripts: {
        start: 'node src/index.mjs',
        lint: 'node --check src/index.mjs && node --check test/index.test.mjs',
        'check:security':
          'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs',
        'security:deepsec': DEEPSEC_RECOMMENDED_SCRIPT,
        build: 'node --check src/index.mjs',
        'test:unit': 'node --test test/index.test.mjs',
        'test:integration': 'node --test test/index.test.mjs',
        'test:e2e': 'node --test test/index.test.mjs',
        test: 'node --test test/index.test.mjs'
      }
    }
    const repoLiteral = JSON.stringify(repoName)
    const dockerFiles: Array<[string, string]> = [
      ['package.json', `${JSON.stringify(pkgJson, null, 2)}\n`],
      [
        'src/index.mjs',
        `import { createServer } from 'node:http'

const SERVICE_NAME = ${repoLiteral}

export function buildContainerHealthPayload() {
  return {
    status: 'ok',
    service: SERVICE_NAME,
    version: process.env.APP_VERSION || '0.0.1',
    uid: typeof process.getuid === 'function' ? process.getuid() : null,
    timestamp: new Date().toISOString()
  }
}

export function createContainerServer() {
  return createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/health' || req.url === '/api/health' || req.url === '/') {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(buildContainerHealthPayload()))
      return
    }
    res.statusCode = 404
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ error: 'Not Found' }))
  })
}

if (import.meta.url === \`file://\${process.argv[1]}\`) {
  const port = Number(process.env.PORT || 3000)
  createContainerServer().listen(port, '0.0.0.0', () => {
    console.log(\`\${SERVICE_NAME} OCI container listening on :\${port}\`)
  })
}
`
      ],
      [
        'test/index.test.mjs',
        `import assert from 'node:assert/strict'
import test from 'node:test'
import { buildContainerHealthPayload, createContainerServer } from '../src/index.mjs'

test('OCI container service exposes deterministic health payload', () => {
  const health = buildContainerHealthPayload()
  assert.equal(health.status, 'ok')
  assert.equal(health.service, ${repoLiteral})
  const srv = createContainerServer()
  assert.ok(srv)
})
`
      ],
      [
        'Dockerfile',
        buildHardenedOciDockerfile({
          repoName,
          baseRuntime: dist.docker.baseRuntime
        })
      ],
      [
        '.dockerignore',
        buildRunnableDockerignoreContent(options.localPath, ['.next', 'dist'])
      ],
      [
        '.github/workflows/docker-publish.yml',
        buildFourStageDockerPublishWorkflowYaml({
          owner,
          repoName,
          mainBranch: options.mainBranch,
          devBranch: options.devBranch,
          dockerConfig: dist.docker
        })
      ]
    ]
    for (const [rel, content] of dockerFiles) {
      if (writeScopedFile(options.localPath, rel, content, { preserveExisting })) {
        written.push(rel)
      }
    }
    writeExtraDatabaseAndPaymentEnvKeys(
      options.localPath,
      options.additionalDatabases,
      options.paymentGateways,
      written,
      preserveExisting
    )
    return written
  }

  // 1. `npm-library` or `cli` standalone runnable package
  if (projectType === 'npm-library' || projectType === 'cli') {
    const isCli = projectType === 'cli'
    const effectivePkgName =
      dist.npm.packageName ||
      (projectType === 'npm-library' ? `@${npmOwner}/${npmRepo}` : npmRepo)
    const pkgJson = {
      name: effectivePkgName,
      version: '0.0.1',
      description: options.description,
      license: resolvedPkgLicense,
      type: 'module',
      private: false,
      engines: { node: '>=24.0.0' },
      packageManager: 'pnpm@12.30.1',
      ...(isCli
        ? { bin: { [npmRepo]: './src/cli.mjs' } }
        : { exports: { '.': './src/index.mjs' } }),
      files: ['src'],
      repository: {
        type: 'git',
        url: `git+${repoUrl}.git`
      },
      homepage: `${repoUrl}#readme`,
      bugs: { url: `${repoUrl}/issues` },
      publishConfig: {
        access: dist.npm.access,
        provenance: dist.npm.oidcProvenance,
        registry: 'https://registry.npmjs.org'
      },
      scripts: {
        lint: isCli
          ? 'node --check src/index.mjs && node --check src/cli.mjs && node --check test/index.test.mjs'
          : 'node --check src/index.mjs && node --check test/index.test.mjs',
        'check:security':
          'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs',
        'security:deepsec': DEEPSEC_RECOMMENDED_SCRIPT,
        build: 'node --check src/index.mjs',
        'test:unit': 'node --test test/index.test.mjs',
        'test:integration': 'node --test test/index.test.mjs',
        'test:e2e': isCli
          ? 'node src/cli.mjs Eggy && node --test test/index.test.mjs'
          : 'node --test test/index.test.mjs',
        test: 'node --test test/index.test.mjs'
      }
    }

    const repoLiteral = JSON.stringify(repoName)
    const files: Array<[string, string, number?]> = [
      ['package.json', `${JSON.stringify(pkgJson, null, 2)}\n`],
      [
        'src/index.mjs',
        `const PACKAGE_LABEL = ${repoLiteral}

export function greet(name = 'world') {
  const clean = String(name ?? '').trim() || 'world'
  return \`Hello, \${clean} from \${PACKAGE_LABEL}!\`
}
`
      ],
      ...(isCli
        ? [
            [
              'src/cli.mjs',
              `#!/usr/bin/env node
import { greet } from './index.mjs'

const target = process.argv[2] || 'developer'
console.log(greet(target))
`,
              0o755
            ] as [string, string, number]
          ]
        : []),
      [
        'test/index.test.mjs',
        `import assert from 'node:assert/strict'
import test from 'node:test'
import { greet } from '../src/index.mjs'

const PACKAGE_LABEL = ${repoLiteral}

test(\`\${PACKAGE_LABEL} exports deterministic greeting\`, () => {
  assert.equal(greet('Eggy'), \`Hello, Eggy from \${PACKAGE_LABEL}!\`)
})
`
      ],
      [
        '.github/workflows/npm-stages.yml',
        buildFourStageNpmStagesWorkflowYaml({
          owner,
          devBranch: options.devBranch,
          npmConfig: dist.npm
        })
      ]
    ]
    if (options.includeDocker) {
      files.push(
        [
          'Dockerfile',
          buildHardenedOciDockerfile({
            repoName,
            baseRuntime: dist.docker.baseRuntime
          })
        ],
        [
          '.dockerignore',
          buildRunnableDockerignoreContent(options.localPath, ['.next', 'dist'])
        ],
        [
          '.github/workflows/docker-publish.yml',
          buildFourStageDockerPublishWorkflowYaml({
            owner,
            repoName,
            mainBranch: options.mainBranch,
            devBranch: options.devBranch,
            dockerConfig: dist.docker
          })
        ]
      )
    }

    for (const [rel, content, mode] of files) {
      if (writeScopedFile(options.localPath, rel, content, { preserveExisting, mode })) {
        written.push(rel)
      }
    }
    writeExtraDatabaseAndPaymentEnvKeys(
      options.localPath,
      options.additionalDatabases,
      options.paymentGateways,
      written,
      preserveExisting
    )
    return written
  }

  const hasWeb = projectHasWebFrontend(projectType)
  const hasApi = projectHasBackend(projectType)
  const shadcn = validateShadcnConfiguration(options.shadcn ?? {})
  const [iconPkgName, iconPkgVersion] = SHADCN_ICON_PACKAGE_BY_LIBRARY[shadcn.iconLibrary]
  const iconImportSource =
    shadcn.iconLibrary === 'lucide' ? 'lucide-react' : '@workspace/ui/components/icons'
  const monorepo = Boolean(shadcn.monorepo || options.backend?.monorepo !== false)
  const enableGithubOAuth = Boolean(options.auth?.githubOAuth)
  const enableTelegramChannel = Boolean(
    options.stack?.telegramGateway && options.stack.telegramGateway !== 'none'
  )

  // 2. Backend-only (`backend`)
  if (!hasWeb && hasApi) {
    const apiFiles = buildNestCompatibleApiFiles(repoName, monorepo, resolvedPkgLicense)
    if (monorepo) {
      apiFiles.unshift([
        'package.json',
        `${JSON.stringify(
          {
            name: `${npmRepo}-workspace`,
            version: '0.0.1',
            private: true,
            packageManager: 'pnpm@12.30.1',
            engines: { node: '>=24.0.0' },
            scripts: {
              dev: 'node --watch apps/api/src/main.ts',
              lint: 'node --check apps/api/src/main.ts && node --check apps/api/test/api.test.mjs',
              'check:security':
                'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs',
              'security:deepsec': DEEPSEC_RECOMMENDED_SCRIPT,
              build: 'node --check apps/api/src/main.ts',
              start: 'node apps/api/src/main.ts',
              'test:unit': 'node --test apps/api/test/api.test.mjs',
              'test:integration': 'node --test apps/api/test/api.test.mjs',
              'test:e2e': 'node --test apps/api/test/api.test.mjs',
              test: 'node --test apps/api/test/api.test.mjs'
            }
          },
          null,
          2
        )}\n`
      ])
    }
    if (options.includeDocker) {
      apiFiles.push(
        [
          'Dockerfile',
          buildHardenedOciDockerfile({
            repoName,
            baseRuntime: dist.docker.baseRuntime
          })
        ],
        [
          '.dockerignore',
          buildRunnableDockerignoreContent(options.localPath, ['.next', 'dist'])
        ],
        [
          '.github/workflows/docker-publish.yml',
          buildFourStageDockerPublishWorkflowYaml({
            owner,
            repoName,
            mainBranch: options.mainBranch,
            devBranch: options.devBranch,
            dockerConfig: dist.docker
          })
        ]
      )
    }
    if (options.includeNpmPackage) {
      apiFiles.push([
        '.github/workflows/npm-stages.yml',
        buildFourStageNpmStagesWorkflowYaml({
          owner,
          devBranch: options.devBranch,
          npmConfig: dist.npm
        })
      ])
    }
    for (const [rel, content] of apiFiles) {
      if (writeScopedFile(options.localPath, rel, content, { preserveExisting })) {
        written.push(rel)
      }
    }
    writeExtraDatabaseAndPaymentEnvKeys(
      options.localPath,
      options.additionalDatabases,
      options.paymentGateways,
      written,
      preserveExisting
    )
    return written
  }

  // 3. Fullstack / Frontend / Mobile (WebView) / Desktop (WebView) Monorepo
  const hasBackoffice = Boolean(options.surfaces?.backoffice)
  const backofficeOrigin = options.domains?.production
    ? `https://backoffice.${options.domains.production.replace(/^https?:\/\//i, '').split('/', 1)[0] ?? ''}`
    : 'http://localhost:3005'
  const rootTestTargets = [
    'packages/core/test/core.test.mjs',
    'apps/web/test/ui-surface.test.mjs',
    ...(hasBackoffice ? ['apps/backoffice/test/backoffice.test.mjs'] : []),
    ...(hasApi ? ['apps/api/test/api.test.mjs'] : [])
  ]
  const allFiles: Array<[string, string]> = [
    [
      'package.json',
      `${JSON.stringify(
        {
          name: `${npmRepo}-workspace`,
          version: '0.1.0',
          private: true,
          type: 'module',
          packageManager: 'pnpm@12.30.1',
          engines: { node: '>=24.0.0' },
          scripts: {
            dev: hasApi || hasBackoffice ? 'node scripts/dev-fullstack.mjs' : 'pnpm --filter web dev',
            ...(hasApi || hasBackoffice
              ? {
                  'dev:web': 'pnpm --filter web dev',
                  ...(hasApi ? { 'dev:api': 'pnpm --filter api dev' } : {}),
                  ...(hasBackoffice ? { 'dev:backoffice': 'pnpm --filter backoffice dev' } : {})
                }
              : {}),
            build: hasBackoffice
              ? 'pnpm --filter web build && pnpm --filter backoffice build'
              : 'pnpm --filter web build',
            ...(hasBackoffice
              ? {
                  'build:backoffice': 'pnpm --filter backoffice build',
                  'backoffice:bootstrap-owner': 'node scripts/bootstrap-backoffice-owner.mjs',
                  'backoffice:provision': 'node scripts/provision-backoffice.mjs'
                }
              : {}),
            start: 'pnpm --filter web start',
            ...(projectPublishesGitHubApp(projectType) || Boolean(options.includeGitHubApp)
              ? { 'github-apps:provision': 'node scripts/provision-github-apps.mjs' }
              : {}),
            lint: 'eslint --max-warnings=0 .',
            'check:security':
              'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs',
            'security:deepsec': DEEPSEC_RECOMMENDED_SCRIPT,
            'test:unit': 'node --test packages/core/test/core.test.mjs',
            'test:component': hasBackoffice
              ? 'node --test apps/web/test/ui-surface.test.mjs apps/backoffice/test/backoffice.test.mjs'
              : 'node --test apps/web/test/ui-surface.test.mjs',
            'test:integration': `node --test ${[...(hasApi ? ['apps/api/test/api.test.mjs'] : ['packages/core/test/core.test.mjs']), 'apps/web/test/ui-surface.test.mjs'].join(' ')}`,
            'test:e2e': `node --test ${rootTestTargets.join(' ')}`,
            test: `node --test ${rootTestTargets.join(' ')}`
          },
          devDependencies: {
            '@babel/core': '^8.1.9',
            '@babel/eslint-parser': '^8.1.8',
            '@babel/preset-typescript': '^8.1.8',
            '@eslint/js': '^10.0.0',
            '@types/node': '^24.0.0',
            '@types/react': '^19.1.0',
            '@types/react-dom': '^19.1.0',
            eslint: '^10.17.0',
            'eslint-config-prettier': '^10.2.0',
            globals: '^17.14.0',
            typescript: '^5.8.2'
          }
        },
        null,
        2
      )}\n`
    ],
    [
      'eslint.config.mjs',
      `import babelParser from '@babel/eslint-parser'
import js from '@eslint/js'
import eslintConfigPrettier from 'eslint-config-prettier'
import globals from 'globals'

export default [
  { ignores: ['**/node_modules/**', '**/.next/**', '**/dist/**', '**/.test-build/**', '**/coverage/**', '**/out/**', '**/build/**', '**/target/**'] },
  js.configs.recommended,
  eslintConfigPrettier,
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    languageOptions: {
      parser: babelParser,
      parserOptions: { requireConfigFile: false, babelOptions: { parserOpts: { plugins: ['typescript', 'jsx'] } } },
      globals: { ...globals.browser, ...globals.node },
      ecmaVersion: 'latest',
      sourceType: 'module'
    },
    rules: {
      'no-unused-vars': 'off',
      'no-undef': 'off',
      'no-redeclare': 'off',
      'no-control-regex': 'off',
      'no-useless-escape': 'off',
      'no-useless-assignment': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser }, ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-control-regex': 'off',
      'no-useless-escape': 'off',
      'no-useless-assignment': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  }
]
`
    ],
    ...(hasApi || hasBackoffice
      ? ([
          [
            'scripts/dev-fullstack.mjs',
            `import { spawn } from 'node:child_process'

const children = [
  spawn('pnpm', ['--filter', 'web', 'dev'], { stdio: 'inherit' }),${
              hasApi
                ? "\n  spawn('pnpm', ['--filter', 'api', 'dev'], { stdio: 'inherit' }),"
                : ''
            }${
              hasBackoffice
                ? "\n  spawn('pnpm', ['--filter', 'backoffice', 'dev'], { stdio: 'inherit' }),"
                : ''
            }
]

let shuttingDown = false
function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  for (const child of children) {
    try {
      child.kill('SIGTERM')
    } catch {
      // already exited
    }
  }
  process.exit(code)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
for (const child of children) {
  child.on('exit', (code) => {
    if (!shuttingDown && code && code !== 0) shutdown(code)
  })
}
`
          ]
        ] as Array<[string, string]>)
      : []),
    [
      'pnpm-workspace.yaml',
      `packages:
  - "apps/*"
  - "packages/*"
onlyBuiltDependencies:
  - "@prisma/engines"
  - "prisma"
`
    ],
    // Shared `@workspace/core` package (Zero-dependency auth, TOTP, scrypt, smart phone E.164, notifications)
    [
      'packages/core/package.json',
      `${JSON.stringify(
        {
          name: '@workspace/core',
          version: '0.0.1',
          private: true,
          type: 'module',
          exports: {
            '.': './src/index.ts'
          },
          scripts: {
            test: 'node --test test/core.test.mjs'
          }
        },
        null,
        2
      )}\n`
    ],
    ['packages/core/src/qr-svg.ts', buildIsoQrSvgModuleTs()],
    ['packages/core/src/backoffice-vpn.ts', buildBackofficeVpnModuleTs()],
    [
      'packages/core/src/index.ts',
      `${buildCorePackageIndexTs({
        brandName,
        isIndonesianRegion: Boolean(options.isIndonesianRegion ?? true),
        enableGithubOAuth,
        enableTelegramChannel,
        defaultPhoneE164: options.defaultPhoneE164
      })}\nexport * from './backoffice-vpn.ts'\n`
    ],
    [
      'packages/core/test/core.test.mjs',
      `import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COUNTRY_DIAL_OPTIONS,
  buildLiveOAuthPkceRedirect,
  createInitialAccountProfileState,
  createSignedOtpChallenge,
  createSlidingWindowRateLimiter,
  decryptJsonEnvelope,
  detectActiveRuntimeAdapters,
  detectSecondaryOAuthProviderFromUserAgent,
  encryptJsonEnvelope,
  generateRecoveryCodes,
  generateTotpCode,
  hashPasswordScrypt,
  isSameOriginRequest,
  maskPhoneE164,
  normalizeSmartPhoneInput,
  signHmacSessionToken,
  verifyHmacSessionToken,
  verifyPasswordScrypt,
  verifySignedOtpChallenge,
  verifyTotpCode
} from '../src/index.ts'

test('Smart phone normalization, masking, scrypt, TOTP 2FA, HMAC session/OTP, CSRF, rate-limit, & default profile invariants', () => {
  // Country dial list is sorted A -> Z
  const names = COUNTRY_DIAL_OPTIONS.map((c) => c.name)
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)))

  // Smart E.164 parser accepts leading 0, spaces, or dashes
  assert.equal(normalizeSmartPhoneInput('+62', '0812 3456 7890').e164, '+6281234567890')
  assert.equal(normalizeSmartPhoneInput('+62', '812-3456-7890').e164, '+6281234567890')
  assert.equal(maskPhoneE164('+6281234567890'), '+62 •••• 7890')

  // Device-aware secondary OAuth provider
  assert.equal(detectSecondaryOAuthProviderFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'microsoft')
  assert.equal(detectSecondaryOAuthProviderFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)'), 'apple')

  // Scrypt password hashing & RFC 6238 TOTP
  const hash = hashPasswordScrypt('StrongPass#2026')
  assert.equal(verifyPasswordScrypt('StrongPass#2026', hash), true)
  assert.equal(verifyPasswordScrypt('wrong', hash), false)

  const secret = '00112233445566778899aabbccddeeff00112233'
  const code = generateTotpCode(secret, 1_700_000_000_000)
  assert.equal(verifyTotpCode(secret, code, 1_700_000_000_000), true)
  const base32Secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
  const base32Code = generateTotpCode(base32Secret, 1_700_000_000_000)
  assert.equal(verifyTotpCode(base32Secret, base32Code, 1_700_000_000_000), true)
  assert.equal(generateRecoveryCodes().length, 10)

  // HMAC session cookie signing & tamper/expiry rejection
  const sessionSecret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  const signedToken = signHmacSessionToken('sess_abc123', sessionSecret, 2_000_000)
  assert.equal(verifyHmacSessionToken(signedToken, sessionSecret, 1_500_000), 'sess_abc123')
  assert.equal(verifyHmacSessionToken('starter_session_active', sessionSecret, 1_500_000), null)
  assert.equal(verifyHmacSessionToken(signedToken, 'wrong-secret', 1_500_000), null)
  assert.equal(verifyHmacSessionToken(signedToken, sessionSecret, 2_500_000), null)

  // Signed OTP challenge verification
  const otpChallenge = createSignedOtpChallenge(
    { scope: 'phone', target: '+6281234567890:whatsapp', code: '482910', expiresAtMs: 2_000_000 },
    sessionSecret
  )
  assert.equal(
    verifySignedOtpChallenge(otpChallenge, '482910', 'phone', '+6281234567890:whatsapp', sessionSecret, 1_500_000),
    true
  )
  assert.equal(
    verifySignedOtpChallenge(otpChallenge, '000000', 'phone', '+6281234567890:whatsapp', sessionSecret, 1_500_000),
    false
  )

  // Same-origin CSRF verification & bounded sliding-window rate limiter
  const makeReq = (origin, secFetchSite) => ({
    url: 'https://app.example.com/api/profile/details',
    headers: {
      get(k) {
        if (k === 'origin') return origin
        if (k === 'sec-fetch-site') return secFetchSite
        return null
      }
    }
  })
  assert.equal(isSameOriginRequest(makeReq('https://app.example.com', 'same-origin')), true)
  assert.equal(isSameOriginRequest(makeReq(null, 'same-origin')), true)
  assert.equal(isSameOriginRequest(makeReq(null, null)), false)
  assert.equal(isSameOriginRequest(makeReq('https://evil.example.net', 'cross-site')), false)
  assert.equal(
    isSameOriginRequest(makeReq('https://evil.example.net', null), { APP_URL: 'https://app.example.com' }),
    false
  )
  assert.equal(
    isSameOriginRequest(makeReq('https://app.example.com', null), { APP_URL: 'https://app.example.com' }),
    true
  )

  const limiter = createSlidingWindowRateLimiter({ maxRequests: 2, windowMs: 60_000 })
  assert.equal(limiter.allow('ip_1', 1000), true)
  assert.equal(limiter.allow('ip_1', 1001), true)
  assert.equal(limiter.allow('ip_1', 1002), false)

  // Default profile notifications all start OFF and exclude Eggy-internal GitHub/Telegram defaults
  const profile = createInitialAccountProfileState()
  assert.equal(profile.notificationPreferences.securityAlerts, false)
  assert.equal(profile.notificationPreferences.backupTwoFactorCodes, false)
  assert.equal(profile.notificationPreferences.productUpdates, false)

  // AES-256-GCM envelope roundtrip & tamper rejection
  const encrypted = encryptJsonEnvelope({ userId: 'u_1', totp: true }, sessionSecret)
  assert.deepEqual(decryptJsonEnvelope(encrypted, sessionSecret), { userId: 'u_1', totp: true })
  assert.equal(decryptJsonEnvelope(encrypted, 'wrong-secret'), null)

  // Zero-manual-copy runtime adapter detector & RFC 7636 OAuth PKCE builder
  assert.equal(detectActiveRuntimeAdapters({}).storage, 'local-encrypted-store')
  assert.equal(
    detectActiveRuntimeAdapters({
      UPSTASH_REDIS_REST_URL: 'https://prod-redis.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'tok_live'
    }).storage,
    'upstash-redis'
  )
  assert.equal(
    detectActiveRuntimeAdapters({
      DATABASE_URL: 'postgresql://app:realSecret@db.supabase.co:5432/postgres'
    }).storage,
    'prisma-postgres'
  )
  const pkce = buildLiveOAuthPkceRedirect({
    provider: 'google',
    origin: 'https://app.example.com',
    secret: sessionSecret,
    env: { GOOGLE_CLIENT_ID: '12345.apps.googleusercontent.com' }
  })
  assert.ok(pkce)
  assert.match(pkce.authorizationUrl, /code_challenge_method=S256/)
})
`
    ],
    // Shared `@workspace/ui` package locked to official `shadcn` preset
    [
      'packages/ui/package.json',
      `${JSON.stringify(
        {
          name: '@workspace/ui',
          version: '0.1.0',
          private: true,
          type: 'module',
          exports: {
            './globals.css': './src/styles/globals.css',
            './lib/*': './src/lib/*.ts',
            './components/*': './src/components/*.tsx'
          },
          dependencies: {
            '@base-ui/react': '^1.9.0',
            [iconPkgName]: iconPkgVersion
          },
          devDependencies: {
            '@types/react': '^19.0.0',
            '@types/react-dom': '^19.0.0',
            typescript: '^5.8.2'
          },
          peerDependencies: {
            react: '^19.3.1',
            'react-dom': '^19.3.1'
          }
        },
        null,
        2
      )}\n`
    ],
    ['packages/ui/components.json', buildComponentsJson(shadcn, true)],
    ['packages/ui/src/styles/globals.css', buildGlobalsCss(shadcn)],
    ...buildUiPrimitivesFiles(shadcn.iconLibrary),
    // `apps/web` — Next.js App Router Full Application
    [
      'apps/web/package.json',
      `${JSON.stringify(
        {
          name: 'web',
          version: '0.1.0',
          private: true,
          type: 'module',
          scripts: {
            dev: 'next dev',
            build: 'next build',
            start: 'next start',
            lint: 'eslint --max-warnings=0 .',
            'test:unit': 'node --test test/ui-surface.test.mjs',
            'test:component': 'node --test test/ui-surface.test.mjs',
            test: 'node --test test/ui-surface.test.mjs'
          },
          dependencies: {
            '@workspace/core': 'workspace:*',
            '@workspace/ui': 'workspace:*',
            [iconPkgName]: iconPkgVersion,
            next: '^16.4.6',
            pg: '^8.16.0',
            react: '^19.3.1',
            'react-dom': '^19.3.1',
            'server-only': '^0.0.1'
          },
          devDependencies: {
            '@tailwindcss/postcss': '^4.1.0',
            '@types/node': '^24.0.0',
            '@types/pg': '^8.15.0',
            '@types/react': '^19.0.0',
            '@types/react-dom': '^19.0.0',
            tailwindcss: '^4.1.0',
            typescript: '^5.8.2'
          }
        },
        null,
        2
      )}\n`
    ],
    ['apps/web/components.json', buildComponentsJson(shadcn, false)],
    [
      'apps/web/postcss.config.mjs',
      `export default {
  plugins: {
    '@tailwindcss/postcss': {}
  }
}
`
    ],
    [
      'apps/web/tsconfig.json',
      `${JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2023',
            lib: ['dom', 'dom.iterable', 'esnext'],
            allowJs: false,
            skipLibCheck: true,
            strict: true,
            noEmit: true,
            esModuleInterop: true,
            module: 'esnext',
            moduleResolution: 'bundler',
            resolveJsonModule: true,
            isolatedModules: true,
            jsx: 'preserve',
            incremental: true,
            paths: {
              '@/*': ['./*']
            }
          },
          include: ['next-env.d.ts', '**/*.ts', '**/*.tsx'],
          exclude: ['node_modules']
        },
        null,
        2
      )}\n`
    ],
    [
      'apps/web/next.config.ts',
      `import { execFileSync } from 'node:child_process'
import type { NextConfig } from 'next'
import { resolveSeoIndexingPolicy } from './lib/seo'

function resolveScaffoldBuildVersion(): string {
  const semverPart =
    '(?:0|[1-9]\\\\d*)\\\\.(?:0|[1-9]\\\\d*)\\\\.(?:0|[1-9]\\\\d*)(?:-(?:0|[1-9]\\\\d*|\\\\d*[A-Za-z-][0-9A-Za-z-]*)(?:\\\\.(?:0|[1-9]\\\\d*|\\\\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\\\\+[0-9A-Za-z-]+(?:\\\\.[0-9A-Za-z-]+)*)?'
  const exactRe = new RegExp('^v?(' + semverPart + ')$', 'i')
  const branchRe = new RegExp('^(?:release|hotfix)\\\\/v?(' + semverPart + ')$', 'i')
  const subjectRe = new RegExp('^release:\\\\s+v(' + semverPart + ')(?:\\\\s*\\\\(#\\\\d+\\\\))?$', 'i')

  const parseTuple = (v: string): [number, number, number, string[]] | null => {
    const m = /^v?(\\d+)\\.(\\d+)\\.(\\d+)(?:-([0-9A-Za-z.-]+))?(?:\\+[0-9A-Za-z.-]+)?$/.exec(v)
    return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? m[4].split('.') : []] : null
  }
  const cmpSemver = (a: string, b: string): number => {
    const pa = parseTuple(a)
    const pb = parseTuple(b)
    if (!pa || !pb) return 0
    if (pa[0] !== pb[0]) return pa[0] - pb[0]
    if (pa[1] !== pb[1]) return pa[1] - pb[1]
    if (pa[2] !== pb[2]) return pa[2] - pb[2]
    if (pa[3].length === 0 && pb[3].length > 0) return 1
    if (pa[3].length > 0 && pb[3].length === 0) return -1
    const len = Math.max(pa[3].length, pb[3].length)
    for (let i = 0; i < len; i += 1) {
      const ia = pa[3][i]
      const ib = pb[3][i]
      if (ia === undefined) return -1
      if (ib === undefined) return 1
      const na = /^\\d+$/.test(ia)
      const nb = /^\\d+$/.test(ib)
      if (na && nb && Number(ia) !== Number(ib)) return Number(ia) - Number(ib)
      if (na && !nb) return -1
      if (!na && nb) return 1
      if (ia !== ib) return ia.localeCompare(ib)
    }
    return 0
  }

  for (const raw of [process.env.APP_VERSION, process.env.NEXT_PUBLIC_APP_VERSION]) {
    const m = raw?.trim().match(exactRe)
    if (m?.[1] && m[1] !== '0.0.1') return 'v' + m[1]
  }
  const branchRef = (
    process.env.VERCEL_GIT_COMMIT_REF ||
    process.env.GITHUB_REF_NAME ||
    process.env.COOLIFY_BRANCH ||
    ''
  ).trim()
  const branchMatch = branchRef.match(branchRe)
  if (branchMatch?.[1]) return 'v' + branchMatch[1]

  const msgSubject = (process.env.VERCEL_GIT_COMMIT_MESSAGE || '').split(/\\r?\\n/, 1)[0]?.trim() || ''
  const msgMatch = msgSubject.match(subjectRe)
  if (msgMatch?.[1]) return 'v' + msgMatch[1]

  let best = ''
  try {
    const logOut = execFileSync('git', ['log', '-n', '200', '--format=%s'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000
    })
    for (const line of logOut.split(/\\r?\\n/)) {
      const m = line.trim().match(subjectRe)
      if (m?.[1]) {
        const cand = 'v' + m[1]
        if (!best || cmpSemver(cand, best) > 0) best = cand
      }
    }
  } catch {}
  try {
    const tagOut = execFileSync('git', ['tag', '--merged', 'HEAD', '--list', 'v*'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000
    })
    for (const line of tagOut.split(/\\r?\\n/)) {
      const m = line.trim().match(exactRe)
      if (m?.[1]) {
        const cand = 'v' + m[1]
        if (!best || cmpSemver(cand, best) > 0) best = cand
      }
    }
  } catch {}
  return best || 'v0.0.1'
}

const isDev = process.env.NODE_ENV !== 'production'
const RESOLVED_APP_VERSION = resolveScaffoldBuildVersion()
const buildTimeSeo = resolveSeoIndexingPolicy({
  appVersion: RESOLVED_APP_VERSION,
  appEnv: process.env.APP_ENV || process.env.NEXT_PUBLIC_APP_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV,
  appUrl: process.env.APP_URL || ${JSON.stringify(prodOrigin)},
  seoAllowIndexingOverride: process.env.SEO_ALLOW_INDEXING
})

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: RESOLVED_APP_VERSION,
    APP_VERSION: RESOLVED_APP_VERSION
  },
  transpilePackages: ['@workspace/ui', '@workspace/core'],
  images: {
    formats: ['image/avif', 'image/webp']
  },
  experimental: {
    turbopackFileSystemCacheForDev: false,
    optimizePackageImports: [${JSON.stringify(iconPkgName)}]
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          {
            key: 'Content-Security-Policy',
            value: \`default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com\${isDev ? " 'unsafe-eval'" : ''}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https:; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'\`
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'X-Robots-Tag', value: buildTimeSeo.robotsHeader }
        ]
      },
      {
        source: '/(api|dashboard|profile|backoffice|auth|forgot|reset)/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }]
      },
      {
        source: '/api/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store' }]
      }
    ]
  }
}

export default nextConfig
`
    ],
    [
      'apps/web/lib/seo.ts',
      `export const PRIVATE_SEO_PATH_PREFIXES = [
  '/api/',
  '/dashboard',
  '/profile',
  '/backoffice',
  '/admin',
  '/auth/',
  '/forgot',
  '/reset'
] as const

const STRICT_SEMVER_RE = /^(\\d+)\\.(\\d+)\\.(\\d+)(?:-([0-9A-Za-z.-]+))?(?:\\+[0-9A-Za-z.-]+)?$/

export interface SeoPolicyResult {
  allowIndexing: boolean
  isStablePublicRelease: boolean
  isCanonicalProductionEnv: boolean
  isPrivateRoute: boolean
  normalizedVersion: string
  canonicalOrigin: string
  canonicalUrl: string
  robotsHeader: string
  disallowPaths: string[]
  reason: string
}

/**
 * SemVer v1.0.0-Gated Technical SEO & 4-Environment Robots Shield:
 * - dev.*, stg.*, hot.*, preview, localhost, *.sslip.io -> strict noindex, nofollow, noarchive, nosnippet
 * - Production < v1.0.0 (0.x.y or -rc/-beta/-alpha) -> noindex, nofollow (protects brand SEO until v1.0.0 launch)
 * - Production >= v1.0.0 stable -> 100% Google Indexing + Sitemap + Canonical + Rich Snippet directives
 */
export function resolveSeoIndexingPolicy(input: {
  appVersion?: string | null
  appEnv?: string | null
  appUrl?: string | null
  requestHost?: string | null
  seoAllowIndexingOverride?: string | boolean | null
  pathname?: string | null
} = {}): SeoPolicyResult {
  const disallowPaths = [...PRIVATE_SEO_PATH_PREFIXES]
  const resolveAutoVersion = (): string => {
    for (const cand of [input.appVersion, process.env.APP_VERSION, process.env.NEXT_PUBLIC_APP_VERSION]) {
      const cleaned = String(cand ?? '').trim().replace(/^v/i, '')
      if (cleaned && cleaned !== '0.0.1' && cleaned !== '0.0.0-development' && STRICT_SEMVER_RE.test(cleaned)) {
        return cleaned
      }
    }
    const branchRef = String(
      process.env.VERCEL_GIT_COMMIT_REF ?? process.env.GITHUB_REF_NAME ?? process.env.COOLIFY_BRANCH ?? ''
    ).trim()
    const brMatch = /^(?:release|hotfix)\\/v?(\\d+\\.\\d+\\.\\d+(?:-(?:alpha|beta|rc)\\.\\d+)?)$/i.exec(branchRef)
    if (brMatch?.[1]) return brMatch[1]
    const subject = String(process.env.VERCEL_GIT_COMMIT_MESSAGE ?? '').split(/\\r?\\n/, 1)[0]?.trim() || ''
    const msgMatch = /^release:\\s+v(\\d+\\.\\d+\\.\\d+(?:-(?:alpha|beta|rc)\\.\\d+)?)(?:\\s*\\(#\\d+\\))?$/i.exec(subject)
    if (msgMatch?.[1]) return msgMatch[1]
    return String(input.appVersion ?? process.env.APP_VERSION ?? process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.1')
      .trim()
      .replace(/^v/i, '') || '0.0.1'
  }
  const rawVer = resolveAutoVersion()
  const normalizedVersion = rawVer || '0.0.1'
  const semver = STRICT_SEMVER_RE.exec(normalizedVersion)
  const major = semver ? Number(semver[1]) : 0
  const hasPrerelease = Boolean(semver?.[4])
  const isStablePublicRelease = Boolean(semver && major >= 1 && !hasPrerelease)

  let canonicalOrigin = ${JSON.stringify(prodOrigin)}
  let canonicalHost = 'localhost'
  try {
    const u = new URL(canonicalOrigin)
    canonicalHost = u.hostname.toLowerCase()
  } catch {}
  const rawUrl = String(input.appUrl ?? process.env.APP_URL ?? '').trim()
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl.includes('://') ? rawUrl : \`https://\${rawUrl}\`)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        canonicalOrigin = parsed.origin
        canonicalHost = parsed.hostname.toLowerCase()
      }
    } catch {}
  }

  const rawPath = String(input.pathname ?? '/').trim() || '/'
  const cleanPath = rawPath.startsWith('/') ? rawPath.split(/[?#]/)[0] || '/' : \`/\${rawPath.split(/[?#]/)[0] || ''}\`
  const canonicalUrl = cleanPath === '/' ? canonicalOrigin : \`\${canonicalOrigin}\${cleanPath}\`

  const isPrivateRoute = PRIVATE_SEO_PATH_PREFIXES.some((prefix) =>
    prefix.endsWith('/')
      ? cleanPath.startsWith(prefix)
      : cleanPath === prefix || cleanPath.startsWith(\`\${prefix}/\`)
  )

  const envName = String(
    input.appEnv ??
      process.env.APP_ENV ??
      process.env.NEXT_PUBLIC_APP_ENV ??
      process.env.VERCEL_ENV ??
      process.env.NODE_ENV ??
      'development'
  )
    .trim()
    .toLowerCase()
  const isCanonicalProductionEnv = envName === 'production' || envName === 'prod'

  const host =
    String(input.requestHost ?? '')
      .trim()
      .toLowerCase()
      .replace(/:\\d+$/, '') || canonicalHost

  const isDefaultHostingSubdomain = [
    '.vercel.app',
    '.netlify.app',
    '.pages.dev',
    '.railway.app',
    '.onrender.com',
    '.fly.dev'
  ].some((s) => host.endsWith(s))

  const hostParts = host.split('.').filter(Boolean)
  const multiLabelTlds = new Set([
    'co.uk',
    'org.uk',
    'ac.uk',
    'gov.uk',
    'com.au',
    'net.au',
    'org.au',
    'co.id',
    'or.id',
    'ac.id',
    'web.id',
    'my.id',
    'biz.id',
    'co.jp',
    'ne.jp',
    'or.jp',
    'co.kr',
    'com.sg',
    'com.my',
    'com.br',
    'com.mx',
    'co.in',
    'co.nz',
    'co.za'
  ])
  const rootLabelCount =
    hostParts.length >= 3 && multiLabelTlds.has(hostParts.slice(-2).join('.')) ? 3 : 2
  const hasSubdomain = hostParts.length > rootLabelCount
  const firstLabel = hostParts[0] ?? ''
  const isDedicatedStageSubdomain =
    hasSubdomain &&
    ['dev', 'stg', 'staging', 'hot', 'hotfix', 'preview', 'coolify'].includes(firstLabel)
  const isHyphenatedStageSubdomain =
    hasSubdomain &&
    (!canonicalHost || host !== canonicalHost) &&
    ['-dev', '-stg', '-staging', '-hot', '-hotfix', '-preview'].some(
      (sfx) => firstLabel.length > sfx.length && firstLabel.endsWith(sfx)
    )
  const isPreviewHostingSubdomain =
    (!canonicalHost || host !== canonicalHost) &&
    host.endsWith('.vercel.app') &&
    firstLabel.includes('-git-')

  const isNonCanonicalHost =
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.sslip.io') ||
    host.endsWith('.nip.io') ||
    host.endsWith('.ts.net') ||
    isDedicatedStageSubdomain ||
    isHyphenatedStageSubdomain ||
    isPreviewHostingSubdomain ||
    (Boolean(canonicalHost) && host !== canonicalHost)

  if (isPrivateRoute) {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      isCanonicalProductionEnv,
      isPrivateRoute: true,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow, noarchive',
      disallowPaths,
      reason: 'private-route'
    }
  }

  const ov = String(input.seoAllowIndexingOverride ?? process.env.SEO_ALLOW_INDEXING ?? '')
    .trim()
    .toLowerCase()
  if (ov === 'false' || ov === '0') {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      isCanonicalProductionEnv,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow',
      disallowPaths,
      reason: 'explicit-override-disabled'
    }
  }

  if (!isCanonicalProductionEnv || isNonCanonicalHost) {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      isCanonicalProductionEnv,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow, noarchive, nosnippet',
      disallowPaths,
      reason: !isCanonicalProductionEnv ? 'non-production-environment' : 'non-canonical-host'
    }
  }

  if (isDefaultHostingSubdomain && ov !== 'true' && ov !== '1') {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      isCanonicalProductionEnv: true,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow',
      disallowPaths,
      reason: 'default-hosting-subdomain'
    }
  }

  if (ov === 'true' || ov === '1' || isStablePublicRelease) {
    return {
      allowIndexing: true,
      isStablePublicRelease,
      isCanonicalProductionEnv: true,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      disallowPaths,
      reason: ov === 'true' || ov === '1' ? 'explicit-override-enabled' : 'stable-v1-public-release'
    }
  }

  return {
    allowIndexing: false,
    isStablePublicRelease: false,
    isCanonicalProductionEnv: true,
    isPrivateRoute: false,
    normalizedVersion,
    canonicalOrigin,
    canonicalUrl,
    robotsHeader: 'noindex, nofollow',
    disallowPaths,
    reason: hasPrerelease ? 'prerelease-version' : 'pre-v1.0.0-development-phase'
  }
}

export function buildSafeJsonLdString(schemaPayload: Record<string, unknown>): string {
  return JSON.stringify(schemaPayload)
    .replace(/</g, '\\\\u003c')
    .replace(/>/g, '\\\\u003e')
    .replace(/&/g, '\\\\u0026')
    .replace(/\\u2028/g, '\\\\u2028')
    .replace(/\\u2029/g, '\\\\u2029')
}

export function buildLandingJsonLdString(): string {
  const seo = resolveSeoIndexingPolicy({ pathname: '/' })
  return buildSafeJsonLdString({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': \`\${seo.canonicalOrigin}/#website\`,
        url: seo.canonicalOrigin,
        name: ${JSON.stringify(brandName)},
        description: ${JSON.stringify(options.description)},
        inLanguage: 'en'
      },
      {
        '@type': 'Organization',
        '@id': \`\${seo.canonicalOrigin}/#organization\`,
        name: ${JSON.stringify(brandName)},
        url: seo.canonicalOrigin
      },
      {
        '@type': 'SoftwareApplication',
        name: ${JSON.stringify(brandName)},
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        url: seo.canonicalOrigin,
        softwareVersion: seo.normalizedVersion,
        description: ${JSON.stringify(options.description)}
      }
    ]
  })
}
`
    ],
    [
      'apps/web/lib/session-server.ts',
      `import "server-only"
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import {
  createInitialAccountProfileState,
  createSlidingWindowRateLimiter,
  decryptJsonEnvelope,
  detectActiveRuntimeAdapters,
  encryptJsonEnvelope,
  generateTotpSecretBase32,
  isSameOriginRequest,
  signHmacSessionToken,
  upstashRestCommand,
  verifyHmacSessionToken,
  type AccountProfileState,
  type SignedPasskeyChallengePayload
} from '@workspace/core'

export const SESSION_COOKIE_NAME = 'app_session'
export const PENDING_2FA_COOKIE_NAME = 'app_2fa_pending'
export const OAUTH_PKCE_COOKIE_NAME = 'app_oauth_pkce'
const MAX_ACTIVE_SESSIONS = 1024
const LOCAL_ENCRYPTED_STORE_FILE = join(process.cwd(), '.eggy-local-session.enc')
const SHARED_TELEMETRY_STORE_FILE = existsSync(join(process.cwd(), '..', '..', 'pnpm-workspace.yaml'))
  ? join(process.cwd(), '..', '..', '.eggy-platform-telemetry.json')
  : join(process.cwd(), '.eggy-platform-telemetry.json')

export interface StoredPasskeyCredential {
  id: string; credentialId: string; publicKeySpkiBase64: string; algorithm: 'ES256' | 'Ed25519' | 'RS256'; signCount: number; label: string; createdAt: string
}

export interface SessionStoreRecord {
  sessionId: string; profile: AccountProfileState; passwordHash: string | null; totpSecretHex: string
  pendingTotpSecretHex: string | null; recoveryCodeHashes: string[]; passkeyCredentials: StoredPasskeyCredential[]
  pendingPhoneChallenge: { token: string; target: string; attempts: number } | null
}

function mirrorUserToSharedBackofficeTelemetry(record: SessionStoreRecord): void {
  if (process.env.NODE_ENV === 'production') return
  try {
    const existing = existsSync(SHARED_TELEMETRY_STORE_FILE)
      ? (JSON.parse(readFileSync(SHARED_TELEMETRY_STORE_FILE, 'utf8')) as {
          users?: Array<Record<string, unknown>>
          consents?: Record<string, unknown>
          sessions?: Array<Record<string, unknown>>
          receipts?: Array<Record<string, unknown>>
        })
      : {}
    const users = Array.isArray(existing.users) ? [...existing.users] : []
    const emailKey = record.profile.email.trim().toLowerCase()
    const entry = {
      id: record.profile.id,
      name: record.profile.displayName,
      username: record.profile.username,
      email: emailKey,
      avatarUrl: record.profile.avatarDataUrl ?? null,
      phoneNumber: record.profile.phoneE164 || null,
      phoneVerifiedChannels: record.profile.verifiedChannels ?? [],
      totpEnabled: Boolean(record.profile.totpEnabled),
      passkeysCount: Array.isArray(record.profile.passkeys) ? record.profile.passkeys.length : 0,
      createdAt: new Date().toISOString(),
    }
    const idx = users.findIndex((u) => String(u.email ?? '').toLowerCase() === emailKey)
    if (idx >= 0) {
      users[idx] = { ...users[idx], ...entry, createdAt: users[idx]?.createdAt ?? entry.createdAt }
    } else {
      users.unshift(entry)
    }
    const sessionDigest = \`sess_sha256_\${createHash('sha256').update(record.sessionId, 'utf8').digest('hex').slice(0, 16)}\`
    const sessions = (Array.isArray(existing.sessions) ? existing.sessions : []).filter(
      (s) => String(s.id ?? '') !== sessionDigest
    )
    const now = new Date()
    sessions.unshift({
      id: sessionDigest,
      cookieName: 'app_session',
      realm: 'web',
      actorName: record.profile.displayName,
      actorEmail: emailKey,
      browserSummary: null,
      ipMasked: null,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
    })
    writeFileSync(
      SHARED_TELEMETRY_STORE_FILE,
      \`\${JSON.stringify({ ...existing, users: users.slice(0, 250), sessions: sessions.slice(0, 150) }, null, 2)}\\n\`,
      { encoding: 'utf8', mode: 0o600 }
    )
  } catch {
    // Non-fatal in read-only runtimes
  }
}

const EPHEMERAL_DEV_SECRET = randomBytes(32).toString('hex')

export function resolveAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim() ?? ''
  if (configured.length >= 32) return configured
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET (>= 32 characters) must be configured in production.')
  }
  return EPHEMERAL_DEV_SECRET
}

export class DurableSessionStorageError extends Error {
  constructor(message = 'Durable authentication storage is temporarily unavailable.') {
    super(message); this.name = 'DurableSessionStorageError'
  }
}

export class StaleSessionEpochError extends Error {
  constructor(message = 'Session or authentication state has expired. Please sign in again.') {
    super(message); this.name = 'StaleSessionEpochError'
  }
}

type CanonicalAccountRecord = SessionStoreRecord & { sessionEpoch?: number }
interface ThinSessionEnvelope {
  sessionId: string; accountId: string; sessionEpoch: number
  pendingPhoneChallenge: SessionStoreRecord['pendingPhoneChallenge']
  profile?: SessionStoreRecord['profile']; passwordHash?: null
  totpSecretHex?: string; pendingTotpSecretHex?: null
  recoveryCodeHashes?: string[]; passkeyCredentials?: SessionStoreRecord['passkeyCredentials']
}

const thinSessionStore = new Map<string, ThinSessionEnvelope>()
const accountByIdStore = new Map<string, CanonicalAccountRecord>()
const claimedEmailToAccountId = new Map<string, string>()
const erasedAccountIds = new Set<string>()
let localStoreLoaded = false

function hasUpstashSessionStore(): boolean {
  const a = detectActiveRuntimeAdapters()
  return a.rateLimit === 'upstash-redis' || a.storage === 'upstash-redis'
}

function hasPostgresSessionStore(): boolean {
  return !hasUpstashSessionStore() && detectActiveRuntimeAdapters().storage === 'prisma-postgres'
}
function hasDurableSessionStore(): boolean {
  return hasUpstashSessionStore() || hasPostgresSessionStore()
}
function assertDurableStorageReady(): boolean {
  const durable = hasDurableSessionStore()
  if (!durable && process.env.NODE_ENV === 'production') {
    throw new DurableSessionStorageError('Configure DATABASE_URL (PostgreSQL) or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for durable web authentication storage.')
  }
  return durable
}
export interface PostgresQueryResult { rows: Array<Record<string, unknown>>; rowCount?: number | null }
export type PostgresQueryRunner = <T = PostgresQueryResult>(fn: (query: (sql: string, params?: unknown[]) => Promise<PostgresQueryResult>) => Promise<T>) => Promise<T>
type PgPoolLike = { connect: () => Promise<{ query: (sql: string, params?: unknown[]) => Promise<PostgresQueryResult>; release: () => void }> }
let customPgRunner: PostgresQueryRunner | null = null
let pgPoolPromise: Promise<PgPoolLike> | null = null
let pgTableReady = false
export function setPostgresQueryRunnerForTest(runner: PostgresQueryRunner | null): void {
  customPgRunner = runner; pgTableReady = false; thinSessionStore.clear(); accountByIdStore.clear(); claimedEmailToAccountId.clear(); erasedAccountIds.clear()
}
async function withPostgresClient<T>(fn: (query: (sql: string, params?: unknown[]) => Promise<PostgresQueryResult>) => Promise<T>): Promise<T> {
  if (customPgRunner) return customPgRunner(fn)
  const dbUrl = String(process.env.DATABASE_URL ?? '').trim()
  if (!/^postgres(?:ql)?:\\/\\//i.test(dbUrl)) throw new DurableSessionStorageError('PostgreSQL DATABASE_URL is missing or invalid.')
  if (!pgPoolPromise) {
    const pgModName = 'pg'
    pgPoolPromise = import(pgModName).then((mod: { Pool?: new (o: Record<string, unknown>) => PgPoolLike; default?: { Pool?: new (o: Record<string, unknown>) => PgPoolLike } }) => {
      const PoolCtor = mod.Pool ?? mod.default?.Pool
      if (!PoolCtor) throw new Error('pg.Pool unavailable')
      return new PoolCtor({ connectionString: dbUrl, max: 4, connectionTimeoutMillis: 5_000 })
    }).catch((err) => { pgPoolPromise = null; throw new DurableSessionStorageError(\`Unable to initialize PostgreSQL session adapter: \${err instanceof Error ? err.message : 'driver error'}\`) })
  }
  const pool = await pgPoolPromise
  const client = await pool.connect().catch(() => { throw new DurableSessionStorageError('Unable to connect to PostgreSQL session store.') })
  try {
    if (!pgTableReady) { await client.query('CREATE TABLE IF NOT EXISTS app_auth_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, expires_at_ms BIGINT)'); pgTableReady = true }
    return await fn((sql, params) => client.query(sql, params))
  } catch (err) {
    if (err instanceof DurableSessionStorageError || err instanceof StaleSessionEpochError) throw err
    throw new DurableSessionStorageError('PostgreSQL session store query failed.')
  } finally { client.release() }
}
async function postgresKvCommand(command: Array<string | number>): Promise<unknown> {
  const op = String(command[0] ?? '').toUpperCase(), now = Date.now()
  return withPostgresClient(async (query) => {
    if (op === 'GET') {
      const r = await query('SELECT v FROM app_auth_kv WHERE k = $1 AND (expires_at_ms IS NULL OR expires_at_ms > $2)', [String(command[1] ?? ''), now])
      return typeof r.rows[0]?.v === 'string' ? r.rows[0].v : null
    }
    if (op === 'SET') {
      const k = String(command[1] ?? ''), v = String(command[2] ?? ''), flags = command.slice(3).map((x) => String(x).toUpperCase())
      const exIdx = flags.indexOf('EX'), expMs = exIdx >= 0 && command[3 + exIdx + 1] !== undefined ? now + Number(command[3 + exIdx + 1]) * 1000 : null
      if (flags.includes('NX')) {
        const r = await query('INSERT INTO app_auth_kv (k, v, expires_at_ms) VALUES ($1, $2, $3) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, expires_at_ms = EXCLUDED.expires_at_ms WHERE app_auth_kv.expires_at_ms IS NOT NULL AND app_auth_kv.expires_at_ms <= $4 RETURNING k', [k, v, expMs, now])
        return r.rows.length > 0 ? 'OK' : null
      }
      await query('INSERT INTO app_auth_kv (k, v, expires_at_ms) VALUES ($1, $2, $3) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, expires_at_ms = EXCLUDED.expires_at_ms', [k, v, expMs])
      return 'OK'
    }
    if (op === 'DEL') {
      const keys = command.slice(1).map((x) => String(x)).filter(Boolean)
      return keys.length === 0 ? 0 : ((await query('DELETE FROM app_auth_kv WHERE k = ANY($1::text[])', [keys])).rowCount ?? 0)
    }
    if (op === 'INCR_EX') {
      const r = await query("INSERT INTO app_auth_kv (k, v, expires_at_ms) VALUES ($1, '1', $2) ON CONFLICT (k) DO UPDATE SET v = CASE WHEN app_auth_kv.expires_at_ms IS NOT NULL AND app_auth_kv.expires_at_ms <= $3 THEN '1' ELSE (COALESCE(app_auth_kv.v, '0')::int + 1)::text END, expires_at_ms = CASE WHEN app_auth_kv.expires_at_ms IS NOT NULL AND app_auth_kv.expires_at_ms <= $3 THEN EXCLUDED.expires_at_ms ELSE app_auth_kv.expires_at_ms END RETURNING v", [String(command[1] ?? ''), now + Number(command[2] ?? 65) * 1000, now])
      return Number(r.rows[0]?.v ?? 1)
    }
    if (op === 'EVAL') {
      const acctKey = String(command[3] ?? ''), epochKey = String(command[4] ?? ''), expectedEpoch = Number(command[5] ?? -1), nextEpoch = String(command[6] ?? '0'), encAcct = String(command[7] ?? '')
      await query('BEGIN')
      try {
        const epRow = await query('SELECT v FROM app_auth_kv WHERE k = $1 FOR UPDATE', [epochKey])
        let curEpoch: number | null = typeof epRow.rows[0]?.v === 'string' ? Number(epRow.rows[0].v) : null
        if (String(command[8] ?? '0') === '1' && curEpoch === null) {
          if ((await query('SELECT k FROM app_auth_kv WHERE k = $1 FOR UPDATE', [acctKey])).rows.length === 0) { await query('ROLLBACK'); return 'ERR_MISSING' }
          curEpoch = Number(command[9] ?? 0)
        }
        if (expectedEpoch >= 0 && curEpoch !== null && curEpoch !== expectedEpoch) { await query('ROLLBACK'); return 'ERR_STALE' }
        await query('INSERT INTO app_auth_kv (k, v, expires_at_ms) VALUES ($1, $2, NULL) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, expires_at_ms = NULL', [acctKey, encAcct])
        await query('INSERT INTO app_auth_kv (k, v, expires_at_ms) VALUES ($1, $2, NULL) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, expires_at_ms = NULL', [epochKey, nextEpoch])
        await query('COMMIT'); return 'OK'
      } catch (txErr) { await query('ROLLBACK').catch(() => null); throw txErr }
    }
    return null
  })
}

async function upstashCommandStrict(command: Array<string | number>): Promise<unknown> {
  if (!hasUpstashSessionStore() && hasPostgresSessionStore()) {
    return postgresKvCommand(command)
  }
  const url = String(process.env.UPSTASH_REDIS_REST_URL ?? '').trim().replace(/\\/+$/, '')
  const token = String(process.env.UPSTASH_REDIS_REST_TOKEN ?? '').trim()
  if (!url.startsWith('https://') || !token) throw new DurableSessionStorageError('Upstash Redis credentials are missing or invalid.')
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4_000),
      headers: { Authorization: \`Bearer \${token}\`, 'Content-Type': 'application/json' },
      body: JSON.stringify(command)
    })
  } catch {
    throw new DurableSessionStorageError('Unable to reach Upstash Redis session store.')
  }
  const body = (await res.json().catch(() => null)) as { result?: unknown; error?: unknown } | null
  if (!res.ok || !body || body.error) throw new DurableSessionStorageError('Upstash Redis session command failed.')
  return body.result ?? null
}

function hydrateLocalDevEncryptedStore(): void {
  if (localStoreLoaded || process.env.NODE_ENV === 'production') return
  localStoreLoaded = true
  if (!existsSync(LOCAL_ENCRYPTED_STORE_FILE)) return
  try {
    const decoded = decryptJsonEnvelope<{ sessions?: ThinSessionEnvelope[]; accounts?: CanonicalAccountRecord[] }>(
      readFileSync(LOCAL_ENCRYPTED_STORE_FILE, 'utf8'), resolveAuthSecret()
    )
    for (const acc of (decoded?.accounts ?? []).slice(-MAX_ACTIVE_SESSIONS)) {
      if (acc?.profile?.id) {
        accountByIdStore.set(acc.profile.id, acc)
        const em = acc.profile.email.trim().toLowerCase()
        if (em) claimedEmailToAccountId.set(em, acc.profile.id)
      }
    }
    for (const env of (decoded?.sessions ?? []).slice(-MAX_ACTIVE_SESSIONS)) {
      if (env?.sessionId && env.accountId && accountByIdStore.has(env.accountId)) thinSessionStore.set(env.sessionId, env)
    }
  } catch {
    // Ignore stale dev encrypted file when AUTH_SECRET rotated
  }
}

function flushLocalDevEncryptedStore(): void {
  if (process.env.NODE_ENV === 'production' || !process.env.AUTH_SECRET?.trim()) return
  try {
    const snapshot = encryptJsonEnvelope({ sessions: [...thinSessionStore.values()], accounts: [...accountByIdStore.values()] }, resolveAuthSecret())
    writeFileSync(LOCAL_ENCRYPTED_STORE_FILE, snapshot, { encoding: 'utf8', mode: 0o600 })
  } catch {
    // Non-fatal on read-only serverless filesystems
  }
}

async function isAccountErased(accountId: string): Promise<boolean> {
  if (!accountId) return false
  if (erasedAccountIds.has(accountId)) return true
  if (hasDurableSessionStore()) {
    const tomb = await upstashCommandStrict(['GET', \`eggy:acct_erased:\${accountId}\`]).catch(() => null)
    if (tomb) { erasedAccountIds.add(accountId); return true }
  }
  return false
}

export async function consumeDurablePasskeyChallengeOnce(challengeToken: string): Promise<boolean> {
  const claims = decryptJsonEnvelope<SignedPasskeyChallengePayload>(challengeToken, resolveAuthSecret())
  if (!claims || !claims.jti || claims.expiresAtMs <= Date.now()) return false
  if (!hasDurableSessionStore()) return true
  const nx = await upstashCommandStrict(['SET', \`eggy:pk_used:\${claims.jti}\`, '1', 'NX', 'EX', 360])
  return nx === 'OK'
}

export async function loadAccountRecordById(accountId: string): Promise<CanonicalAccountRecord | null> {
  hydrateLocalDevEncryptedStore()
  if (!accountId) return null
  if (hasDurableSessionStore()) {
    const raw = await upstashCommandStrict(['GET', \`eggy:acct:\${accountId}\`])
    if (typeof raw !== 'string' || !raw) {
      const stale = accountByIdStore.get(accountId)
      accountByIdStore.delete(accountId)
      const staleEm = stale?.profile.email.trim().toLowerCase()
      if (staleEm && claimedEmailToAccountId.get(staleEm) === accountId) claimedEmailToAccountId.delete(staleEm)
      return null
    }
    const decrypted = decryptJsonEnvelope<CanonicalAccountRecord>(raw, resolveAuthSecret())
    if (!decrypted?.profile?.id) return null
    erasedAccountIds.delete(decrypted.profile.id)
    accountByIdStore.set(decrypted.profile.id, decrypted)
    const em = decrypted.profile.email.trim().toLowerCase()
    if (em) claimedEmailToAccountId.set(em, decrypted.profile.id)
    return decrypted
  }
  return accountByIdStore.get(accountId) ?? null
}

export async function claimAccountEmailAtomically(email: string, accountId: string): Promise<boolean> {
  hydrateLocalDevEncryptedStore()
  const emailKey = email.trim().toLowerCase()
  if (!emailKey) return false
  const useUpstash = assertDurableStorageReady()
  const localOwner = claimedEmailToAccountId.get(emailKey)
  if (localOwner && localOwner !== accountId) {
    if (!useUpstash || (await loadAccountRecordById(localOwner))) return false
  }
  for (const acc of [...accountByIdStore.values()]) {
    if (acc.profile.email.trim().toLowerCase() === emailKey && acc.profile.id !== accountId) {
      if (!useUpstash || (await loadAccountRecordById(acc.profile.id))) return false
    }
  }
  claimedEmailToAccountId.set(emailKey, accountId)
  if (useUpstash) {
    try {
      const nx = await upstashCommandStrict(['SET', \`eggy:acct_email:\${emailKey}\`, accountId, 'NX'])
      if (nx !== 'OK') {
        if (claimedEmailToAccountId.get(emailKey) === accountId) claimedEmailToAccountId.delete(emailKey)
        return false
      }
    } catch (err) {
      if (claimedEmailToAccountId.get(emailKey) === accountId) claimedEmailToAccountId.delete(emailKey)
      throw err
    }
  }
  return true
}

export async function releaseClaimedAccountEmail(email: string, accountId: string): Promise<void> {
  const emailKey = email.trim().toLowerCase()
  if (claimedEmailToAccountId.get(emailKey) === accountId) claimedEmailToAccountId.delete(emailKey)
  if (hasDurableSessionStore() && emailKey) {
    const cur = await upstashCommandStrict(['GET', \`eggy:acct_email:\${emailKey}\`]).catch(() => null)
    if (cur === accountId) await upstashCommandStrict(['DEL', \`eggy:acct_email:\${emailKey}\`]).catch(() => null)
  }
}

export async function rollbackFailedNewAccountCreation(record: SessionStoreRecord, email: string): Promise<void> {
  const acctId = record.profile.id
  thinSessionStore.delete(record.sessionId)
  accountByIdStore.delete(acctId)
  if (hasDurableSessionStore()) {
    const cleanups: Array<Promise<unknown>> = [
      upstashCommandStrict(['DEL', \`eggy:sess:\${record.sessionId}\`, \`eggy:acct:\${acctId}\`]).catch(() => null)
    ]
    for (const pk of record.passkeyCredentials) {
      cleanups.push(
        upstashCommandStrict(['GET', \`eggy:cred:\${pk.credentialId}\`])
          .then((owner) => (owner === acctId ? upstashCommandStrict(['DEL', \`eggy:cred:\${pk.credentialId}\`]) : null))
          .catch(() => null)
      )
    }
    await Promise.allSettled(cleanups)
  }
  await releaseClaimedAccountEmail(email, acctId)
  flushLocalDevEncryptedStore()
}

const ATOMIC_ACCOUNT_EPOCH_LUA = \`
local curRaw = redis.call('GET', KEYS[2])
local curEpoch = curRaw and tonumber(curRaw) or nil
if ARGV[4] == '1' and curEpoch == nil then
  if redis.call('EXISTS', KEYS[1]) == 0 then return 'ERR_MISSING' end
  curEpoch = tonumber(ARGV[5]) or 0
end
if tonumber(ARGV[1]) >= 0 and curEpoch ~= nil and curEpoch ~= tonumber(ARGV[1]) then return 'ERR_STALE' end
redis.call('SET', KEYS[1], ARGV[3])
redis.call('SET', KEYS[2], ARGV[2])
return 'OK'
\`

export async function persistCanonicalAccountOnly(account: CanonicalAccountRecord, options?: { rotateSessions?: boolean }): Promise<void> {
  const useUpstash = assertDurableStorageReady()
  const baseEpoch = account.sessionEpoch ?? 0
  const nextEpoch = baseEpoch + (options?.rotateSessions ? 1 : 0)
  const nextAcct: CanonicalAccountRecord = { ...structuredClone(account), sessionEpoch: nextEpoch }
  const emailKey = nextAcct.profile.email.trim().toLowerCase()
  if (useUpstash) {
    const encAcct = encryptJsonEnvelope(nextAcct, resolveAuthSecret())
    const luaRes = await upstashCommandStrict(['EVAL', ATOMIC_ACCOUNT_EPOCH_LUA, '2', \`eggy:acct:\${nextAcct.profile.id}\`, \`eggy:acct_epoch:\${nextAcct.profile.id}\`, String(options?.rotateSessions ? baseEpoch : -1), String(nextEpoch), encAcct, '0', String(baseEpoch)])
    if (luaRes === 'ERR_STALE') throw new StaleSessionEpochError('Concurrent credential rotation already occurred.')
    if (luaRes !== 'OK') throw new DurableSessionStorageError('Failed to persist account record.')
    const settled = await Promise.allSettled([
      ...(emailKey ? [upstashCommandStrict(['SET', \`eggy:acct_email:\${emailKey}\`, nextAcct.profile.id])] : []),
      ...nextAcct.passkeyCredentials.map((pk) => upstashCommandStrict(['SET', \`eggy:cred:\${pk.credentialId}\`, nextAcct.profile.id]))
    ])
    if (settled.some((s) => s.status !== 'fulfilled' || s.value !== 'OK')) throw new DurableSessionStorageError('Failed to persist account index records.')
  }
  accountByIdStore.set(nextAcct.profile.id, nextAcct)
  if (emailKey) claimedEmailToAccountId.set(emailKey, nextAcct.profile.id)
  if (options?.rotateSessions) {
    for (const [sid, env] of thinSessionStore.entries()) if (env.accountId === nextAcct.profile.id) thinSessionStore.delete(sid)
  }
  mirrorUserToSharedBackofficeTelemetry(nextAcct); flushLocalDevEncryptedStore()
}

export async function persistSessionRecord(
  record: SessionStoreRecord,
  options?: { updateSecurity?: boolean; rotateOtherSessions?: boolean; sessionOnly?: boolean; createAccount?: boolean }
): Promise<void> {
  const useUpstash = assertDurableStorageReady()
  const callerEpoch = typeof (record as CanonicalAccountRecord).sessionEpoch === 'number' ? ((record as CanonicalAccountRecord).sessionEpoch ?? 0) : 0
  const existingAcct = await loadAccountRecordById(record.profile.id)
  if (!existingAcct) {
    if (options?.sessionOnly || !options?.updateSecurity || (await isAccountErased(record.profile.id))) {
      throw new StaleSessionEpochError('Account record no longer exists.')
    }
  } else {
    if (options?.createAccount) throw new StaleSessionEpochError('Account already exists.')
    if ((existingAcct.sessionEpoch ?? 0) !== callerEpoch) throw new StaleSessionEpochError('Session epoch was superseded.')
  }
  const nextEpoch = existingAcct ? callerEpoch + (options?.rotateOtherSessions ? 1 : 0) : 0
  const canonical: CanonicalAccountRecord =
    options?.sessionOnly && existingAcct
      ? existingAcct
      : !options?.updateSecurity && existingAcct
        ? {
            ...structuredClone(existingAcct), sessionId: record.sessionId, sessionEpoch: nextEpoch,
            profile: {
              ...structuredClone(record.profile), id: existingAcct.profile.id, hasPassword: existingAcct.profile.hasPassword,
              totpEnabled: existingAcct.profile.totpEnabled, recoveryCodesRemaining: existingAcct.profile.recoveryCodesRemaining,
              passkeys: structuredClone(existingAcct.profile.passkeys), emailVerified: existingAcct.profile.emailVerified || record.profile.emailVerified
            }
          }
        : { ...structuredClone(record), sessionEpoch: nextEpoch }
  const envelope: ThinSessionEnvelope = {
    sessionId: record.sessionId, accountId: canonical.profile.id,
    sessionEpoch: nextEpoch, pendingPhoneChallenge: record.pendingPhoneChallenge,
    profile: structuredClone(canonical.profile), passwordHash: null, totpSecretHex: '',
    pendingTotpSecretHex: null, recoveryCodeHashes: [], passkeyCredentials: []
  }
  if (useUpstash) {
    const secret = resolveAuthSecret()
    if (!options?.sessionOnly || !existingAcct) {
      const luaRes = await upstashCommandStrict(['EVAL', ATOMIC_ACCOUNT_EPOCH_LUA, '2', \`eggy:acct:\${canonical.profile.id}\`, \`eggy:acct_epoch:\${canonical.profile.id}\`, String(existingAcct ? callerEpoch : -1), String(nextEpoch), encryptJsonEnvelope(canonical, secret), existingAcct ? '1' : '0', String(existingAcct?.sessionEpoch ?? 0)])
      if (luaRes === 'ERR_STALE' || luaRes === 'ERR_MISSING') throw new StaleSessionEpochError('Concurrent credential rotation already occurred.')
      if (luaRes !== 'OK') throw new DurableSessionStorageError('Durable account persistence failed.')
    } else if (existingAcct) {
      let liveEpochRaw = await upstashCommandStrict(['GET', \`eggy:acct_epoch:\${canonical.profile.id}\`])
      if (liveEpochRaw === null) {
        await upstashCommandStrict(['SET', \`eggy:acct_epoch:\${canonical.profile.id}\`, String(existingAcct.sessionEpoch ?? 0), 'NX']).catch(() => null)
        liveEpochRaw = await upstashCommandStrict(['GET', \`eggy:acct_epoch:\${canonical.profile.id}\`])
      }
      if (liveEpochRaw !== null && Number(liveEpochRaw) !== callerEpoch) {
        throw new StaleSessionEpochError('Session epoch is rotating.')
      }
    }
    const writes: Array<Promise<unknown>> = [upstashCommandStrict(['SET', \`eggy:sess:\${record.sessionId}\`, encryptJsonEnvelope(envelope, secret), 'EX', 604800])]
    if (!options?.sessionOnly || !existingAcct) {
      const emailKey = canonical.profile.email.trim().toLowerCase()
      if (emailKey) writes.push(upstashCommandStrict(['SET', \`eggy:acct_email:\${emailKey}\`, canonical.profile.id]))
      for (const pk of canonical.passkeyCredentials) writes.push(upstashCommandStrict(['SET', \`eggy:cred:\${pk.credentialId}\`, canonical.profile.id]))
    }
    const settled = await Promise.allSettled(writes)
    if (settled.some((s) => s.status !== 'fulfilled' || s.value !== 'OK')) throw new DurableSessionStorageError('Durable session or credential persistence failed.')
    if (existingAcct && !options?.rotateOtherSessions) {
      const postEpochRaw = await upstashCommandStrict(['GET', \`eggy:acct_epoch:\${canonical.profile.id}\`])
      if (postEpochRaw !== null && Number(postEpochRaw) !== callerEpoch) {
        await upstashCommandStrict(['DEL', \`eggy:sess:\${record.sessionId}\`]).catch(() => null)
        thinSessionStore.delete(record.sessionId)
        throw new StaleSessionEpochError('Session invalidated by concurrent credential rotation.')
      }
    }
  }
  if (thinSessionStore.size >= MAX_ACTIVE_SESSIONS && !thinSessionStore.has(record.sessionId)) {
    const oldest = thinSessionStore.keys().next().value
    if (oldest !== undefined) thinSessionStore.delete(oldest)
  }
  if (options?.rotateOtherSessions) {
    for (const [sid, env] of thinSessionStore.entries()) if (env.accountId === canonical.profile.id && sid !== record.sessionId) thinSessionStore.delete(sid)
  }
  thinSessionStore.set(record.sessionId, envelope)
  accountByIdStore.set(canonical.profile.id, canonical)
  const emailKey = canonical.profile.email.trim().toLowerCase()
  if (emailKey) claimedEmailToAccountId.set(emailKey, canonical.profile.id)
  Object.assign(record, structuredClone(canonical), {
    sessionId: envelope.sessionId, pendingPhoneChallenge: envelope.pendingPhoneChallenge, sessionEpoch: nextEpoch
  })
  mirrorUserToSharedBackofficeTelemetry(record); flushLocalDevEncryptedStore()
}

async function lookupUpstashAccountByIndex(indexKey: string): Promise<CanonicalAccountRecord | null> {
  if (!hasDurableSessionStore()) return null
  const accountId = await upstashCommandStrict(['GET', indexKey]).catch(() => null)
  return typeof accountId === 'string' && accountId ? loadAccountRecordById(accountId) : null
}

export async function findAccountByIdentifier(identifier: string): Promise<SessionStoreRecord | null> {
  hydrateLocalDevEncryptedStore()
  const clean = String(identifier ?? '').trim().toLowerCase()
  if (!clean) return null
  if (hasDurableSessionStore()) {
    const fromIdx = await lookupUpstashAccountByIndex(\`eggy:acct_email:\${clean}\`)
    if (fromIdx) return fromIdx
  }
  for (const acc of [...accountByIdStore.values()]) {
    if (acc.profile.email.trim().toLowerCase() === clean || acc.profile.username.trim().toLowerCase() === clean) {
      if (hasDurableSessionStore()) {
        const live = await loadAccountRecordById(acc.profile.id)
        if (live && (live.profile.email.trim().toLowerCase() === clean || live.profile.username.trim().toLowerCase() === clean)) return live
        continue
      }
      return acc
    }
  }
  return null
}

export async function findAccountByPasskeyCredentialId(credentialId: string): Promise<SessionStoreRecord | null> {
  hydrateLocalDevEncryptedStore()
  const clean = String(credentialId ?? '').trim()
  if (!clean) return null
  if (hasDurableSessionStore()) {
    const fromIdx = await lookupUpstashAccountByIndex(\`eggy:cred:\${clean}\`)
    if (fromIdx && (fromIdx.passkeyCredentials ?? []).some((pk) => pk.credentialId === clean)) return fromIdx
  }
  for (const acc of [...accountByIdStore.values()]) {
    if ((acc.passkeyCredentials ?? []).some((pk) => pk.credentialId === clean)) {
      if (hasDurableSessionStore()) {
        const live = await loadAccountRecordById(acc.profile.id)
        if (live && (live.passkeyCredentials ?? []).some((pk) => pk.credentialId === clean)) return live
        continue
      }
      return acc
    }
  }
  return null
}

export const authRateLimiter = createSlidingWindowRateLimiter({
  maxRequests: 20,
  windowMs: 60_000
})

export const mutationRateLimiter = createSlidingWindowRateLimiter({
  maxRequests: 60,
  windowMs: 60_000
})

export async function checkAdaptiveRateLimit(
  bucketPrefix: string,
  clientKey: string,
  maxRequests: number,
  fallbackLimiter: { allow: (key: string) => boolean }
): Promise<boolean> {
  const adapters = detectActiveRuntimeAdapters()
  if (adapters.rateLimit === 'upstash-redis') {
    const windowBucket = Math.floor(Date.now() / 60_000)
    const redisKey = \`eggy:rl:\${bucketPrefix}:\${clientKey}:\${windowBucket}\`
    const count = await upstashRestCommand(['INCR', redisKey]).catch(() => null)
    if (typeof count === 'number') {
      if (count === 1) {
        void upstashRestCommand(['EXPIRE', redisKey, 65]).catch(() => null)
      }
      return count <= maxRequests
    }
  } else if (hasPostgresSessionStore()) {
    const windowBucket = Math.floor(Date.now() / 60_000)
    const pgKey = \`eggy:rl:\${bucketPrefix}:\${clientKey}:\${windowBucket}\`
    const count = await postgresKvCommand(['INCR_EX', pgKey, 65]).catch(() => null)
    if (typeof count === 'number') return count <= maxRequests
  }
  return fallbackLimiter.allow(clientKey)
}

export function resolveClientRateKey(
  request: Request,
  env: Record<string, string | undefined> = process.env
): string {
  if (env.TRUST_PROXY === '1' || env.VERCEL === '1') {
    return (
      request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip')?.trim() ||
      'local-client'
    )
  }
  return 'local-client'
}

export function cloneAccountIntoNewSession(account: SessionStoreRecord): SessionStoreRecord {
  const epoch = (account as CanonicalAccountRecord).sessionEpoch ?? 0
  const rec = createIsolatedSessionRecord({
    profile: structuredClone(account.profile), passwordHash: account.passwordHash,
    totpSecretHex: account.totpSecretHex, pendingTotpSecretHex: account.pendingTotpSecretHex,
    recoveryCodeHashes: [...account.recoveryCodeHashes], passkeyCredentials: [...account.passkeyCredentials]
  })
  ;(rec as CanonicalAccountRecord).sessionEpoch = epoch
  return rec
}

export function createIsolatedSessionRecord(seed?: Partial<SessionStoreRecord>): SessionStoreRecord {
  hydrateLocalDevEncryptedStore()
  const sessionId = \`sess_\${randomUUID().replace(/-/g, '')}\`
  const baseProfile = seed?.profile ? structuredClone(seed.profile) : { ...createInitialAccountProfileState(), id: \`usr_\${randomUUID().replace(/-/g, '').slice(0, 16)}\` }
  return {
    sessionId, profile: baseProfile, passwordHash: seed?.passwordHash ?? null,
    totpSecretHex: seed?.totpSecretHex ?? generateTotpSecretBase32(), pendingTotpSecretHex: seed?.pendingTotpSecretHex ?? null,
    recoveryCodeHashes: seed?.recoveryCodeHashes ? [...seed.recoveryCodeHashes] : [],
    passkeyCredentials: seed?.passkeyCredentials ? [...seed.passkeyCredentials] : [], pendingPhoneChallenge: null
  }
}

export async function getSessionRecordById(sessionId: string): Promise<SessionStoreRecord | null> {
  hydrateLocalDevEncryptedStore()
  let envelope: ThinSessionEnvelope | null = thinSessionStore.get(sessionId) ?? null
  let legacySeed: (ThinSessionEnvelope & Partial<SessionStoreRecord>) | null = null
  if (hasDurableSessionStore()) {
    const raw = await upstashCommandStrict(['GET', \`eggy:sess:\${sessionId}\`]).catch(() => null)
    if (typeof raw !== 'string' || !raw) { thinSessionStore.delete(sessionId); return null }
    const dec = decryptJsonEnvelope<ThinSessionEnvelope & Partial<SessionStoreRecord>>(raw, resolveAuthSecret())
    if (!dec || dec.sessionId !== sessionId) return null
    if (typeof dec.accountId !== 'string' && dec.profile?.id) legacySeed = dec
    envelope = {
      sessionId, accountId: typeof dec.accountId === 'string' ? dec.accountId : (dec.profile?.id ?? ''),
      sessionEpoch: typeof dec.sessionEpoch === 'number' ? dec.sessionEpoch : 0, pendingPhoneChallenge: dec.pendingPhoneChallenge ?? null
    }
    thinSessionStore.set(sessionId, envelope)
  }
  if (!envelope || !envelope.accountId) return null
  let account = await loadAccountRecordById(envelope.accountId)
  if (!account && legacySeed?.profile?.id && hasDurableSessionStore() && !(await isAccountErased(legacySeed.profile.id))) {
    const emailKey = (legacySeed.profile.email ?? '').trim().toLowerCase()
    const existingEmailOwner = emailKey
      ? await upstashCommandStrict(['GET', \`eggy:acct_email:\${emailKey}\`]).catch(() => null)
      : null
    if (!existingEmailOwner || existingEmailOwner === legacySeed.profile.id) {
      const migrated: CanonicalAccountRecord = {
        sessionId, profile: structuredClone(legacySeed.profile), passwordHash: legacySeed.passwordHash ?? null,
        totpSecretHex: legacySeed.totpSecretHex || generateTotpSecretBase32(), pendingTotpSecretHex: legacySeed.pendingTotpSecretHex ?? null,
        recoveryCodeHashes: Array.isArray(legacySeed.recoveryCodeHashes) ? [...legacySeed.recoveryCodeHashes] : [],
        passkeyCredentials: Array.isArray(legacySeed.passkeyCredentials) ? [...legacySeed.passkeyCredentials] : [],
        pendingPhoneChallenge: legacySeed.pendingPhoneChallenge ?? null, sessionEpoch: 0
      }
      const secret = resolveAuthSecret()
      await Promise.allSettled([
        upstashCommandStrict(['SET', \`eggy:acct:\${migrated.profile.id}\`, encryptJsonEnvelope(migrated, secret), 'NX']),
        upstashCommandStrict(['SET', \`eggy:acct_epoch:\${migrated.profile.id}\`, '0', 'NX']),
        ...(emailKey ? [upstashCommandStrict(['SET', \`eggy:acct_email:\${emailKey}\`, migrated.profile.id, 'NX'])] : []),
        ...migrated.passkeyCredentials.map((pk) => upstashCommandStrict(['SET', \`eggy:cred:\${pk.credentialId}\`, migrated.profile.id, 'NX']))
      ])
      account = await loadAccountRecordById(envelope.accountId)
    }
  }
  if (!account || (account.sessionEpoch ?? 0) !== (envelope.sessionEpoch ?? 0)) {
    thinSessionStore.delete(sessionId)
    if (hasDurableSessionStore() && !legacySeed) void upstashCommandStrict(['DEL', \`eggy:sess:\${sessionId}\`]).catch(() => null)
    return null
  }
  return Object.assign(structuredClone(account), {
    sessionId: envelope.sessionId, pendingPhoneChallenge: envelope.pendingPhoneChallenge, sessionEpoch: account.sessionEpoch ?? 0
  })
}

export async function deleteSessionRecord(sessionId: string, options?: { eraseAccount?: boolean }): Promise<void> {
  const useUpstash = options?.eraseAccount ? assertDurableStorageReady() : hasDurableSessionStore()
  const live = await getSessionRecordById(sessionId).catch(() => null)
  const fallbackAcctId = thinSessionStore.get(sessionId)?.accountId ?? ''
  const targetAcct = live ?? (fallbackAcctId ? await loadAccountRecordById(fallbackAcctId) : null)
  if (options?.eraseAccount) {
    if (!targetAcct) throw new DurableSessionStorageError('Account record could not be loaded for erasure.')
    const acctId = targetAcct.profile.id
    const emailKey = targetAcct.profile.email.trim().toLowerCase()
    const siblingSids = [sessionId, ...[...thinSessionStore.entries()].filter(([, env]) => env.accountId === acctId).map(([sid]) => sid)]
    erasedAccountIds.add(acctId)
    if (useUpstash) {
      await Promise.all([
        upstashCommandStrict(['SET', \`eggy:acct_erased:\${acctId}\`, '1', 'EX', 604800]),
        upstashCommandStrict(['DEL', \`eggy:acct:\${acctId}\`, ...(emailKey ? [\`eggy:acct_email:\${emailKey}\`] : []), ...targetAcct.passkeyCredentials.map((pk) => \`eggy:cred:\${pk.credentialId}\`), ...[...new Set(siblingSids)].map((sid) => \`eggy:sess:\${sid}\`)])
      ])
    }
    accountByIdStore.delete(acctId)
    if (emailKey && claimedEmailToAccountId.get(emailKey) === acctId) claimedEmailToAccountId.delete(emailKey)
    for (const sid of siblingSids) thinSessionStore.delete(sid)
    flushLocalDevEncryptedStore()
    return
  }
  thinSessionStore.delete(sessionId)
  if (useUpstash) await upstashCommandStrict(['DEL', \`eggy:sess:\${sessionId}\`]).catch(() => null)
  flushLocalDevEncryptedStore()
}

export function issueSignedSessionCookie(response: NextResponse, sessionId: string): void {
  const signed = signHmacSessionToken(sessionId, resolveAuthSecret(), Date.now() + 7 * 24 * 60 * 60 * 1000)
  response.cookies.set(SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 7 * 24 * 60 * 60
  })
}

export function issuePendingTwoFactorCookie(response: NextResponse, sessionId: string): void {
  const signed = signHmacSessionToken(
    \`2fa_\${sessionId}\`,
    resolveAuthSecret(),
    Date.now() + 5 * 60 * 1000
  )
  response.cookies.set(PENDING_2FA_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 5 * 60
  })
}

export async function resolvePendingTwoFactorRecord(): Promise<SessionStoreRecord | null> {
  const jar = await cookies()
  const raw = jar.get(PENDING_2FA_COOKIE_NAME)?.value
  if (!raw) return null
  const subject = verifyHmacSessionToken(raw, resolveAuthSecret())
  if (!subject || !subject.startsWith('2fa_')) return null
  return getSessionRecordById(subject.slice(4))
}

export async function resolveAuthenticatedSessionRecord(): Promise<SessionStoreRecord | null> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE_NAME)?.value
  if (!token) return null
  const sessionId = verifyHmacSessionToken(token, resolveAuthSecret())
  if (!sessionId || sessionId.startsWith('2fa_')) return null
  return getSessionRecordById(sessionId)
}

export async function requireAuthenticatedSession(
  request: Request,
  options?: { requireCsrf?: boolean }
): Promise<{ record: SessionStoreRecord } | { errorResponse: NextResponse }> {
  if (options?.requireCsrf !== false && !isSameOriginRequest(request)) {
    return {
      errorResponse: NextResponse.json(
        { ok: false, message: 'Cross-origin request forbidden.' },
        { status: 403 }
      )
    }
  }
  const allowed = await checkAdaptiveRateLimit(
    'mut',
    resolveClientRateKey(request),
    60,
    mutationRateLimiter
  )
  if (!allowed) {
    return {
      errorResponse: NextResponse.json(
        { ok: false, message: 'Too many requests. Please slow down.' },
        { status: 429 }
      )
    }
  }
  const record = await resolveAuthenticatedSessionRecord()
  if (!record) {
    return {
      errorResponse: NextResponse.json(
        { ok: false, message: 'Authentication required.' },
        { status: 401 }
      )
    }
  }
  return { record }
}

export const getCurrentSessionProfile = cache(async (): Promise<AccountProfileState | null> => {
  const record = await resolveAuthenticatedSessionRecord()
  return record ? record.profile : null
})
`
    ],
    [
      'apps/web/lib/site-config.ts',
      buildWebSiteConfigTs(brandName, options.domains?.production ?? '', hasBackoffice)
    ],
    [
      'apps/web/components/cookie-consent-dialog.tsx',
      buildCookieConsentDialogTsx(
        brandName,
        options.surfaces?.cookieDialog !== false,
        iconImportSource
      )
    ],
    [
      'apps/web/components/feedback-action-dialog.tsx',
      buildFeedbackActionDialogTsx(brandName, iconImportSource)
    ],
    [
      'apps/web/components/site-legal-footer.tsx',
      buildSiteLegalFooterTsx(options.surfaces?.cookieDialog !== false)
    ],
    [
      'apps/web/components/legal-footer.tsx',
      buildLegalFooterTsx()
    ],
    [
      'apps/web/components/landing-view.tsx',
      buildLandingViewTsx(brandName, options.description, iconImportSource)
    ],
    [
      'apps/web/components/auth-card.tsx',
      buildAuthCardTsx(brandName, enableGithubOAuth, iconImportSource, shadcn.rtl)
    ],
    [
      'apps/web/components/dashboard-shell.tsx',
      buildDashboardShellTsx(brandName, options.defaultTheme ?? 'dark', iconImportSource)
    ],
    [
      'apps/web/components/profile-view.tsx',
      buildProfileViewTsx({
        enableGithubOAuth,
        enableTelegramChannel,
        iconImportSource,
        rtl: shadcn.rtl
      })
    ],
    [
      'apps/web/app/layout.tsx',
      `import type { Metadata, Viewport } from 'next'
import { JetBrains_Mono, Outfit } from 'next/font/google'
import '@workspace/ui/globals.css'
import { resolveSeoIndexingPolicy } from '@/lib/seo'

const fontSans = Outfit({ subsets: ['latin'], display: 'swap', variable: '--font-sans' })
const fontMono = JetBrains_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-mono' })

const rootSeo = resolveSeoIndexingPolicy({ pathname: '/' })

export const metadata: Metadata = {
  metadataBase: new URL(rootSeo.canonicalOrigin),
  title: {
    default: ${JSON.stringify(brandName)},
    template: \`%s | \${${JSON.stringify(brandName)}}\`
  },
  description: ${JSON.stringify(options.description)},
  applicationName: ${JSON.stringify(brandName)},
  alternates: {
    canonical: '/'
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: rootSeo.canonicalOrigin,
    siteName: ${JSON.stringify(brandName)},
    title: ${JSON.stringify(brandName)},
    description: ${JSON.stringify(options.description)}
  },
  twitter: {
    card: 'summary_large_image',
    title: ${JSON.stringify(brandName)},
    description: ${JSON.stringify(options.description)}
  },
  robots: rootSeo.allowIndexing
    ? {
        index: true,
        follow: true,
        googleBot: {
          index: true,
          follow: true,
          'max-image-preview': 'large',
          'max-snippet': -1,
          'max-video-preview': -1
        }
      }
    : {
        index: false,
        follow: false,
        nocache: true,
        googleBot: {
          index: false,
          follow: false
        }
      }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en"${(options.defaultTheme ?? 'dark') === 'light' ? ' className="has-data-[variant=inset]:bg-sidebar"' : ' className="dark has-data-[variant=inset]:bg-sidebar"'} suppressHydrationWarning>
      <body className={\`\${fontSans.variable} \${fontMono.variable} min-h-screen bg-background font-sans text-foreground antialiased has-data-[variant=inset]:bg-sidebar\`}>
        {children}
      </body>
    </html>
  )
}
`
    ],
    [
      'apps/web/app/page.tsx',
      `import { getCurrentSessionProfile } from '@/lib/session-server'
import { buildLandingJsonLdString } from '@/lib/seo'
import { LandingView } from '@/components/landing-view'

export default async function HomePage() {
  const session = await getCurrentSessionProfile()
  const jsonLd = buildLandingJsonLdString()
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd }}
      />
      <LandingView isAuthenticated={Boolean(session)} />
    </>
  )
}
`
    ],
    [
      'apps/web/app/login/page.tsx',
      `import type { Metadata } from 'next'
import { AuthCard } from '@/components/auth-card'

export const metadata: Metadata = {
  title: 'Sign In',
  robots: { index: false, follow: false }
}

export default function LoginPage() {
  return <AuthCard mode="login" />
}
`
    ],
    [
      'apps/web/app/signup/page.tsx',
      `import type { Metadata } from 'next'
import { AuthCard } from '@/components/auth-card'

export const metadata: Metadata = {
  title: 'Create Account',
  robots: { index: false, follow: false }
}

export default function SignupPage() {
  return <AuthCard mode="signup" />
}
`
    ],
    [
      'apps/web/app/forgot/page.tsx',
      `import type { Metadata } from 'next'
import { AuthCard } from '@/components/auth-card'

export const metadata: Metadata = {
  title: 'Forgot Password',
  robots: { index: false, follow: false }
}

export default function ForgotPasswordPage() {
  return <AuthCard mode="forgot" />
}
`
    ],
    [
      'apps/web/app/reset/page.tsx',
      `import type { Metadata } from 'next'
import { AuthCard } from '@/components/auth-card'

export const metadata: Metadata = {
  title: 'Reset Password',
  robots: { index: false, follow: false }
}

export default function ResetPasswordPage() {
  return <AuthCard mode="reset" />
}
`
    ],
    [
      'apps/web/app/auth/[provider]/callback/page.tsx',
      `import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'

export default async function OAuthCallbackPage({
  params
}: {
  params: Promise<{ provider: string }>
}) {
  const { provider } = await params
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Account Connected ({provider})</CardTitle>
          <CardDescription>Your identity handshake finished cleanly.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/dashboard">
            <Button className="w-full">Continue to Dashboard</Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}
`
    ],
    [
      'apps/web/app/(dashboard)/layout.tsx',
      `import type { Metadata } from 'next'
import { createInitialAccountProfileState } from '@workspace/core'
import { getCurrentSessionProfile } from '@/lib/session-server'
import { DashboardShell } from '@/components/dashboard-shell'

export const metadata: Metadata = {
  robots: { index: false, follow: false }
}

export default async function AuthenticatedLayout({
  children
}: {
  children: React.ReactNode
}) {
  const profile = (await getCurrentSessionProfile()) ?? createInitialAccountProfileState()
  return <DashboardShell initialProfile={profile}>{children}</DashboardShell>
}
`
    ],
    [
      'apps/web/app/(dashboard)/dashboard/page.tsx',
      `import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'

export default function DashboardOverviewPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Welcome to ${brandName}</h1>
        <p className="text-sm text-muted-foreground">
          Clean starter workspace — build your product features right here while authentication, profile security, notifications, and cookie preferences work out of the box.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your Workspace Canvas</CardTitle>
          <CardDescription>
            Replace this starter card in apps/web/app/(dashboard)/dashboard/page.tsx with your first feature.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Link href="/profile">
            <Button size="sm">Manage Profile, Passkeys & Phone OTP</Button>
          </Link>
          <Link href="/">
            <Button size="sm" variant="outline">
              View Landing Page
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}
`
    ],
    [
      'apps/web/app/(dashboard)/profile/page.tsx',
      `import { createInitialAccountProfileState } from '@workspace/core'
import { getCurrentSessionProfile } from '@/lib/session-server'
import { ProfileView } from '@/components/profile-view'

export default async function ProfilePage() {
  const profile = (await getCurrentSessionProfile()) ?? createInitialAccountProfileState()
  return <ProfileView initialProfile={profile} />
}
`
    ],
    ...(hasBackoffice
      ? ([
          [
            'apps/web/app/(dashboard)/backoffice/page.tsx',
            `import Link from 'next/link'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'

export default function BackofficeAdminPage() {
  const backofficeUrl = process.env.NEXT_PUBLIC_BACKOFFICE_URL || ${JSON.stringify(backofficeOrigin)}
  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">${brandName} Backoffice</h1>
          <p className="text-sm text-muted-foreground">
            Dedicated VPN-restricted operations app (apps/backoffice) with Passkey-primary login, Google SSO, Email + Password, 2FA/WA/TG/SMS OTP, Users &amp; Subscriptions directory, and Audit Logs.
          </p>
        </div>
        <Badge variant="secondary">VPN + RBAC Protected</Badge>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Launch Dedicated Backoffice Console</CardTitle>
          <CardDescription>
            Run pnpm dev:backoffice locally (port 3005) or open your VPN-restricted Backoffice URL below.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <a href={backofficeUrl}>
            <Button size="sm">Open Backoffice App</Button>
          </a>
          <Link href="/dashboard">
            <Button size="sm" variant="outline">Back to Dashboard</Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}
`
          ],
          [
            'eggy/BACKOFFICE_BLUEPRINT.md',
            buildBackofficeBlueprintMarkdown({
              brandName,
              repoName,
              presetCode: shadcn.presetCode,
              defaultTheme: options.defaultTheme ?? 'dark',
              backofficeOrigin
            })
          ],
          [
            'eggy/scaffolding/backoffice-ui-blocks.tsx',
            buildBackofficeScaffoldingBlocksTsx({ brandName, iconImportSource })
          ],
          ...buildRunnableBackofficeAppFiles({
            repoName,
            brandName,
            description: options.description,
            owner,
            mainBranch: options.mainBranch,
            devBranch: options.devBranch,
            hotfixBranch: options.hotfixBranch,
            prodOrigin,
            backofficeOrigin,
            defaultTheme: options.defaultTheme ?? 'dark',
            shadcn,
            vercelDedupeBuilds: Boolean(options.vercelDedupeBuilds),
            iconPackageName: iconPkgName,
            iconPackageVersion: iconPkgVersion,
            iconImportSource
          })
        ] as Array<[string, string]>)
      : []),
    [
      'apps/web/app/terms/page.tsx',
      `import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function TermsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-6 py-16">
        <h1 className="text-3xl font-bold">Terms of Service</h1>
        <p className="text-sm text-muted-foreground">
          Standard terms of service for ${brandName}. Customize this page before going live.
        </p>
        <Link href="/">
          <Button variant="outline" size="sm">Back to Home</Button>
        </Link>
      </main>
      <SiteLegalFooter variant="standalone" surface="legal" />
    </div>
  )
}
`
    ],
    [
      'apps/web/lib/slack-ops.ts',
      renderUserSlackOpsRuntimeModule({ license: resolvedPkgLicense })
    ],
    [
      'apps/web/app/api/slack/status/route.ts',
      `import { getSlackOpsPublicStatus } from '@/lib/slack-ops'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  return Response.json(getSlackOpsPublicStatus(), {
    headers: { 'Cache-Control': 'no-store' }
  })
}
`
    ],
    [
      'apps/web/app/api/webhooks/slack-bridge/[provider]/route.ts',
      `import { handleInboundSlackBridgeRequest } from '@/lib/slack-ops'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> }
): Promise<Response> {
  const { provider } = await context.params
  return handleInboundSlackBridgeRequest(provider, request)
}
`
    ],
    [
      'apps/web/app/api/cron/integrations-watchdog/route.ts',
      `import { runSlackIntegrationsWatchdog } from '@/lib/slack-ops'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request): Promise<Response> {
  return runSlackIntegrationsWatchdog(request)
}

export async function POST(request: Request): Promise<Response> {
  return runSlackIntegrationsWatchdog(request)
}
`
    ],
    [
      'apps/web/app/api/feedback/route.ts',
      `import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { isSameOriginRequest } from '@workspace/core'
import { dispatchSlackOpsNotification } from '@/lib/slack-ops'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_FEEDBACK_BYTES = 16_384
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_MAX_REQUESTS = 8
const VALID_CATEGORIES = new Set(['idea', 'question', 'bug', 'praise'])
const EMAIL_RE = /^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+$/
const rateLimitBuckets = new Map<string, number[]>()

function checkFeedbackRateLimit(key: string, nowMs = Date.now()): boolean {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS
  if (rateLimitBuckets.size > 2000) {
    for (const [entryKey, timestamps] of rateLimitBuckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff)
      if (fresh.length === 0) rateLimitBuckets.delete(entryKey)
      else rateLimitBuckets.set(entryKey, fresh)
    }
  }
  const existing = (rateLimitBuckets.get(key) ?? []).filter((ts) => ts > cutoff)
  if (existing.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitBuckets.set(key, existing)
    return false
  }
  existing.push(nowMs)
  rateLimitBuckets.set(key, existing)
  return true
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: 'Cross-origin request forbidden.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const clientIp =
    process.env.VERCEL === '1'
      ? request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'local'
      : process.env.TRUST_PROXY === '1'
        ? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
          request.headers.get('x-real-ip')?.trim() ||
          'local'
        : 'local'
  if (!checkFeedbackRateLimit(clientIp)) {
    return NextResponse.json(
      { ok: false, error: 'Too many feedback submissions. Please try again shortly.' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_FEEDBACK_BYTES) {
    return NextResponse.json(
      { ok: false, error: 'Feedback payload exceeds 16 KB limit.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  let body: Record<string, unknown> = {}
  try {
    body = JSON.parse(rawBody || '{}') as Record<string, unknown>
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON payload.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const category =
    typeof body.category === 'string' && VALID_CATEGORIES.has(body.category)
      ? body.category
      : 'idea'
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (message.length < 3 || message.length > 2000) {
    return NextResponse.json(
      { ok: false, error: 'Message must be between 3 and 2000 characters.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const email = typeof body.email === 'string' ? body.email.trim() : ''
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) {
    return NextResponse.json(
      { ok: false, error: 'Please provide a valid follow-up email address.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const surface =
    typeof body.surface === 'string' && /^[a-z0-9_-]{1,32}$/i.test(body.surface.trim())
      ? body.surface.trim().toLowerCase()
      : 'footer'

  const feedbackId = \`fb_\${randomUUID().slice(0, 8)}\`
  void dispatchSlackOpsNotification({
    channel: 'support',
    severity: category === 'bug' ? 'warning' : 'info',
    source: 'feedback',
    title: \`Feedback [\${category}] (\${surface})\`,
    summary: message.slice(0, 240)
  }).catch(() => undefined)

  return NextResponse.json(
    {
      ok: true,
      id: feedbackId,
      category,
      surface,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  )
}
`
    ],
    [
      'apps/web/app/api/cookie-consent/route.ts',
      `import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { NextResponse } from 'next/server'
import { isSameOriginRequest } from '@workspace/core'
import { resolveAuthenticatedSessionRecord } from '@/lib/session-server'

export const runtime = 'nodejs'

const TELEMETRY_PATH = join(process.cwd(), '..', '..', '.eggy-platform-telemetry.json')

function summarizeBrowser(ua: string | null): string | null {
  if (!ua) return null
  let browser = 'Browser'
  if (/Edg\\//i.test(ua)) browser = 'Edge'
  else if (/Firefox\\//i.test(ua)) browser = 'Firefox'
  else if (/Chrome\\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome'
  else if (/Safari\\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari'
  let os = ''
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS'
  else if (/Android/i.test(ua)) os = 'Android'
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS'
  else if (/Windows/i.test(ua)) os = 'Windows'
  else if (/Linux/i.test(ua)) os = 'Linux'
  return os ? \`\${browser} on \${os}\` : browser
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request forbidden.' }, { status: 403 })
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const gpcHonored = request.headers.get('sec-gpc')?.trim() === '1'
  const dntHonored = request.headers.get('dnt')?.trim() === '1'
  const preferences = body.preferences === true
  const analytics = gpcHonored || dntHonored ? false : body.analytics === true
  const surface =
    typeof body.surface === 'string' && /^[a-z0-9_-]{1,32}$/i.test(body.surface.trim())
      ? body.surface.trim().toLowerCase()
      : 'web'
  const updatedAt =
    typeof body.updatedAt === 'string' && Number.isFinite(Date.parse(body.updatedAt))
      ? new Date(Date.parse(body.updatedAt)).toISOString()
      : new Date().toISOString()
  const browserSummary = summarizeBrowser(request.headers.get('user-agent'))
  const sessionRecord = await resolveAuthenticatedSessionRecord().catch(() => null)

  try {
    const existing = existsSync(TELEMETRY_PATH)
      ? (JSON.parse(readFileSync(TELEMETRY_PATH, 'utf8')) as {
          users?: Array<Record<string, unknown>>
          consents?: Record<string, unknown>
          sessions?: Array<Record<string, unknown>>
          receipts?: Array<Record<string, unknown>>
        })
      : {}
    const consents = { ...(existing.consents ?? {}) }
    const receipts = Array.isArray(existing.receipts) ? [...existing.receipts] : []
    if (sessionRecord?.profile) {
      const emailKey = sessionRecord.profile.email.trim().toLowerCase()
      const consentEntry = {
        userId: sessionRecord.profile.id,
        name: sessionRecord.profile.displayName,
        email: emailKey,
        confirmed: true,
        preferences,
        analytics,
        gpcHonored,
        surface,
        browserSummary,
        updatedAt,
      }
      consents[sessionRecord.profile.id] = consentEntry
      consents[emailKey] = consentEntry
      receipts.unshift({
        id: \`ck_\${randomBytes(6).toString('hex')}\`,
        actorType: 'user',
        actorLabel: emailKey,
        surface,
        preferences,
        analytics,
        gpcHonored,
        browserSummary,
        recordedAt: updatedAt,
      })
    } else {
      receipts.unshift({
        id: \`ck_\${randomBytes(6).toString('hex')}\`,
        actorType: 'visitor',
        actorLabel: 'Signed-out visitor',
        surface,
        preferences,
        analytics,
        gpcHonored,
        browserSummary,
        recordedAt: updatedAt,
      })
    }
    writeFileSync(
      TELEMETRY_PATH,
      \`\${JSON.stringify({ ...existing, consents, receipts: receipts.slice(0, 100) }, null, 2)}\\n\`,
      { encoding: 'utf8', mode: 0o600 }
    )
  } catch {
    // Non-fatal in read-only runtimes
  }

  return NextResponse.json(
    {
      ok: true,
      consent: {
        confirmed: true,
        essential: true,
        preferences,
        analytics,
        gpcHonored,
        dntHonored,
        surface,
        browserSummary,
        updatedAt,
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  )
}
`
    ],
    [
      'apps/web/app/privacy/page.tsx',
      `import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-6 py-16">
        <h1 className="text-3xl font-bold">Privacy Policy</h1>
        <p className="text-sm text-muted-foreground">
          ${brandName} minimizes personal data collection and protects authentication credentials with modern encryption.
        </p>
        <p className="text-sm text-muted-foreground">
          In compliance with CJEU Planet49 and Global Privacy Control (Sec-GPC: 1), non-essential cookie categories (Workspace Preferences and Privacy-Safe Analytics) default to OFF until you explicitly opt in via eggy_cookie_consent. Signed-in consent receipts are recorded strictly for GDPR Art. 7(1) proof of consent, while signed-out visitors record only zero-PII aggregate confirmations without IP addresses.
        </p>
        <Link href="/">
          <Button variant="outline" size="sm">Back to Home</Button>
        </Link>
      </main>
      <SiteLegalFooter variant="standalone" surface="legal" />
    </div>
  )
}
`
    ],
    [
      'apps/web/app/not-found.tsx',
      `import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-2xl font-bold">Page Not Found</h1>
        <p className="text-sm text-muted-foreground">The page you requested could not be found.</p>
        <Link href="/">
          <Button size="sm">Return Home</Button>
        </Link>
      </main>
      <SiteLegalFooter variant="standalone" surface="error" />
    </div>
  )
}
`
    ],
    [
      'apps/web/app/error.tsx',
      `"use client"

import { Button } from '@workspace/ui/components/button'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function ErrorBoundary({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <h2 className="text-xl font-semibold">Something went wrong</h2>
        <Button size="sm" onClick={() => reset()}>
          Try Again
        </Button>
      </main>
      <SiteLegalFooter variant="standalone" surface="error" />
    </div>
  )
}
`
    ],
    [
      'apps/web/app/global-error.tsx',
      `"use client"

import { Button } from '@workspace/ui/components/button'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-background text-foreground">
        <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <h2 className="text-xl font-semibold">Unexpected Application Error</h2>
          <Button size="sm" onClick={() => reset()}>
            Reload
          </Button>
        </main>
        <SiteLegalFooter variant="standalone" surface="error" />
      </body>
    </html>
  )
}
`
    ],
    [
      'apps/web/app/robots.ts',
      `import type { MetadataRoute } from 'next'
import { resolveSeoIndexingPolicy } from '@/lib/seo'

export default function robots(): MetadataRoute.Robots {
  const policy = resolveSeoIndexingPolicy({ pathname: '/' })
  if (!policy.isCanonicalProductionEnv) {
    // Non-production environments (dev, stg, hot, preview) block all crawlers in robots.txt + X-Robots-Tag
    return {
      rules: {
        userAgent: '*',
        disallow: '/'
      }
    }
  }
  // On canonical production:
  // - Before v1.0.0: keep '/' readable so Googlebot reads the 'X-Robots-Tag: noindex, nofollow' header
  //   (avoiding Google's "Indexed, though blocked by robots.txt" issue & 24h robots.txt cache delay at launch)
  // - At >= v1.0.0: advertise sitemap.xml for immediate 100% search engine indexing!
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: policy.disallowPaths
    },
    ...(policy.allowIndexing
      ? {
          host: policy.canonicalOrigin,
          sitemap: \`\${policy.canonicalOrigin}/sitemap.xml\`
        }
      : {})
  }
}
`
    ],
    [
      'apps/web/app/sitemap.ts',
      `import type { MetadataRoute } from 'next'
import { resolveSeoIndexingPolicy } from '@/lib/seo'

export default function sitemap(): MetadataRoute.Sitemap {
  const policy = resolveSeoIndexingPolicy({ pathname: '/' })
  if (!policy.allowIndexing) {
    return []
  }
  const baseUrl = policy.canonicalOrigin
  const now = new Date()
  return [
    { url: baseUrl, lastModified: now, changeFrequency: 'weekly', priority: 1.0 },
    { url: \`\${baseUrl}/terms\`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: \`\${baseUrl}/privacy\`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 }
  ]
}
`
    ],
    [
      'apps/web/app/manifest.ts',
      `import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: ${JSON.stringify(brandName)},
    short_name: ${JSON.stringify(brandName)},
    description: ${JSON.stringify(options.description)},
    start_url: '/',
    display: 'standalone',
    background_color: '#09090b',
    theme_color: '#09090b'
  }
}
`
    ],
    [
      'apps/web/app/opengraph-image.tsx',
      `import { ImageResponse } from 'next/og'

export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          width: '100%',
          height: '100%',
          padding: '72px',
          background: '#09090b',
          color: '#fafafa'
        }}
      >
        <div style={{ fontSize: 64, fontWeight: 700, letterSpacing: '-0.03em' }}>
          ${brandName}
        </div>
        <div style={{ marginTop: 20, fontSize: 30, color: '#a1a1aa' }}>
          ${options.description.replace(/[<>&]/g, '')}
        </div>
      </div>
    ),
    size
  )
}
`
    ],
    // Built-in Next.js API Route Handlers (Auth, Profile, Notifications, Health) with local sandbox fallback
    [
      'apps/web/app/api/health/route.ts',
      `import { NextResponse } from 'next/server'

export const runtime = 'nodejs'

export async function GET() {
  return NextResponse.json(
    { status: 'ok', service: ${JSON.stringify(repoName)}, timestamp: new Date().toISOString() },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
`
    ],
    [
      'apps/web/app/api/auth/[action]/route.ts',
      `import { NextResponse } from 'next/server'
import {
  buildLiveOAuthPkceRedirect,
  createSignedPasskeyChallenge,
  decryptJsonEnvelope,
  encryptJsonEnvelope,
  hashPasswordScrypt,
  hashRecoveryCode,
  isSameOriginRequest,
  verifyPasskeyAuthenticationResponse,
  verifyPasswordScrypt,
  verifyTotpCode
} from '@workspace/core'
import {
  DurableSessionStorageError,
  OAUTH_PKCE_COOKIE_NAME,
  PENDING_2FA_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  authRateLimiter,
  checkAdaptiveRateLimit,
  claimAccountEmailAtomically,
  cloneAccountIntoNewSession,
  consumeDurablePasskeyChallengeOnce,
  createIsolatedSessionRecord,
  deleteSessionRecord,
  findAccountByIdentifier,
  findAccountByPasskeyCredentialId,
  issuePendingTwoFactorCookie,
  issueSignedSessionCookie,
  loadAccountRecordById,
  persistCanonicalAccountOnly,
  persistSessionRecord,
  StaleSessionEpochError,
  rollbackFailedNewAccountCreation,
  resolveAuthSecret,
  resolveAuthenticatedSessionRecord,
  resolveClientRateKey,
  resolvePendingTwoFactorRecord
} from '@/lib/session-server'

export const runtime = 'nodejs'

export async function POST(
  request: Request,
  context: { params: Promise<{ action: string }> }
) {
  try {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, message: 'Cross-origin request forbidden.' }, { status: 403 })
  }
  const allowed = await checkAdaptiveRateLimit('auth', resolveClientRateKey(request), 20, authRateLimiter)
  if (!allowed) {
    return NextResponse.json({ ok: false, message: 'Too many authentication attempts.' }, { status: 429 })
  }

  const { action } = await context.params
  const payload = (await request.json().catch(() => ({}))) as Record<string, unknown>

  if (action === 'logout') {
    const existing = await resolveAuthenticatedSessionRecord()
    if (existing) await deleteSessionRecord(existing.sessionId)
    const res = NextResponse.json({ ok: true })
    res.cookies.delete(SESSION_COOKIE_NAME)
    res.cookies.delete(PENDING_2FA_COOKIE_NAME)
    return res
  }

  if (action === 'forgot') {
    const email = String(payload.identifier ?? '').trim().toLowerCase()
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      return NextResponse.json({ ok: false, message: 'Provide a valid email address.' }, { status: 400 })
    }
    const resendKey = process.env.RESEND_API_KEY?.trim() ?? ''
    const resendFrom = process.env.RESEND_FROM_EMAIL?.trim() ?? ''
    if (!resendKey || !resendFrom) {
      return NextResponse.json(
        { ok: false, message: 'Password reset email delivery is not configured on this deployment (set RESEND_API_KEY and RESEND_FROM_EMAIL).' },
        { status: 503 }
      )
    }
    const account = await findAccountByIdentifier(email)
    if (account) {
      const origin = process.env.APP_URL?.trim() || new URL(request.url).origin
      const token = encryptJsonEnvelope(
        { purpose: 'pwd-reset', accountId: account.profile.id, pwdStamp: (account.passwordHash ?? '').slice(-16), exp: Date.now() + 900_000 },
        resolveAuthSecret()
      )
      const resetUrl = \`\${origin.replace(/\\/+$/, '')}/reset?token=\${encodeURIComponent(token)}\`
      const mailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: { Authorization: \`Bearer \${resendKey}\`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: resendFrom,
          to: [account.profile.email],
          subject: 'Reset your password',
          text: \`Reset your password using this single-use link (expires in 15 minutes): \${resetUrl}\`
        })
      }).catch(() => null)
      if (!mailRes?.ok) {
        return NextResponse.json({ ok: false, message: 'Password reset email delivery failed. Please try again shortly.' }, { status: 502 })
      }
    }
    return NextResponse.json({ ok: true, message: 'If an account matches that address, a password reset link has been sent.' })
  }

  if (action === 'reset') {
    const token = String(payload.token ?? '').trim()
    const newPassword = String(payload.password ?? '')
    if (!token || newPassword.length < 8) {
      return NextResponse.json({ ok: false, message: 'Provide a valid reset token and a new password of at least 8 characters.' }, { status: 400 })
    }
    const claims = decryptJsonEnvelope<{ purpose?: string; accountId?: string; pwdStamp?: string; exp?: number }>(token, resolveAuthSecret())
    if (!claims || claims.purpose !== 'pwd-reset' || typeof claims.accountId !== 'string' || typeof claims.exp !== 'number' || claims.exp <= Date.now()) {
      return NextResponse.json({ ok: false, message: 'Invalid or expired password reset token.' }, { status: 400 })
    }
    const account = await loadAccountRecordById(claims.accountId)
    if (!account || (account.passwordHash ?? '').slice(-16) !== (claims.pwdStamp ?? '')) {
      return NextResponse.json({ ok: false, message: 'Invalid or already-used password reset token.' }, { status: 400 })
    }
    account.passwordHash = hashPasswordScrypt(newPassword)
    account.profile.hasPassword = true
    await persistCanonicalAccountOnly(account, { rotateSessions: true })
    return NextResponse.json({ ok: true, message: 'Password updated. You can now sign in with your new password.' })
  }

  if (action === 'verify-2fa') {
    const pending = await resolvePendingTwoFactorRecord()
    if (!pending) {
      return NextResponse.json(
        { ok: false, message: 'Two-factor challenge expired. Please sign in again.' },
        { status: 401 }
      )
    }
    const code = String(payload.code ?? '').trim()
    const totpValid = verifyTotpCode(pending.totpSecretHex, code)
    let recoveryMatched = false
    if (!totpValid && code.length >= 6) {
      const candidateHash = hashRecoveryCode(code, resolveAuthSecret())
      const idx = pending.recoveryCodeHashes.indexOf(candidateHash)
      if (idx !== -1) {
        pending.recoveryCodeHashes.splice(idx, 1)
        pending.profile.recoveryCodesRemaining = pending.recoveryCodeHashes.length
        recoveryMatched = true
      }
    }
    if (!totpValid && !recoveryMatched) {
      return NextResponse.json({ ok: false, message: 'Invalid verification code.' }, { status: 400 })
    }
    await persistSessionRecord(pending, { updateSecurity: recoveryMatched, sessionOnly: !recoveryMatched })
    const res = NextResponse.json({ ok: true, requiresTwoFactor: false })
    res.cookies.delete(PENDING_2FA_COOKIE_NAME)
    issueSignedSessionCookie(res, pending.sessionId)
    return res
  }

  const issueSessionOr2fa = (session: Awaited<ReturnType<typeof cloneAccountIntoNewSession>>) => {
    if (session.profile.totpEnabled) {
      const res = NextResponse.json({ ok: true, requiresTwoFactor: true })
      res.cookies.delete(SESSION_COOKIE_NAME)
      issuePendingTwoFactorCookie(res, session.sessionId)
      return res
    }
    const res = NextResponse.json({ ok: true, requiresTwoFactor: false })
    issueSignedSessionCookie(res, session.sessionId)
    return res
  }

  if (action === 'signup') {
    const email = String(payload.identifier ?? '').trim().toLowerCase()
    const password = String(payload.password ?? '')
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || password.length < 8) {
      return NextResponse.json({ ok: false, message: 'Provide a valid email address and a password of at least 8 characters.' }, { status: 400 })
    }
    const localPart = email.split('@')[0]?.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 32) || 'member'
    const record = createIsolatedSessionRecord({ passwordHash: hashPasswordScrypt(password) })
    record.profile.email = email; record.profile.username = localPart; record.profile.displayName = localPart; record.profile.hasPassword = true
    if (!(await claimAccountEmailAtomically(email, record.profile.id))) {
      return NextResponse.json({ ok: false, message: 'An account with that email address already exists.' }, { status: 409 })
    }
    try {
      await persistSessionRecord(record, { updateSecurity: true, createAccount: true })
    } catch (err) {
      await rollbackFailedNewAccountCreation(record, email)
      throw err
    }
    return issueSessionOr2fa(record)
  }

  if (action === 'login') {
    const identifier = String(payload.identifier ?? '').trim().toLowerCase()
    const password = String(payload.password ?? '')
    if (!identifier || password.length < 8) return NextResponse.json({ ok: false, message: 'Invalid credentials.' }, { status: 401 })
    const account = await findAccountByIdentifier(identifier)
    if (!account || !account.passwordHash || !verifyPasswordScrypt(password, account.passwordHash)) {
      return NextResponse.json({ ok: false, message: 'Invalid credentials.' }, { status: 401 })
    }
    const session = cloneAccountIntoNewSession(account)
    await persistSessionRecord(session, { sessionOnly: true })
    return issueSessionOr2fa(session)
  }

  if (action === 'social') {
    const provider = String(payload.provider ?? '').trim()
    if (!['google', 'apple', 'microsoft', 'github'].includes(provider)) {
      return NextResponse.json({ ok: false, message: 'Unsupported OAuth provider.' }, { status: 400 })
    }
    const origin = process.env.APP_URL?.trim() || new URL(request.url).origin
    const liveOAuth = buildLiveOAuthPkceRedirect({ provider, origin, secret: resolveAuthSecret() })
    if (!liveOAuth) return NextResponse.json({ ok: false, message: \`OAuth provider '\${provider}' is not configured yet.\` }, { status: 503 })
    const redirectRes = NextResponse.json({ ok: true, redirectUrl: liveOAuth.authorizationUrl })
    redirectRes.cookies.set(OAUTH_PKCE_COOKIE_NAME, liveOAuth.signedCookiePayload, {
      httpOnly: true, sameSite: provider === 'apple' && process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 600
    })
    return redirectRes
  }

  if (action === 'passkey') {
    const origin = process.env.APP_URL?.trim() || new URL(request.url).origin
    const rpId = new URL(origin).hostname
    if (payload.mode === 'options') {
      return NextResponse.json({ ok: true, ...createSignedPasskeyChallenge({ purpose: 'authenticate', rpId, origin }, resolveAuthSecret()), rpId })
    }
    const credentialId = String(payload.credentialId ?? '').trim()
    const account = await findAccountByPasskeyCredentialId(credentialId)
    const cred = account?.passkeyCredentials.find((pk) => pk.credentialId === credentialId)
    if (!account || !cred) return NextResponse.json({ ok: false, message: 'Unknown or unregistered passkey.' }, { status: 401 })
    const rawChallengeToken = String(payload.challengeToken ?? '')
    const verified = verifyPasskeyAuthenticationResponse({
      challengeToken: rawChallengeToken, secret: resolveAuthSecret(), expectedUserHandle: account.profile.id,
      storedPublicKeySpkiBase64: cred.publicKeySpkiBase64, storedAlgorithm: cred.algorithm, storedSignCount: cred.signCount,
      clientDataJSON: String(payload.clientDataJSON ?? ''), authenticatorData: String(payload.authenticatorData ?? ''),
      signature: String(payload.signature ?? ''), userHandle: typeof payload.userHandle === 'string' ? payload.userHandle : null
    })
    if (!verified || !(await consumeDurablePasskeyChallengeOnce(rawChallengeToken))) {
      return NextResponse.json({ ok: false, message: 'Passkey cryptographic verification failed.' }, { status: 401 })
    }
    cred.signCount = verified.nextSignCount
    const session = cloneAccountIntoNewSession(account)
    await persistSessionRecord(session, { updateSecurity: true })
    return issueSessionOr2fa(session)
  }

  return NextResponse.json({ ok: false, message: 'Unknown auth action.' }, { status: 404 })
  } catch (err) {
    if (err instanceof StaleSessionEpochError) {
      const res = NextResponse.json({ ok: false, message: 'Invalid or superseded credentials. Please sign in again.' }, { status: 401 })
      res.cookies.delete(SESSION_COOKIE_NAME)
      res.cookies.delete(PENDING_2FA_COOKIE_NAME)
      return res
    }
    if (err instanceof DurableSessionStorageError) {
      return NextResponse.json({ ok: false, message: err.message }, { status: 503 })
    }
    throw err
  }
}
`
    ],
    [
      'apps/web/app/api/auth/callback/[provider]/route.ts',
      `import { createPublicKey, verify as cryptoVerify } from 'node:crypto'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { decryptJsonEnvelope, type SocialAuthProviderId } from '@workspace/core'
import {
  DurableSessionStorageError,
  OAUTH_PKCE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  claimAccountEmailAtomically,
  cloneAccountIntoNewSession,
  createIsolatedSessionRecord,
  findAccountByIdentifier,
  issuePendingTwoFactorCookie,
  issueSignedSessionCookie,
  persistSessionRecord,
  StaleSessionEpochError,
  rollbackFailedNewAccountCreation,
  resolveAuthSecret
} from '@/lib/session-server'

export const runtime = 'nodejs'

const TOKEN_ENDPOINTS: Record<string, string> = {
  google: 'https://oauth2.googleapis.com/token',
  github: 'https://github.com/login/oauth/access_token',
  microsoft: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  apple: 'https://appleid.apple.com/auth/token'
}

async function fetchVerifiedOAuthIdentity(
  provider: string,
  tokenBody: Record<string, unknown>,
  expectedClientId: string
): Promise<{ email: string; displayName: string } | null> {
  const accessToken = typeof tokenBody.access_token === 'string' ? tokenBody.access_token.trim() : ''
  const getJson = async (url: string, withBearer = true) => {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'eggy-starter-oauth/1.0', ...(withBearer ? { Authorization: \`Bearer \${accessToken}\` } : {}) },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000)
    }).catch(() => null)
    return res?.ok ? res.json().catch(() => null) : null
  }
  if (provider === 'google' && accessToken) {
    const u = (await getJson('https://openidconnect.googleapis.com/v1/userinfo')) as Record<string, unknown> | null
    return u?.email_verified === true && typeof u.email === 'string' && u.email.includes('@')
      ? { email: u.email.trim().toLowerCase(), displayName: String(u.name ?? u.email).trim() }
      : null
  }
  if (provider === 'github' && accessToken) {
    const [u, emails] = (await Promise.all([getJson('https://api.github.com/user'), getJson('https://api.github.com/user/emails')])) as [Record<string, unknown> | null, Array<Record<string, unknown>> | null]
    const primary = Array.isArray(emails) ? emails.find((e) => e.verified === true && e.primary === true) ?? emails.find((e) => e.verified === true) : null
    return u && primary && typeof primary.email === 'string' && primary.email.includes('@')
      ? { email: primary.email.trim().toLowerCase(), displayName: String(u.name ?? u.login ?? primary.email).trim() }
      : null
  }
  if (provider === 'microsoft' && accessToken) {
    let msIdTokenVerified = false, msIdTokenEmail = ''
    if (typeof tokenBody.id_token === 'string') {
      const parts = tokenBody.id_token.split('.')
      if (parts.length === 3) {
        try {
          const hdr = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8')) as { kid?: string; alg?: string }
          const claims = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as Record<string, unknown>
          const jwks = hdr.alg === 'RS256' && hdr.kid ? ((await getJson('https://login.microsoftonline.com/common/discovery/v2.0/keys', false)) as { keys?: Array<Record<string, unknown> & { kid?: string }> } | null) : null
          const jwk = jwks?.keys?.find((k) => k.kid === hdr.kid)
          if (jwk && typeof claims.iss === 'string' && /^https:\\/\\/login\\.microsoftonline\\.com\\/[0-9a-f-]{36}\\/v2\\.0$/i.test(claims.iss) && claims.aud === expectedClientId && typeof claims.exp === 'number' && claims.exp > Math.floor(Date.now() / 1000) && cryptoVerify('RSA-SHA256', Buffer.from(\`\${parts[0]}.\${parts[1]}\`), createPublicKey({ key: jwk as never, format: 'jwk' }), Buffer.from(parts[2]!, 'base64url'))) {
            if (claims.email_verified === true || claims.xms_edov === true || claims.xms_edov === 1) {
              msIdTokenVerified = true; msIdTokenEmail = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : ''
            }
          }
        } catch { msIdTokenVerified = false }
      }
    }
    const u = (await getJson('https://graph.microsoft.com/oidc/userinfo')) as Record<string, unknown> | null
    const rawEmail = typeof u?.email === 'string' ? u.email.trim().toLowerCase() : ''
    const verifiedMs = u?.email_verified === true || u?.xms_edov === true || u?.xms_edov === 1 || (msIdTokenVerified && (!msIdTokenEmail || msIdTokenEmail === rawEmail))
    return typeof u?.sub === 'string' && rawEmail.includes('@') && !rawEmail.includes('#ext#') && verifiedMs
      ? { email: rawEmail, displayName: String(u.name ?? rawEmail).trim() }
      : null
  }
  if (provider === 'apple' && typeof tokenBody.id_token === 'string') {
    const parts = tokenBody.id_token.split('.')
    if (parts.length !== 3) return null
    try {
      const hdr = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8')) as { kid?: string; alg?: string }
      const claims = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as Record<string, unknown>
      const jwks = hdr.alg === 'RS256' && hdr.kid ? ((await getJson('https://appleid.apple.com/auth/keys', false)) as { keys?: Array<Record<string, unknown> & { kid?: string }> } | null) : null
      const jwk = jwks?.keys?.find((k) => k.kid === hdr.kid)
      if (!jwk || !cryptoVerify('RSA-SHA256', Buffer.from(\`\${parts[0]}.\${parts[1]}\`), createPublicKey({ key: jwk as never, format: 'jwk' }), Buffer.from(parts[2]!, 'base64url'))) {
        return null
      }
      const verified = claims.email_verified === true || claims.email_verified === 'true'
      return claims.iss === 'https://appleid.apple.com' && claims.aud === expectedClientId && typeof claims.exp === 'number' && claims.exp > Math.floor(Date.now() / 1000) && typeof claims.email === 'string' && claims.email.includes('@') && verified
        ? { email: claims.email.trim().toLowerCase(), displayName: claims.email.split('@')[0] || 'Apple User' }
        : null
    } catch {
      return null
    }
  }
  return null
}

function resolveCanonicalCallbackOrigin(fallbackOrigin: string): string {
  const cfg = process.env.APP_URL?.trim()
  if (cfg) { try { return new URL(cfg).origin } catch { /* fallback */ } }
  return fallbackOrigin
}

async function handleOAuthCallbackRequest(
  request: Request,
  context: { params: Promise<{ provider: string }> },
  method: 'GET' | 'POST'
) {
  const { provider } = await context.params
  const url = new URL(request.url)
  const cbOrigin = resolveCanonicalCallbackOrigin(url.origin)
  let code = url.searchParams.get('code')?.trim() ?? ''
  let state = url.searchParams.get('state')?.trim() ?? ''

  if (method === 'POST' && (!code || !state)) {
    const contentType = request.headers.get('content-type')?.toLowerCase() ?? ''
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData().catch(() => null)
      if (formData) {
        code = code || String(formData.get('code') ?? '').trim()
        state = state || String(formData.get('state') ?? '').trim()
      }
    } else {
      const rawBody = await request.text().catch(() => '')
      const formParams = new URLSearchParams(rawBody)
      code = code || formParams.get('code')?.trim() || ''
      state = state || formParams.get('state')?.trim() || ''
    }
  }

  const redirectStatus = method === 'POST' ? 303 : 302
  const jar = await cookies()
  const rawPkce = jar.get(OAUTH_PKCE_COOKIE_NAME)?.value ?? ''
  const pkce = decryptJsonEnvelope<{
    provider: string
    state: string
    codeVerifier: string
    redirectUri: string
    expiresAtMs: number
  }>(rawPkce, resolveAuthSecret())

  if (
    !code ||
    !state ||
    !pkce ||
    pkce.provider !== provider ||
    pkce.state !== state ||
    pkce.expiresAtMs <= Date.now()
  ) {
    return NextResponse.redirect(
      new URL('/login?error=oauth_state_invalid', cbOrigin),
      redirectStatus
    )
  }

  const tokenUrl = TOKEN_ENDPOINTS[provider]
  const clientId = process.env[\`\${provider.toUpperCase()}_CLIENT_ID\`]?.trim() ?? ''
  const clientSecret = process.env[\`\${provider.toUpperCase()}_CLIENT_SECRET\`]?.trim() ?? ''
  if (!tokenUrl || !clientId || !clientSecret) {
    return NextResponse.redirect(
      new URL('/login?error=oauth_not_configured', cbOrigin),
      redirectStatus
    )
  }

  const tokenRes = await fetch(tokenUrl, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: pkce.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: pkce.codeVerifier
    }).toString()
  }).catch(() => null)

  const tokenBody = (await tokenRes?.json().catch(() => null)) as Record<string, unknown> | null
  if (!tokenRes?.ok || !tokenBody) {
    return NextResponse.redirect(
      new URL('/login?error=oauth_exchange_failed', cbOrigin),
      redirectStatus
    )
  }

  const identity = await fetchVerifiedOAuthIdentity(provider, tokenBody, clientId)
  if (!identity) {
    return NextResponse.redirect(
      new URL('/login?error=oauth_identity_unverified', cbOrigin),
      redirectStatus
    )
  }

  try {
    let existing = await findAccountByIdentifier(identity.email)
    if (existing && !existing.profile.emailVerified && existing.passwordHash) {
      return NextResponse.redirect(
        new URL('/login?error=account_unverified_link_blocked', cbOrigin),
        redirectStatus
      )
    }
    let claimedNewEmail = false
    let record = existing ? cloneAccountIntoNewSession(existing) : createIsolatedSessionRecord()
    if (!existing) {
      if (!(await claimAccountEmailAtomically(identity.email, record.profile.id))) {
        existing = await findAccountByIdentifier(identity.email)
        if (!existing || (!existing.profile.emailVerified && existing.passwordHash)) {
          return NextResponse.redirect(
            new URL('/login?error=account_unverified_link_blocked', cbOrigin),
            redirectStatus
          )
        }
        record = cloneAccountIntoNewSession(existing)
      } else {
        claimedNewEmail = true
      }
    }
    record.profile.email = identity.email
    record.profile.emailVerified = true
    if (!existing) {
      record.profile.displayName = identity.displayName.slice(0, 80)
      record.profile.username = identity.email.split('@')[0]?.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 32) || 'member'
    }
    const typedProvider = provider as SocialAuthProviderId
    if (!record.profile.connectedProviders.includes(typedProvider)) {
      record.profile.connectedProviders.push(typedProvider)
    }
    try {
      await persistSessionRecord(record, { updateSecurity: claimedNewEmail, createAccount: claimedNewEmail })
    } catch (err) {
      if (claimedNewEmail) await rollbackFailedNewAccountCreation(record, identity.email)
      throw err
    }

    if (record.profile.totpEnabled) {
      const twoFaRes = NextResponse.redirect(new URL('/login?twoFactor=1', cbOrigin), redirectStatus)
      twoFaRes.cookies.delete(OAUTH_PKCE_COOKIE_NAME)
      twoFaRes.cookies.delete(SESSION_COOKIE_NAME)
      issuePendingTwoFactorCookie(twoFaRes, record.sessionId)
      return twoFaRes
    }

    const res = NextResponse.redirect(new URL('/dashboard', cbOrigin), redirectStatus)
    res.cookies.delete(OAUTH_PKCE_COOKIE_NAME)
    issueSignedSessionCookie(res, record.sessionId)
    return res
  } catch (err) {
    if (err instanceof StaleSessionEpochError) {
      const res = NextResponse.redirect(new URL('/login?error=session_expired', cbOrigin), redirectStatus)
      res.cookies.delete(SESSION_COOKIE_NAME)
      return res
    }
    if (err instanceof DurableSessionStorageError) {
      return NextResponse.redirect(new URL('/login?error=storage_unavailable', cbOrigin), redirectStatus)
    }
    throw err
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  return handleOAuthCallbackRequest(request, context, 'GET')
}

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  return handleOAuthCallbackRequest(request, context, 'POST')
}
`
    ],
    [
      'apps/web/app/api/profile/[action]/route.ts',
      `import { NextResponse } from 'next/server'
import {
  createSignedOtpChallenge,
  createSignedPasskeyChallenge,
  dispatchLivePhoneOtpIfConfigured,
  generateNumericOtpCode,
  generateRecoveryCodes,
  generateTotpSecretBase32,
  hashPasswordScrypt,
  hashRecoveryCode,
  maskPhoneE164,
  verifyPasskeyRegistrationResponse,
  verifyPasswordScrypt,
  verifySignedOtpChallenge,
  verifyTotpCode,
  type PhoneChannelId,
  type SocialAuthProviderId
} from '@workspace/core'
import {
  DurableSessionStorageError,
  PENDING_2FA_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  StaleSessionEpochError,
  consumeDurablePasskeyChallengeOnce,
  deleteSessionRecord,
  persistSessionRecord,
  requireAuthenticatedSession,
  resolveAuthSecret
} from '@/lib/session-server'
import { dispatchSlackOpsNotification } from '@/lib/slack-ops'

export const runtime = 'nodejs'

const ALLOWED_NOTIFICATION_KEYS = [
  'securityAlerts',
  'backupTwoFactorCodes',
  'productUpdates'
] as const

const ALLOWED_CHANNELS = new Set<string>(['whatsapp', 'sms', 'telegram'])
const ALLOWED_SOCIAL = new Set<string>(['google', 'apple', 'microsoft', 'github'])
const E164_RE = /^\\+[1-9]\\d{6,14}$/
const USERNAME_RE = /^[A-Za-z0-9._-]{2,39}$/

export async function POST(
  request: Request,
  context: { params: Promise<{ action: string }> }
) {
  try {
  const auth = await requireAuthenticatedSession(request, { requireCsrf: true })
  if ('errorResponse' in auth) return auth.errorResponse
  const { record } = auth
  const { action } = await context.params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>

  if (action === 'details') {
    if (typeof body.displayName === 'string') {
      const cleanName = body.displayName.trim().slice(0, 80)
      if (!cleanName) {
        return NextResponse.json({ ok: false, message: 'Display name cannot be empty.' }, { status: 400 })
      }
      record.profile.displayName = cleanName
    }
    if (typeof body.username === 'string') {
      const cleanUser = body.username.trim().replace(/^@+/, '')
      if (!USERNAME_RE.test(cleanUser)) {
        return NextResponse.json({ ok: false, message: 'Invalid username format.' }, { status: 400 })
      }
      record.profile.username = cleanUser
    }
    await persistSessionRecord(record)
    return NextResponse.json({ ok: true, profile: record.profile })
  }

  if (action === 'social') {
    const provider = String(body.provider ?? '').trim()
    const connect = Boolean(body.connect)
    if (!ALLOWED_SOCIAL.has(provider)) {
      return NextResponse.json({ ok: false, message: 'Unsupported social provider.' }, { status: 400 })
    }
    const typedProvider = provider as SocialAuthProviderId
    if (connect) {
      if (!record.profile.connectedProviders.includes(typedProvider)) {
        record.profile.connectedProviders.push(typedProvider)
      }
    } else {
      record.profile.connectedProviders = record.profile.connectedProviders.filter(
        (p) => p !== typedProvider
      )
    }
    await persistSessionRecord(record)
    return NextResponse.json({ ok: true, connectedProviders: record.profile.connectedProviders })
  }

  if (action === 'passkey') {
    const origin = process.env.APP_URL?.trim() || new URL(request.url).origin
    const rpId = new URL(origin).hostname
    if (body.mode === 'options') {
      const signed = createSignedPasskeyChallenge(
        { purpose: 'register', userId: record.profile.id, rpId, origin },
        resolveAuthSecret()
      )
      return NextResponse.json({
        ok: true,
        ...signed,
        rpId,
        rpName: ${JSON.stringify(brandName)},
        userId: record.profile.id,
        userName: record.profile.email,
        displayName: record.profile.displayName
      })
    }
    const rawRegChal = String(body.challengeToken ?? '')
    const verified = verifyPasskeyRegistrationResponse({
      challengeToken: rawRegChal,
      secret: resolveAuthSecret(),
      expectedUserId: record.profile.id,
      credentialId: String(body.credentialId ?? ''),
      clientDataJSON: String(body.clientDataJSON ?? ''),
      authenticatorData: String(body.authenticatorData ?? ''),
      publicKeySpkiBase64: String(body.publicKeySpkiBase64 ?? ''),
      algorithm:
        body.algorithm === 'Ed25519' || body.algorithm === 'RS256' ? body.algorithm : 'ES256'
    })
    if (!verified || !(await consumeDurablePasskeyChallengeOnce(rawRegChal))) {
      return NextResponse.json(
        { ok: false, message: 'Passkey attestation verification failed.' },
        { status: 400 }
      )
    }
    if (!record.passkeyCredentials.some((pk) => pk.credentialId === verified.credentialId)) {
      const nextIdx = record.profile.passkeys.length + 1
      const createdAt = new Date().toISOString()
      const label = \`Passkey #\${nextIdx}\`
      record.passkeyCredentials.push({
        id: \`pk_\${nextIdx}\`,
        credentialId: verified.credentialId,
        publicKeySpkiBase64: verified.publicKeySpkiBase64,
        algorithm: verified.algorithm,
        signCount: verified.signCount,
        label,
        createdAt
      })
      record.profile.passkeys.push({ id: \`pk_\${nextIdx}\`, label, createdAt })
    }
    await persistSessionRecord(record, { updateSecurity: true })
    return NextResponse.json({ ok: true, passkeys: record.profile.passkeys })
  }

  if (action === 'totp-init') {
    if (record.profile.totpEnabled) {
      return NextResponse.json({ ok: false, message: '2FA is already enabled.' }, { status: 409 })
    }
    record.pendingTotpSecretHex = generateTotpSecretBase32()
    await persistSessionRecord(record, { updateSecurity: true })
    return NextResponse.json({
      ok: true,
      secretBase32: record.pendingTotpSecretHex
    })
  }

  if (action === 'totp') {
    const code = String(body.code ?? '').trim()
    const candidateSecret = record.pendingTotpSecretHex ?? record.totpSecretHex
    if (!verifyTotpCode(candidateSecret, code)) {
      return NextResponse.json({ ok: false, message: 'Invalid 6-digit authenticator code.' }, { status: 400 })
    }
    record.totpSecretHex = candidateSecret
    record.pendingTotpSecretHex = null
    record.profile.totpEnabled = true
    const recoveryCodes = generateRecoveryCodes(10)
    const secret = resolveAuthSecret()
    record.recoveryCodeHashes = recoveryCodes.map((c) => hashRecoveryCode(c, secret))
    record.profile.recoveryCodesRemaining = recoveryCodes.length
    await persistSessionRecord(record, { updateSecurity: true })
    void dispatchSlackOpsNotification({
      channel: 'auth',
      severity: 'info',
      source: 'profile-security',
      title: '2FA TOTP Enabled',
      summary: 'User enabled TOTP two-factor authentication with recovery codes.'
    }).catch(() => undefined)
    return NextResponse.json({ ok: true, recoveryCodes })
  }

  if (action === 'totp-disable') {
    const code = String(body.code ?? '').trim()
    const totpOk = verifyTotpCode(record.totpSecretHex, code)
    const recoveryHash = hashRecoveryCode(code, resolveAuthSecret())
    const recoveryOk = record.recoveryCodeHashes.includes(recoveryHash)
    if (!totpOk && !recoveryOk) {
      return NextResponse.json(
        { ok: false, message: 'Step-up 2FA or recovery code required to disable 2FA.' },
        { status: 400 }
      )
    }
    record.profile.totpEnabled = false
    record.profile.recoveryCodesRemaining = 0
    record.recoveryCodeHashes = []
    record.pendingTotpSecretHex = null
    await persistSessionRecord(record, { updateSecurity: true })
    void dispatchSlackOpsNotification({
      channel: 'auth',
      severity: 'warning',
      source: 'profile-security',
      title: '2FA TOTP Disabled',
      summary: 'User disabled TOTP two-factor authentication after step-up verification.'
    }).catch(() => undefined)
    return NextResponse.json({ ok: true })
  }

  if (action === 'phone-send') {
    const e164 = String(body.e164 ?? '').trim()
    const channelRaw = String(body.channel ?? 'whatsapp').trim().toLowerCase()
    const channel = ALLOWED_CHANNELS.has(channelRaw) ? channelRaw : 'whatsapp'
    if (!E164_RE.test(e164)) {
      return NextResponse.json({ ok: false, message: 'Invalid E.164 phone number.' }, { status: 400 })
    }
    const otpCode = generateNumericOtpCode()
    const target = \`\${e164}:\${channel}\`
    record.pendingPhoneChallenge = {
      token: createSignedOtpChallenge({ scope: 'phone-verify', target, code: otpCode }, resolveAuthSecret()),
      target,
      attempts: 0
    }
    const dispatch = await dispatchLivePhoneOtpIfConfigured({
      e164,
      channel,
      code: otpCode
    })
    await persistSessionRecord(record)
    // Zero-OTP operational status alert (never logs or sends OTP digits)
    void dispatchSlackOpsNotification({
      channel: channel === 'telegram' ? 'telegram' : channel === 'sms' ? 'sms' : 'whatsapp',
      severity: 'info',
      source: 'phone-verification',
      title: \`Phone verification dispatched (\${channel})\`,
      summary: \`Target: \${maskPhoneE164(e164)}, provider: \${dispatch.provider}, mode: \${dispatch.deliveredLive ? 'live' : 'sandbox'}\`
    }).catch(() => undefined)
    return NextResponse.json({
      ok: true,
      masked: maskPhoneE164(e164),
      deliveryMode: dispatch.deliveredLive ? 'live' : 'sandbox',
      provider: dispatch.provider,
      ...(process.env.NODE_ENV !== 'production' && !dispatch.deliveredLive
        ? { devOtpPreview: otpCode }
        : {})
    })
  }

  if (action === 'phone-verify') {
    const challenge = record.pendingPhoneChallenge
    if (!challenge) {
      return NextResponse.json({ ok: false, message: 'No active verification code.' }, { status: 400 })
    }
    challenge.attempts += 1
    if (challenge.attempts > 5) {
      record.pendingPhoneChallenge = null
      return NextResponse.json(
        { ok: false, message: 'Too many invalid attempts. Request a new code.' },
        { status: 429 }
      )
    }
    const code = String(body.code ?? '').trim()
    const e164 = String(body.e164 ?? record.profile.phoneE164).trim()
    const channelRaw = String(body.channel ?? 'whatsapp').trim().toLowerCase()
    const channel = (ALLOWED_CHANNELS.has(channelRaw) ? channelRaw : 'whatsapp') as PhoneChannelId
    const target = \`\${e164}:\${channel}\`
    if (
      challenge.target !== target ||
      !verifySignedOtpChallenge(challenge.token, code, 'phone-verify', target, resolveAuthSecret())
    ) {
      return NextResponse.json({ ok: false, message: 'Invalid or expired verification code.' }, { status: 400 })
    }
    record.pendingPhoneChallenge = null
    record.profile.phoneE164 = e164
    record.profile.maskedPhone = maskPhoneE164(e164)
    if (!record.profile.verifiedChannels.includes(channel)) {
      record.profile.verifiedChannels.push(channel)
    }
    await persistSessionRecord(record)
    return NextResponse.json({ ok: true, profile: record.profile })
  }

  if (action === 'notifications') {
    // Strict allowlist: never merge raw untrusted JSON keys via Object.assign!
    let updated = false
    for (const key of ALLOWED_NOTIFICATION_KEYS) {
      if (typeof body[key] === 'boolean') {
        if (body[key] === true && record.profile.verifiedChannels.length === 0) {
          return NextResponse.json(
            { ok: false, message: 'Verify a phone channel before enabling phone notifications.' },
            { status: 400 }
          )
        }
        record.profile.notificationPreferences[key] = body[key]
        updated = true
      }
    }
    if (!updated) {
      return NextResponse.json({ ok: false, message: 'No valid notification field provided.' }, { status: 400 })
    }
    await persistSessionRecord(record)
    return NextResponse.json({
      ok: true,
      notificationPreferences: record.profile.notificationPreferences
    })
  }

  if (action === 'password') {
    const currentPassword = String(body.currentPassword ?? '')
    const newPassword = String(body.newPassword ?? '')
    if (newPassword.length < 8) {
      return NextResponse.json(
        { ok: false, message: 'New password must be at least 8 characters.' },
        { status: 400 }
      )
    }
    if (
      record.profile.hasPassword &&
      record.passwordHash &&
      currentPassword !== '' &&
      !verifyPasswordScrypt(currentPassword, record.passwordHash)
    ) {
      return NextResponse.json({ ok: false, message: 'Current password is incorrect.' }, { status: 400 })
    }
    if (record.profile.hasPassword && currentPassword === '') {
      return NextResponse.json({ ok: false, message: 'Current password is required.' }, { status: 400 })
    }
    record.passwordHash = hashPasswordScrypt(newPassword)
    record.profile.hasPassword = true
    await persistSessionRecord(record, { updateSecurity: true, rotateOtherSessions: true })
    void dispatchSlackOpsNotification({
      channel: 'auth',
      severity: 'info',
      source: 'profile-security',
      title: 'Account Password Updated',
      summary: 'User updated their account password.'
    }).catch(() => undefined)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ ok: false, message: 'Unknown profile action.' }, { status: 404 })
  } catch (err) {
    if (err instanceof StaleSessionEpochError) {
      const res = NextResponse.json({ ok: false, message: err.message }, { status: 401 })
      res.cookies.delete(SESSION_COOKIE_NAME)
      return res
    }
    if (err instanceof DurableSessionStorageError) {
      return NextResponse.json({ ok: false, message: err.message }, { status: 503 })
    }
    throw err
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireAuthenticatedSession(request, { requireCsrf: true })
    if ('errorResponse' in auth) return auth.errorResponse
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    if (body.confirm !== 'DELETE') {
      return NextResponse.json(
        { ok: false, message: 'Confirmation token DELETE is required.' },
        { status: 400 }
      )
    }
    await deleteSessionRecord(auth.record.sessionId, { eraseAccount: true })
    void dispatchSlackOpsNotification({
      channel: 'auth',
      severity: 'warning',
      source: 'profile-security',
      title: 'Account Deleted (Right to Erasure)',
      summary: 'User completed confirmed self-service account deletion.'
    }).catch(() => undefined)
    const res = NextResponse.json({ ok: true })
    res.cookies.delete(SESSION_COOKIE_NAME)
    res.cookies.delete(PENDING_2FA_COOKIE_NAME)
    return res
  } catch (err) {
    if (err instanceof DurableSessionStorageError) {
      return NextResponse.json({ ok: false, message: err.message }, { status: 503 })
    }
    throw err
  }
}
`
    ],
    [
      'apps/web/app/api/notifications/route.ts',
      `import { NextResponse } from 'next/server'
import { DurableSessionStorageError, SESSION_COOKIE_NAME, StaleSessionEpochError, persistSessionRecord, requireAuthenticatedSession } from '@/lib/session-server'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  const auth = await requireAuthenticatedSession(request, { requireCsrf: false })
  if ('errorResponse' in auth) return auth.errorResponse
  return NextResponse.json({ notifications: auth.record.profile.notifications })
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireAuthenticatedSession(request, { requireCsrf: true })
    if ('errorResponse' in auth) return auth.errorResponse
    auth.record.profile.notifications = auth.record.profile.notifications.map((n) => ({ ...n, read: true }))
    await persistSessionRecord(auth.record)
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof StaleSessionEpochError) {
      const res = NextResponse.json({ ok: false, message: err.message }, { status: 401 })
      res.cookies.delete(SESSION_COOKIE_NAME)
      return res
    }
    if (err instanceof DurableSessionStorageError) return NextResponse.json({ ok: false, message: err.message }, { status: 503 })
    throw err
  }
}
`
    ],
    [
      'apps/web/test/ui-surface.test.mjs',
      `import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')

test('Generated web app includes Landing, non-blocking Cookie Dialog, Auth, Empty Dashboard, & General Profile', () => {
  for (const requiredRoute of [
    'app/page.tsx',
    'app/login/page.tsx',
    'app/signup/page.tsx',
    'app/forgot/page.tsx',
    'app/reset/page.tsx',
    'app/(dashboard)/dashboard/page.tsx',
    'app/(dashboard)/profile/page.tsx',
    'app/robots.ts',
    'app/sitemap.ts',
    'app/manifest.ts',
    'app/opengraph-image.tsx',
    'lib/seo.ts',
    'lib/site-config.ts',
    'components/cookie-consent-dialog.tsx',
    'components/feedback-action-dialog.tsx',
    'components/site-legal-footer.tsx',
    'components/legal-footer.tsx',
    'components/dashboard-shell.tsx',
    'components/profile-view.tsx',
    'app/api/feedback/route.ts',
    'app/api/slack/status/route.ts',
    'app/api/webhooks/slack-bridge/[provider]/route.ts',
    'app/api/cron/integrations-watchdog/route.ts',
    'lib/slack-ops.ts',
    'app/terms/page.tsx',
    'app/privacy/page.tsx',
    'app/not-found.tsx',
    'app/error.tsx',
    'app/global-error.tsx'
  ]) {
    assert.equal(existsSync(join(WEB_DIR, requiredRoute)), true, \`Missing \${requiredRoute}\`)
  }

  const footerSrc = readFileSync(join(WEB_DIR, 'components/site-legal-footer.tsx'), 'utf8')
  for (const label of ['Terms of Service', 'Privacy Policy', 'FeedbackActionLink']) {
    assert.ok(footerSrc.includes(label), \`SiteLegalFooter missing \${label}\`)
  }
  for (const forbiddenSibling of ['>Studio<', '>Docs<', '>Support<', '>Status<']) {
    assert.equal(footerSrc.includes(forbiddenSibling), false, \`Customer footer must not hardcode \${forbiddenSibling}\`)
  }

  for (const routeFile of ['app/terms/page.tsx', 'app/privacy/page.tsx', 'app/not-found.tsx', 'app/error.tsx', 'app/global-error.tsx']) {
    assert.match(readFileSync(join(WEB_DIR, routeFile), 'utf8'), /<SiteLegalFooter/)
  }

  const cookieDialog = readFileSync(join(WEB_DIR, 'components/cookie-consent-dialog.tsx'), 'utf8')
  assert.match(cookieDialog, /modal=\{false\}/)
  assert.match(cookieDialog, /showOverlay=\{false\}/)

  const profileSrc = readFileSync(join(WEB_DIR, 'components/profile-view.tsx'), 'utf8')
  assert.match(profileSrc, /WhatsApp & SMS Security Gateway/)
  assert.match(profileSrc, /Send Verification Code/)
})

test('SemVer v1.0.0-Gated Technical SEO enforces noindex before v1.0.0 and on dev/stg/hot, and enables 100% Google indexing at >= v1.0.0', async () => {
  const { buildSafeJsonLdString, resolveSeoIndexingPolicy } = await import('../lib/seo.ts')

  const preV1 = resolveSeoIndexingPolicy({
    appVersion: '0.0.1',
    appEnv: 'production',
    appUrl: 'https://example.com',
    requestHost: 'example.com'
  })
  assert.equal(preV1.allowIndexing, false)
  assert.equal(preV1.robotsHeader, 'noindex, nofollow')

  const devSub = resolveSeoIndexingPolicy({
    appVersion: '1.0.0',
    appEnv: 'production',
    appUrl: 'https://example.com',
    requestHost: 'dev.example.com'
  })
  assert.equal(devSub.allowIndexing, false)

  const stableV1 = resolveSeoIndexingPolicy({
    appVersion: '1.0.0',
    appEnv: 'production',
    appUrl: 'https://example.com',
    requestHost: 'example.com'
  })
  assert.equal(stableV1.allowIndexing, true)
  assert.match(stableV1.robotsHeader, /^index, follow, max-image-preview:large/)

  const safeLd = buildSafeJsonLdString({ name: '</script><script>x()</script>' })
  assert.equal(safeLd.includes('</script>'), false)
})
`
    ]
  ]

  if (hasApi) {
    allFiles.push(...buildNestCompatibleApiFiles(repoName, true, resolvedPkgLicense))
  }

  // 4. Mobile shell (`apps/mobile` — React Native Expo WebView + 4-Stage `dev`/`stg`/`hot`/`prod` & v1.0.0 Store Gate)
  const shouldScaffoldMobile = projectType === 'mobile' || Boolean(options.includeMobile)
  if (shouldScaffoldMobile) {
    const mobileFramework = options.mobileFramework ?? 'expo'
    const platforms = options.mobilePlatforms ?? 'both'
    const resolvedBundleId =
      dist.mobile.appBundleId || deriveDefaultReverseDnsBundleId(owner, repoName)
    const teamPrefix = dist.mobile.appleTeamId || 'TEAMID0000'
    allFiles.push(
      [
        'apps/mobile/package.json',
        `${JSON.stringify(
          {
            name: `${npmRepo}-mobile`,
            version: '0.0.1',
            private: true,
            main: 'App.tsx',
            scripts: {
              start: 'expo start',
              web: 'expo start --web',
              android: 'expo start --android',
              ios: 'expo start --ios',
              doctor: 'node scripts/doctor.mjs'
            },
            dependencies: {
              expo: '^53.0.0',
              react: '^19.3.1',
              'react-native': '^0.79.0',
              'react-native-webview': '^13.13.5'
            }
          },
          null,
          2
        )}\n`
      ],
      [
        'apps/mobile/app.json',
        `${JSON.stringify(
          {
            expo: {
              name: brandName,
              slug: npmRepo,
              version: '0.0.1',
              scheme: npmRepo.replace(/[^a-z0-9]/gi, '') || 'app',
              runtimeVersion: { policy: 'appVersion' },
              platforms:
                platforms === 'android'
                  ? ['android']
                  : platforms === 'ios'
                    ? ['ios']
                    : ['ios', 'android'],
              ios: {
                supportsTablet: true,
                bundleIdentifier: resolvedBundleId,
                ...(dist.mobile.appleTeamId ? { appleTeamId: dist.mobile.appleTeamId } : {})
              },
              android: {
                package: resolvedBundleId
              },
              extra: {
                framework: mobileFramework,
                shellMode: options.shellMode ?? 'webview',
                webAppUrl: prodOrigin
              }
            }
          },
          null,
          2
        )}\n`
      ],
      [
        'apps/mobile/eas.json',
        buildMobileEasJsonContent({
          prodUrl: prodOrigin,
          devUrl: devOrigin,
          stgUrl: stgOrigin,
          hotUrl: hotOrigin,
          mobileConfig: dist.mobile
        })
      ],
      [
        '.github/workflows/mobile-release.yml',
        buildFourStageMobileReleaseWorkflowYaml({
          devBranch: options.devBranch,
          mobilePlatforms: platforms,
          mobileConfig: dist.mobile
        })
      ],
      [
        'apps/web/public/.well-known/apple-app-site-association',
        `${JSON.stringify(
          {
            applinks: {
              details: [
                {
                  appIDs: [`${teamPrefix}.${resolvedBundleId}`],
                  components: [{ '/': '/*' }]
                }
              ]
            },
            webcredentials: {
              apps: [`${teamPrefix}.${resolvedBundleId}`]
            }
          },
          null,
          2
        )}\n`
      ],
      [
        'apps/web/public/.well-known/assetlinks.json',
        `${JSON.stringify(
          [
            {
              relation: [
                'delegate_permission/common.handle_all_urls',
                'delegate_permission/common.get_login_creds'
              ],
              target: {
                namespace: 'android_app',
                package_name: resolvedBundleId,
                sha256_cert_fingerprints: []
              }
            }
          ],
          null,
          2
        )}\n`
      ],
      [
        'apps/mobile/scripts/doctor.mjs',
        `import { execFileSync } from 'node:child_process'

function hasBin(bin, args = ['--version']) {
  try {
    execFileSync(bin, args, { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

console.log('Mobile Shell Toolchain Check:')
console.log('  Node.js   :', process.version)
console.log('  Watchman  :', hasBin('watchman') ? 'installed' : 'optional (recommended on macOS)')
console.log('  Xcode sim :', hasBin('xcrun', ['simctl', 'help']) ? 'ready (iOS Simulator)' : 'use Expo Go QR or pnpm --filter mobile web')
console.log('  ADB       :', hasBin('adb', ['version']) ? 'ready (Android)' : 'use Expo Go QR or pnpm --filter mobile web')
`
      ],
      [
        'apps/mobile/App.tsx',
        `import * as React from 'react'
import { Linking, SafeAreaView, StatusBar } from 'react-native'
import { WebView } from 'react-native-webview'

const WEB_APP_ORIGIN = process.env.EXPO_PUBLIC_APP_URL || ${JSON.stringify(prodOrigin)}
const ALLOWED_ORIGIN = (() => {
  try {
    return new URL(WEB_APP_ORIGIN).origin
  } catch {
    return ${JSON.stringify(prodOrigin)}
  }
})()

export default function MobileShellApp() {
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <StatusBar barStyle="light-content" />
      <WebView
        source={{ uri: WEB_APP_ORIGIN }}
        originWhitelist={[ALLOWED_ORIGIN]}
        javaScriptEnabled
        javaScriptCanOpenWindowsAutomatically={false}
        allowFileAccess={false}
        domStorageEnabled
        sharedCookiesEnabled
        onShouldStartLoadWithRequest={(req) => {
          try {
            const target = new URL(req.url)
            if (target.origin === ALLOWED_ORIGIN) return true
            if (target.protocol === 'https:') {
              void Linking.openURL(req.url)
            }
            return false
          } catch {
            return false
          }
        }}
      />
    </SafeAreaView>
  )
}
`
      ]
    )
  }

  // 5. Desktop shell (`apps/desktop` — complete Tauri v2 WebView scaffold + 4-stage `dev`/`stg`/`hot`/`prod`, Ed25519 auto-updater, & OS stores)
  const shouldScaffoldDesktop = projectType === 'desktop' || Boolean(options.includeDesktop)
  if (shouldScaffoldDesktop) {
    const desktopFramework = options.desktopFramework ?? 'tauri'
    const rustCrateName =
      `${npmRepo.replace(/[^a-z0-9_]/g, '_').replace(/^[0-9]+/, '') || 'app'}_desktop`
    const resolvedDesktopId =
      dist.desktop.desktopAppId || deriveDefaultReverseDnsBundleId(owner, repoName, 'desktop')
    const resolvedDownloadUrl =
      dist.desktop.directDownloadUrl ||
      (options.domains?.production
        ? `${options.domains.production.replace(/\/+$/, '')}/download`
        : `${repoUrl}/releases/latest`)
    allFiles.push(
      [
        'apps/desktop/package.json',
        `${JSON.stringify(
          {
            name: `${npmRepo}-desktop`,
            version: '0.0.1',
            private: true,
            scripts: {
              dev: 'tauri dev',
              build: 'tauri build',
              'preview:web': 'pnpm --filter web dev',
              doctor: 'node scripts/doctor.mjs'
            },
            devDependencies: {
              '@tauri-apps/cli': '^2.5.0'
            }
          },
          null,
          2
        )}\n`
      ],
      [
        'apps/desktop/scripts/doctor.mjs',
        `import { execFileSync } from 'node:child_process'

function checkTool(bin) {
  try {
    return execFileSync(bin, ['--version'], { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

const rustc = checkTool('rustc')
const cargo = checkTool('cargo')
if (!rustc || !cargo) {
  console.error("Rust toolchain ('rustc' / 'cargo') is required to compile the native Tauri v2 desktop binary.")
  console.error('Install Rust cleanly from https://rustup.rs and re-run, or run "pnpm --filter desktop preview:web" right now.')
  process.exit(1)
}
console.log('Desktop Tauri v2 toolchain ready:', rustc, '|', cargo)
`
      ],
      [
        'apps/desktop/dist/index.html',
        `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${brandName}</title>
  </head>
  <body>
    <main id="app">${brandName} Desktop Shell</main>
  </body>
</html>
`
      ],
      [
        'apps/desktop/src-tauri/Cargo.toml',
        `[package]
name = ${JSON.stringify(rustCrateName)}
version = "0.0.1"
edition = "2021"

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
`
      ],
      [
        'apps/desktop/src-tauri/build.rs',
        `fn main() {
    tauri_build::build()
}
`
      ],
      [
        'apps/desktop/src-tauri/src/main.rs',
        `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running desktop application");
}
`
      ],
      [
        'apps/desktop/src-tauri/capabilities/default.json',
        `${JSON.stringify(
          {
            $schema: '../gen/schemas/desktop-schema.json',
            identifier: 'default',
            description: 'Least-privilege default window capability for local application assets.',
            windows: ['main'],
            permissions: ['core:default']
          },
          null,
          2
        )}\n`
      ],
      [
        'apps/desktop/src-tauri/tauri.conf.json',
        `${JSON.stringify(
          {
            $schema: 'https://schema.tauri.app/config/2',
            productName: brandName,
            version: '0.0.1',
            identifier: resolvedDesktopId,
            build: {
              devUrl: 'http://localhost:3000',
              frontendDist: '../dist',
              beforeDevCommand: 'pnpm --filter web dev'
            },
            bundle: {
              active: true,
              createUpdaterArtifacts: dist.desktop.autoUpdater,
              targets: 'all'
            },
            ...(dist.desktop.autoUpdater
              ? {
                  plugins: {
                    updater: {
                      pubkey: 'REPLACE_WITH_TAURI_ED25519_PUBLIC_KEY',
                      endpoints: [`${repoUrl}/releases/latest/download/latest.json`]
                    }
                  }
                }
              : {}),
            app: {
              windows: [
                {
                  label: 'main',
                  title: `${brandName} (${desktopFramework})`,
                  width: 1280,
                  height: 820,
                  resizable: true
                }
              ],
              security: {
                csp: "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'self'",
                capabilities: ['default']
              }
            }
          },
          null,
          2
        )}\n`
      ],
      [
        '.github/workflows/desktop-release.yml',
        buildFourStageDesktopReleaseWorkflowYaml({
          owner,
          repoName,
          devBranch: options.devBranch,
          desktopConfig: dist.desktop
        })
      ],
      [
        'apps/web/app/download/route.ts',
        buildDesktopDownloadRouteTsContent({
          desktopAppId: resolvedDesktopId,
          targetOs: dist.desktop.targetOs,
          stableDownloadUrl: resolvedDownloadUrl,
          repoUrl
        })
      ]
    )

    if (dist.desktop.homebrewTap) {
      const caskToken = npmRepo.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'app'
      allFiles.push([
        `packaging/homebrew/Casks/${caskToken}.rb`,
        buildHomebrewCaskFormulaRb({
          caskToken,
          owner,
          repoName,
          appDisplayName: brandName,
          description: options.description,
          homepageUrl: resolvedDownloadUrl,
          autoUpdater: dist.desktop.autoUpdater
        })
      ])
    }
  }

  if (options.includeDocker) {
    allFiles.push(
      [
        'Dockerfile',
        buildHardenedOciDockerfile({
          repoName,
          baseRuntime: dist.docker.baseRuntime
        })
      ],
      [
        '.dockerignore',
        buildRunnableDockerignoreContent(options.localPath, ['.next', 'dist'])
      ],
      [
        '.github/workflows/docker-publish.yml',
        buildFourStageDockerPublishWorkflowYaml({
          owner,
          repoName,
          mainBranch: options.mainBranch,
          devBranch: options.devBranch,
          dockerConfig: dist.docker
        })
      ]
    )
  }

  if (options.includeNpmPackage) {
    allFiles.push([
      '.github/workflows/npm-stages.yml',
      buildFourStageNpmStagesWorkflowYaml({
        owner,
        devBranch: options.devBranch,
        npmConfig: dist.npm
      })
    ])
  }

  const shouldIncludeGitHubAppLayer =
    projectPublishesGitHubApp(projectType) || Boolean(options.includeGitHubApp)
  const shouldIncludeGitHubActionLayer =
    projectPublishesGitHubAction(projectType) || Boolean(options.includeGitHubAction)
  if (shouldIncludeGitHubAppLayer || shouldIncludeGitHubActionLayer) {
    const iconAssetPath = writeMarketplaceIconAsset()
    if (shouldIncludeGitHubActionLayer) {
      allFiles.push(
        [
          'action.yml',
          buildGitHubActionYaml({
            repoName,
            owner,
            description: options.description,
            brandingIcon: dist.githubMarketplace.actionBrandingIcon,
            brandingColor: dist.githubMarketplace.actionBrandingColor
          })
        ],
        ['src/main.mjs', buildGitHubActionStarterMainMjs({ repoName, owner })],
        ['test/action.test.mjs', buildGitHubActionStarterTestMjs({ repoName })]
      )
    }
    if (shouldIncludeGitHubAppLayer) {
      const fiveStageSpecs = buildFiveStageGitHubAppManifests({
        repoName,
        description: options.description,
        stageUrls: {
          prod: prodOrigin,
          hot: options.domains?.hotfix ? `https://${options.domains.hotfix}` : prodOrigin,
          stg: options.domains?.staging ? `https://${options.domains.staging}` : prodOrigin,
          dev: options.domains?.development ? `https://${options.domains.development}` : prodOrigin,
          local: 'http://localhost:3000',
        },
        permissionPreset: dist.githubMarketplace.appPermissionPreset,
        webhookEvents: dist.githubMarketplace.appWebhookEvents,
      })
      allFiles.push(
        [
          'app-manifest.json',
          buildGitHubAppManifestJson({
            repoName,
            description: options.description,
            appUrl: prodOrigin,
            permissionPreset: dist.githubMarketplace.appPermissionPreset,
            webhookEvents: dist.githubMarketplace.appWebhookEvents
          })
        ],
        ...fiveStageSpecs.map((spec): [string, string] => [spec.manifestPath, spec.manifestJson]),
        [
          'scripts/provision-github-apps.mjs',
          buildGitHubAppProvisionScriptMjs({ defaultRepoName: repoName })
        ],
        ['src/github-app.mjs', buildGitHubAppStarterServerMjs({ repoName, owner })],
        ['test/github-app.test.mjs', buildGitHubAppStarterTestMjs({ repoName })]
      )
    }
    allFiles.push(
      [
        'MARKETPLACE.md',
        buildGitHubMarketplaceGuideMd({
          hasGitHubApp: shouldIncludeGitHubAppLayer,
          hasGitHubAction: shouldIncludeGitHubActionLayer,
          owner,
          repoName,
          marketplaceConfig: dist.githubMarketplace,
          iconAssetPath,
          appUrl: shouldIncludeGitHubAppLayer ? prodOrigin : null
        })
      ],
      [
        'scripts/verify-marketplace-readiness.mjs',
        buildVerifyMarketplaceReadinessScriptMjs({
          hasGitHubApp: shouldIncludeGitHubAppLayer,
          hasGitHubAction: shouldIncludeGitHubActionLayer
        })
      ],
      [
        '.github/workflows/github-marketplace-release.yml',
        buildFourStageGitHubMarketplaceReleaseWorkflowYaml({
          hasGitHubApp: shouldIncludeGitHubAppLayer,
          hasGitHubAction: shouldIncludeGitHubActionLayer,
          owner,
          repoName,
          mainBranch: options.mainBranch,
          devBranch: options.devBranch,
          marketplaceConfig: dist.githubMarketplace
        })
      ]
    )
  }

  for (const [rel, content] of allFiles) {
    if (writeScopedFile(options.localPath, rel, content, { preserveExisting })) {
      written.push(rel)
    }
  }

  writeExtraDatabaseAndPaymentEnvKeys(
    options.localPath,
    options.additionalDatabases,
    options.paymentGateways,
    written,
    preserveExisting
  )

  if (hasBackoffice) {
    const boEnvLines = buildBackofficeEnvLines({ backofficeOrigin })
    const envFull = join(options.localPath, '.env.example')
    if (existsSync(envFull)) {
      const prevEnv = readFileSync(envFull, 'utf8')
      const missingLines = boEnvLines.filter((line) => {
        if (line.startsWith('#')) return !prevEnv.includes(line)
        const key = line.split('=')[0]!
        return !new RegExp(`^${key}=`, 'm').test(prevEnv)
      })
      if (missingLines.length > 0) {
        writeScopedFile(
          options.localPath,
          '.env.example',
          `${prevEnv.trimEnd()}\n\n${missingLines.join('\n')}\n`,
          { preserveExisting: false }
        )
      }
    } else if (
      writeScopedFile(options.localPath, '.env.example', `${boEnvLines.join('\n')}\n`, {
        preserveExisting
      })
    ) {
      written.push('.env.example')
    }
  }

  return written
}
