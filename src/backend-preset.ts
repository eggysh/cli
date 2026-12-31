/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  BACKEND_DATABASE_PROVIDERS,
  BACKEND_DATABASES,
  BACKEND_DEPLOYMENT_PROVIDERS,
  BACKEND_FRAMEWORKS,
  BACKEND_ORMS,
  BACKEND_PACKAGE_MANAGERS,
  PLANNED_BACKEND_DEPLOYMENT_PROVIDERS,
  type BackendDatabase,
  type BackendDatabaseProvider,
  type BackendDeploymentProvider,
  type BackendFramework,
  type BackendOrm,
  type BackendPackageManager,
  type PlannedBackendDeploymentProvider,
} from './enums/index.js'
import { GitOpsError } from './gitops.js'

/**
 * Configurable Backend Architecture preset enumerables, validators, and scaffolding
 * template generators (NestJS official preset, `pnpm`, Monorepo default, PostgreSQL + Prisma
 * on Supabase default, and Vercel Serverless deployment default).
 */

export {
  BACKEND_DATABASE_PROVIDERS,
  BACKEND_DATABASES,
  BACKEND_DEPLOYMENT_PROVIDERS,
  BACKEND_FRAMEWORKS,
  BACKEND_ORMS,
  BACKEND_PACKAGE_MANAGERS,
  PLANNED_BACKEND_DEPLOYMENT_PROVIDERS,
  type BackendDatabase,
  type BackendDatabaseProvider,
  type BackendDeploymentProvider,
  type BackendFramework,
  type BackendOrm,
  type BackendPackageManager,
  type PlannedBackendDeploymentProvider,
}

export interface BackendConfiguration {
  framework: BackendFramework
  packageManager: BackendPackageManager
  monorepo: boolean
  strict: boolean
  database: BackendDatabase
  orm: BackendOrm
  databaseProvider: BackendDatabaseProvider
  deployment: BackendDeploymentProvider
  nestjsDevtools?: boolean
  nestjsObserve?: boolean
  nestjsMau?: boolean
}

function assertBackendEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  label: string
): T {
  const clean = String(raw ?? '').trim().toLowerCase()
  const found = allowed.find((item) => item === clean)
  if (!found) {
    throw new GitOpsError(
      `Invalid backend ${label} '${String(raw)}'. Allowed values: ${allowed.join(', ')}.`
    )
  }
  return found
}

export function createDefaultBackendConfiguration(): BackendConfiguration {
  return {
    framework: 'nestjs',
    packageManager: 'pnpm',
    monorepo: true,
    strict: true,
    database: 'postgres',
    orm: 'prisma',
    databaseProvider: 'supabase',
    deployment: 'vercel'
  }
}

export function validateBackendConfiguration(
  input: Partial<BackendConfiguration> = {}
): BackendConfiguration {
  const defaults = createDefaultBackendConfiguration()

  const framework =
    input.framework !== undefined
      ? assertBackendEnum(input.framework, BACKEND_FRAMEWORKS, 'framework')
      : defaults.framework

  const packageManager =
    input.packageManager !== undefined
      ? assertBackendEnum(input.packageManager, BACKEND_PACKAGE_MANAGERS, 'packageManager')
      : defaults.packageManager

  const monorepo = input.monorepo !== undefined ? Boolean(input.monorepo) : defaults.monorepo
  const strict = input.strict !== undefined ? Boolean(input.strict) : defaults.strict

  const database =
    input.database !== undefined
      ? assertBackendEnum(input.database, BACKEND_DATABASES, 'database')
      : defaults.database

  let orm: BackendOrm
  if (input.orm !== undefined) {
    orm = assertBackendEnum(input.orm, BACKEND_ORMS, 'orm')
  } else if (database === 'none') {
    orm = 'none'
  } else if (database === 'redis') {
    orm = input.databaseProvider === 'upstash-redis' ? 'upstash-sdk' : 'ioredis'
  } else if (database === 'mongodb') {
    orm = 'prisma'
  } else {
    orm = defaults.orm
  }

  let databaseProvider: BackendDatabaseProvider
  if (input.databaseProvider !== undefined) {
    databaseProvider = assertBackendEnum(
      input.databaseProvider,
      BACKEND_DATABASE_PROVIDERS,
      'databaseProvider'
    )
  } else if (database === 'none') {
    databaseProvider = 'none'
  } else if (database === 'postgres') {
    databaseProvider = 'supabase'
  } else if (database === 'mongodb') {
    databaseProvider = 'mongodb-atlas'
  } else if (database === 'redis') {
    databaseProvider = 'upstash-redis'
  } else {
    databaseProvider = 'self-hosted'
  }

  if (database === 'none' && orm !== 'none') {
    throw new GitOpsError(
      `Invalid backend configuration: ORM '${orm}' cannot be used when database is 'none'.`
    )
  }
  if (database === 'none' && databaseProvider !== 'none') {
    throw new GitOpsError(
      `Invalid backend configuration: databaseProvider '${databaseProvider}' cannot be used when database is 'none'.`
    )
  }
  if (database !== 'none' && databaseProvider === 'none') {
    throw new GitOpsError(
      `Invalid backend configuration: select a databaseProvider for database '${database}' (e.g. 'supabase' or 'self-hosted').`
    )
  }
  if ((databaseProvider === 'supabase' || databaseProvider === 'neon') && database !== 'postgres') {
    throw new GitOpsError(
      `Invalid backend configuration: databaseProvider '${databaseProvider}' requires database 'postgres' (got '${database}').`
    )
  }
  if (databaseProvider === 'mongodb-atlas' && database !== 'mongodb') {
    throw new GitOpsError(
      `Invalid backend configuration: databaseProvider 'mongodb-atlas' requires database 'mongodb' (got '${database}').`
    )
  }
  if (
    (databaseProvider === 'upstash-redis' || databaseProvider === 'redis-cloud') &&
    database !== 'redis'
  ) {
    throw new GitOpsError(
      `Invalid backend configuration: databaseProvider '${databaseProvider}' requires database 'redis' (got '${database}').`
    )
  }
  if ((orm === 'ioredis' || orm === 'upstash-sdk' || orm === 'node-redis') && database !== 'redis') {
    throw new GitOpsError(
      `Invalid backend configuration: Redis client '${orm}' requires database 'redis' (got '${database}').`
    )
  }
  if (
    database === 'redis' &&
    orm !== 'ioredis' &&
    orm !== 'upstash-sdk' &&
    orm !== 'node-redis' &&
    orm !== 'none'
  ) {
    throw new GitOpsError(
      `Invalid backend configuration: database 'redis' requires 'ioredis', 'upstash-sdk', 'node-redis', or 'none' (got '${orm}').`
    )
  }
  if (orm === 'mongoose' && database !== 'mongodb') {
    throw new GitOpsError(
      `Invalid backend configuration: ORM 'mongoose' requires database 'mongodb' (got '${database}').`
    )
  }
  if (
    orm === 'drizzle' &&
    database !== 'postgres' &&
    database !== 'mysql' &&
    database !== 'sqlite'
  ) {
    throw new GitOpsError(
      `Invalid backend configuration: ORM 'drizzle' supports 'postgres', 'mysql', or 'sqlite' (got '${database}').`
    )
  }

  let deployment: BackendDeploymentProvider = defaults.deployment
  if (input.deployment !== undefined) {
    const cleanDeploy = String(input.deployment).trim().toLowerCase()
    if (
      (PLANNED_BACKEND_DEPLOYMENT_PROVIDERS as readonly string[]).includes(cleanDeploy)
    ) {
      throw new GitOpsError(
        `Backend deployment provider '${cleanDeploy}' is planned for a future release; currently provided deployment target: ${BACKEND_DEPLOYMENT_PROVIDERS.join(', ')}.`
      )
    }
    deployment = assertBackendEnum(
      input.deployment,
      BACKEND_DEPLOYMENT_PROVIDERS,
      'deployment'
    )
  }

  const nestjsDevtools =
    input.nestjsDevtools !== undefined
      ? Boolean(input.nestjsDevtools)
      : Boolean(defaults.nestjsDevtools)
  const nestjsObserve =
    input.nestjsObserve !== undefined
      ? Boolean(input.nestjsObserve)
      : Boolean(defaults.nestjsObserve)
  const nestjsMau =
    deployment === 'mau'
      ? true
      : input.nestjsMau !== undefined
        ? Boolean(input.nestjsMau)
        : Boolean(defaults.nestjsMau)

  return {
    framework,
    packageManager,
    monorepo,
    strict,
    database,
    orm,
    databaseProvider,
    deployment,
    ...(nestjsDevtools ? { nestjsDevtools: true } : {}),
    ...(nestjsObserve ? { nestjsObserve: true } : {}),
    ...(nestjsMau ? { nestjsMau: true } : {})
  }
}

const PRISMA_PROVIDER_MAP: Record<Exclude<BackendDatabase, 'none' | 'redis'>, string> = {
  postgres: 'postgresql',
  mysql: 'mysql',
  sqlite: 'sqlite',
  mongodb: 'mongodb',
  cockroachdb: 'cockroachdb',
  sqlserver: 'sqlserver'
}

export function buildNestJsInitCommand(rawCfg: BackendConfiguration): string {
  const cfg = validateBackendConfiguration(rawCfg)
  const targetDir = cfg.monorepo ? 'apps/api' : '.'
  const parts = [
    'pnpm dlx @nestjs/cli@latest new',
    targetDir,
    `--package-manager ${cfg.packageManager}`
  ]
  if (cfg.strict) {
    parts.push('--strict')
  }
  parts.push('--skip-git')
  return parts.join(' ')
}

export function buildPnpmWorkspaceYaml(options?: { includePrismaBuilds?: boolean }): string {
  const lines = ['packages:', '  - "apps/*"', '  - "packages/*"']
  if (options?.includePrismaBuilds ?? true) {
    lines.push(
      'allowBuilds:',
      '  "@prisma/engines": true',
      '  esbuild: true',
      '  prisma: true'
    )
  }
  return `${lines.join('\n')}\n`
}

export function buildNestCliJsonContent(rawCfg: BackendConfiguration): string {
  const cfg = validateBackendConfiguration(rawCfg)
  if (cfg.monorepo) {
    return `${JSON.stringify(
      {
        $schema: 'https://json.schemastore.org/nest-cli',
        collection: '@nestjs/schematics',
        sourceRoot: 'apps/api/src',
        monorepo: true,
        root: 'apps/api',
        compilerOptions: {
          deleteOutDir: true,
          webpack: false,
          tsConfigPath: 'apps/api/tsconfig.app.json'
        },
        projects: {
          api: {
            type: 'application',
            root: 'apps/api',
            entryFile: 'main',
            sourceRoot: 'apps/api/src',
            compilerOptions: {
              tsConfigPath: 'apps/api/tsconfig.app.json'
            }
          }
        }
      },
      null,
      2
    )}\n`
  }

  return `${JSON.stringify(
    {
      $schema: 'https://json.schemastore.org/nest-cli',
      collection: '@nestjs/schematics',
      sourceRoot: 'src',
      compilerOptions: {
        deleteOutDir: true
      }
    },
    null,
    2
  )}\n`
}

export function buildPrismaSchemaContent(rawCfg: BackendConfiguration): string {
  const cfg = validateBackendConfiguration(rawCfg)
  if (cfg.database === 'none' || cfg.database === 'redis' || cfg.orm !== 'prisma') {
    return ''
  }
  const prismaProvider = PRISMA_PROVIDER_MAP[cfg.database]
  const isMongo = cfg.database === 'mongodb'
  const idField = isMongo
    ? '  id        String   @id @default(auto()) @map("_id") @db.ObjectId'
    : '  id        String   @id @default(cuid())'
  const userIdRefField = isMongo
    ? '  userId    String   @map("user_id") @db.ObjectId'
    : '  userId    String   @map("user_id")'
  const optionalUserIdRefField = isMongo
    ? '  userId       String?  @map("user_id") @db.ObjectId'
    : '  userId       String?  @map("user_id")'
  const supportsScalarLists =
    cfg.database === 'postgres' ||
    cfg.database === 'cockroachdb' ||
    cfg.database === 'mongodb'
  const recoveryHashesField = supportsScalarLists
    ? '  totpRecoveryHashes   String[]           @default([]) @map("totp_recovery_hashes")'
    : '  totpRecoveryHashes   String?            @map("totp_recovery_hashes")'
  const transportsField = supportsScalarLists
    ? '  transports    String[]  @default([]) @map("transports")'
    : '  transports    String?   @map("transports")'

  return `generator client {
  provider     = "prisma-client"
  output       = "../src/generated/prisma"
  moduleFormat = "cjs"
}

datasource db {
  provider = "${prismaProvider}"
}

model User {
${idField}
  email                String             @unique
  emailVerifiedAt      DateTime?          @map("email_verified_at")
  username             String             @unique
  name                 String
  passwordHash         String?            @map("password_hash")
  avatarUrl            String?            @map("avatar_url")
  googleId             String?            @unique @map("google_id")
  googleEmail          String?            @map("google_email")
  appleId              String?            @unique @map("apple_id")
  microsoftId          String?            @unique @map("microsoft_id")
  githubId             String?            @unique @map("github_id")
  githubLogin          String?            @map("github_login")
  totpEnabled          Boolean            @default(false) @map("totp_enabled")
  totpSecretEncrypted  String?            @map("totp_secret_encrypted")
  totpPendingEncrypted String?            @map("totp_pending_encrypted")
  totpLastUsedStep     Int?               @map("totp_last_used_step")
${recoveryHashesField}
  totpVerifiedAt       DateTime?          @map("totp_verified_at")
  createdAt            DateTime           @default(now()) @map("created_at")
  updatedAt            DateTime           @updatedAt @map("updated_at")
  sessions             UserSession[]
  passkeys             UserPasskey[]
  mfaChallenges        MfaChallenge[]
  oauthAccounts        UserOAuthAccount[]
  integrations         UserIntegration[]
  notifications        UserNotification[]
  pushSubscriptions    UserPushSubscription[]

  @@map("users")
}

model UserOAuthAccount {
${idField}
${userIdRefField}
  provider          String   @map("provider")
  providerAccountId String   @map("provider_account_id")
  handle            String   @map("handle")
  email             String?  @map("email")
  createdAt         DateTime @default(now()) @map("created_at")
  updatedAt         DateTime @updatedAt @map("updated_at")
  user              User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([provider, providerAccountId])
  @@unique([userId, provider])
  @@index([userId])
  @@map("user_oauth_accounts")
}

model UserIntegration {
${idField}
${userIdRefField}
  providerId          String    @map("provider_id")
  enabled             Boolean   @default(true) @map("enabled")
  encryptedValues     String    @map("encrypted_values")
  status              String    @default("configured") @map("status")
  liveVerified        Boolean   @default(false) @map("live_verified")
  verificationMessage String?   @map("verification_message")
  lastVerifiedAt      DateTime? @map("last_verified_at")
  createdAt           DateTime  @default(now()) @map("created_at")
  updatedAt           DateTime  @updatedAt @map("updated_at")
  user                User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, providerId])
  @@index([userId])
  @@index([providerId, verificationMessage])
  @@map("user_integrations")
}

model UserSession {
${idField}
${userIdRefField}
  tokenHash String   @unique @map("token_hash")
  userAgent String?  @map("user_agent")
  ipAddress String?  @map("ip_address")
  expiresAt DateTime @map("expires_at")
  createdAt DateTime @default(now()) @map("created_at")
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
  @@map("user_sessions")
}

model UserPasskey {
${idField}
${userIdRefField}
  name          String    @default("Passkey") @map("name")
  credentialId  String    @unique @map("credential_id")
  publicKeySpki String    @map("public_key_spki")
  coseAlgorithm Int       @default(-7) @map("cose_algorithm")
  signCount     Int       @default(0) @map("sign_count")
  deviceType    String    @default("multiDevice") @map("device_type")
  backedUp      Boolean   @default(false) @map("backed_up")
${transportsField}
  aaguid        String?   @map("aaguid")
  lastUsedAt    DateTime? @map("last_used_at")
  createdAt     DateTime  @default(now()) @map("created_at")
  user          User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@map("user_passkeys")
}

model MfaChallenge {
${idField}
${optionalUserIdRefField}
  tokenHash    String   @unique @map("token_hash")
  purpose      String   @default("login_mfa") @map("purpose")
  challenge    String?  @map("challenge")
  rpId         String?  @map("rp_id")
  origin       String?  @map("origin")
  nextPath     String?  @default("/") @map("next_path")
  metadataJson String?  @map("metadata_json")
  attempts     Int      @default(0) @map("attempts")
  expiresAt    DateTime @map("expires_at")
  createdAt    DateTime @default(now()) @map("created_at")
  user         User?    @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
  @@map("mfa_challenges")
}

model UserNotification {
${idField}
${userIdRefField}
  category       String    @default("system") @map("category")
  severity       String    @default("info") @map("severity")
  eventType      String    @map("event_type")
  title          String    @map("title")
  body           String    @map("body")
  actionUrl      String?   @map("action_url")
  actionLabel    String?   @map("action_label")
  repository     String?   @map("repository")
  metadataJson   String?   @map("metadata_json")
  idempotencyKey String?   @map("idempotency_key")
  readAt         DateTime? @map("read_at")
  archivedAt     DateTime? @map("archived_at")
  createdAt      DateTime  @default(now()) @map("created_at")
  user           User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, idempotencyKey])
  @@index([userId, createdAt])
  @@map("user_notifications")
}

model UserPushSubscription {
${idField}
${userIdRefField}
  endpointHash     String   @map("endpoint_hash")
  encryptedPayload String   @map("encrypted_payload")
  userAgent        String?  @map("user_agent")
  createdAt        DateTime @default(now()) @map("created_at")
  updatedAt        DateTime @updatedAt @map("updated_at")
  user             User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, endpointHash])
  @@index([userId])
  @@map("user_push_subscriptions")
}

model ServiceRecord {
${idField}
  key       String   @unique
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")

  @@map("service_records")
}
`
}

