/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  BACKEND_DATABASE_PROVIDERS,
  BACKEND_DATABASES,
  BACKEND_ORMS,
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
  type BackendDatabaseProvider,
  type BackendOrm,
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
  type ReviewerProvider,
  type ShadcnBaseColor,
  type ShadcnChartColor,
  type ShadcnTemplate,
  type ShadcnTheme,
  type SocialIdentityProviderId,
} from '../enums/index.js'
import type { ShadcnUiConfiguration } from '../shadcn-preset.js'
import { validateOptionalHttpsHomepageUrl } from './preset-state-and-matrix.js'

export {
  BACKEND_DATABASE_PROVIDERS,
  BACKEND_DATABASES,
  BACKEND_ORMS,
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
  type MarketplaceIconMimeType,
}

export const DESKTOP_ONLY_CLI_WARNING_TEXT = 'available on Eggy desktop app'
export const MAX_SOCIAL_AUTH_PROVIDERS = 3
export const MAX_PAYMENT_GATEWAYS = 1

export const SHADCN_THEME_SWATCH_OKLCH: Readonly<Record<ShadcnTheme, string>> = {
  neutral: 'oklch(0.205 0 0)',
  stone: 'oklch(0.268 0.007 34.298)',
  zinc: 'oklch(0.274 0.006 286.033)',
  gray: 'oklch(0.278 0.033 256.848)',
  amber: 'oklch(0.666 0.179 58.318)',
  blue: 'oklch(0.546 0.245 262.881)',
  cyan: 'oklch(0.609 0.126 221.723)',
  emerald: 'oklch(0.596 0.145 163.225)',
  fuchsia: 'oklch(0.591 0.293 322.896)',
  green: 'oklch(0.627 0.194 149.214)',
  indigo: 'oklch(0.511 0.262 276.966)',
  lime: 'oklch(0.648 0.2 131.684)',
  orange: 'oklch(0.646 0.222 41.116)',
  pink: 'oklch(0.525 0.223 3.958)',
  purple: 'oklch(0.558 0.288 302.321)',
  red: 'oklch(0.577 0.245 27.325)',
  rose: 'oklch(0.586 0.253 17.585)',
  sky: 'oklch(0.588 0.158 241.966)',
  teal: 'oklch(0.6 0.118 184.704)',
  violet: 'oklch(0.541 0.281 293.009)',
  yellow: 'oklch(0.681 0.162 75.834)',
  mauve: 'oklch(0.49 0.08 325)',
  olive: 'oklch(0.48 0.07 125)',
  mist: 'oklch(0.52 0.04 235)',
  taupe: 'oklch(0.47 0.03 55)',
}

export const SHADCN_CHART_COLOR_SWATCH_OKLCH: Readonly<
  Record<ShadcnChartColor, string>
> = SHADCN_THEME_SWATCH_OKLCH

export const SHADCN_BASE_COLOR_SWATCH_OKLCH: Readonly<Record<ShadcnBaseColor, string>> = {
  neutral: 'oklch(0.556 0 0)',
  stone: 'oklch(0.553 0.013 58.071)',
  zinc: 'oklch(0.552 0.016 285.938)',
  gray: 'oklch(0.551 0.027 264.364)',
  mauve: 'oklch(0.55 0.035 320)',
  olive: 'oklch(0.55 0.035 125)',
  mist: 'oklch(0.56 0.025 235)',
  taupe: 'oklch(0.55 0.025 55)',
}

export interface PrimaryProjectTypeCardMeta {
  id: EggyPrimaryProjectType
  mappedProjectType: EggyProjectType
  title: string
  badge: string
  recommended?: boolean
  summary: string
  highlights: readonly string[]
}

export interface CreateArchitecturePresetCardMeta {
  id: EggyCreateArchitecturePresetId
  mappedProjectType: EggyProjectType
  title: string
  badge: string
  recommended?: boolean
  summary: string
  highlights: readonly string[]
}

export const PRIMARY_PROJECT_TYPE_CATALOG: readonly PrimaryProjectTypeCardMeta[] = [
  {
    id: 'fullstack',
    mappedProjectType: 'fullstack',
    title: 'Fullstack App',
    badge: 'Recommended',
    recommended: true,
    summary:
      'Next.js App Router + shadcn/ui + NestJS 11 + Prisma 7 with Landing Page, Cookie Dialog, Social Auth + Passkeys + 2FA, Dashboard, Notifications, & Profile.',
    highlights: ['Landing + Auth + Profile', 'shadcn/ui + Next.js', 'NestJS 11 + Prisma 7'],
  },
  {
    id: 'frontend',
    mappedProjectType: 'web-frontend',
    title: 'Web Frontend',
    badge: 'shadcn/ui',
    summary:
      'Next.js, TanStack Start, Vite, React Router, or Astro locked to your visual shadcn/ui preset token & automated design-system verifier.',
    highlights: ['Visual shadcn Preset', 'Tailwind CSS v4', 'Zero Raw HTML Bloat'],
  },
  {
    id: 'backend',
    mappedProjectType: 'backend',
    title: 'Backend API',
    badge: 'NestJS 11',
    summary:
      'Production-hardened NestJS 11 API with Supabase/Neon Postgres, Redis, or MongoDB Atlas, Upstash rate limiting, & /api/health.',
    highlights: ['NestJS 11 + pnpm', 'Multi-Engine DB', 'Vercel / Coolify + Mau'],
  },
  {
    id: 'mobile',
    mappedProjectType: 'mobile',
    title: 'Mobile App',
    badge: 'Expo RN',
    summary:
      'Universal iOS & Android Expo React Native, Flutter, Ionic, or Native workspace with WebView or Native UI & OAuth PKCE.',
    highlights: ['iOS + Android', 'Expo / Flutter / Ionic', 'WebView or Native'],
  },
  {
    id: 'desktop',
    mappedProjectType: 'desktop',
    title: 'Desktop App',
    badge: 'Tauri v2',
    summary:
      'Native macOS, Windows, & Linux Tauri v2, Electron, or Neutralinojs desktop shell with Zero-Trust IPC & WebView or Native UI.',
    highlights: ['Tauri v2 / Electron', 'Zero-Trust IPC', 'macOS / Win / Linux'],
  },
  {
    id: 'cli',
    mappedProjectType: 'cli',
    title: 'CLI Tool',
    badge: 'Node 24',
    summary:
      'Zero-dependency Node 24 TypeScript CLI with monotonic Signed SemVer releases, manpage, & Sigstore SLSA provenance.',
    highlights: ['Node 24 Built-ins', 'Signed SemVer Tags', 'SLSA Provenance'],
  },
  {
    id: 'npm-library',
    mappedProjectType: 'npm-library',
    title: 'NPM Library',
    badge: 'Package',
    summary:
      'Type-safe ESM/TypeScript package ready for attested npmjs.com & GitHub Packages publishing on every production release.',
    highlights: ['ESM + .d.ts', 'npm --provenance', '100% Test Gate'],
  },
  {
    id: 'docker',
    mappedProjectType: 'docker',
    title: 'Docker Image',
    badge: 'OCI / Multi-Arch',
    summary:
      'Hardened multi-arch (amd64/arm64) OCI container image with Keyless Cosign OIDC signing, SBOM, & direct Docker Hub + GHCR publishing.',
    highlights: ['Docker Hub + GHCR', 'Cosign OIDC + SBOM', 'amd64 & arm64'],
  },
  {
    id: 'github-app',
    mappedProjectType: 'github-app',
    title: 'GitHub App',
    badge: 'Marketplace',
    summary:
      'Hardened GitHub App webhook server + 1-click Manifest registration with Verified Signed Tags, Releases, SLSA/Cosign Packages, & GitHub Marketplace metadata.',
    highlights: ['HMAC + RS256 App JWT', 'Verified Signed Release', 'Marketplace + Icon'],
  },
  {
    id: 'github-action',
    mappedProjectType: 'github-action',
    title: 'GitHub Action',
    badge: 'Node 24',
    summary:
      'Zero-dependency Node 24 GitHub Action deployed directly to GitHub with Verified Signed SemVer & floating tags (v1), SLSA/Cosign Packages, & Marketplace branding.',
    highlights: ['Node 24 Zero-Dep', 'Verified Signed Tags', 'Marketplace Ready'],
  },
]

