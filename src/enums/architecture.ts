/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Canonical Public Project Architecture, Multi-Engine Database, Cloud Hosting, & Domain Enums.
 *
 * Single Source of Truth (`@eggysh/core/enums`) — tuple element order is strictly locked
 * for deterministic 9-char Base62 preset-token bitpacking.
 */

export const EGGY_PRIMARY_PROJECT_TYPES = [
  'fullstack',
  'frontend',
  'backend',
  'mobile',
  'desktop',
  'cli',
  'npm-library',
  'docker',
  'github-app',
  'github-action',
] as const
export type EggyPrimaryProjectType =
  (typeof EGGY_PRIMARY_PROJECT_TYPES)[number]

export const EGGY_PROJECT_TYPES = [
  'general',
  'web-frontend',
  'frontend',
  'backend',
  'fullstack',
  'mobile',
  'desktop',
  'cli',
  'npm-library',
  'docker',
  'github-app',
  'github-action',
] as const
export type EggyProjectType = (typeof EGGY_PROJECT_TYPES)[number]

export const EGGY_CREATE_ARCHITECTURE_PRESET_IDS = [
  ...EGGY_PRIMARY_PROJECT_TYPES,
  'custom',
] as const
export type EggyCreateArchitecturePresetId =
  (typeof EGGY_CREATE_ARCHITECTURE_PRESET_IDS)[number]

export const CREATE_PROGRAMMING_LANGUAGES = [
  'typescript',
  'javascript',
  'go',
  'rust',
  'python',
  'java',
  'kotlin',
  'swift',
  'dart',
  'csharp',
  'php',
  'ruby',
  'cpp',
] as const
export type EggyCreateProgrammingLanguageId =
  (typeof CREATE_PROGRAMMING_LANGUAGES)[number]

export const BACKEND_FRAMEWORKS = ['nestjs'] as const
export type BackendFramework = (typeof BACKEND_FRAMEWORKS)[number]

export const BACKEND_PACKAGE_MANAGERS = ['pnpm'] as const
export type BackendPackageManager = (typeof BACKEND_PACKAGE_MANAGERS)[number]

export const BACKEND_DATABASES = [
  'postgres',
  'mysql',
  'sqlite',
  'mongodb',
  'cockroachdb',
  'sqlserver',
  'redis',
  'none',
] as const
export type BackendDatabase = (typeof BACKEND_DATABASES)[number]

export const BACKEND_ORMS = [
  'prisma',
  'typeorm',
  'drizzle',
  'mongoose',
  'ioredis',
  'upstash-sdk',
  'node-redis',
  'none',
] as const
export type BackendOrm = (typeof BACKEND_ORMS)[number]

export const BACKEND_DATABASE_PROVIDERS = [
  'supabase',
  'neon',
  'mongodb-atlas',
  'upstash-redis',
  'redis-cloud',
  'railway',
  'rds',
  'cloud-sql',
  'self-hosted',
  'none',
] as const
export type BackendDatabaseProvider =
  (typeof BACKEND_DATABASE_PROVIDERS)[number]

export const CLI_BACKEND_DATABASES = [
  'postgres',
  'mysql',
  'sqlite',
  'mongodb',
  'cockroachdb',
  'sqlserver',
  'redis',
  'none',
] as const
export type CliBackendDatabase = (typeof CLI_BACKEND_DATABASES)[number]

export const CLI_BACKEND_ORMS = [
  'prisma',
  'typeorm',
  'drizzle',
  'mongoose',
  'ioredis',
  'upstash-sdk',
  'node-redis',
  'none',
] as const
export type CliBackendOrm = (typeof CLI_BACKEND_ORMS)[number]

export const CLI_BACKEND_DATABASE_PROVIDERS = [
  'supabase',
  'neon',
  'mongodb-atlas',
  'upstash-redis',
  'redis-cloud',
  'railway',
  'rds',
  'cloud-sql',
  'self-hosted',
  'none',
] as const
export type CliBackendDatabaseProvider =
  (typeof CLI_BACKEND_DATABASE_PROVIDERS)[number]

export const BACKEND_DEPLOYMENT_PROVIDERS = ['vercel', 'coolify', 'mau'] as const
export type BackendDeploymentProvider =
  (typeof BACKEND_DEPLOYMENT_PROVIDERS)[number]