export function buildPrismaConfigTsContent(rawCfg: BackendConfiguration): string {
  const cfg = validateBackendConfiguration(rawCfg)
  if (cfg.database === 'none' || cfg.database === 'redis' || cfg.orm !== 'prisma') {
    return ''
  }
  const fallbackUrl =
    cfg.database === 'postgres' || cfg.database === 'cockroachdb'
      ? 'postgresql://postgres:postgres@localhost:5432/postgres?schema=public'
      : cfg.database === 'mysql'
        ? 'mysql://root:root@localhost:3306/app'
        : cfg.database === 'sqlite'
          ? 'file:./dev.db'
          : cfg.database === 'mongodb'
            ? 'mongodb://localhost:27017/app'
            : 'sqlserver://localhost:1433;database=app;user=sa;password=Password123;encrypt=true'

  const urlExpr =
    cfg.databaseProvider === 'supabase' || cfg.databaseProvider === 'neon'
      ? `process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? ${JSON.stringify(fallbackUrl)}`
      : `process.env.DATABASE_URL ?? ${JSON.stringify(fallbackUrl)}`

  return `import "dotenv/config"
import { defineConfig } from "prisma/config"

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: ${urlExpr},
  },
})
`
}

export function buildStandardVercelGitDeploymentEnabled(
  options: {
    mainBranch?: string
    devBranch?: string
    hotfixBranch?: string | null
    dedupeBuilds?: boolean
  } = {}
): Record<string, boolean> {
  const mainBranch = String(options.mainBranch ?? 'main').trim() || 'main'
  const devBranch = String(options.devBranch ?? 'dev').trim() || 'dev'
  const rawHotfix = options.hotfixBranch === undefined ? 'hotfix' : options.hotfixBranch
  const cleanHotfixStem =
    rawHotfix && rawHotfix.trim().toLowerCase() !== 'none'
      ? (() => {
          let s = rawHotfix.trim()
          if (s.endsWith('/v*')) s = s.slice(0, -3)
          else if (s.endsWith('/*')) s = s.slice(0, -2)
          let end = s.length
          while (end > 0 && s.charCodeAt(end - 1) === 47) end -= 1
          return s.slice(0, end) || 'hotfix'
        })()
      : null
  const enableNativeVercelGitBuild = !options.dedupeBuilds

  return {
    [mainBranch]: enableNativeVercelGitBuild,
    [devBranch]: enableNativeVercelGitBuild,
    'release/*': enableNativeVercelGitBuild,
    'release/v0.0.1': false,
    'hotfix/*': enableNativeVercelGitBuild,
    ...(cleanHotfixStem &&
    cleanHotfixStem !== 'hotfix' &&
    cleanHotfixStem !== mainBranch &&
    cleanHotfixStem !== devBranch
      ? { [`${cleanHotfixStem}/*`]: enableNativeVercelGitBuild }
      : {}),
    'feat/*': false,
    'fix/*': false,
    'chore/*': false,
    'docs/*': false,
    'refactor/*': false,
    'test/*': false,
    'ci/*': false,
    'perf/*': false,
    'style/*': false,
    'build/*': false,
    'security/*': false,
    'revert/*': false,
    'dependabot/**': false,
    'renovate/**': false,
    'stepsecurity/**': false
  }
}

export function buildBackendVercelJsonContent(
  rawCfg: BackendConfiguration,
  options: {
    mainBranch?: string
    devBranch?: string
    hotfixBranch?: string | null
    dedupeBuilds?: boolean
  } = {}
): string {
  const cfg = validateBackendConfiguration(rawCfg)
  const buildCommand = cfg.monorepo
    ? 'pnpm --dir ../.. --filter api build'
    : 'pnpm run build'

  return `${JSON.stringify(
    {
      $schema: 'https://openapi.vercel.sh/vercel.json',
      version: 2,
      installCommand: 'pnpm install --frozen-lockfile',
      buildCommand,
      git: {
        deploymentEnabled: buildStandardVercelGitDeploymentEnabled(options)
      },
      functions: {
        'api/index.ts': {
          maxDuration: 60
        }
      },
      rewrites: [
        {
          source: '/(.*)',
          destination: '/api'
        }
      ]
    },
    null,
    2
  )}\n`
}

export function buildBackendCoolifyDockerfile(rawCfg: BackendConfiguration): string {
  const cfg = validateBackendConfiguration(rawCfg)
  const prismaStep =
    cfg.database !== 'none' && cfg.database !== 'redis' && cfg.orm === 'prisma'
      ? '\nRUN pnpm --filter api db:generate 2>/dev/null || npx prisma generate 2>/dev/null || true'
      : ''
  const copyBlock = cfg.monorepo
    ? 'COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml* ./\nCOPY . .'
    : 'COPY package.json pnpm-lock.yaml* ./\nCOPY . .'
  const startCmd = cfg.monorepo
    ? '["pnpm", "--filter", "api", "start"]'
    : '["node", "dist/main.js"]'

  return `# syntax=docker/dockerfile:1.7
# Hardened Multi-Stage Production Dockerfile for Coolify v4 (Node 24 Alpine, non-root, pnpm)
FROM node:24-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apk add --no-cache libc6-compat openssl curl && corepack enable

FROM base AS deps
WORKDIR /app
${copyBlock}
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi

FROM base AS builder
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app ./
COPY . .${prismaStep}
RUN pnpm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
RUN apk add --no-cache curl openssl && corepack enable \\
  && addgroup --system --gid 10001 eggy \\
  && adduser --system --uid 10001 --ingroup eggy eggy
COPY --from=builder --chown=eggy:eggy /app ./
USER eggy
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=3 \\
  CMD curl -fsS "http://127.0.0.1:\${PORT}/api/health" || exit 1
CMD ${startCmd}
`
}

function parseDockerignoreEnvStylePathValue(raw: string): string {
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
  for (let i = 1; i < trimmed.length; i += 1) {
    if (trimmed[i] === '#' && /\s/.test(trimmed[i - 1]!)) {
      return trimmed.slice(0, i - 1).trim()
    }
  }
  return trimmed
}

function collapseLexicalSegments(raw: string): { escapedAboveRoot: boolean; segments: string[] } {
  const parts = raw.split('/')
  const segments: string[] = []
  for (const seg of parts) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      if (segments.length === 0) {
        return { escapedAboveRoot: true, segments: [] }
      }
      segments.pop()
      continue
    }
    segments.push(seg)
  }
  return { escapedAboveRoot: false, segments }
}

export function assertSafeBackofficeStaffStorePath(rawValue: string): string {
  const rawStr = String(rawValue ?? '')
  if (/[\0\r\n]/.test(rawStr)) {
    throw new Error(
      'BACKOFFICE_STAFF_STORE_PATH must not contain NUL or newline control characters.'
    )
  }
  const parsed = parseDockerignoreEnvStylePathValue(rawStr)
  if (/[`$]/.test(rawStr) || /[\0\r\n`$]/.test(parsed)) {
    throw new Error(
      'BACKOFFICE_STAFF_STORE_PATH must not contain shell expansion characters (` or $).'
    )
  }
  return parsed
}

function resolveDockerignoreConfiguredStaffStoreRelPath(
  rawStorePath?: string,
  contextRoot?: string
): string | null {
  const cleaned = assertSafeBackofficeStaffStorePath(rawStorePath || '')
  if (!cleaned) return null
  const isPosixAbs = (p: string) => p.startsWith('/')
  const isWinAbs = (p: string) => /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\')
  const cleanedPosixAbs = isPosixAbs(cleaned)
  const cleanedWinAbs = isWinAbs(cleaned)
  let relCandidate: string
  if (cleanedPosixAbs || cleanedWinAbs) {
    const cleanRoot = String(contextRoot || '').trim()
    const rootMatchesFlavor =
      (cleanedPosixAbs && isPosixAbs(cleanRoot)) || (cleanedWinAbs && isWinAbs(cleanRoot))
    if (!cleanRoot || !rootMatchesFlavor) {
      throw new Error(
        'An absolute contextRoot matching the path format is required when backofficeStaffStorePath is an absolute path.'
      )
    }
    const normForSplit = (p: string) => (cleanedWinAbs ? p.replace(/\\/g, '/') : p)
    const rootCollapsed = collapseLexicalSegments(normForSplit(cleanRoot)).segments
    const targetCollapsed = collapseLexicalSegments(normForSplit(cleaned)).segments
    if (
      targetCollapsed.length < rootCollapsed.length ||
      rootCollapsed.some((seg, idx) => {
        const targetSeg = targetCollapsed[idx]!
        if (idx === 0 && cleanedWinAbs && /^[A-Za-z]:$/.test(seg)) {
          return targetSeg.toLowerCase() !== seg.toLowerCase()
        }
        return targetSeg !== seg
      })
    ) {
      return null
    }
    relCandidate = targetCollapsed.slice(rootCollapsed.length).join('/')
    if (!relCandidate) {
      throw new Error(
        'BACKOFFICE_STAFF_STORE_PATH must not resolve to the Docker build context root.'
      )
    }
  } else {
    const collapsed = collapseLexicalSegments(cleaned)
    if (collapsed.escapedAboveRoot) return null
    relCandidate = collapsed.segments.join('/')
    if (!relCandidate) {
      throw new Error(
        'BACKOFFICE_STAFF_STORE_PATH must not resolve to the Docker build context root.'
      )
    }
  }
  if (
    /[\r\n*?[\]\\]/.test(relCandidate) ||
    relCandidate.startsWith('!') ||
    relCandidate.startsWith('#') ||
    relCandidate.trim() !== relCandidate
  ) {
    throw new Error(
      'BACKOFFICE_STAFF_STORE_PATH contains characters that cannot be safely represented in .dockerignore.'
    )
  }
  if (relCandidate === '.eggy-backoffice-staff.json') return null
  return relCandidate
}

export function buildBackendDockerignoreContent(
  options?:
    | string
    | {
        backofficeStaffStorePath?: string
        backofficeStaffStorePaths?: readonly string[]
        contextRoot?: string
      }
): string {
  const rawStorePaths: string[] = []
  if (typeof options === 'string') {
    rawStorePaths.push(options)
  } else if (options && typeof options === 'object') {
    if (options.backofficeStaffStorePath) rawStorePaths.push(options.backofficeStaffStorePath)
    if (Array.isArray(options.backofficeStaffStorePaths)) {
      rawStorePaths.push(...options.backofficeStaffStorePaths)
    }
  }
  const contextRoot = typeof options === 'object' && options !== null ? options.contextRoot : undefined
  const configuredRels = new Set<string>()
  for (const raw of rawStorePaths) {
    const rel = resolveDockerignoreConfiguredStaffStoreRelPath(raw, contextRoot)
    if (rel) configuredRels.add(rel)
  }
  const configuredBlock = [...configuredRels].map((rel) => `${rel}\n${rel}.*\n`).join('')
  return `.git
.github
.githooks
.env
.env.*
!.env.example
.deepsec
.eggy-local-session.enc
.eggy-backoffice-staff.json
.eggy-backoffice-staff.json.*
**/.eggy-backoffice-staff.json
**/.eggy-backoffice-staff.json.*
**/*.pending-owner.json
${configuredBlock}.eggy-platform-telemetry.json
*.pem
*.key
*.p8
*.p12
*.pfx
node_modules
**/node_modules
.next
**/.next
dist
**/dist
.turbo
.test-build
coverage
`
}