export const CREATE_ARCHITECTURE_PRESET_CATALOG: readonly CreateArchitecturePresetCardMeta[] = [
  ...PRIMARY_PROJECT_TYPE_CATALOG,
  {
    id: 'custom',
    mappedProjectType: 'fullstack',
    title: 'Custom Project',
    badge: 'Flexible',
    summary:
      'Mix and match your exact architecture layers & optional custom polyglot programming languages: Web, Backend, Mobile, Desktop, CLI/NPM, Docker, GitHub App/Action, & Custom.',
    highlights: ['Custom Stack Layers', 'Polyglot Option', 'Full Governance'],
  },
]

export interface ProgrammingLanguageCatalogMeta {
  id: EggyCreateProgrammingLanguageId
  label: string
  badge: string
}

export const CREATE_PROGRAMMING_LANGUAGE_CATALOG: readonly ProgrammingLanguageCatalogMeta[] = [
  { id: 'typescript', label: 'TypeScript', badge: 'Recommended' },
  { id: 'javascript', label: 'JavaScript', badge: 'Node / Web' },
  { id: 'go', label: 'Go', badge: 'Golang' },
  { id: 'rust', label: 'Rust', badge: 'Cargo' },
  { id: 'python', label: 'Python', badge: 'FastAPI / AI' },
  { id: 'java', label: 'Java', badge: 'JVM' },
  { id: 'kotlin', label: 'Kotlin', badge: 'Android / JVM' },
  { id: 'swift', label: 'Swift', badge: 'Apple' },
  { id: 'dart', label: 'Dart', badge: 'Flutter' },
  { id: 'csharp', label: 'C# (.NET)', badge: '.NET' },
  { id: 'php', label: 'PHP', badge: 'Laravel' },
  { id: 'ruby', label: 'Ruby', badge: 'Rails' },
  { id: 'cpp', label: 'C / C++', badge: 'Native' },
]

export interface PricingTransparencyMeta {
  isFree: boolean
  startsFrom: string
  pricingUrl: string
  note: string
}

export const NON_FREE_THIRD_PARTY_PRICING: Readonly<
  Record<string, PricingTransparencyMeta>