export const PLANNED_BACKEND_DEPLOYMENT_PROVIDERS = [
  'aws',
  'gcp',
  'cloudflare',
  'railway',
  'fly',
  'self-hosted',
] as const
export type PlannedBackendDeploymentProvider =
  (typeof PLANNED_BACKEND_DEPLOYMENT_PROVIDERS)[number]

export const CREATE_DATABASE_ENGINES = [
  'postgres',
  'redis',
  'mongodb',
  'mysql',
  'sqlite',
  'cockroachdb',
  'sqlserver',
  'none',
] as const
export type EggyCreateDatabaseEngine =
  (typeof CREATE_DATABASE_ENGINES)[number]

export const CREATE_DATABASE_PROVIDERS = [
  'supabase',
  'neon',
  'upstash-redis',
  'redis-cloud',
  'mongodb-atlas',
  'railway',
  'rds',
  'cloud-sql',
  'self-hosted',
  'none',
] as const
export type EggyCreateDatabaseProvider =
  (typeof CREATE_DATABASE_PROVIDERS)[number]

export const CREATE_DATABASE_ORMS = [
  'prisma',
  'drizzle',
  'typeorm',
  'mongoose',
  'ioredis',
  'upstash-sdk',
  'node-redis',
  'none',
] as const
export type EggyCreateDatabaseOrm = (typeof CREATE_DATABASE_ORMS)[number]

export const COOLIFY_CLOUD_PROVIDERS = [
  'google-cloud',
  'aws',
  'digitalocean',
  'azure',
  'hetzner',
  'custom-server',
] as const
export type CoolifyCloudProvider = (typeof COOLIFY_CLOUD_PROVIDERS)[number]

export const COOLIFY_AUTO_PROVISION_PROVIDERS = [
  'digitalocean',
  'hetzner',
] as const
export type CoolifyAutoProvisionProvider =
  (typeof COOLIFY_AUTO_PROVISION_PROVIDERS)[number]

export const COOLIFY_INTERACTIVE_PROVIDERS = [
  'custom-server',
  'digitalocean',
  'hetzner',
] as const
export type CoolifyInteractiveProvider =
  (typeof COOLIFY_INTERACTIVE_PROVIDERS)[number]

export const COOLIFY_NETWORK_SECURITY_MODES = [
  'tailscale',
  'ufw-only',
] as const
export type CoolifyNetworkSecurityMode =
  (typeof COOLIFY_NETWORK_SECURITY_MODES)[number]

export const COOLIFY_INGRESS_MODES = [
  'traefik',
  'cloudflare-tunnel',
] as const
export type CoolifyIngressMode = (typeof COOLIFY_INGRESS_MODES)[number]

export const CREATE_MOBILE_FRAMEWORKS = [
  'expo',
  'flutter',
  'ionic',
  'native',
] as const
export type EggyCreateMobileFramework =
  (typeof CREATE_MOBILE_FRAMEWORKS)[number]

export const CREATE_MOBILE_PLATFORMS = ['both', 'android', 'ios'] as const
export type EggyCreateMobilePlatform =
  (typeof CREATE_MOBILE_PLATFORMS)[number]

export const CREATE_DESKTOP_FRAMEWORKS = [
  'tauri',
  'electron',
  'neutralinojs',
  'native',
] as const
export type EggyCreateDesktopFramework =
  (typeof CREATE_DESKTOP_FRAMEWORKS)[number]

export const CREATE_SHELL_MODES = ['webview', 'native'] as const
export type EggyCreateShellMode = (typeof CREATE_SHELL_MODES)[number]

export const CREATE_PROD_SUBDOMAIN_MODES = [
  'root',
  'app',
  'www',
  'custom',
] as const
export type EggyCreateProdSubdomainMode =
  (typeof CREATE_PROD_SUBDOMAIN_MODES)[number]

export const STANDARD_ADDITIONAL_SUBDOMAINS = [
  'docs',
  'admin',
  'cdn',
  'status',
  'studio',
  'webhooks',
] as const
export type StandardAdditionalSubdomain =
  (typeof STANDARD_ADDITIONAL_SUBDOMAINS)[number]

export const ZERO_DOMAIN_FALLBACK_MODES = ['sslip-io', 'vercel-app'] as const
export type ZeroDomainFallbackMode =
  (typeof ZERO_DOMAIN_FALLBACK_MODES)[number]