export function buildBackendCoolifyComposeYaml(
  rawCfg: BackendConfiguration,
  repoName = 'eggy-app',
  mainBranch = 'main'
): string {
  const cfg = validateBackendConfiguration(rawCfg)
  const selfHostedPg =
    cfg.database === 'postgres' && cfg.databaseProvider === 'self-hosted'
      ? `
  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: \${POSTGRES_USER:-eggy}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}
      POSTGRES_DB: \${POSTGRES_DB:-app}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $\${POSTGRES_USER:-eggy}"]
      interval: 10s
      timeout: 5s
      retries: 5
volumes:
  postgres_data:
`
      : ''

  return `# Coolify v4 Production Docker Compose Stack — ${repoName}
# Auto-deployed exclusively when a verified Release merges into '${mainBranch}'.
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
      - "3000"
    environment:
      NODE_ENV: production
      NODE_OPTIONS: "--max-old-space-size=384"
      PORT: "3000"
      APP_ENV: \${APP_ENV:-production}
      NEXT_PUBLIC_APP_ENV: \${APP_ENV:-production}
      APP_VERSION: \${APP_VERSION:-0.0.1}
      NEXT_PUBLIC_APP_VERSION: \${APP_VERSION:-0.0.1}
      APP_URL: \${SERVICE_URL_APP:-https://app.example.com}
      AUTH_BASE_URL: \${SERVICE_URL_APP:-https://app.example.com}
      AUTH_SECRET: \${AUTH_SECRET:-}
      ENCRYPTION_MASTER_KEY: \${ENCRYPTION_MASTER_KEY:-}
      TOTP_ISSUER: \${TOTP_ISSUER:-${repoName}}
      WEBAUTHN_RP_ID: \${WEBAUTHN_RP_ID:-}
      WEBAUTHN_RP_NAME: \${WEBAUTHN_RP_NAME:-${repoName}}
      WEBAUTHN_RELATED_ORIGINS: \${WEBAUTHN_RELATED_ORIGINS:-}
      DATABASE_URL: \${DATABASE_URL:-}
      DIRECT_URL: \${DIRECT_URL:-}
      RESEND_API_KEY: \${RESEND_API_KEY:-}
      RESEND_FROM_EMAIL: \${RESEND_FROM_EMAIL:-}
      RESEND_WEBHOOK_SECRET: \${RESEND_WEBHOOK_SECRET:-}
      SENTRY_DSN: \${SENTRY_DSN:-}
      OTEL_SERVICE_NAME: "${repoName}"
      OTEL_EXPORTER_OTLP_ENDPOINT: \${OTEL_EXPORTER_OTLP_ENDPOINT:-}
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: \${NEXT_PUBLIC_TURNSTILE_SITE_KEY:-}
      TURNSTILE_SECRET_KEY: \${TURNSTILE_SECRET_KEY:-}
      POSTHOG_PROJECT_API_KEY: \${POSTHOG_PROJECT_API_KEY:-}
      BETTERSTACK_STATUS_PAGE_URL: \${BETTERSTACK_STATUS_PAGE_URL:-}
      UPSTASH_REDIS_REST_URL: \${UPSTASH_REDIS_REST_URL:-}
      UPSTASH_REDIS_REST_TOKEN: \${UPSTASH_REDIS_REST_TOKEN:-}
      POLAR_ACCESS_TOKEN: \${POLAR_ACCESS_TOKEN:-}
      POLAR_WEBHOOK_SECRET: \${POLAR_WEBHOOK_SECRET:-}
      R2_ACCOUNT_ID: \${R2_ACCOUNT_ID:-}
      R2_ACCESS_KEY_ID: \${R2_ACCESS_KEY_ID:-}
      R2_SECRET_ACCESS_KEY: \${R2_SECRET_ACCESS_KEY:-}
      R2_BUCKET_NAME: \${R2_BUCKET_NAME:-}
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://127.0.0.1:3000/api/health"]
      interval: 15s
      timeout: 5s
      retries: 4
      start_period: 25s
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
${selfHostedPg}`
}

export function buildBackendCoolifyDeployWorkflowYaml(
  mainBranch = 'main',
  devBranch = 'dev'
): string {
  const safeMain = String(mainBranch ?? 'main').replace(/[^A-Za-z0-9._/-]/g, '') || 'main'
  const safeDev = String(devBranch ?? 'dev').replace(/[^A-Za-z0-9._/-]/g, '') || 'dev'
  return `name: Coolify Multi-Environment Deploy & Ephemeral Teardown (prod / dev / stg / hot)

on:
  push:
    branches:
      - ${safeMain}
      - ${safeDev}
      - "release/**"
      - "!release/v0.0.1"
      - "hotfix/**"
  delete:
  release:
    types:
      - published
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: coolify-deploy-\${{ github.event_name }}-\${{ github.ref_name }}-\${{ github.event.ref }}
  cancel-in-progress: false

jobs:
  deploy-coolify:
    name: Coolify Deploy & Ephemeral Teardown (prod=${safeMain}, dev=${safeDev}, stg=release/*, hot=hotfix/*)
    if: \${{ !(github.event_name == 'push' && github.ref_name == 'release/v0.0.1') && !(github.event_name == 'delete' && github.event.ref == 'release/v0.0.1') }}
    runs-on: ubuntu-latest
    timeout-minutes: 15
    env:
      TS_OAUTH_CLIENT_ID: \${{ secrets.TAILSCALE_OAUTH_CLIENT_ID }}
      TS_OAUTH_SECRET: \${{ secrets.TAILSCALE_OAUTH_SECRET }}
      TS_AUTH_KEY: \${{ secrets.TAILSCALE_AUTH_KEY }}
    steps:
      - name: Warn When Deploying Unprotected GitHub Repository
        if: \${{ github.event_name != 'delete' }}
        env:
          GITHUB_API_BASE: \${{ github.api_url }}
          REPO_FULL_NAME: \${{ github.repository }}
          MAIN_BRANCH: "${safeMain}"
          DEV_BRANCH: "${safeDev}"
          IS_PRIVATE_REPO: \${{ github.event.repository.private }}
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          if [ -z "\${GH_TOKEN:-}" ] || [ -z "\${REPO_FULL_NAME:-}" ]; then exit 0; fi
          API_BASE="\${GITHUB_API_BASE%/}"
          UNPROTECTED=""
          for br in "$MAIN_BRANCH" "$DEV_BRANCH"; do
            [ -z "$br" ] && continue
            RESP=$(printf 'header = "Authorization: Bearer %s"\\nheader = "Accept: application/vnd.github+json"\\nheader = "User-Agent: eggy-deploy-guard"\\n' "$GH_TOKEN" | curl -sS --max-time 8 --config - "\${API_BASE}/repos/\${REPO_FULL_NAME}/branches/\${br}" 2>/dev/null || true)
            PROT=$(printf '%s' "$RESP" | jq -r 'if has("protected") then (.protected | tostring) else "" end' 2>/dev/null || true)
            if [ "$PROT" = "false" ]; then
              UNPROTECTED="\${UNPROTECTED:+\${UNPROTECTED}, }\${br}"
            fi
          done
          if [ -n "$UNPROTECTED" ]; then
            if [ "\${IS_PRIVATE_REPO:-}" = "true" ]; then
              MSG="UNPROTECTED PRIVATE REPOSITORY: Branches (\${UNPROTECTED}) on '\${REPO_FULL_NAME}' are NOT protected on GitHub. Deployment proceeds under Eggy software guards — upgrade your GitHub account (Pro/Team) or make the repo public, then run 'eggy init' or '/eggy setup' to lock Branch & Tag Rulesets."
            else
              MSG="UNPROTECTED REPOSITORY: Branches (\${UNPROTECTED}) on '\${REPO_FULL_NAME}' are NOT protected on GitHub. Rulesets are \\$0 free on public repos — run 'eggy init' or '/eggy setup' to enable protection."
            fi
            echo "::warning title=Unprotected GitHub Repository (Deploy Proceeding)::\${MSG}"
            if [ -n "\${GITHUB_STEP_SUMMARY:-}" ]; then
              printf '> [!WARNING]\\n> **Unprotected GitHub Repository (Deploy Proceeding)**\\n> %s\\n\\n' "$MSG" >> "$GITHUB_STEP_SUMMARY"
            fi
          fi
      - name: Connect ephemeral Tailscale Zero-Trust node via OAuth (when Coolify API is private on tailnet)
        if: \${{ env.TS_OAUTH_CLIENT_ID != '' && env.TS_OAUTH_SECRET != '' }}
        uses: tailscale/github-action@39453e845c2eb9bdd8fb9bf2fb2ad6b8be93640a # v3.2.0
        with:
          oauth-client-id: \${{ secrets.TAILSCALE_OAUTH_CLIENT_ID }}
          oauth-secret: \${{ secrets.TAILSCALE_OAUTH_SECRET }}
          tags: tag:ci
          args: --accept-routes=false
      - name: Connect ephemeral Tailscale Zero-Trust node via Auth Key (when TAILSCALE_AUTH_KEY is configured)
        if: \${{ (env.TS_OAUTH_CLIENT_ID == '' || env.TS_OAUTH_SECRET == '') && env.TS_AUTH_KEY != '' }}
        uses: tailscale/github-action@39453e845c2eb9bdd8fb9bf2fb2ad6b8be93640a # v3.2.0
        with:
          authkey: \${{ secrets.TAILSCALE_AUTH_KEY }}
          args: --accept-routes=false
      - name: Trigger Coolify v4 Environment Deployment or Ephemeral Container Teardown
        id: target
        env:
          REF_NAME: \${{ github.ref_name }}
          EVENT_NAME: \${{ github.event_name }}
          DELETED_REF: \${{ github.event.ref }}
          DELETED_REF_TYPE: \${{ github.event.ref_type }}
          MAIN_BRANCH: "${safeMain}"
          DEV_BRANCH: "${safeDev}"
          COOLIFY_URL: \${{ secrets.COOLIFY_URL }}
          COOLIFY_API_TOKEN: \${{ secrets.COOLIFY_API_TOKEN }}
          COOLIFY_APP_UUID: \${{ secrets.COOLIFY_APP_UUID }}
          COOLIFY_STG_APP_UUID: \${{ secrets.COOLIFY_STG_APP_UUID }}
          COOLIFY_HOT_APP_UUID: \${{ secrets.COOLIFY_HOT_APP_UUID }}
          COOLIFY_DEV_APP_UUID: \${{ secrets.COOLIFY_DEV_APP_UUID }}
          COOLIFY_HEALTHCHECK_URL: \${{ secrets.COOLIFY_HEALTHCHECK_URL }}
          COOLIFY_STG_HEALTHCHECK_URL: \${{ secrets.COOLIFY_STG_HEALTHCHECK_URL }}
          COOLIFY_HOT_HEALTHCHECK_URL: \${{ secrets.COOLIFY_HOT_HEALTHCHECK_URL }}
          COOLIFY_DEV_HEALTHCHECK_URL: \${{ secrets.COOLIFY_DEV_HEALTHCHECK_URL }}
          CF_ACCESS_CLIENT_ID: \${{ secrets.CF_ACCESS_CLIENT_ID }}
          CF_ACCESS_CLIENT_SECRET: \${{ secrets.CF_ACCESS_CLIENT_SECRET }}
        run: |
          set -euo pipefail
          unset TS_OAUTH_CLIENT_ID TS_OAUTH_SECRET TS_AUTH_KEY || true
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
          if [ "$EVENT_NAME" = "delete" ]; then
            printf 'health_url=\\n' >> "$GITHUB_OUTPUT"
            if [ "\${DELETED_REF_TYPE:-}" != "branch" ] || [ -z "$COOLIFY_URL" ] || [ -z "$COOLIFY_API_TOKEN" ]; then
              exit 0
            fi
            STOP_UUID=""
            STOP_ENV=""
            case "\${DELETED_REF:-}" in
              release/*)
                STOP_ENV="staging"
                STOP_UUID="\${COOLIFY_STG_APP_UUID:-}"
                ;;
              hotfix/*)
                STOP_ENV="hotfix"
                STOP_UUID="\${COOLIFY_HOT_APP_UUID:-}"
                ;;
              *)
                exit 0
                ;;
            esac
            if [ -z "$STOP_UUID" ] || [ "$STOP_UUID" = "\${COOLIFY_APP_UUID:-}" ] || [ "$STOP_UUID" = "\${COOLIFY_DEV_APP_UUID:-}" ]; then
              exit 0
            fi
            BASE_URL="\${COOLIFY_URL%/}"
            if ! printf '%s' "$BASE_URL" | grep -Eq '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/.*)?$|^http://(127\\.0\\.0\\.1|localhost|100\\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\\.[0-9]+\\.[0-9]+|[A-Za-z0-9.-]+\\.ts\\.net)(:[0-9]+)?(/.*)?$'; then
              echo "::error::Refusing to transmit COOLIFY_API_TOKEN over unencrypted public HTTP COOLIFY_URL."
              exit 1
            fi
            if printf '%s' "$STOP_UUID" | grep -Eq '^[A-Za-z0-9_-]{4,64}$'; then
              echo "Stopping ephemeral Coolify \${STOP_ENV} container '\${STOP_UUID}' after branch deletion to reclaim VPS RAM..."
              call_coolify_api "\${BASE_URL}/api/v1/applications/\${STOP_UUID}/stop" || true
            fi
            exit 0
          fi
          TARGET_UUID="$COOLIFY_APP_UUID"
          TARGET_HEALTH="$COOLIFY_HEALTHCHECK_URL"
          TARGET_ENV="production"
          if [ "$EVENT_NAME" != "release" ]; then
            case "$REF_NAME" in
              release/*)
                TARGET_ENV="staging"
                TARGET_UUID="\${COOLIFY_STG_APP_UUID:-}"
                TARGET_HEALTH="\${COOLIFY_STG_HEALTHCHECK_URL:-}"
                ;;
              hotfix/*)
                TARGET_ENV="hotfix"
                TARGET_UUID="\${COOLIFY_HOT_APP_UUID:-}"
                TARGET_HEALTH="\${COOLIFY_HOT_HEALTHCHECK_URL:-}"
                ;;
              "$DEV_BRANCH")
                TARGET_ENV="development"
                TARGET_UUID="\${COOLIFY_DEV_APP_UUID:-}"
                TARGET_HEALTH="\${COOLIFY_DEV_HEALTHCHECK_URL:-}"
                ;;
            esac
          fi
          SAFE_TARGET_HEALTH=$(printf '%s' "$TARGET_HEALTH" | tr -d '\\r\\n')
          printf 'health_url=%s\\n' "$SAFE_TARGET_HEALTH" >> "$GITHUB_OUTPUT"
          if [ -z "$COOLIFY_URL" ] || [ -z "$COOLIFY_API_TOKEN" ] || [ -z "$TARGET_UUID" ]; then
            echo "::notice::Coolify secrets for '\${TARGET_ENV}' not yet configured; run 'eggy coolify' to bootstrap your self-hosted server."
            exit 0
          fi
          BASE_URL="\${COOLIFY_URL%/}"
          if ! printf '%s' "$BASE_URL" | grep -Eq '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/.*)?$|^http://(127\\.0\\.0\\.1|localhost|100\\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\\.[0-9]+\\.[0-9]+|[A-Za-z0-9.-]+\\.ts\\.net)(:[0-9]+)?(/.*)?$'; then
            echo "::error::Refusing to transmit COOLIFY_API_TOKEN over unencrypted public HTTP COOLIFY_URL. Configure HTTPS or private Tailscale mesh."
            exit 1
          fi
          if ! printf '%s' "$TARGET_UUID" | grep -Eq '^[A-Za-z0-9_-]{4,64}$'; then
            echo "::error::Invalid Coolify application UUID format for '\${TARGET_ENV}'."
            exit 1
          fi
          DEPLOY_ENDPOINT="\${BASE_URL}/api/v1/deploy?uuid=\${TARGET_UUID}&force=false"
          DEPLOY_RESP=$(call_coolify_api "$DEPLOY_ENDPOINT")
          DEPLOYMENT_UUID=$(printf '%s' "$DEPLOY_RESP" | jq -r '.deployments[0].deployment_uuid // .deployment_uuid // empty' 2>/dev/null || echo "")
          if [ -n "$DEPLOYMENT_UUID" ] && printf '%s' "$DEPLOYMENT_UUID" | grep -Eq '^[A-Za-z0-9_-]{4,64}$'; then
            echo "Tracking Coolify \${TARGET_ENV} deployment '\${DEPLOYMENT_UUID}' until container build & rollout finish..."
            for poll in $(seq 1 36); do
              STATUS_JSON=$(call_coolify_api "\${BASE_URL}/api/v1/deployments/\${DEPLOYMENT_UUID}" || echo "{}")
              STATUS=$(printf '%s' "$STATUS_JSON" | jq -r '.status // empty' 2>/dev/null || echo "")
              if [ "$STATUS" = "finished" ]; then
                echo "Coolify \${TARGET_ENV} deployment '\${DEPLOYMENT_UUID}' finished cleanly."
                break
              fi
              if [ "$STATUS" = "failed" ] || [ "$STATUS" = "cancelled" ] || [ "$STATUS" = "error" ]; then
                echo "::error::Coolify \${TARGET_ENV} deployment '\${DEPLOYMENT_UUID}' ended with status '\${STATUS}'."
                exit 1
              fi
              sleep 10
            done
          fi
      - name: Verify Post-Deploy Live Readiness (/api/health)
        env:
          TARGET_HEALTHCHECK_URL: \${{ steps.target.outputs.health_url }}
        run: |
          set -euo pipefail
          if [ -z "$TARGET_HEALTHCHECK_URL" ]; then
            exit 0
          fi
          HC_CURL_ARGS=(-fsS --max-time 10)
          if printf '%s' "$TARGET_HEALTHCHECK_URL" | grep -q '^https://'; then
            HC_CURL_ARGS+=(--proto '=https' --tlsv1.2)
          fi
          for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
            if curl "\${HC_CURL_ARGS[@]}" "$TARGET_HEALTHCHECK_URL" >/dev/null; then
              exit 0
            fi
            sleep 10
          done
          echo "::error::Healthcheck failed after 12 attempts: \${TARGET_HEALTHCHECK_URL}"
          exit 1
`
}