> = {
  'nestjs-mau': {
    isFree: false,
    startsFrom: 'Starts from $9/mo (+ AWS usage)',
    pricingUrl: 'https://mau.nestjs.com',
    note: 'Paid managed AWS cloud platform by NestJS (no permanent free tier).',
  },
  'nestjs-devtools': {
    isFree: false,
    startsFrom: 'Starts from $10/mo',
    pricingUrl: 'https://devtools.nestjs.com',
    note: 'Paid official NestJS Devtools & graph inspector subscription.',
  },
  'nestjs-observe': {
    isFree: false,
    startsFrom: 'Starts from $10/mo (Devtools Pro)',
    pricingUrl: 'https://devtools.nestjs.com',
    note: 'Requires an active NestJS Devtools subscription.',
  },
  'apple-app-store': {
    isFree: false,
    startsFrom: 'Starts from $99/yr (Apple Developer Program)',
    pricingUrl: 'https://developer.apple.com/programs/',
    note: 'Required by Apple for public iOS App Store, TestFlight External, Mac App Store, & macOS Developer ID Notarization.',
  },
  'google-play': {
    isFree: false,
    startsFrom: 'Starts from $25 one-time (Google Play Console)',
    pricingUrl: 'https://play.google.com/console/about/',
    note: 'One-time developer registration fee required by Google for Play Store Internal, Alpha, Beta, & Production tracks.',
  },
  digitalocean: {
    isFree: false,
    startsFrom: 'Starts from $4/mo ($200 60-day trial)',
    pricingUrl: 'https://www.digitalocean.com/pricing/droplets',
    note: 'Paid Linux VPS Droplets after initial 60-day trial credit.',
  },
  hetzner: {
    isFree: false,
    startsFrom: 'Starts from €3.79/mo (~$4.10/mo)',
    pricingUrl: 'https://www.hetzner.com/cloud/',
    note: 'Paid cloud VPS (no free tier, industry-low monthly cost).',
  },
  aws: {
    isFree: false,
    startsFrom: 'Starts from ~$3.80/mo after 12-mo trial',
    pricingUrl: 'https://aws.amazon.com/ec2/pricing/',
    note: '12-month new-account Free Tier, then billed hourly/monthly.',
  },
  azure: {
    isFree: false,
    startsFrom: 'Starts from ~$3.80/mo after 12-mo trial',
    pricingUrl: 'https://azure.microsoft.com/pricing/details/virtual-machines/linux/',
    note: '12-month Free Tier + $200 trial credit, then pay-as-you-go.',
  },
  railway: {
    isFree: false,
    startsFrom: 'Starts from $5/mo (after $5 trial)',
    pricingUrl: 'https://railway.com/pricing',
    note: 'One-time $5 trial credit, then Hobby plan starts at $5/mo.',
  },
  rds: {
    isFree: false,
    startsFrom: 'Starts from ~$13/mo after 12-mo trial',
    pricingUrl: 'https://aws.amazon.com/rds/pricing/',
    note: 'Free for 12 months on new AWS accounts, then billed monthly.',
  },
  'cloud-sql': {
    isFree: false,
    startsFrom: 'Starts from ~$9/mo',
    pricingUrl: 'https://cloud.google.com/sql/pricing',
    note: 'Paid managed database service (no permanent free tier).',
  },
  plausible: {
    isFree: false,
    startsFrom: 'Starts from $9/mo (30-day trial)',
    pricingUrl: 'https://plausible.io/#pricing',
    note: 'Paid hosted privacy analytics (no permanent free plan).',
  },
  'telegram-gateway': {
    isFree: false,
    startsFrom: 'Starts from $0.01/OTP (Free self-test)',
    pricingUrl: 'https://telegram.org/blog/verification-platform',
    note: 'Telegram Bot notifications are free; Gateway phone OTP charges per delivered code.',
  },
  'sms-gateway': {
    isFree: false,
    startsFrom: 'Twilio ~$0.05/OTP · Zenziva ~Rp120/SMS (Free trial included)',
    pricingUrl: 'https://www.twilio.com/en-us/verify/pricing',
    note: 'No monthly fee & free trial credits; telecom carrier usage applies after trial.',
  },
  'whatsapp-gateway': {
    isFree: false,
    startsFrom: 'Free service conversations · Authentication OTP billed per template',
    pricingUrl: 'https://business.whatsapp.com/products/platform-pricing',
    note: 'Official Meta WhatsApp Business Platform pricing per delivered authentication/utility template message.',
  },
  'twilio-whatsapp': {
    isFree: false,
    startsFrom: 'Twilio $0.005/msg + Meta WhatsApp template rate',
    pricingUrl: 'https://www.twilio.com/en-us/whatsapp/pricing',
    note: 'Twilio WhatsApp Business API pay-as-you-go pricing.',
  },
  stripe: {
    isFree: false,
    startsFrom: 'Starts from 2.9% + $0.30/transaction',
    pricingUrl: 'https://stripe.com/pricing',
    note: 'No monthly fee; pay-as-you-go per successful payment.',
  },
  lemonsqueezy: {
    isFree: false,
    startsFrom: 'Starts from 5% + $0.50/transaction',
    pricingUrl: 'https://www.lemonsqueezy.com/pricing',
    note: 'No monthly fee; Merchant of Record fee per transaction.',
  },
  polar: {
    isFree: false,
    startsFrom: 'Starts from 4% + $0.40/transaction',
    pricingUrl: 'https://polar.sh/resources/pricing',
    note: 'No monthly fee; Merchant of Record fee per transaction.',
  },
  xendit: {
    isFree: false,
    startsFrom: 'QRIS ~0.7% · VA Rp4.000 · E-Wallet ~1.5%',
    pricingUrl: 'https://www.xendit.co/id/biaya/',
    note: 'No setup or monthly fee; pay-per-transaction across Indonesia & SEA.',
  },
  midtrans: {
    isFree: false,
    startsFrom: 'QRIS 0.7% · GoPay 2% · VA Rp4.000',
    pricingUrl: 'https://midtrans.com/id/biaya',
    note: 'No setup or monthly fee; official GoTo Indonesian payment gateway.',
  },
  doku: {
    isFree: false,
    startsFrom: 'QRIS 0.7% · VA Rp4.000 · E-Wallet ~1.5%',
    pricingUrl: 'https://www.doku.com/id-ID/harga',
    note: 'No monthly subscription fee; pay-per-transaction across Indonesian channels.',
  },
  paddle: {
    isFree: false,
    startsFrom: 'Starts from 5% + $0.50/transaction',
    pricingUrl: 'https://www.paddle.com/pricing',
    note: 'No monthly fee; global B2B/SaaS Merchant of Record per transaction.',
  },
  paypal: {
    isFree: false,
    startsFrom: 'Starts from 3.49% + fixed fee/transaction',
    pricingUrl: 'https://www.paypal.com/us/webapps/mpp/merchant-fees',
    note: 'No monthly fee; pay-per-transaction on global PayPal Checkout.',
  },
}

export interface DeploymentRequiredThirdPartyItem {
  id: string
  name: string
  purpose: string
  isFree: boolean
  costLabel: string
  startsFrom?: string
  defaultUsed?: boolean
  pricingUrl: string
  consoleUrl: string
}