export function buildCoolifySelfHostingGuideMarkdown(
  repoName = 'eggy-app',
  mainBranch = 'main'
): string {
  return `# Self-Hosted Coolify v4 Production Architecture (\`eggy/COOLIFY_SELF_HOSTING.md\`)

Provision and harden your own Linux VPS in one command with \`eggy coolify\`:
- **Ed25519 SSH Key-Only Authentication + Fail2ban + 2 GB Swap + Docker Log Rotation**
- **Tailscale Zero-Trust Mesh VPN (\`tailscale0\`)** blocking public internet access to Coolify port \`:8000\` (plus optional **Cloudflare Tunnel** zero-inbound-port ingress)
- **Release-Gated Auto-Deploy:** \`.github/workflows/coolify-deploy.yml\` triggers Coolify deployment **only when a verified Release merges into \`${mainBranch}\`** and verifies live \`/api/health\` readiness
- **Private Secret & Env Security (\`eggy/SECRET_ENV_POLICY.md\`):** Store every secret in Coolify with \`is_shown_once: true\`, \`is_build_time: false\` (never baked into Docker layers), \`is_literal: true\`, and \`is_preview: false\` (isolated from PR previews), and NEVER pass secrets in Docker \`ARG\`, \`--build-arg\`, or \`ENV\`.
- **Recommended 3rd-Party Integrations for \`${repoName}\` on Coolify:**
  1. **Resend (\`smtp.resend.com:465\` TLS + HTTP API)** — solves VPS port-25 SMTP blocking for both Coolify alerts and app emails
  2. **Cloudflare R2 (zero-egress S3)** — automated daily encrypted off-server backups for Coolify & PostgreSQL
  3. **Better Stack Uptime** — external multi-region \`/api/health\` monitoring & \`status.<domain>\`
  4. **Sentry (\`sendDefaultPii: false\`) + W3C OpenTelemetry (Axiom \`500 GB/mo Free\`)** — off-server crash & trace retention
  5. **Cloudflare Turnstile, PostHog (\`$ip: null\`), Upstash/Coolify Redis, Supabase/Coolify PostgreSQL, & Polar.sh (MoR)**
`
}

export function buildBackendVercelDeployWorkflowYaml(
  mainBranch = 'main',
  devBranch = 'dev'
): string {
  const safeMain = String(mainBranch ?? 'main').replace(/[^A-Za-z0-9._/-]/g, '') || 'main'
  const safeDev = String(devBranch ?? 'dev').replace(/[^A-Za-z0-9._/-]/g, '') || 'dev'
  return `name: Vercel Multi-Environment Deploy & Ephemeral PR Preview (prod / dev / stg / hot + Draft/PR -> ${safeDev})

on:
  push:
    branches:
      - ${safeMain}
      - ${safeDev}
      - "release/**"
      - "!release/v0.0.1"
      - "hotfix/**"
  pull_request:
    types:
      - opened
      - synchronize
      - reopened
      - ready_for_review
      - converted_to_draft
      - closed
    branches:
      - ${safeDev}
  delete:
  release:
    types:
      - published
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: vercel-deploy-\${{ github.event_name }}-\${{ github.event.pull_request.number || github.ref_name }}-\${{ github.event.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' && github.event.action != 'closed' }}

jobs:
  deploy-vercel:
    name: Vercel Deploy & Ephemeral Preview (prod=${safeMain}, dev=${safeDev}, stg=release/*, hot=hotfix/*, pr->${safeDev})
    if: \${{ (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository) && !(github.event_name == 'push' && github.ref_name == 'release/v0.0.1') && !(github.event_name == 'delete' && github.event.ref == 'release/v0.0.1') }}
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      contents: read
      pull-requests: write
    steps:
      - name: Warn When Deploying Unprotected GitHub Repository
        if: \${{ github.event_name != 'delete' && !(github.event_name == 'pull_request' && github.event.action == 'closed') }}
        env:
          GITHUB_API_BASE: \${{ github.api_url }}
          REPO_FULL_NAME: \${{ github.repository }}
          MAIN_BRANCH: "${safeMain}"
          DEV_BRANCH: "${safeDev}"
          IS_PRIVATE_REPO: \${{ github.event.repository.private }}
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          if [ -z "\${GH_TOKEN:-}" ] || [ -z "\${REPO_FULL_NAME:-}" ]; then exit 0; fi
          API_BASE="\${GITHUB_API_BASE%/}"
          UNPROTECTED=""
          for br in "$MAIN_BRANCH" "$DEV_BRANCH"; do
            [ -z "$br" ] && continue
            RESP=$(printf 'header = "Authorization: Bearer %s"\\nheader = "Accept: application/vnd.github+json"\\nheader = "User-Agent: eggy-deploy-guard"\\n' "$GH_TOKEN" | curl -sS --max-time 8 --config - "\${API_BASE}/repos/\${REPO_FULL_NAME}/branches/\${br}" 2>/dev/null || true)
            PROT=$(printf '%s' "$RESP" | jq -r 'if has("protected") then (.protected | tostring) else "" end' 2>/dev/null || true)
            if [ "$PROT" = "false" ]; then
              UNPROTECTED="\${UNPROTECTED:+\${UNPROTECTED}, }\${br}"
            fi
          done
          if [ -n "$UNPROTECTED" ]; then
            if [ "\${IS_PRIVATE_REPO:-}" = "true" ]; then
              MSG="UNPROTECTED PRIVATE REPOSITORY: Branches (\${UNPROTECTED}) on '\${REPO_FULL_NAME}' are NOT protected on GitHub. Deployment proceeds under Eggy software guards — upgrade your GitHub account (Pro/Team) or make the repo public, then run 'eggy init' or '/eggy setup' to lock Branch & Tag Rulesets."
            else
              MSG="UNPROTECTED REPOSITORY: Branches (\${UNPROTECTED}) on '\${REPO_FULL_NAME}' are NOT protected on GitHub. Rulesets are \\$0 free on public repos — run 'eggy init' or '/eggy setup' to enable protection."
            fi
            echo "::warning title=Unprotected GitHub Repository (Deploy Proceeding)::\${MSG}"
            if [ -n "\${GITHUB_STEP_SUMMARY:-}" ]; then
              printf '> [!WARNING]\\n> **Unprotected GitHub Repository (Deploy Proceeding)**\\n> %s\\n\\n' "$MSG" >> "$GITHUB_STEP_SUMMARY"
            fi
          fi
      - name: Checkout repository
        if: \${{ github.event_name != 'delete' && !(github.event_name == 'pull_request' && github.event.action == 'closed') }}
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
          fetch-depth: 0
      - name: Setup pnpm
        uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
        with:
          version: \${{ (github.event_name == 'delete' || (github.event_name == 'pull_request' && github.event.action == 'closed')) && '10' || '' }}
      - name: Setup Node.js 24
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
          cache: \${{ github.event_name != 'delete' && !(github.event_name == 'pull_request' && github.event.action == 'closed') && 'pnpm' || '' }}
      - name: Lookup Existing Ephemeral PR Preview URL
        id: pr_prev
        if: \${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository }}
        env:
          PR_NUMBER: \${{ github.event.pull_request.number }}
          REPO_FULL_NAME: \${{ github.repository }}
          GITHUB_API_BASE: \${{ github.api_url }}
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          set -euo pipefail
          if ! printf '%s' "\${PR_NUMBER:-}" | grep -Eq '^[0-9]+$'; then
            printf 'prev_preview_url=\\n' >> "$GITHUB_OUTPUT"
            exit 0
          fi
          PREV_PREVIEW_URL="$(node -e '
            const api = process.env.GITHUB_API_BASE || "https://api.github.com";
            const repo = process.env.REPO_FULL_NAME || "";
            const pr = process.env.PR_NUMBER || "";
            const tok = process.env.GH_TOKEN || "";
            if (!tok || !/^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[0-9]+$/.test(pr)) process.exit(0);
            (async () => {
              const ghFetch = async (url, init, label) => {
                let lastErr = "unknown error";
                for (let attempt = 1; attempt <= 3; attempt += 1) {
                  try {
                    const res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(10_000) });
                    if (res.ok) return res;
                    lastErr = "HTTP " + res.status;
                    if (res.status < 500 && res.status !== 429) break;
                  } catch (err) {
                    lastErr = String(err?.name || err);
                  }
                  if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2000));
                }
                throw new Error(label + " failed (" + lastErr + ")");
              };
              const marker = \`<!-- eggy-vercel-preview:pr-\${pr} -->\`;
              const isTrustedBot = (c) =>
                c?.user?.type === "Bot" &&
                typeof c?.user?.login === "string" &&
                c.user.login.toLowerCase() === "github-actions[bot]" &&
                typeof c?.body === "string" &&
                c.body.trimStart().startsWith(marker);
              let found = null;
              for (let page = 1; page <= 20; page += 1) {
                const res = await ghFetch(\`\${api}/repos/\${repo}/issues/\${pr}/comments?per_page=100&page=\${page}\`, {
                  headers: { Authorization: \`Bearer \${tok}\`, Accept: "application/vnd.github+json", "User-Agent": "eggy-vercel-preview" }
                }, "PR preview comment lookup");
                const list = await res.json();
                if (!Array.isArray(list) || list.length === 0) break;
                found = list.find(isTrustedBot) || null;
                if (found || list.length < 100) break;
              }
              const m = found?.body?.match(/<!-- eggy-vercel-preview-url:(https:\\/\\/[a-z0-9-]+\\.vercel\\.app) -->/);
              if (m?.[1]) {
                const u = new URL(m[1]);
                if (u.protocol === "https:" && u.origin === m[1] && /^[a-z0-9-]+\\.vercel\\.app$/.test(u.hostname)) {
                  process.stdout.write(u.origin);
                }
              }
            })().catch((err) => {
              console.error("eggy: " + (err?.message || err) + "; refusing to treat the PR preview as absent so the recorded preview URL is neither replaced nor orphaned. Re-run this workflow.");
              process.exit(1);
            });
          ')"
          printf 'prev_preview_url=%s\\n' "$(printf '%s' "$PREV_PREVIEW_URL" | tr -d '\\r\\n')" >> "$GITHUB_OUTPUT"
      - name: Pull Vercel Environment Metadata or Teardown Ephemeral Alias / PR Preview
        id: pull
        if: \${{ github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository }}
        env:
          REF_NAME: \${{ github.ref_name }}
          EVENT_NAME: \${{ github.event_name }}
          DELETED_REF: \${{ github.event.ref }}
          DELETED_REF_TYPE: \${{ github.event.ref_type }}
          RELEASE_TAG_NAME: \${{ github.event.release.tag_name }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          PR_ACTION: \${{ github.event.action }}
          PREV_PREVIEW_URL: \${{ steps.pr_prev.outputs.prev_preview_url }}
          MAIN_BRANCH: "${safeMain}"
          DEV_BRANCH: "${safeDev}"
          VERCEL_TOKEN: \${{ secrets.VERCEL_TOKEN }}
          VERCEL_ORG_ID: \${{ secrets.VERCEL_ORG_ID }}
          VERCEL_PROJECT_ID: \${{ secrets.VERCEL_PROJECT_ID }}
          VERCEL_STG_DOMAIN: \${{ secrets.VERCEL_STG_DOMAIN }}
          VERCEL_HOT_DOMAIN: \${{ secrets.VERCEL_HOT_DOMAIN }}
          VERCEL_DEV_DOMAIN: \${{ secrets.VERCEL_DEV_DOMAIN }}
        run: |
          set -euo pipefail
          if [ -z "$VERCEL_TOKEN" ] || [ -z "$VERCEL_ORG_ID" ] || [ -z "$VERCEL_PROJECT_ID" ]; then
            echo "::notice::Vercel secrets not yet configured; run 'eggy vercel' to link your Vercel project & sync 3rd-party integrations."
            printf 'configured=false\\nshould_build=false\\n' >> "$GITHUB_OUTPUT"
            exit 0
          fi
          printf 'configured=true\\n' >> "$GITHUB_OUTPUT"
          if [ "$EVENT_NAME" = "delete" ]; then
            printf 'should_build=false\\n' >> "$GITHUB_OUTPUT"
            if [ "\${DELETED_REF_TYPE:-}" != "branch" ]; then
              exit 0
            fi
            TEARDOWN_DOMAIN=""
            case "\${DELETED_REF:-}" in
              release/*)
                TEARDOWN_DOMAIN="$(printf '%s' "\${VERCEL_STG_DOMAIN:-}" | tr -d '\\r\\n')"
                ;;
              hotfix/*)
                TEARDOWN_DOMAIN="$(printf '%s' "\${VERCEL_HOT_DOMAIN:-}" | tr -d '\\r\\n')"
                ;;
            esac
            if [ -n "$TEARDOWN_DOMAIN" ] && [ "$TEARDOWN_DOMAIN" != "\${VERCEL_DEV_DOMAIN:-}" ] && printf '%s' "$TEARDOWN_DOMAIN" | grep -Eq '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'; then
              echo "Releasing ephemeral Vercel alias '\${TEARDOWN_DOMAIN}' after branch deletion..."
              pnpm dlx vercel@latest alias rm "$TEARDOWN_DOMAIN" --yes || true
            fi
            exit 0
          fi
          if [ "$EVENT_NAME" = "pull_request" ] && [ "\${PR_ACTION:-}" = "closed" ]; then
            printf 'should_build=false\\n' >> "$GITHUB_OUTPUT"
            if [ -n "\${PREV_PREVIEW_URL:-}" ] && printf '%s' "$PREV_PREVIEW_URL" | grep -Eq '^https://[a-z0-9-]+\\.vercel\\.app$'; then
              echo "Tearing down ephemeral PR #\${PR_NUMBER} Vercel preview '\${PREV_PREVIEW_URL}'..."
              pnpm dlx vercel@latest remove "$PREV_PREVIEW_URL" --yes || true
            fi
            exit 0
          fi
          RAW_TAG="\${RELEASE_TAG_NAME:-}"
          if [ "$EVENT_NAME" = "pull_request" ] || [ -z "$RAW_TAG" ]; then
            RAW_TAG="$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || echo 'v0.0.1')"
          fi
          CLEAN_VERSION="\${RAW_TAG#v}"
          if ! printf '%s' "$CLEAN_VERSION" | grep -Eq '^[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?$'; then
            CLEAN_VERSION="0.0.1"
          fi
          IS_PROD="false"
          STAGE_ENV="preview"
          ALIAS_DOMAIN=""
          if [ "$EVENT_NAME" = "pull_request" ]; then
            pnpm dlx vercel@latest pull --yes --environment=preview
          elif [ "$EVENT_NAME" = "release" ] || [ "$REF_NAME" = "$MAIN_BRANCH" ]; then
            IS_PROD="true"
            STAGE_ENV="production"
            pnpm dlx vercel@latest pull --yes --environment=production
          else
            case "$REF_NAME" in
              release/*)
                STAGE_ENV="staging"
                ALIAS_DOMAIN="$(printf '%s' "\${VERCEL_STG_DOMAIN:-}" | tr -d '\\r\\n')"
                ;;
              hotfix/*)
                STAGE_ENV="hotfix"
                ALIAS_DOMAIN="$(printf '%s' "\${VERCEL_HOT_DOMAIN:-}" | tr -d '\\r\\n')"
                ;;
              "$DEV_BRANCH")
                STAGE_ENV="development"
                ALIAS_DOMAIN="$(printf '%s' "\${VERCEL_DEV_DOMAIN:-}" | tr -d '\\r\\n')"
                ;;
            esac
            pnpm dlx vercel@latest pull --yes --environment=preview
          fi
          {
            printf 'should_build=true\\n'
            printf 'is_prod=%s\\n' "$IS_PROD"
            printf 'stage_env=%s\\n' "$STAGE_ENV"
            printf 'clean_version=%s\\n' "$CLEAN_VERSION"
            printf 'alias_domain=%s\\n' "$ALIAS_DOMAIN"
          } >> "$GITHUB_OUTPUT"
      - name: Build Prebuilt Vercel Artifact (Zero-Token Build Isolation)
        if: \${{ steps.pull.outputs.should_build == 'true' }}
        env:
          IS_PROD: \${{ steps.pull.outputs.is_prod }}
          STAGE_ENV: \${{ steps.pull.outputs.stage_env }}
          CLEAN_VERSION: \${{ steps.pull.outputs.clean_version }}
        run: |
          set -euo pipefail
          export APP_VERSION="$CLEAN_VERSION"
          export NEXT_PUBLIC_APP_VERSION="$CLEAN_VERSION"
          export APP_ENV="$STAGE_ENV"
          export NEXT_PUBLIC_APP_ENV="$STAGE_ENV"
          if [ "$IS_PROD" = "true" ]; then
            (unset VERCEL_TOKEN GH_TOKEN; pnpm dlx vercel@latest build --prod)
          else
            (unset VERCEL_TOKEN GH_TOKEN; pnpm dlx vercel@latest build)
          fi
      - name: Deploy Prebuilt Artifact to Vercel
        id: deploy
        if: \${{ steps.pull.outputs.should_build == 'true' }}
        env:
          EVENT_NAME: \${{ github.event_name }}
          IS_PROD: \${{ steps.pull.outputs.is_prod }}
          STAGE_ENV: \${{ steps.pull.outputs.stage_env }}
          CLEAN_VERSION: \${{ steps.pull.outputs.clean_version }}
          ALIAS_DOMAIN: \${{ steps.pull.outputs.alias_domain }}
          PREV_PREVIEW_URL: \${{ steps.pr_prev.outputs.prev_preview_url }}
          VERCEL_TOKEN: \${{ secrets.VERCEL_TOKEN }}
          VERCEL_ORG_ID: \${{ secrets.VERCEL_ORG_ID }}
          VERCEL_PROJECT_ID: \${{ secrets.VERCEL_PROJECT_ID }}
          VERCEL_HEALTHCHECK_URL: \${{ secrets.VERCEL_HEALTHCHECK_URL }}
        run: |
          set -euo pipefail
          if [ "$IS_PROD" = "true" ]; then
            DEPLOY_URL=$(pnpm dlx vercel@latest deploy --prebuilt --prod --build-env NEXT_PUBLIC_APP_ENV=production --build-env "NEXT_PUBLIC_APP_VERSION=\${CLEAN_VERSION}" --env APP_ENV=production --env "APP_VERSION=\${CLEAN_VERSION}" | tail -n 1 | tr -d '\\r\\n')
            printf 'deploy_url=%s\\n' "$DEPLOY_URL" >> "$GITHUB_OUTPUT"
            printf 'health_url=%s\\n' "$(printf '%s' "\${VERCEL_HEALTHCHECK_URL:-}" | tr -d '\\r\\n')" >> "$GITHUB_OUTPUT"
            exit 0
          fi
          DEPLOY_URL=$(pnpm dlx vercel@latest deploy --prebuilt --build-env "NEXT_PUBLIC_APP_ENV=\${STAGE_ENV}" --build-env "NEXT_PUBLIC_APP_VERSION=\${CLEAN_VERSION}" --env "APP_ENV=\${STAGE_ENV}" --env "APP_VERSION=\${CLEAN_VERSION}" | tail -n 1 | tr -d '\\r\\n')
          if [ "$EVENT_NAME" = "pull_request" ]; then
            if [ -n "\${PREV_PREVIEW_URL:-}" ] && [ "$PREV_PREVIEW_URL" != "$DEPLOY_URL" ] && printf '%s' "$PREV_PREVIEW_URL" | grep -Eq '^https://[a-z0-9-]+\\.vercel\\.app$'; then
              pnpm dlx vercel@latest remove "$PREV_PREVIEW_URL" --yes || true
            fi
            printf 'deploy_url=%s\\n' "$DEPLOY_URL" >> "$GITHUB_OUTPUT"
            printf 'health_url=\\n' >> "$GITHUB_OUTPUT"
            exit 0
          fi
          if [ -n "\${ALIAS_DOMAIN:-}" ] && [ -n "$DEPLOY_URL" ] && printf '%s' "$ALIAS_DOMAIN" | grep -Eq '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'; then
            pnpm dlx vercel@latest alias set "$DEPLOY_URL" "$ALIAS_DOMAIN"
            printf 'deploy_url=https://%s\\n' "$ALIAS_DOMAIN" >> "$GITHUB_OUTPUT"
            printf 'health_url=https://%s/api/health\\n' "$ALIAS_DOMAIN" >> "$GITHUB_OUTPUT"
          else
            printf 'deploy_url=%s\\n' "$DEPLOY_URL" >> "$GITHUB_OUTPUT"
            printf 'health_url=\\n' >> "$GITHUB_OUTPUT"
          fi
      - name: Update Ephemeral Vercel Preview Comment on Pull Request
        if: \${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && steps.pull.outputs.configured == 'true' }}
        env:
          PR_NUMBER: \${{ github.event.pull_request.number }}
          PR_ACTION: \${{ github.event.action }}
          PR_IS_DRAFT: \${{ github.event.pull_request.draft }}
          PR_HEAD_SHA: \${{ github.event.pull_request.head.sha }}
          REPO_FULL_NAME: \${{ github.repository }}
          GITHUB_API_BASE: \${{ github.api_url }}
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          DEV_BRANCH: "${safeDev}"
          DEPLOY_URL: \${{ steps.deploy.outputs.deploy_url }}
        run: |
          set -euo pipefail
          if [ "\${PR_ACTION:-}" = "closed" ]; then
            node -e '
              const api = process.env.GITHUB_API_BASE || "https://api.github.com";
              const repo = process.env.REPO_FULL_NAME || "";
              const pr = process.env.PR_NUMBER || "";
              const tok = process.env.GH_TOKEN || "";
              if (!tok || !/^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[0-9]+$/.test(pr)) process.exit(0);
              (async () => {
                const ghFetch = async (url, init, label) => {
                  let lastErr = "unknown error";
                  for (let attempt = 1; attempt <= 3; attempt += 1) {
                    try {
                      const res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(10_000) });
                      if (res.ok) return res;
                      lastErr = "HTTP " + res.status;
                      if (res.status < 500 && res.status !== 429) break;
                    } catch (err) {
                      lastErr = String(err?.name || err);
                    }
                    if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2000));
                  }
                  throw new Error(label + " failed (" + lastErr + ")");
                };
                const marker = \`<!-- eggy-vercel-preview:pr-\${pr} -->\`;
                const isTrustedBot = (c) =>
                  typeof c?.id === "number" &&
                  c?.user?.type === "Bot" &&
                  typeof c?.user?.login === "string" &&
                  c.user.login.toLowerCase() === "github-actions[bot]" &&
                  typeof c?.body === "string" &&
                  c.body.trimStart().startsWith(marker);
                let found = null;
                for (let page = 1; page <= 20; page += 1) {
                  const res = await ghFetch(\`\${api}/repos/\${repo}/issues/\${pr}/comments?per_page=100&page=\${page}\`, {
                    headers: { Authorization: \`Bearer \${tok}\`, Accept: "application/vnd.github+json", "User-Agent": "eggy-vercel-preview" }
                  }, "PR preview comment lookup");
                  const list = await res.json();
                  if (!Array.isArray(list) || list.length === 0) break;
                  found = list.find(isTrustedBot) || null;
                  if (found || list.length < 100) break;
                }
                if (!found) return;
                const body = [
                  marker,
                  "🧹 **Ephemeral Vercel Preview Torn Down**",
                  "",
                  \`The temporary preview deployment for Pull Request #\${pr} was automatically removed upon PR closure/merge.\`
                ].join("\\n");
                await ghFetch(\`\${api}/repos/\${repo}/issues/comments/\${found.id}\`, {
                  method: "PATCH",
                  headers: { Authorization: \`Bearer \${tok}\`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "eggy-vercel-preview" },
                  body: JSON.stringify({ body })
                }, "PR preview teardown comment update");
              })().catch((err) => {
                console.error("eggy: " + (err?.message || err) + "; the PR #" + pr + " preview comment may still show a stale preview URL/status. Re-run this workflow to refresh it.");
                process.exit(1);
              });
            '
            exit 0
          fi
          node -e '
            const api = process.env.GITHUB_API_BASE || "https://api.github.com";
            const repo = process.env.REPO_FULL_NAME || "";
            const pr = process.env.PR_NUMBER || "";
            const tok = process.env.GH_TOKEN || "";
            const url = (process.env.DEPLOY_URL || "").trim();
            const sha = (process.env.PR_HEAD_SHA || "").trim().slice(0, 7);
            const isDraft = process.env.PR_IS_DRAFT === "true";
            const devBr = process.env.DEV_BRANCH || "dev";
            if (!tok || !/^https:\\/\\/[a-z0-9-]+\\.vercel\\.app$/.test(url) || !/^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[0-9]+$/.test(pr)) process.exit(0);
            (async () => {
              const marker = \`<!-- eggy-vercel-preview:pr-\${pr} -->\`;
              const urlMarker = \`<!-- eggy-vercel-preview-url:\${url} -->\`;
              const modeLabel = isDraft ? "Draft PR Ephemeral Preview" : \`PR Ephemeral Preview (-> \${devBr})\`;
              const body = [
                marker,
                urlMarker,
                \`🚀 **\${modeLabel} Ready**\`,
                "",
                \`- **Preview URL**: \${url}\`,
                \`- **Commit**: \\\`\${sha || "latest"}\\\` • **SEO Shield**: \\\`X-Robots-Tag: noindex, nofollow\\\`\`,
                \`- **Lifecycle**: Automatically replaced on new commits and destroyed when PR #\${pr} is squash-merged or closed.\`
              ].join("\\n");
              const ghFetch = async (url, init, label) => {
                let lastErr = "unknown error";
                for (let attempt = 1; attempt <= 3; attempt += 1) {
                  try {
                    const res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(10_000) });
                    if (res.ok) return res;
                    lastErr = "HTTP " + res.status;
                    if (res.status < 500 && res.status !== 429) break;
                  } catch (err) {
                    lastErr = String(err?.name || err);
                  }
                  if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2000));
                }
                throw new Error(label + " failed (" + lastErr + ")");
              };
              const writeHeaders = { Authorization: \`Bearer \${tok}\`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "eggy-vercel-preview" };
              const findExisting = async () => {
                for (let page = 1; page <= 20; page += 1) {
                  const listRes = await ghFetch(\`\${api}/repos/\${repo}/issues/\${pr}/comments?per_page=100&page=\${page}\`, {
                    headers: { Authorization: \`Bearer \${tok}\`, Accept: "application/vnd.github+json", "User-Agent": "eggy-vercel-preview" }
                  }, "PR preview comment lookup");
                  const list = await listRes.json();
                  if (!Array.isArray(list) || list.length === 0) return null;
                  const match = list.find(
                    (c) =>
                      typeof c?.id === "number" &&
                      c?.user?.type === "Bot" &&
                      typeof c?.user?.login === "string" &&
                      c.user.login.toLowerCase() === "github-actions[bot]" &&
                      typeof c?.body === "string" &&
                      c.body.trimStart().startsWith(marker)
                  );
                  if (match) return match;
                  if (list.length < 100) return null;
                }
                return null;
              };
              // POST is not idempotent: a lost response may still have created the comment, so it is never
              // blindly repeated. Every creation attempt re-runs the marker lookup first and PATCHes a match.
              let lastPostErr = "unknown error";
              for (let attempt = 1; attempt <= 3; attempt += 1) {
                const found = await findExisting();
                if (found) {
                  await ghFetch(\`\${api}/repos/\${repo}/issues/comments/\${found.id}\`, {
                    method: "PATCH",
                    headers: writeHeaders,
                    body: JSON.stringify({ body })
                  }, "PR preview comment update");
                  return;
                }
                let definitive = false;
                try {
                  const res = await fetch(\`\${api}/repos/\${repo}/issues/\${pr}/comments\`, { method: "POST", headers: writeHeaders, body: JSON.stringify({ body }), redirect: "error", signal: AbortSignal.timeout(10_000) });
                  if (res.ok) return;
                  lastPostErr = "HTTP " + res.status;
                  definitive = res.status < 500 && res.status !== 429;
                } catch (err) {
                  lastPostErr = String(err?.name || err);
                }
                if (definitive) break;
                if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2000));
              }
              throw new Error("PR preview comment creation failed (" + lastPostErr + ")");
            })().catch((err) => {
              console.error("eggy: " + (err?.message || err) + "; the PR #" + pr + " preview comment was not updated. The new preview deployment " + url + " is NOT recorded in the comment; reconcile and remove it manually (vercel remove " + url + " --yes) even after a subsequent successful re-run, because reruns and PR closure only remove the previously recorded URL.");
              process.exit(1);
            });
          '
      - name: Verify Post-Deploy Live Readiness (/api/health)
        env:
          TARGET_HEALTHCHECK_URL: \${{ steps.deploy.outputs.health_url }}
        run: |
          set -euo pipefail
          if [ -z "$TARGET_HEALTHCHECK_URL" ]; then
            exit 0
          fi
          HC_CURL_ARGS=(-fsS --max-time 10)
          if printf '%s' "$TARGET_HEALTHCHECK_URL" | grep -q '^https://'; then
            HC_CURL_ARGS+=(--proto '=https' --tlsv1.2)
          fi
          for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
            if curl "\${HC_CURL_ARGS[@]}" "$TARGET_HEALTHCHECK_URL" >/dev/null; then
              exit 0
            fi
            sleep 5
          done
          echo "::error::Vercel healthcheck failed after 12 attempts: \${TARGET_HEALTHCHECK_URL}"
          exit 1
`
}