export const VERCEL_REQUIRED_THIRD_PARTIES: readonly DeploymentRequiredThirdPartyItem[] = [
  {
    id: 'vercel-cloud',
    name: 'Vercel Serverless Platform',
    purpose: 'Hosts Next.js Web & Serverless API functions across Production, Staging, & Dev.',
    isFree: true,
    costLabel: 'Hobby Tier',
    pricingUrl: 'https://vercel.com/pricing',
    consoleUrl: 'https://vercel.com/account/tokens',
  },
  {
    id: 'cloudflare-dns',
    name: 'Cloudflare DNS & SSL',
    purpose: 'Automated CNAME & HTTPS certificate routing for root, stg, dev, api, & backoffice subdomains.',
    isFree: true,
    costLabel: 'Free DNS',
    pricingUrl: 'https://www.cloudflare.com/plans/',
    consoleUrl: 'https://dash.cloudflare.com/profile/api-tokens',
  },
  {
    id: 'managed-db',
    name: 'Supabase / Neon / MongoDB Atlas',
    purpose: 'Serverless connection-pooled cloud database synced automatically to Vercel env vars.',
    isFree: true,
    costLabel: 'Free Tier',
    pricingUrl: 'https://supabase.com/pricing',
    consoleUrl: 'https://supabase.com/dashboard/account/tokens',
  },
  {
    id: 'upstash-redis',
    name: 'Upstash Serverless Redis',
    purpose: 'Edge-compatible HTTP sliding-window rate limiting for auth, webhooks, & OTP.',
    isFree: true,
    costLabel: 'Free Tier (10k/day)',
    pricingUrl: 'https://upstash.com/pricing',
    consoleUrl: 'https://console.upstash.com',
  },
  {
    id: 'resend-email',
    name: 'Resend Transactional Email',
    purpose: 'Outbound verification/security emails & Svix-signed inbound email webhooks.',
    isFree: true,
    costLabel: 'Free Tier (3,000/mo)',
    pricingUrl: 'https://resend.com/pricing',
    consoleUrl: 'https://resend.com/api-keys',
  },
  {
    id: 'cloudflare-r2',
    name: 'Cloudflare R2 Object Storage',
    purpose: 'Zero-egress S3-compatible storage for user avatars & uploaded media.',
    isFree: true,
    costLabel: 'Free Tier (10GB)',
    pricingUrl: 'https://developers.cloudflare.com/r2/pricing/',
    consoleUrl: 'https://dash.cloudflare.com',
  },
  {
    id: 'cloudflare-turnstile',
    name: 'Cloudflare Turnstile',
    purpose: 'Invisible bot & credential-stuffing protection without CAPTCHA friction.',
    isFree: true,
    costLabel: 'Free Unlimited',
    pricingUrl: 'https://www.cloudflare.com/application-services/products/turnstile/',
    consoleUrl: 'https://dash.cloudflare.com/?to=/:account/turnstile',
  },
  {
    id: 'sentry-betterstack',
    name: 'Sentry + OpenTelemetry & Better Stack',
    purpose: 'Distributed error tracing & 60-second /api/health uptime probes.',
    isFree: true,
    costLabel: 'Free Tiers',
    pricingUrl: 'https://sentry.io/pricing/',
    consoleUrl: 'https://sentry.io/settings/account/api/auth-tokens/',
  },
]

export const COOLIFY_REQUIRED_THIRD_PARTIES: readonly DeploymentRequiredThirdPartyItem[] = [
  {
    id: 'coolify-v4',
    name: 'Coolify v4 Self-Hosted Engine',
    purpose: 'Open-source Docker PaaS with automated rolling deploys on GitHub main releases.',
    isFree: true,
    costLabel: 'Open Source',
    defaultUsed: true,
    pricingUrl: 'https://coolify.io/pricing/',
    consoleUrl: 'https://coolify.io/docs',
  },
  {
    id: 'tailscale-vpn',
    name: 'Tailscale Zero-Trust Mesh VPN',
    purpose: 'Locks SSH (:22) and Coolify Admin (:8000) off the public internet via WireGuard mesh.',
    isFree: true,
    costLabel: 'Personal Plan (100 devices)',
    defaultUsed: true,
    pricingUrl: 'https://tailscale.com/pricing',
    consoleUrl: 'https://login.tailscale.com/admin/settings/keys',
  },
  {
    id: 'cloudflare-tunnel-dns',
    name: 'Cloudflare DNS & Cloudflare Tunnel',
    purpose: 'Optional zero-inbound-port HTTPS tunnel & custom domain DNS (Traefik + sslip.io is used by default).',
    isFree: true,
    costLabel: 'Free Tier',
    defaultUsed: false,
    pricingUrl: 'https://www.cloudflare.com/plans/',
    consoleUrl: 'https://one.dash.cloudflare.com',
  },
  {
    id: 'resend-smtp-http',
    name: 'Resend SMTP + HTTP Email',
    purpose: 'Powers both application auth/security emails and Coolify server health alerts.',
    isFree: true,
    costLabel: 'Free Tier (3,000/mo)',
    defaultUsed: true,
    pricingUrl: 'https://resend.com/pricing',
    consoleUrl: 'https://resend.com/api-keys',
  },
  {
    id: 'cloudflare-r2-backup',
    name: 'Cloudflare R2 Encrypted S3 Backups',
    purpose: 'Automated daily encrypted PostgreSQL & Docker volume backups + app object storage.',
    isFree: true,
    costLabel: 'Free Tier (10GB, Zero Egress)',
    defaultUsed: true,
    pricingUrl: 'https://developers.cloudflare.com/r2/pricing/',
    consoleUrl: 'https://dash.cloudflare.com',
  },
  {
    id: 'cloudflare-turnstile',
    name: 'Cloudflare Turnstile',
    purpose: 'Protects self-hosted login, signup, & phone OTP endpoints from automated abuse.',
    isFree: true,
    costLabel: 'Free Unlimited',
    defaultUsed: true,
    pricingUrl: 'https://www.cloudflare.com/application-services/products/turnstile/',
    consoleUrl: 'https://dash.cloudflare.com/?to=/:account/turnstile',
  },
  {
    id: 'upstash-or-local-redis',
    name: 'Upstash Serverless Redis',
    purpose: 'Serverless or in-VPC Redis for sliding-window rate limits, queues, & sessions.',
    isFree: true,
    costLabel: 'Free Tier (10k/day)',
    defaultUsed: true,
    pricingUrl: 'https://upstash.com/pricing',
    consoleUrl: 'https://console.upstash.com',
  },
  {
    id: 'sentry-betterstack',
    name: 'Sentry + OpenTelemetry & Better Stack',
    purpose: 'Container crash telemetry, OTel traces, & external VPS uptime alerting.',
    isFree: true,
    costLabel: 'Free Tiers',
    defaultUsed: true,
    pricingUrl: 'https://betterstack.com/pricing',
    consoleUrl: 'https://uptime.betterstack.com',
  },
]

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