export function buildVercelDeploymentGuideMarkdown(
  repoName = 'eggy-app',
  mainBranch = 'main'
): string {
  return `# Vercel Serverless & 3rd-Party Integrations Guide (\`eggy/VERCEL_INTEGRATIONS.md\`)

Provision and link your non-self-hosted Vercel cloud stack in one command with \`eggy vercel\` (or interactively from **Eggy Studio -> Integrations**):

- **Zero-Ops Vercel Production & Preview Pipeline:** Links \`${repoName}\` to Vercel REST API v10, stores all secrets and unknown server variables as Always-Private \`type: "sensitive"\` with isolated \`["production"]\` target groups (\`[["production"], ["preview"]]\` / \`[["production"], ["preview", "development"]]\` per \`eggy/SECRET_ENV_POLICY.md\`), forbids secrets in \`NEXT_PUBLIC_*\`, configures your custom domain (or free \`https://<project>.vercel.app\` HTTPS URL), and auto-deploys whenever a Release merges into \`${mainBranch}\`. Use \`eggy vercel env set <KEY>\`, \`eggy vercel harden-secrets --all\`, and \`vercel security check env-vars-non-sensitive\` to keep zero \`readable-secret\` warnings.
- **First-Class Serverless PostgreSQL (Supabase or Neon):**
  - **Supabase (\`--db-provider supabase\`):** Pooled Supavisor \`DATABASE_URL\` (\`:6543?pgbouncer=true&connection_limit=1\`) + direct \`DIRECT_URL\` (\`:5432\`) + Supabase Auth/Storage keys.
  - **Neon (\`--db-provider neon\`):** Pooled \`-pooler\` \`DATABASE_URL\` + unpooled \`DIRECT_URL\` (\`sslmode=require\`) with instant database branching for Vercel Preview PRs.
- **Official NestJS Ecosystem Suite:**
  - **NestJS Devtools (\`--nestjs-devtools\`):** \`@nestjs/devtools-integration\` DI graph explorer, interactive Sandbox/Playground, and CI graph snapshots (\`snapshot: true\`).
  - **NestJS Observe (\`--nestjs-observe\`):** Live route latency profiling, DI bootstrap diagnostics, and W3C \`traceparent\` correlation with Sentry & OpenTelemetry.
  - **NestJS Mau (\`--nestjs-mau\`):** Optional hybrid deployment hosting \`apps/api\` on Official NestJS Managed AWS Cloud (\`https://mau.nestjs.com\`) while \`apps/web\` runs on Vercel Edge/Serverless.
- **Connected 3rd-Party Stack:** Upstash Redis & QStash, Inngest / Trigger.dev, Resend + Svix, Sentry + OpenTelemetry/Axiom, Better Stack Uptime / Checkly, Cloudflare Turnstile + R2 + DNS, PostHog / Plausible / Vercel Analytics, and Polar.sh / Stripe / Lemon Squeezy.
- **Pre-Release AI Security Auditing (Vercel Labs Deepsec):** Initialize or resume budgeted audits from the repository root with \`eggy vercel deepsec --max-cost-usd 10 --max-duration 30m\` or \`pnpm security:deepsec\` (\`pnpm dlx deepsec init --max-cost-usd 10 --max-duration 30m\`). For follow-up workspace commands, enter \`.deepsec\` first (\`cd .deepsec && pnpm deepsec scan\`, \`pnpm deepsec revalidate\`, \`pnpm deepsec sandbox process\` on Vercel Sandboxes for large repos, and \`pnpm deepsec export --format md-dir --out ./findings\` writing to \`.deepsec/findings\`). \`.deepsec/\` is strictly gitignored and blocked by \`scripts/verify-security.mjs\` and \`eggy commit\`.
`
}

export function buildBackendMauJsonContent(
  rawCfg: BackendConfiguration,
  repoName = 'eggy-app'
): string {
  const cfg = validateBackendConfiguration(rawCfg)
  const cleanName =
    (() => {
      const r = String(repoName ?? 'eggy-app')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
      let start = 0
      let end = r.length
      while (start < end && r.charCodeAt(start) === 45) start += 1
      while (end > start && r.charCodeAt(end - 1) === 45) end -= 1
      return r.slice(start, end)
    })() || 'eggy-app'
  return `${JSON.stringify(
    {
      $schema: 'https://mau.nestjs.com/schema/mau.json',
      name: cfg.monorepo ? `${cleanName}-api` : cleanName,
      framework: 'nestjs',
      packageManager: 'pnpm',
      runtime: 'nodejs24.x',
      rootDir: cfg.monorepo ? 'apps/api' : '.',
      buildCommand: cfg.monorepo ? 'pnpm --filter api run build' : 'pnpm run build',
      startCommand: 'node dist/main.js',
      healthCheckPath: '/api/health',
      devtools: {
        snapshot: Boolean(cfg.nestjsDevtools || cfg.nestjsObserve),
        observe: Boolean(cfg.nestjsObserve)
      }
    },
    null,
    2
  )}\n`
}

export function buildBackendEnvExampleContent(rawCfg: BackendConfiguration): string {
  const cfg = validateBackendConfiguration(rawCfg)
  const lines: string[] = ['PORT=3001']
  if (cfg.database === 'postgres' && cfg.databaseProvider === 'supabase') {
    lines.push(
      '',
      '# Supabase PostgreSQL (Pooled Supavisor port 6543 for runtime, Direct port 5432 for migrations)',
      'DATABASE_URL="postgresql://postgres.[PROJECT-REF]:[PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1"',
      'DIRECT_URL="postgresql://postgres.[PROJECT-REF]:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres"',
      'SUPABASE_PROJECT_REF=',
      'NEXT_PUBLIC_SUPABASE_URL=',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY=',
      'SUPABASE_SERVICE_ROLE_KEY='
    )
  } else if (cfg.database === 'postgres' && cfg.databaseProvider === 'neon') {
    lines.push(
      '',
      '# Neon Serverless PostgreSQL (Pooled -pooler runtime + Direct unpooled migration URL)',
      'DATABASE_URL="postgresql://[USER]:[PASSWORD]@[ENDPOINT]-pooler.[REGION].aws.neon.tech/neondb?sslmode=require&connect_timeout=15"',
      'DIRECT_URL="postgresql://[USER]:[PASSWORD]@[ENDPOINT].[REGION].aws.neon.tech/neondb?sslmode=require"',
      'NEON_PROJECT_ID=',
      'NEON_BRANCH_ID='
    )
  } else if (cfg.database === 'mongodb' && cfg.databaseProvider === 'mongodb-atlas') {
    lines.push(
      '',
      '# MongoDB Atlas (M0 Cluster — SRV Connection + Atlas Administration API v2)',
      'DATABASE_URL="mongodb+srv://[USER]:[PASSWORD]@[CLUSTER].mongodb.net/app?retryWrites=true&w=majority&appName=eggy-app"',
      'MONGODB_ATLAS_PROJECT_ID=',
      'MONGODB_ATLAS_PUBLIC_KEY=',
      'MONGODB_ATLAS_PRIVATE_KEY='
    )
  } else if (cfg.database === 'redis') {
    lines.push(
      '',
      `# Redis Primary Data Engine (${cfg.databaseProvider} / ${cfg.orm})`,
      'REDIS_URL="rediss://default:[PASSWORD]@[ENDPOINT]:6379"',
      ...(cfg.databaseProvider === 'upstash-redis' || cfg.orm === 'upstash-sdk'
        ? ['UPSTASH_REDIS_REST_URL=""', 'UPSTASH_REDIS_REST_TOKEN=""']
        : [])
    )
  } else if (cfg.database !== 'none') {
    lines.push('', `# ${cfg.database} (${cfg.databaseProvider})`, 'DATABASE_URL=""')
  }
  if (cfg.nestjsDevtools) {
    lines.push(
      '',
      '# Official NestJS Devtools (@nestjs/devtools-integration DI Graph & Playground)',
      'NESTJS_DEVTOOLS_ENABLED=true',
      'NESTJS_DEVTOOLS_PORT=8000'
    )
  }
  if (cfg.nestjsObserve) {
    lines.push(
      '',
      '# Official NestJS Observe (Runtime Route Latency, DI Bootstrap Profiling & Cloud Graph)',
      'NESTJS_OBSERVE_ENABLED=true',
      'NESTJS_DEVTOOLS_API_KEY=',
      'NESTJS_OBSERVE_SLOW_THRESHOLD_MS=250'
    )
  }
  if (cfg.nestjsMau || cfg.deployment === 'mau') {
    lines.push(
      '',
      '# Official NestJS Mau Managed Cloud Deployment (https://mau.nestjs.com)',
      'MAU_API_KEY=',
      'MAU_PROJECT_ENV=production'
    )
  }
  lines.push('')
  return lines.join('\n')
}

export function buildBackendMauDeployWorkflowYaml(
  rawCfg: BackendConfiguration,
  mainBranch = 'main'
): string {
  const cfg = validateBackendConfiguration(rawCfg)
  const safeBranch = String(mainBranch ?? 'main').replace(/[^A-Za-z0-9._/-]/g, '') || 'main'
  const workingDir = cfg.monorepo ? 'apps/api' : '.'
  return `name: NestJS Mau Production Deploy

on:
  push:
    branches:
      - ${safeBranch}
  release:
    types:
      - published
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: nestjs-mau-production-deploy-${safeBranch}
  cancel-in-progress: false

jobs:
  deploy-mau:
    name: Deploy NestJS Backend to Official NestJS Mau Cloud
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - name: Warn When Deploying Unprotected GitHub Repository
        env:
          GITHUB_API_BASE: \${{ github.api_url }}
          REPO_FULL_NAME: \${{ github.repository }}
          MAIN_BRANCH: "${safeBranch}"
          IS_PRIVATE_REPO: \${{ github.event.repository.private }}
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          if [ -z "\${GH_TOKEN:-}" ] || [ -z "\${REPO_FULL_NAME:-}" ]; then exit 0; fi
          API_BASE="\${GITHUB_API_BASE%/}"
          RESP=$(printf 'header = "Authorization: Bearer %s"\\nheader = "Accept: application/vnd.github+json"\\nheader = "User-Agent: eggy-deploy-guard"\\n' "$GH_TOKEN" | curl -sS --max-time 8 --config - "\${API_BASE}/repos/\${REPO_FULL_NAME}/branches/\${MAIN_BRANCH}" 2>/dev/null || true)
          PROT=$(printf '%s' "$RESP" | jq -r 'if has("protected") then (.protected | tostring) else "" end' 2>/dev/null || true)
          if [ "$PROT" = "false" ]; then
            if [ "\${IS_PRIVATE_REPO:-}" = "true" ]; then
              MSG="UNPROTECTED PRIVATE REPOSITORY: Branch '\${MAIN_BRANCH}' on '\${REPO_FULL_NAME}' is NOT protected on GitHub. Deployment proceeds under Eggy software guards — upgrade your GitHub account (Pro/Team) or make the repo public, then run 'eggy init' or '/eggy setup' to lock Branch & Tag Rulesets."
            else
              MSG="UNPROTECTED REPOSITORY: Branch '\${MAIN_BRANCH}' on '\${REPO_FULL_NAME}' is NOT protected on GitHub. Rulesets are \\$0 free on public repos — run 'eggy init' or '/eggy setup' to enable protection."
            fi
            echo "::warning title=Unprotected GitHub Repository (Deploy Proceeding)::\${MSG}"
            if [ -n "\${GITHUB_STEP_SUMMARY:-}" ]; then
              printf '> [!WARNING]\\n> **Unprotected GitHub Repository (Deploy Proceeding)**\\n> %s\\n\\n' "$MSG" >> "$GITHUB_STEP_SUMMARY"
            fi
          fi
      - name: Checkout repository
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Setup pnpm
        uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
      - name: Setup Node.js 24
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
          cache: pnpm
      - name: Install dependencies & build NestJS artifact
        run: |
          pnpm install --frozen-lockfile
          pnpm run build
      - name: Deploy to NestJS Mau (https://mau.nestjs.com)
        working-directory: ${workingDir}
        env:
          MAU_API_KEY: \${{ secrets.MAU_API_KEY }}
          NESTJS_DEVTOOLS_API_KEY: \${{ secrets.NESTJS_DEVTOOLS_API_KEY }}
        run: |
          set -euo pipefail
          if [ -z "$MAU_API_KEY" ]; then
            echo "::notice::MAU_API_KEY secret is not configured yet; connect NestJS Mau in Eggy Studio (/integrations) or run 'eggy vercel --nestjs-mau'."
            exit 0
          fi
          pnpm dlx @nestjs/mau@0.1.5 deploy --non-interactive
`
}

export function buildNestJsMauGuideMarkdown(
  repoName = 'eggy-app',
  mainBranch = 'main'
): string {
  return `# Official NestJS Mau, Devtools & Observe Architecture (\`eggy/NESTJS_MAU_DEPLOYMENT.md\`)

\`${repoName}\` is pre-configured for the official **NestJS Cloud & Diagnostics Suite**:

1. **NestJS Mau (\`@nestjs/mau\` — \`https://mau.nestjs.com\`):**
   - Official managed AWS cloud platform built by the NestJS core team for zero-ops NestJS microservices & APIs.
   - Auto-deployed via \`.github/workflows/mau-deploy.yml\` whenever a verified Release merges into \`${mainBranch}\` using \`MAU_API_KEY\`.
2. **NestJS Devtools (\`@nestjs/devtools-integration\`):**
   - Enable \`snapshot: true\` in \`NestFactory.create(AppModule, { snapshot: true, rawBody: true })\` to inspect your live DI module/provider graph, run interactive Playground queries, and audit CI/CD graph diffs.
3. **NestJS Observe (Runtime Performance & DI Diagnostics):**
   - Set \`NESTJS_OBSERVE_ENABLED=true\` and \`NESTJS_DEVTOOLS_API_KEY\` to correlate DI bootstrap timings and slow route spans with Eggy's W3C \`traceparent\`, Sentry Envelope v7, and OpenTelemetry pipeline.
4. **Secret Management (\`eggy/SECRET_ENV_POLICY.md\`):**
   - Store \`MAU_API_KEY\`, \`NESTJS_DEVTOOLS_API_KEY\`, \`DATABASE_URL\`, \`AUTH_SECRET\`, and all provider keys exclusively in encrypted GitHub Actions Secrets (\`gh secret set\`) and Mau / AWS Secrets Manager — never plaintext CI variables or committed files.
`
}

export function buildBackendEcosystemEnvLines(rawCfg: BackendConfiguration): string[] {
  const cfg = validateBackendConfiguration(rawCfg)
  const lines: string[] = []
  if (cfg.nestjsDevtools) {
    lines.push(
      '# Official NestJS Devtools (@nestjs/devtools-integration DI Graph & Playground)',
      'NESTJS_DEVTOOLS_ENABLED=true',
      'NESTJS_DEVTOOLS_PORT=8000'
    )
  }
  if (cfg.nestjsObserve) {
    if (lines.length > 0) lines.push('')
    lines.push(
      '# Official NestJS Observe (Runtime Route Latency, DI Bootstrap Profiling & Cloud Graph)',
      'NESTJS_OBSERVE_ENABLED=true',
      'NESTJS_DEVTOOLS_API_KEY=',
      'NESTJS_OBSERVE_SLOW_THRESHOLD_MS=250'
    )
  }
  if (cfg.nestjsMau || cfg.deployment === 'mau') {
    if (lines.length > 0) lines.push('')
    lines.push(
      '# Official NestJS Mau Managed Cloud Deployment (https://mau.nestjs.com)',
      'MAU_API_KEY=',
      'MAU_PROJECT_ENV=production'
    )
  }
  return lines
}

export function buildBackendDatabaseEnvLines(rawCfg: BackendConfiguration): string[] {
  const cfg = validateBackendConfiguration(rawCfg)
  const ecosystemLines = buildBackendEcosystemEnvLines(cfg)
  const appendEcosystem = (base: string[]) =>
    ecosystemLines.length > 0
      ? base.length > 0
        ? [...base, '', ...ecosystemLines]
        : [...ecosystemLines]
      : base

  if (cfg.database === 'none') {
    return appendEcosystem([])
  }
  if (cfg.database === 'postgres' && cfg.databaseProvider === 'supabase') {
    return appendEcosystem([
      '# Supabase PostgreSQL (Pooled Supavisor port 6543 for runtime, Direct port 5432 for migrations)',
      'DATABASE_URL="postgresql://postgres.[PROJECT-REF]:[PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1"',
      'DIRECT_URL="postgresql://postgres.[PROJECT-REF]:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres"',
      'SUPABASE_PROJECT_REF=',
      'NEXT_PUBLIC_SUPABASE_URL=',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY=',
      'SUPABASE_SERVICE_ROLE_KEY='
    ])
  }
  if (cfg.database === 'postgres' && cfg.databaseProvider === 'neon') {
    return appendEcosystem([
      '# Neon Serverless PostgreSQL (Pooled -pooler runtime + Direct unpooled migration URL)',
      'DATABASE_URL="postgresql://[USER]:[PASSWORD]@[ENDPOINT]-pooler.[REGION].aws.neon.tech/neondb?sslmode=require&connect_timeout=15"',
      'DIRECT_URL="postgresql://[USER]:[PASSWORD]@[ENDPOINT].[REGION].aws.neon.tech/neondb?sslmode=require"',
      'NEON_PROJECT_ID=',
      'NEON_BRANCH_ID='
    ])
  }
  if (cfg.database === 'postgres') {
    return appendEcosystem([
      `# PostgreSQL (${cfg.databaseProvider})`,
      'DATABASE_URL="postgresql://postgres:postgres@localhost:5432/app?schema=public"'
    ])
  }
  if (cfg.database === 'mysql') {
    return appendEcosystem([
      `# MySQL (${cfg.databaseProvider})`,
      'DATABASE_URL="mysql://root:password@localhost:3306/app"'
    ])
  }
  if (cfg.database === 'sqlite') {
    return appendEcosystem(['# SQLite', 'DATABASE_URL="file:./dev.db"'])
  }
  if (cfg.database === 'mongodb' && cfg.databaseProvider === 'mongodb-atlas') {
    return appendEcosystem([
      '# MongoDB Atlas (M0 Cluster — SRV Connection + Atlas Administration API v2)',
      'DATABASE_URL="mongodb+srv://[USER]:[PASSWORD]@[CLUSTER].mongodb.net/app?retryWrites=true&w=majority&appName=eggy-app"',
      'MONGODB_ATLAS_PROJECT_ID=',
      'MONGODB_ATLAS_PUBLIC_KEY=',
      'MONGODB_ATLAS_PRIVATE_KEY='
    ])
  }
  if (cfg.database === 'mongodb') {
    return appendEcosystem([
      `# MongoDB (${cfg.databaseProvider})`,
      'DATABASE_URL="mongodb://localhost:27017/app"'
    ])
  }
  if (cfg.database === 'cockroachdb') {
    return appendEcosystem([
      `# CockroachDB (${cfg.databaseProvider})`,
      'DATABASE_URL="postgresql://root@localhost:26257/defaultdb?sslmode=disable"'
    ])
  }
  if (cfg.database === 'redis') {
    return appendEcosystem(
      cfg.databaseProvider === 'upstash-redis'
        ? [
            '# Upstash Serverless Redis (REST & TLS)',
            'UPSTASH_REDIS_REST_URL=',
            'UPSTASH_REDIS_REST_TOKEN=',
            'REDIS_URL="rediss://default:[PASSWORD]@[HOST].upstash.io:6379"'
          ]
        : [
            `# Redis (${cfg.databaseProvider})`,
            'REDIS_URL="redis://localhost:6379"'
          ]
    )
  }
  return appendEcosystem([
    `# SQL Server (${cfg.databaseProvider})`,
    'DATABASE_URL="sqlserver://localhost:1433;database=app;user=sa;password=ChangeMe123!;encrypt=true"'
  ])
}

export function buildBackendArchitectureMarkdown(rawCfg: BackendConfiguration): string {
  const cfg = validateBackendConfiguration(rawCfg)
  const initCmd = buildNestJsInitCommand(cfg)
  const apiDir = cfg.monorepo ? 'apps/api' : '.'
  const vercelPath = cfg.monorepo ? 'apps/api/vercel.json' : 'vercel.json'
  const prismaDir = cfg.monorepo ? 'apps/api/prisma' : 'prisma'
  const prismaCfgPath = cfg.monorepo ? 'apps/api/prisma.config.ts' : 'prisma.config.ts'

  const dbSummary =
    cfg.database === 'none'
      ? '| **Database / ORM** | `none` | Stateless backend service (no relational/document database configured) |'
      : [
          `| **Database Engine** | \`${cfg.database}\` | Primary persistence engine |`,
          `| **ORM** | \`${cfg.orm}\` | ${cfg.orm === 'prisma' ? `Prisma 7 (\`${prismaDir}/schema.prisma\` + \`${prismaCfgPath}\`)` : `Official \`${cfg.orm}\` integration for NestJS`} |`,
          `| **Database Provider** | \`${cfg.databaseProvider}\` | ${cfg.databaseProvider === 'supabase' ? 'Supabase PostgreSQL (`DATABASE_URL` Supavisor `:6543?pgbouncer=true` + `DIRECT_URL` `:5432`)' : cfg.databaseProvider === 'neon' ? 'Neon Serverless PostgreSQL (`DATABASE_URL` `-pooler` + `DIRECT_URL` unpooled `sslmode=require`)' : cfg.databaseProvider === 'mongodb-atlas' ? 'MongoDB Atlas Cloud (`DATABASE_URL` `mongodb+srv://` M0 Free / Dedicated cluster)' : `Hosted on \`${cfg.databaseProvider}\` via \`DATABASE_URL\``} |`
        ].join('\n')
  const mauJsonPath = cfg.monorepo ? 'apps/api/mau.json' : 'mau.json'
  const nestEcosystemSummary = [
    cfg.nestjsDevtools ? 'Devtools (`@nestjs/devtools-integration`)' : null,
    cfg.nestjsObserve ? 'Observe (`NESTJS_OBSERVE_ENABLED` + `traceparent`)' : null,
    cfg.nestjsMau || cfg.deployment === 'mau' ? 'Mau (`@nestjs/mau`)' : null
  ]
    .filter(Boolean)
    .join(' + ')

  return `# Backend Architecture Specification (Non-Negotiable)

This document defines the **immutable, zero-exception Backend Architecture, Database, and Deployment preset** for this repository (\`${apiDir}\`). Every AI coding agent and human contributor modifying any backend module, controller, service, database schema, package manifest, or deployment configuration **MUST** obey every rule in this specification without exception.

---

## 1. Canonical Backend Preset (\`${cfg.framework}\` + \`${cfg.packageManager}\`)

\`\`\`sh
${initCmd}
\`\`\`

### Locked Backend Preset Matrix (Zero Deviation Allowed)

| Parameter | Locked Value | Enforced Configuration |
| --- | --- | --- |
| **Framework** | \`${cfg.framework}\` | Official NestJS \`Module\` + \`Controller\` + \`Service\` DI architecture + global \`ValidationPipe\` |
| **Package Manager** | \`${cfg.packageManager}\` | \`"packageManager": "pnpm@..."\` (\`package-lock.json\` & \`yarn.lock\` are strictly forbidden) |
| **Monorepo Mode** | \`${cfg.monorepo}\` | ${cfg.monorepo ? '`"monorepo": true` in `nest-cli.json` + `pnpm-workspace.yaml` (`apps/api`)' : 'Single-package NestJS repository layout'} |
| **Strict TypeScript** | \`${cfg.strict}\` | ${cfg.strict ? '`strict: true`, `strictNullChecks: true`, `noImplicitAny: true` in `tsconfig.json`' : 'Standard NestJS TypeScript compiler preset'} |
${dbSummary}
| **Deployment Target** | \`${cfg.deployment}\` | ${cfg.deployment === 'coolify' ? '`Dockerfile` + `coolify.compose.yaml` + `.github/workflows/coolify-deploy.yml` (auto-deploy on `main` release merge via `eggy coolify`)' : cfg.deployment === 'mau' ? `\`${mauJsonPath}\` + \`.github/workflows/mau-deploy.yml\` (Official NestJS Mau managed cloud deployment on \`main\` release merge)` : `\`${vercelPath}\` + serverless NestJS handler (\`api/index.ts\`, provisioned via \`eggy vercel\`)`} |
| **NestJS Official Suite** | \`${nestEcosystemSummary || 'standard'}\` | ${nestEcosystemSummary ? `Enabled: ${nestEcosystemSummary}` : 'Optional: enable NestJS Devtools, Observe, or Mau anytime in Eggy Studio (`/integrations`) or `eggy vercel`'} |

---

## 2. Mandatory NestJS 11 & Database Engineering Invariants

\`scripts/verify-backend-architecture.mjs\` automatically enforces these invariants in CI and \`.githooks/pre-commit\`:

1. **Exclusive \`pnpm\` Package Manager:** Never commit \`package-lock.json\` or \`yarn.lock\`. Use \`pnpm\` in every script, Dockerfile/Vercel build command, and GitHub Actions workflow.
2. **Fail-Fast Environment Validation & NestJS Lifecycle Purity:**
   - Validate environment configuration at startup via \`ConfigModule.forRoot({ isGlobal: true, cache: true, validate })\`.
   - Organize every feature into dedicated NestJS modules, controllers, and injectable services with DTO validation (\`ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })\`) and a global \`@Catch() AllExceptionsFilter\` emitting \`X-Request-Id\` correlation without stack-trace leakage.
   - Controllers MUST return serializable payloads or inject \`@Res({ passthrough: true })\` (**raw non-passthrough \`@Res()\` is strictly forbidden**).
   - Disable \`x-powered-by\`, configure \`trust proxy\`, emit security headers (\`Strict-Transport-Security\`, \`X-Content-Type-Options: nosniff\`, \`X-Frame-Options: DENY\`), restrict CORS to explicit origins, and pass \`{ bodyParser: false, rawBody: true }\` to \`NestFactory.create\` before calling \`app.useBodyParser(...)\` so Express's default \`100kb\` parser never runs ahead of custom limits while preserving \`rawBody\` for constant-time webhook HMAC verification.
3. **Database, Migrations, Transactions, & Secret Safety:**
   - Never hardcode credentials or commit \`.env\` / \`.env.local\` files.${cfg.databaseProvider === 'supabase' ? ' Use pooled `DATABASE_URL` (`:6543?pgbouncer=true`) with bounded serverless pool size (`max: 1` on Vercel) at runtime and `DIRECT_URL` (`:5432`) for migrations.' : ''}${cfg.orm === 'prisma' && cfg.database !== 'none' && cfg.database !== 'redis' ? `\n   - Commit deterministic SQL migrations under \`${prismaDir}/migrations/\` (\`migration_lock.toml\`), deploy production schema changes via \`prisma migrate deploy\` (never \`prisma db push\` in production), wrap multi-step writes in \`prisma.$transaction(...)\`, and expose a live \`SELECT 1\` (\`$queryRaw\`) readiness probe.` : ''}
4. **Serverless Deployment & Cold-Start Resilience (\`${cfg.deployment}\`):** Keep serverless entrypoints free of unconditional \`app.listen(...)\` loops, cache the initialized NestJS HTTP adapter across warm invocations, \`await\` audit/database writes before returning responses, and evict rejected cold-start promises inside \`.catch((err) => { cachedListenerPromise = null; throw err })\`.
`
}