export const CREATE_NPM_SCOPE_MODES = [
  'auto',
  'owner',
  'unscoped',
  'custom',
] as const
export type EggyCreateNpmScopeMode = (typeof CREATE_NPM_SCOPE_MODES)[number]

export interface EggyCreateNpmDistributionConfig {
  registryTarget: EggyCreateNpmRegistryTarget
  scopeMode?: EggyCreateNpmScopeMode
  packageScope?: string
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
  learning: 'Learning',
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
  white: { label: 'White', bgHex: '#f6f8fa', fgHex: '#24292e' },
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
  assetPath?: 'assets/marketplace-icon.svg' | 'assets/marketplace-icon.png' | 'assets/marketplace-icon.webp'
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

export function isValidIosAppStoreNumericId(
  raw: string | undefined | null
): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean) return false
  return /^\d{6,16}$/.test(clean)
}

export function isValidNpmPackageName(raw: string | undefined | null): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean || clean.length > 214) return false
  return /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/.test(clean)
}

function isNpmSlugChar(code: number): boolean {
  return (
    (code >= 97 && code <= 122) || // a-z
    (code >= 48 && code <= 57) || // 0-9
    code === 45 || // -
    code === 46 || // .
    code === 95 || // _
    code === 126 // ~
  )
}

function isNpmSlugPunctuation(code: number): boolean {
  return code === 45 || code === 46 || code === 95 || code === 126
}

/**
 * Normalizes a lower-cased repository name into an npm package slug in linear time
 * (no backtracking regular expressions): every run of disallowed characters becomes a
 * single `-`, consecutive hyphens collapse, leading/trailing `-._~` are trimmed, and the
 * result is capped at 214 characters.
 */
export function normalizeNpmRepoSlug(raw: string): string {
  // Collect characters in an array and track the previous character explicitly: calling
  // `endsWith` on an incrementally concatenated string flattens the rope on every iteration.
  const chars: string[] = []
  let previousWasHyphen = false
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    const isHyphen = code === 45 || !isNpmSlugChar(code)
    if (isHyphen && previousWasHyphen) continue
    chars.push(isHyphen ? '-' : raw[i]!)
    previousWasHyphen = isHyphen
  }
  const collapsed = chars.join('')
  let start = 0
  while (start < collapsed.length && isNpmSlugPunctuation(collapsed.charCodeAt(start))) {
    start += 1
  }
  let end = collapsed.length
  while (end > start && isNpmSlugPunctuation(collapsed.charCodeAt(end - 1))) {
    end -= 1
  }
  return collapsed.slice(start, end).slice(0, 214)
}

function trimLeadingChar(value: string, charCode: number): string {
  let start = 0
  while (start < value.length && value.charCodeAt(start) === charCode) {
    start += 1
  }
  return value.slice(start)
}

function trimTrailingChar(value: string, charCode: number): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === charCode) {
    end -= 1
  }
  return value.slice(0, end)
}

export function normalizeNpmPackageScope(raw: string | undefined | null): string {
  const base = String(raw ?? '').replace(/\s+/g, '').toLowerCase()
  return trimTrailingChar(trimLeadingChar(base, 64), 47)
}

export function isValidNpmPackageScope(raw: string | undefined | null): boolean {
  const clean = normalizeNpmPackageScope(raw)
  if (!clean || clean.length > 64) return false
  return /^[a-z0-9-~][a-z0-9-._~]*$/.test(clean)
}

export function resolveEffectiveNpmPackageName(params: {
  npm: EggyCreateNpmDistributionConfig
  owner: string
  repoName: string
  projectType: EggyProjectType
}): string {
  const mode: EggyCreateNpmScopeMode = params.npm.scopeMode ?? 'auto'
  const rawName = String(params.npm.packageName ?? '').trim().toLowerCase()
  const ownerScope = normalizeNpmPackageScope(params.owner)
  const customScope = normalizeNpmPackageScope(params.npm.packageScope)
  const fallbackBareSlug = params.projectType === 'cli' ? 'my-cli' : 'my-pkg'
  // Normalize the repository-derived slug (e.g. `.github` -> `github`, `My Repo` -> `my-repo`)
  // and fall back to a valid default when it still cannot form a valid npm package name.
  // Computed lazily so a valid explicit package name never pays for slug normalization.
  const resolveDefaultBareSlug = (): string => {
    const rawRepoSlug = String(params.repoName ?? '').trim().toLowerCase()
    const normalizedRepoSlug = /^[a-z0-9-~][a-z0-9-._~]*$/.test(rawRepoSlug)
      ? rawRepoSlug
      : normalizeNpmRepoSlug(rawRepoSlug)
    return normalizedRepoSlug && /[a-z0-9]/.test(normalizedRepoSlug) && isValidNpmPackageName(normalizedRepoSlug)
      ? normalizedRepoSlug
      : fallbackBareSlug
  }

  if (mode === 'auto') {
    if (rawName && isValidNpmPackageName(rawName)) {
      if (rawName.startsWith('@') || !customScope || !isValidNpmPackageScope(customScope)) {
        return rawName
      }
      const scopedCandidate = `@${customScope}/${rawName}`
      return isValidNpmPackageName(scopedCandidate) ? scopedCandidate : rawName
    }
    const defaultBareSlug = resolveDefaultBareSlug()
    if (customScope && isValidNpmPackageScope(customScope)) {
      const scopedCandidate = `@${customScope}/${defaultBareSlug}`
      return isValidNpmPackageName(scopedCandidate) ? scopedCandidate : defaultBareSlug
    }
    if (params.projectType === 'npm-library') {
      const fallbackOwner = isValidNpmPackageScope(ownerScope)
        ? ownerScope
        : 'myorg'
      const scopedCandidate = `@${fallbackOwner}/${defaultBareSlug}`
      return isValidNpmPackageName(scopedCandidate) ? scopedCandidate : defaultBareSlug
    }
    return defaultBareSlug
  }

  const strippedBare = rawName.startsWith('@') && rawName.includes('/')
    ? rawName.slice(rawName.indexOf('/') + 1)
    : trimLeadingChar(rawName, 64)
  const bareSlug =
    strippedBare &&
    strippedBare.length <= 214 &&
    /^[a-z0-9-~][a-z0-9-._~]*$/.test(strippedBare)
      ? strippedBare
      : resolveDefaultBareSlug()

  if (mode === 'unscoped') {
    return bareSlug
  }

  const activeScope =
    mode === 'custom'
      ? isValidNpmPackageScope(customScope)
        ? customScope
        : isValidNpmPackageScope(ownerScope)
          ? ownerScope
          : 'myorg'
      : isValidNpmPackageScope(ownerScope)
        ? ownerScope
        : 'myorg'
  const scoped = `@${activeScope}/${bareSlug}`
  if (scoped.length <= 214 && isValidNpmPackageName(scoped)) {
    return scoped
  }
  const maxBareLen = Math.max(1, 214 - activeScope.length - 2)
  return `@${activeScope}/${bareSlug.slice(0, maxBareLen)}`
}