export function buildVerifyBackendArchitectureScript(rawCfg: BackendConfiguration): string {
  const cfg = validateBackendConfiguration(rawCfg)
  const expectedPrismaProvider =
    cfg.database !== 'none' && cfg.database !== 'redis' && cfg.orm === 'prisma' ? PRISMA_PROVIDER_MAP[cfg.database] : null
  const prismaSchemaPath = cfg.monorepo ? 'apps/api/prisma/schema.prisma' : 'prisma/schema.prisma'
  const prismaConfigPath = cfg.monorepo ? 'apps/api/prisma.config.ts' : 'prisma.config.ts'
  const prismaMigrationLockPath = cfg.monorepo
    ? 'apps/api/prisma/migrations/migration_lock.toml'
    : 'prisma/migrations/migration_lock.toml'
  const apiSrcPath = cfg.monorepo ? 'apps/api/src' : 'src'
  const vercelJsonPath = cfg.monorepo ? 'apps/api/vercel.json' : 'vercel.json'
  const mauJsonPath = cfg.monorepo ? 'apps/api/mau.json' : 'mau.json'

  return `import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LOCKED_BACKEND = ${JSON.stringify({
    ...cfg,
    expectedPrismaProvider,
    prismaSchemaPath,
    prismaConfigPath,
    prismaMigrationLockPath,
    apiSrcPath,
    vercelJsonPath,
    mauJsonPath
  })};

const errors = [];

function fail(msg) {
  errors.push(msg);
}

function collectTsFiles(dirPath) {
  const out = [];
  if (!existsSync(dirPath)) return out;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "generated") {
      continue;
    }
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

if (!existsSync(join(ROOT_DIR, "eggy/BACKEND_ARCHITECTURE.md"))) {
  fail("Missing required eggy/BACKEND_ARCHITECTURE.md.");
}

for (const lockName of ["package-lock.json", "yarn.lock", "apps/api/package-lock.json"]) {
  if (existsSync(join(ROOT_DIR, lockName))) {
    fail(\`\${lockName}: forbidden lockfile; use pnpm exclusively.\`);
  }
}

if (LOCKED_BACKEND.monorepo) {
  const wsPath = join(ROOT_DIR, "pnpm-workspace.yaml");
  if (!existsSync(wsPath)) {
    fail("Missing required pnpm-workspace.yaml for monorepo backend.");
  }
}

const nestCliPath = join(ROOT_DIR, "nest-cli.json");
if (!existsSync(nestCliPath)) {
  fail("Missing required nest-cli.json.");
} else {
  const nestCli = JSON.parse(readFileSync(nestCliPath, "utf8"));
  if (LOCKED_BACKEND.monorepo && nestCli.monorepo !== true) {
    fail("nest-cli.json: 'monorepo' must be true.");
  }
}

if (LOCKED_BACKEND.expectedPrismaProvider) {
  const schemaFull = join(ROOT_DIR, LOCKED_BACKEND.prismaSchemaPath);
  if (!existsSync(schemaFull)) {
    fail(\`Missing required Prisma schema at \${LOCKED_BACKEND.prismaSchemaPath}.\`);
  } else {
    const schemaTxt = readFileSync(schemaFull, "utf8");
    if (!schemaTxt.includes(\`provider = "\${LOCKED_BACKEND.expectedPrismaProvider}"\`)) {
      fail(\`\${LOCKED_BACKEND.prismaSchemaPath}: datasource provider must be "\${LOCKED_BACKEND.expectedPrismaProvider}".\`);
    }
  }
  const cfgFull = join(ROOT_DIR, LOCKED_BACKEND.prismaConfigPath);
  if (!existsSync(cfgFull)) {
    fail(\`Missing required Prisma config at \${LOCKED_BACKEND.prismaConfigPath}.\`);
  } else if (LOCKED_BACKEND.databaseProvider === "supabase" || LOCKED_BACKEND.databaseProvider === "neon") {
    const cfgTxt = readFileSync(cfgFull, "utf8");
    if (!cfgTxt.includes("DIRECT_URL") || !cfgTxt.includes("DATABASE_URL")) {
      fail(\`\${LOCKED_BACKEND.prismaConfigPath}: \${LOCKED_BACKEND.databaseProvider} preset must reference DIRECT_URL and DATABASE_URL.\`);
    }
  }
}

if (LOCKED_BACKEND.deployment === "vercel") {
  const vercelFull = join(ROOT_DIR, LOCKED_BACKEND.vercelJsonPath);
  if (!existsSync(vercelFull)) {
    fail(\`Missing required Vercel deployment config at \${LOCKED_BACKEND.vercelJsonPath}.\`);
  }
} else if (LOCKED_BACKEND.deployment === "mau") {
  for (const reqMauFile of [LOCKED_BACKEND.mauJsonPath, "eggy/NESTJS_MAU_DEPLOYMENT.md"]) {
    if (!existsSync(join(ROOT_DIR, reqMauFile))) {
      fail(\`Missing required NestJS Mau deployment file at \${reqMauFile}.\`);
    }
  }
} else if (LOCKED_BACKEND.deployment === "coolify") {
  for (const reqCoolifyFile of ["Dockerfile", "coolify.compose.yaml", "eggy/COOLIFY_SELF_HOSTING.md"]) {
    if (!existsSync(join(ROOT_DIR, reqCoolifyFile))) {
      fail(\`Missing required Coolify deployment file at \${reqCoolifyFile}.\`);
    }
  }
}

const apiSrcFull = join(ROOT_DIR, LOCKED_BACKEND.apiSrcPath);
if (existsSync(apiSrcFull)) {
  for (const tsFile of collectTsFiles(apiSrcFull)) {
    const relPath = relative(ROOT_DIR, tsFile);
    if (relPath.endsWith(".controller.ts")) {
      const src = readFileSync(tsFile, "utf8");
      if (/@(?:Res|Response)\\(\\s*\\)/.test(src)) {
        fail(\`\${relPath}: raw '@Res()' without '{ passthrough: true }' is forbidden; use '@Res({ passthrough: true })'.\`);
      }
    }
  }

  const bootstrapCandidates = [
    join(apiSrcFull, "app.factory.ts"),
    join(apiSrcFull, "main.ts"),
  ].filter((p) => existsSync(p));
  if (bootstrapCandidates.length > 0) {
    const combinedBootstrap = bootstrapCandidates.map((p) => readFileSync(p, "utf8")).join("\\n");
    if (!combinedBootstrap.includes("ValidationPipe")) {
      fail(\`\${LOCKED_BACKEND.apiSrcPath}: NestJS bootstrap must register global 'ValidationPipe'.\`);
    }
    if (!combinedBootstrap.includes("useGlobalFilters")) {
      fail(\`\${LOCKED_BACKEND.apiSrcPath}: NestJS bootstrap must register a global exception filter via 'useGlobalFilters'.\`);
    }
    if (combinedBootstrap.includes("useBodyParser") && !/bodyParser\\s*:\\s*false/.test(combinedBootstrap)) {
      fail(\`\${LOCKED_BACKEND.apiSrcPath}: must pass 'bodyParser: false' to NestFactory.create when calling 'useBodyParser'.\`);
    }
  }

  const serverlessFull = join(apiSrcFull, "serverless.ts");
  if (existsSync(serverlessFull)) {
    const slsTxt = readFileSync(serverlessFull, "utf8");
    if (!slsTxt.includes(".catch") || !slsTxt.includes("= null")) {
      fail(\`\${LOCKED_BACKEND.apiSrcPath}/serverless.ts: must reset cached cold-start promise to 'null' inside '.catch(...)'.\`);
    }
  }

  const prismaServiceFull = join(apiSrcFull, "prisma/prisma.service.ts");
  if (LOCKED_BACKEND.expectedPrismaProvider && existsSync(prismaServiceFull)) {
    const lockFull = join(ROOT_DIR, LOCKED_BACKEND.prismaMigrationLockPath);
    if (!existsSync(lockFull)) {
      fail(\`Missing required Prisma migration lockfile at \${LOCKED_BACKEND.prismaMigrationLockPath}.\`);
    }
    const prismaSvcTxt = readFileSync(prismaServiceFull, "utf8");
    if (!prismaSvcTxt.includes("$queryRaw")) {
      fail(\`\${LOCKED_BACKEND.apiSrcPath}/prisma/prisma.service.ts: must implement live '$queryRaw' database readiness probe.\`);
    }
    if (!prismaSvcTxt.includes("$transaction")) {
      fail(\`\${LOCKED_BACKEND.apiSrcPath}/prisma/prisma.service.ts: must use atomic '$transaction' for multi-step writes.\`);
    }
  }
}

for (const [docPath, marker] of [
  ["AGENTS.md", "eggy/BACKEND_ARCHITECTURE.md"],
  ["CLAUDE.md", "eggy/BACKEND_ARCHITECTURE.md"],
  ["GEMINI.md", "eggy/BACKEND_ARCHITECTURE.md"],
  [".github/copilot-instructions.md", "eggy/BACKEND_ARCHITECTURE.md"],
]) {
  const full = join(ROOT_DIR, docPath);
  if (existsSync(full)) {
    const txt = readFileSync(full, "utf8");
    if (!txt.includes(marker)) {
      fail(\`\${docPath}: must reference '\${marker}'.\`);
    }
  }
}

if (errors.length > 0) {
  console.error("Backend Architecture preset verification failed:");
  for (const err of errors) {
    console.error(\`  - \${err}\`);
  }
  process.exit(1);
}

console.log(\`Backend Architecture preset (\${LOCKED_BACKEND.framework} + \${LOCKED_BACKEND.packageManager} + \${LOCKED_BACKEND.database}/\${LOCKED_BACKEND.orm}/\${LOCKED_BACKEND.databaseProvider} + \${LOCKED_BACKEND.deployment}) verified cleanly.\`);
`
}

export const BACKOFFICE_STAFF_STORE_ENV_FILES: readonly string[] = [
  '.env',
  '.env.local',
  '.env.development',
  '.env.development.local',
  '.env.production',
  '.env.production.local',
  'apps/backoffice/.env',
  'apps/backoffice/.env.local',
  'apps/backoffice/.env.development',
  'apps/backoffice/.env.development.local',
  'apps/backoffice/.env.production',
  'apps/backoffice/.env.production.local',
] as const

export function isConfiguredStaffStoreOrSidecarPath(
  relPath: string,
  configuredRelPaths: readonly string[]
): boolean {
  const norm = String(relPath || '').replace(/\\/g, '/')
  return configuredRelPaths.some(
    (cfg) => norm === cfg || (norm.startsWith(`${cfg}.`) && !norm.slice(cfg.length + 1).includes('/'))
  )
}

function decodeEscapedDollarOrFail(val: string, sourceLabel: string): string {
  let out = ''
  for (let i = 0; i < val.length; i += 1) {
    if (val[i] === '$') {
      let bs = 0
      while (i - 1 - bs >= 0 && val[i - 1 - bs] === '\\') bs += 1
      if (bs % 2 === 0) {
        throw new GitOpsError(
          `Security check failed: ${sourceLabel} BACKOFFICE_STAFF_STORE_PATH must not contain unescaped '$' variable expansion.`
        )
      }
      out = `${out.slice(0, -1)}$`
      continue
    }
    out += val[i]
  }
  return out.trim()
}

function parseStaffStoreEnvScalar(rawValue: string, sourceLabel: string): string {
  const trimmed = String(rawValue || '').trim()
  if (!trimmed) return ''
  if (/[\r\n]/.test(trimmed) || trimmed[0] === '`') {
    throw new GitOpsError(
      `Security check failed: ${sourceLabel} BACKOFFICE_STAFF_STORE_PATH must be a single-line plain, single-quoted, or double-quoted literal path.`
    )
  }
  if (trimmed[0] === '"') {
    let end = -1
    for (let i = 1; i < trimmed.length; i += 1) {
      if (trimmed[i] === '\\') i += 1
      else if (trimmed[i] === '"') {
        end = i
        break
      }
    }
    const rest = end > 0 ? trimmed.slice(end + 1).trim() : 'unclosed'
    if (end > 0 && (!rest || rest.startsWith('#'))) {
      const inner = trimmed.slice(1, end)
      if (/\\[nr]/.test(inner)) {
        throw new GitOpsError(
          `Security check failed: ${sourceLabel} BACKOFFICE_STAFF_STORE_PATH must not contain newline escape sequences.`
        )
      }
      return decodeEscapedDollarOrFail(inner, sourceLabel)
    }
    return decodeEscapedDollarOrFail(trimmed.replace(/^['"]|['"]$/g, '').trim(), sourceLabel)
  }
  if (trimmed[0] === "'") {
    const idx = trimmed.indexOf("'", 1)
    const after = idx > 0 ? trimmed.slice(idx + 1).trim() : 'unclosed'
    const inner = idx > 0 && (!after || after.startsWith('#')) ? trimmed.slice(1, idx) : trimmed.replace(/^['"]|['"]$/g, '')
    return decodeEscapedDollarOrFail(inner.trim(), sourceLabel)
  }
  const hashMatch = /\s+#/.exec(trimmed)
  const plain = hashMatch ? trimmed.slice(0, hashMatch.index).trim() : trimmed
  return decodeEscapedDollarOrFail(plain, sourceLabel)
}

export function collectConfiguredStaffStoreRelPaths(
  repoRoot: string,
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}
): string[] {
  const getBuiltin = (
    globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }
  ).process?.getBuiltinModule
  if (typeof getBuiltin !== 'function') {
    throw new GitOpsError('collectConfiguredStaffStoreRelPaths requires Node.js >= 24.')
  }
  const fsMod = getBuiltin('node:fs') as typeof import('node:fs')
  const pathMod = getBuiltin('node:path') as typeof import('node:path')
  const resolveReal = (targetPath: string): string => {
    let cur = pathMod.resolve(targetPath)
    const tail: string[] = []
    while (!fsMod.existsSync(cur)) {
      const parent = pathMod.dirname(cur)
      if (parent === cur) break
      tail.unshift(pathMod.basename(cur))
      cur = parent
    }
    const realBase = fsMod.existsSync(cur) ? fsMod.realpathSync(cur) : cur
    return tail.length > 0 ? pathMod.join(realBase, ...tail) : realBase
  }
  const realRoot = resolveReal(repoRoot)
  const relPaths = new Set<string>()
  const addLiteral = (rawVal: string | undefined, decodeOddBs = false): void => {
    const rawTrimmed = String(rawVal || '').trim()
    if (!rawTrimmed) return
    if (/[\r\n]/.test(rawTrimmed)) {
      throw new GitOpsError('Security check failed: BACKOFFICE_STAFF_STORE_PATH must not contain line breaks.')
    }
    const trimmed = decodeOddBs ? rawTrimmed.replace(/((?:^|[^\\])(?:\\\\)*)\\\$/g, '$1$') : rawTrimmed
    const absLex = pathMod.resolve(repoRoot, trimmed)
    for (const cand of [
      pathMod.join(resolveReal(pathMod.dirname(absLex)), pathMod.basename(absLex)),
      resolveReal(absLex),
    ]) {
      const rel = pathMod.relative(realRoot, cand).replace(/\\/g, '/')
      if (rel === '' || rel === '.') {
        throw new GitOpsError('Security check failed: BACKOFFICE_STAFF_STORE_PATH must not resolve to the repository root.')
      }
      if (rel !== '..' && !rel.startsWith('../') && !pathMod.isAbsolute(rel)) relPaths.add(rel)
    }
  }
  addLiteral(env.BACKOFFICE_STAFF_STORE_PATH, false)
  addLiteral(env.BACKOFFICE_STAFF_STORE_PATH, true)
  for (const relEnvFile of BACKOFFICE_STAFF_STORE_ENV_FILES) {
    const envFile = pathMod.join(repoRoot, relEnvFile)
    if (!fsMod.existsSync(envFile)) continue
    const lst = fsMod.lstatSync(envFile)
    if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 1_048_576) {
      throw new GitOpsError(`Security check failed: '${relEnvFile}' must be a regular non-symlink file <= 1 MiB.`)
    }
    for (const line of fsMod.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = /^(?:export\s+)?BACKOFFICE_STAFF_STORE_PATH\s*=\s*(.*)$/.exec(line.trim())
      if (m?.[1] !== undefined) addLiteral(parseStaffStoreEnvScalar(m[1], `'${relEnvFile}'`), false)
    }
  }
  return [...relPaths]
}