export function isValidDockerImageNamespace(
  raw: string | undefined | null
): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean || clean.length > 160) return false
  return /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)?$/.test(
    clean
  )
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
    if (typeof atob === 'function') {
      const bin = atob(padded)
      const out = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i += 1) {
        out[i] = bin.charCodeAt(i)
      }
      return out
    }
    const buf = Buffer.from(padded, 'base64')
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  } catch {
    return null
  }
}

function encodeBytesToBase64Portable(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let bin = ''
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]!)
    }
    return btoa(bin)
  }
  return Buffer.from(bytes).toString('base64')
}

/**
 * Strictly validates and sanitizes a custom GitHub Marketplace icon/logo upload (`SVG`, `PNG`, or `WebP`).
 * - Blocks decompression bombs and oversized uploads (`<= 256 KiB`, PNG `64..2048` px).
 * - Strips/rejects SVG XSS, XXE (`<!DOCTYPE` / `<!ENTITY`), `<script>`, `<foreignObject>`,
 *   `<iframe>`, inline `on*=` event handlers, `javascript:` URIs, and external SSRF URLs.
 */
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
      error: 'Unsupported icon format. Upload an SVG, PNG, or WebP image.',
    }
  }
  const rawB64 = typeof input.contentBase64 === 'string' ? input.contentBase64 : ''
  if (!rawB64 || rawB64.length > MAX_MARKETPLACE_ICON_BYTES * 2) {
    return {
      valid: false,
      error: 'Marketplace icon file must be non-empty and at most 256 KiB.',
    }
  }
  const bytes = decodeBase64ToBytesPortable(rawB64)
  if (!bytes || bytes.length < 24 || bytes.length > MAX_MARKETPLACE_ICON_BYTES) {
    return {
      valid: false,
      error: 'Marketplace icon file must be between 24 bytes and 256 KiB.',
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
        error: 'Invalid PNG signature. Upload a valid square PNG icon.',
      }
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const width = view.getUint32(16, false)
    const height = view.getUint32(20, false)
    if (width < 64 || width > 2048 || height < 64 || height > 2048) {
      return {
        valid: false,
        error: `PNG icon dimensions (${width}x${height}) must be between 64x64 and 2048x2048 pixels (512x512 square recommended).`,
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
      height,
    }
  }

  if (mime === 'image/webp') {
    const isRiff =
      bytes.length >= 25 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    const isWebp =
      bytes.length >= 25 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    if (!isRiff || !isWebp) {
      return {
        valid: false,
        error: 'Invalid WebP signature. Upload a valid WebP, PNG, or SVG icon.',
      }
    }
    const chunk = String.fromCharCode(
      bytes[12] ?? 0,
      bytes[13] ?? 0,
      bytes[14] ?? 0,
      bytes[15] ?? 0
    )
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let width: number
    let height: number
    if (chunk === 'VP8X' && bytes.length >= 30) {
      width = 1 + ((bytes[24] ?? 0) | ((bytes[25] ?? 0) << 8) | ((bytes[26] ?? 0) << 16))
      height = 1 + ((bytes[27] ?? 0) | ((bytes[28] ?? 0) << 8) | ((bytes[29] ?? 0) << 16))
    } else if (chunk === 'VP8L' && bytes.length >= 25 && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true)
      width = 1 + (bits & 0x3fff)
      height = 1 + ((bits >>> 14) & 0x3fff)
    } else if (
      chunk === 'VP8 ' &&
      bytes.length >= 30 &&
      bytes[23] === 0x9d &&
      bytes[24] === 0x01 &&
      bytes[25] === 0x2a
    ) {
      width = view.getUint16(26, true) & 0x3fff
      height = view.getUint16(28, true) & 0x3fff
    } else {
      return {
        valid: false,
        error: 'Invalid or truncated WebP VP8/VP8L/VP8X header. Upload a valid WebP, PNG, or SVG icon.',
      }
    }
    if (width < 64 || width > 2048 || height < 64 || height > 2048) {
      return {
        valid: false,
        error: `WebP icon dimensions (${width}x${height}) must be between 64x64 and 2048x2048 pixels (512x512 square recommended).`,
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
      height,
    }
  }

  // Strict UTF-8 SVG XSS / XXE / SSRF validation & normalization
  let svgText: string
  try {
    svgText = new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .replace(/^\uFEFF/, '')
      .trim()
  } catch {
    return { valid: false, error: 'SVG icon must be valid UTF-8 XML.' }
  }

  if (!/<svg[\s>]/i.test(svgText) || (!/<\/svg\s*>/i.test(svgText) && !/<svg[^>]*\/>/i.test(svgText))) {
    return { valid: false, error: 'SVG icon must contain a valid root <svg> element.' }
  }

  const decodedForScan = svgText
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    })
    .replace(/&(?:colon|tab|newline);/gi, (ent) =>
      ent.toLowerCase() === '&colon;' ? ':' : ' '
    )

  const forbiddenPatterns: ReadonlyArray<{ rx: RegExp; reason: string }> = [
    { rx: /<!DOCTYPE/i, reason: 'SVG must not contain <!DOCTYPE> declarations (XXE protection).' },
    { rx: /<!ENTITY/i, reason: 'SVG must not contain <!ENTITY> declarations (XXE protection).' },
    { rx: /<\?xml-stylesheet/i, reason: 'SVG must not load external XML stylesheets.' },
    {
      rx: /<\s*\/?\s*(?:script|foreignObject|iframe|embed|object|applet|audio|video|meta|link|base|use|set|animate|animateTransform|animateMotion|feImage|handler|listener)\b/i,
      reason: 'SVG contains forbidden active or external-reference elements (<script>, <foreignObject>, <iframe>, <use>, <animate*>, or <feImage>).',
    },
    { rx: /\bon[a-z0-9_-]+\s*=/i, reason: 'SVG must not contain inline JavaScript event handlers (on*=).' },
    {
      rx: /(?:javascript|vbscript)\s*:/i,
      reason: 'SVG must not contain javascript: or vbscript: URIs.',
    },
    {
      rx: /data\s*:\s*(?:text\/html|image\/svg)/i,
      reason: 'SVG must not embed nested HTML or SVG data: URIs.',
    },
    {
      rx: /\b(?:xlink:href|href|src)\s*=\s*["']\s*(?:https?:)?\/\//i,
      reason: 'SVG must be self-contained without external http(s):// references.',
    },
    {
      rx: /@import\b|url\(\s*["']?\s*(?:https?:)?\/\//i,
      reason: 'SVG styles must not load external http(s):// URLs or @import rules.',
    },
  ]

  for (const rule of forbiddenPatterns) {
    if (rule.rx.test(svgText) || rule.rx.test(decodedForScan)) {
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
    byteLength: cleanBytes.length,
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
      iosAppStoreId: '',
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
      homebrewTap: false,
    },
    npm: {
      registryTarget: 'npmjs-and-github',
      scopeMode: 'auto',
      packageScope: '',
      packageName: '',
      access: 'public',
      oidcProvenance: true,
    },
    docker: {
      registryTarget: 'dockerhub-and-ghcr',
      imageNamespace: '',
      baseRuntime: 'node24-alpine',
      platforms: 'linux/amd64,linux/arm64',
      cosignOidcSign: true,
    },
    githubMarketplace: {
      primaryCategory: 'continuous-integration',
      secondaryCategory: 'security',
      actionBrandingIcon: 'send',
      actionBrandingColor: 'red',
      appPermissionPreset: 'checks-and-prs',
      appWebhookEvents: 'pull_request,issue_comment,push,release',
      syncFloatingMajorMinorTags: true,
      slsaProvenance: true,
      cosignOidcSign: true,
      publishSignedGitHubPackage: true,
    },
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

  const cleanHttpsOpt = (val: unknown): string => {
    const s = typeof val === 'string' ? val.trim() : ''
    if (!s) return ''
    const check = validateOptionalHttpsHomepageUrl(s)
    return check.valid && check.normalized ? check.normalized : ''
  }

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
      androidPlayStoreUrl: cleanHttpsOpt(m.androidPlayStoreUrl),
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
        typeof m.iosAppStoreId === 'string' &&
        isValidIosAppStoreNumericId(m.iosAppStoreId)
          ? m.iosAppStoreId.trim()
          : '',
    },
    desktop: {
      desktopAppId:
        typeof d.desktopAppId === 'string' && isValidReverseDnsAppId(d.desktopAppId)
          ? d.desktopAppId.trim()
          : '',
      targetOs: (CREATE_DESKTOP_TARGET_OS as readonly string[]).includes(
        String(d.targetOs ?? '')
      )
        ? (d.targetOs as EggyCreateDesktopTargetOs)
        : def.desktop.targetOs,
      autoUpdater:
        typeof d.autoUpdater === 'boolean' ? d.autoUpdater : def.desktop.autoUpdater,
      directDownloadUrl: cleanHttpsOpt(d.directDownloadUrl),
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
        typeof d.homebrewTap === 'boolean' ? d.homebrewTap : def.desktop.homebrewTap,
    },
    npm: {
      registryTarget: (CREATE_NPM_REGISTRY_TARGETS as readonly string[]).includes(
        String(n.registryTarget ?? '')
      )
        ? (n.registryTarget as EggyCreateNpmRegistryTarget)
        : def.npm.registryTarget,
      scopeMode: (CREATE_NPM_SCOPE_MODES as readonly string[]).includes(
        String(n.scopeMode ?? '')
      )
        ? (n.scopeMode as EggyCreateNpmScopeMode)
        : def.npm.scopeMode,
      packageScope:
        typeof n.packageScope === 'string' &&
        isValidNpmPackageScope(n.packageScope)
          ? normalizeNpmPackageScope(n.packageScope)
          : '',
      packageName:
        typeof n.packageName === 'string' &&
        isValidNpmPackageName(n.packageName.trim().toLowerCase())
          ? n.packageName.trim().toLowerCase()
          : '',
      access: n.access === 'restricted' ? 'restricted' : 'public',
      oidcProvenance:
        typeof n.oidcProvenance === 'boolean'
          ? n.oidcProvenance
          : def.npm.oidcProvenance,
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
          : def.docker.cosignOidcSign,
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
          : def.githubMarketplace.publishSignedGitHubPackage,
    },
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
  /** Optional legacy fields retained for backward API compatibility */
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

export interface AiModelCatalogMeta {
  id: EggyCreateAiModelId
  providerId: 'gemini' | 'claude' | 'chatgpt'
  providerName: string
  label: string
  badge: string
  isFreeTierAvailable: boolean
  startsFrom: string
  apiKeyUrl: string
  pricingUrl: string
}

export const CREATE_AI_MODEL_CATALOG: readonly AiModelCatalogMeta[] = [
  {
    id: 'gemini-3.1-pro',
    providerId: 'gemini',
    providerName: 'Google Gemini',
    label: 'Gemini 3.1 Pro (Recommended)',
    badge: 'Free Tier + Pro',
    isFreeTierAvailable: true,
    startsFrom: 'Free in Google AI Studio · Paid API starts from $1.25/1M tokens',
    apiKeyUrl: 'https://aistudio.google.com/apikey',
    pricingUrl: 'https://ai.google.dev/pricing',
  },
  {
    id: 'gemini-3-flash',
    providerId: 'gemini',
    providerName: 'Google Gemini',
    label: 'Gemini 3 Flash (Ultra-Fast)',
    badge: 'Free Tier',
    isFreeTierAvailable: true,
    startsFrom: 'Free in Google AI Studio · Paid API starts from $0.10/1M tokens',
    apiKeyUrl: 'https://aistudio.google.com/apikey',
    pricingUrl: 'https://ai.google.dev/pricing',
  },
  {
    id: 'claude-opus-4-6',
    providerId: 'claude',
    providerName: 'Anthropic Claude',
    label: 'Claude Opus 4.6',
    badge: 'Paid Frontier',
    isFreeTierAvailable: false,
    startsFrom: 'Paid · API starts from $15/1M tokens (or Claude Pro $20/mo)',
    apiKeyUrl: 'https://console.anthropic.com/settings/keys',
    pricingUrl: 'https://www.anthropic.com/pricing',
  },
  {
    id: 'claude-sonnet-4-6',
    providerId: 'claude',
    providerName: 'Anthropic Claude',
    label: 'Claude Sonnet 4.6',
    badge: 'Paid API',
    isFreeTierAvailable: false,
    startsFrom: 'Paid · API starts from $3/1M tokens (or Claude Pro $20/mo)',
    apiKeyUrl: 'https://console.anthropic.com/settings/keys',
    pricingUrl: 'https://www.anthropic.com/pricing',
  },
  {
    id: 'gpt-5.4',
    providerId: 'chatgpt',
    providerName: 'OpenAI',
    label: 'OpenAI GPT-5.4',
    badge: 'Paid API',
    isFreeTierAvailable: false,
    startsFrom: 'Paid · API starts from $2.50/1M tokens (or ChatGPT Plus $20/mo)',
    apiKeyUrl: 'https://platform.openai.com/api-keys',
    pricingUrl: 'https://openai.com/api/pricing/',
  },
]

export interface EggyCreateAiPromptConfig {
  model: EggyCreateAiModelId
  thinkingLevel: EggyCreateAiThinkingLevel
  prompt: string
}

export interface PaymentGatewayCatalogMeta {
  id: EggyCreatePaymentGatewayId
  name: string
  region: 'indonesia' | 'global'
  regionBadge: string
  feeBadge: string
  summary: string
  pricingUrl: string
  consoleUrl: string
}

export const CREATE_PAYMENT_GATEWAY_CATALOG: readonly PaymentGatewayCatalogMeta[] = [
  {
    id: 'stripe',
    name: 'Stripe',
    region: 'global',
    regionBadge: 'Global',
    feeBadge: 'Pay-per-tx',
    summary:
      'Global Credit/Debit Cards, Apple Pay, Google Pay, Billing Subscriptions, Customer Portal, & signed webhook verification.',
    pricingUrl: 'https://stripe.com/pricing',
    consoleUrl: 'https://dashboard.stripe.com/apikeys',
  },
  {
    id: 'paypal',
    name: 'PayPal',
    region: 'global',
    regionBadge: 'Global Wallet',
    feeBadge: 'Pay-per-tx',
    summary:
      'PayPal Checkout, Pay Later, & international digital wallet acceptance across 200+ markets.',
    pricingUrl: 'https://www.paypal.com/us/webapps/mpp/merchant-fees',
    consoleUrl: 'https://developer.paypal.com/dashboard/applications',
  },
  {
    id: 'paddle',
    name: 'Paddle',
    region: 'global',
    regionBadge: 'Global MoR',
    feeBadge: 'Merchant of Record',
    summary:
      'B2B & SaaS Merchant of Record with localized checkout, invoicing, automated dunning, & global tax remittance.',
    pricingUrl: 'https://www.paddle.com/pricing',
    consoleUrl: 'https://vendors.paddle.com/authentication-v2',
  },
  {
    id: 'lemonsqueezy',
    name: 'Lemon Squeezy',
    region: 'global',
    regionBadge: 'Global MoR',
    feeBadge: 'Merchant of Record',
    summary:
      'Global SaaS subscriptions & digital checkout with built-in worldwide sales-tax/VAT compliance as Merchant of Record.',
    pricingUrl: 'https://www.lemonsqueezy.com/pricing',
    consoleUrl: 'https://app.lemonsqueezy.com/settings/api',
  },
  {
    id: 'polar',
    name: 'Polar.sh',
    region: 'global',
    regionBadge: 'Global MoR',
    feeBadge: 'Merchant of Record',
    summary:
      'Developer-first Merchant of Record for SaaS subscriptions, digital products, license keys, & automatic global tax/VAT.',
    pricingUrl: 'https://polar.sh/resources/pricing',
    consoleUrl: 'https://polar.sh/dashboard',
  },
  {
    id: 'xendit',
    name: 'Xendit',
    region: 'indonesia',
    regionBadge: 'Indonesia & SEA',
    feeBadge: 'Pay-per-tx',
    summary:
      'QRIS, Virtual Accounts (BCA, Mandiri, BNI, BRI, Permata), OVO, DANA, ShopeePay, LinkAja, Alfamart/Indomaret, & Cards.',
    pricingUrl: 'https://www.xendit.co/en/pricing/',
    consoleUrl: 'https://dashboard.xendit.co/settings/developers#api-keys',
  },
  {
    id: 'midtrans',
    name: 'Midtrans',
    region: 'indonesia',
    regionBadge: 'Indonesia · GoTo',
    feeBadge: 'Pay-per-tx',
    summary:
      'Snap Checkout, GoPay, QRIS, Indonesian Bank Virtual Accounts, ShopeePay, Indomaret/Alfamart retail outlets, & Credit/Debit Cards.',
    pricingUrl: 'https://midtrans.com/en/pricing',
    consoleUrl: 'https://dashboard.midtrans.com/settings/config_info',
  },
  {
    id: 'doku',
    name: 'DOKU',
    region: 'indonesia',
    regionBadge: 'Indonesia',
    feeBadge: 'Pay-per-tx',
    summary:
      'Jokul Checkout, QRIS, Indonesian Bank Virtual Accounts, E-Wallets, Retail Outlets, & Direct Debit with HMAC-SHA256 verification.',
    pricingUrl: 'https://www.doku.com/en-US/pricing',
    consoleUrl: 'https://dashboard.doku.com/',
  },
]

export interface EggyCreateThirdPartySelection {
  coderabbit: boolean
  reviewerProvider?: ReviewerProvider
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
  socialProviders: SocialIdentityProviderId[]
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
