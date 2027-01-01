/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Client-safe 3rd-Party Integrations Catalog for Eggy Studio (/integrations),
 * Operations Studio (/ops), Eggy Configurator (/), and CLI (`eggy vercel`).
 *
 * Covers Vercel + all Vercel ecosystem 3rd-parties (Supabase, Neon, Upstash,
 * Inngest, Trigger.dev, Resend, Sentry, OTel/Axiom, Better Stack, Checkly,
 * Cloudflare Turnstile/R2/DNS, UploadThing, PostHog, Plausible, Polar, Stripe,
 * Lemon Squeezy), Official NestJS Suite (Devtools, Observe, Mau), and GitOps QA.
 */

import {
  INTEGRATION_CATEGORIES,
  INTEGRATION_CONNECTION_STATUSES,
  type IntegrationCategoryId,
  type IntegrationConnectionStatus,
  type SocialIdentityProviderId,
} from './enums/index.js'
import {
  getSocialIdentityProviderDefinition,
  isSocialIdentityProviderId,
} from './oauth-providers.js'

export {
  INTEGRATION_CATEGORIES,
  INTEGRATION_CONNECTION_STATUSES,
  type IntegrationCategoryId,
  type IntegrationConnectionStatus,
}

export const INTEGRATION_CATEGORY_LABELS: Record<IntegrationCategoryId, string> = {
  deployment: 'Deployment & Containers',
  database: 'Serverless Databases',
  nestjs: 'Official NestJS Suite',
  'ai-llm': 'AI & Foundation Models',
  'collab-pm': 'ChatOps & Project Management',
  'cache-queue': 'Redis, Queues & Jobs',
  'realtime-push': 'Realtime & Push Notifications',
  email: 'Transactional & Inbound Email',
  'sms-whatsapp': 'WhatsApp, Telegram & SMS',
  observability: 'Observability & Uptime',
  'security-storage': 'Security, DNS & Storage',
  'analytics-billing-qa': 'Analytics, Billing & QA',
}

export interface IntegrationFieldSpec {
  key: string
  label: string
  placeholder: string
  secret: boolean
  required?: boolean
  vercelTarget?: Array<'production' | 'preview' | 'development'>
  helperText?: string
  tokenUrl?: string
  tokenUrlLabel?: string
  autoProvisioned?: boolean
}

export interface IntegrationProviderSpec {
  id: string
  name: string
  category: IntegrationCategoryId
  costBadge: string
  freeTierSummary: string
  description: string
  docsUrl: string
  dashboardUrl: string
  vercelRecommended: boolean
  includedInScaffolding: boolean
  liveApiSupported: boolean
  fields: IntegrationFieldSpec[]
}

export interface IntegrationConnectionSummary {
  providerId: string
  status: IntegrationConnectionStatus
  enabled: boolean
  installed?: boolean
  configuredKeys: string[]
  maskedValues: Record<string, string>
  source: 'none' | 'env' | 'studio' | 'studio+env'
  liveVerified: boolean
  verificationMessage: string | null
  lastVerifiedAt: string | null
  updatedAt: string | null
}

export interface IntegrationsHubSnapshot {
  providers: Array<{
    spec: IntegrationProviderSpec
    connection: IntegrationConnectionSummary
  }>
  configuredSocialOauthProviders?: SocialIdentityProviderId[]
  stats: {
    totalProviders: number
    connectedCount: number
    verifiedCount: number
    vercelReadyCount: number
  }
}

export interface VercelSyncResultPayload {
  ok: boolean
  projectName: string
  projectId: string | null
  teamId: string | null
  deploymentUrl: string
  vercelDashboardUrl: string
  syncedKeys: string[]
  skippedKeys: string[]
  liveSyncedToVercelApi: boolean
  customDomainAttached: string | null
  cliCommand: string
  maskedEnvPreview: string
  summary: string
}

export const STUDIO_INTEGRATION_CATALOG: readonly IntegrationProviderSpec[] = [
  // 1. DEPLOYMENT & CLOUD
  {
    id: 'vercel',
    name: 'Vercel Serverless & Edge',
    category: 'deployment',
    costBadge: 'Hobby Tier (Default)',
    freeTierSummary: '100 GB bandwidth, automatic Preview PR URLs, Edge network & Serverless Functions',
    description:
      'Primary non-self-hosted deployment platform for Next.js App Router & NestJS Serverless Functions with encrypted env sync.',
    docsUrl: 'https://vercel.com/docs/rest-api',
    dashboardUrl: 'https://vercel.com/account/tokens',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'VERCEL_TOKEN',
        label: 'Vercel Access Token',
        placeholder: 'vcp_...',
        secret: true,
        required: true,
        helperText: 'Create at vercel.com/account/tokens for REST API v10 project & env sync.',
      },
      {
        key: 'VERCEL_PROJECT_ID',
        label: 'Vercel Project Name or ID',
        placeholder: 'prj_... or my-awesome-app',
        secret: false,
        required: false,
      },
      {
        key: 'VERCEL_ORG_ID',
        label: 'Vercel Team / Org ID (Optional)',
        placeholder: 'team_...',
        secret: false,
        required: false,
      },
      {
        key: 'VERCEL_CUSTOM_DOMAIN',
        label: 'Custom Production Domain (Optional)',
        placeholder: 'app.mydomain.com (blank = <project>.vercel.app)',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'nestjs-mau',
    name: 'NestJS Mau (Official Managed AWS)',
    category: 'deployment',
    costBadge: 'Official NestJS Cloud',
    freeTierSummary: 'Zero-ops AWS infrastructure managed officially by the NestJS core team',
    description:
      'Deploy NestJS APIs & microservices directly to official NestJS Mau managed cloud (standalone or hybrid alongside Vercel Web).',
    docsUrl: 'https://docs.nestjs.com/deployment#deployment-with-mau',
    dashboardUrl: 'https://mau.nestjs.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'MAU_API_KEY',
        label: 'NestJS Mau Deployment API Key',
        placeholder: 'mau_...',
        secret: true,
        required: true,
        helperText: 'Used by .github/workflows/mau-deploy.yml (`npx @nestjs/mau deploy`) on main releases.',
      },
      {
        key: 'MAU_PROJECT_ENV',
        label: 'Target Mau Environment',
        placeholder: 'production',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'coolify',
    name: 'Coolify v4 Self-Hosted Control Plane',
    category: 'deployment',
    costBadge: 'OSS Self-Hosted',
    freeTierSummary: 'Zero-Trust VPS deployment with Tailscale, free sslip.io HTTPS & R2 backups',
    description:
      'Optional self-hosted Docker Compose deployment target provisioned via `eggy coolify`.',
    docsUrl: 'https://coolify.io/docs/api-reference',
    dashboardUrl: 'https://coolify.io',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'COOLIFY_URL',
        label: 'Coolify HTTPS Instance URL',
        placeholder: 'https://coolify.mydomain.com',
        secret: false,
        required: true,
      },
      {
        key: 'COOLIFY_API_TOKEN',
        label: 'Coolify REST API Token',
        placeholder: '1|...',
        secret: true,
        required: true,
      },
      {
        key: 'COOLIFY_APP_UUID',
        label: 'Coolify Application UUID',
        placeholder: 'eggy-app-uuid',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'digitalocean',
    name: 'DigitalOcean Droplets API',
    category: 'deployment',
    costBadge: '$200 Free Credits (60 Days)',
    freeTierSummary: '1-token HTTPS REST API v2 auto-provisioning for Ubuntu 24.04 LTS + Coolify v4 Droplets',
    description:
      'Enables automatic brand-new Linux VPS creation & Zero-Trust cloud-init Coolify v4 bootstrap via DigitalOcean REST API v2.',
    docsUrl: 'https://docs.digitalocean.com/reference/api/digitalocean/',
    dashboardUrl: 'https://cloud.digitalocean.com/account/api/tokens',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'DIGITALOCEAN_ACCESS_TOKEN',
        label: 'DigitalOcean Personal Access Token (Read & Write)',
        placeholder: 'dop_v1_...',
        secret: true,
        required: true,
        tokenUrl: 'https://cloud.digitalocean.com/account/api/tokens',
        tokenUrlLabel: 'Open DigitalOcean API Tokens',
        helperText: 'Create a Personal Access Token with Read & Write scope so Eggy can auto-provision your Coolify Droplet.',
      },
    ],
  },
  {
    id: 'hetzner',
    name: 'Hetzner Cloud API',
    category: 'deployment',
    costBadge: '~$4/mo • 4 GB RAM CAX11',
    freeTierSummary: '1-token HTTPS REST API v1 auto-provisioning for ARM64/x86 Ubuntu 24.04 LTS + Coolify v4 Servers',
    description:
      'Enables automatic brand-new Linux VPS creation & Zero-Trust cloud-init Coolify v4 bootstrap via Hetzner Cloud REST API v1.',
    docsUrl: 'https://docs.hetzner.cloud/',
    dashboardUrl: 'https://console.hetzner.cloud/',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'HCLOUD_TOKEN',
        label: 'Hetzner Cloud API Token (Read & Write)',
        placeholder: 'hc_...',
        secret: true,
        required: true,
        tokenUrl: 'https://console.hetzner.cloud/',
        tokenUrlLabel: 'Open Hetzner Cloud Console',
        helperText: 'Open your Hetzner Cloud project -> Security -> API Tokens -> Generate API Token (Read & Write).',
      },
    ],
  },
  {
    id: 'tailscale',
    name: 'Tailscale Zero-Trust Mesh VPN',
    category: 'security-storage',
    costBadge: 'Personal Free (100 Devices)',
    freeTierSummary: 'Zero public SSH ports — private WireGuard mesh & Tailscale SSH for existing Linux VPS provisioning',
    description:
      'Enrolls your existing Linux VPS into a private WireGuard mesh (`tailscale0`) with 0 open public SSH ports so Eggy can install Coolify v4 and mint deployment tokens automatically.',
    docsUrl: 'https://tailscale.com/kb/1085/auth-keys',
    dashboardUrl: 'https://login.tailscale.com/admin/settings/keys',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: false,
    fields: [
      {
        key: 'TAILSCALE_AUTH_KEY',
        label: 'Tailscale Ephemeral / Pre-Authorized Auth Key',
        placeholder: 'tskey-auth-...',
        secret: true,
        required: true,
        tokenUrl: 'https://login.tailscale.com/admin/settings/keys',
        tokenUrlLabel: 'Generate Tailscale Auth Key',
        helperText: 'Generate a Reusable or One-Off Pre-Authorized Auth Key (`tskey-auth-...`) to enroll your VPS without opening public SSH port :22.',
      },
      {
        key: 'TAILSCALE_OAUTH_CLIENT_ID',
        label: 'Tailscale OAuth Client ID (Optional for GitHub Actions)',
        placeholder: 'k123456CNTRL...',
        secret: false,
        required: false,
        tokenUrl: 'https://login.tailscale.com/admin/settings/oauth',
        tokenUrlLabel: 'Open Tailscale OAuth Clients',
      },
      {
        key: 'TAILSCALE_OAUTH_SECRET',
        label: 'Tailscale OAuth Client Secret (Optional for GitHub Actions)',
        placeholder: 'tskey-client-...',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'docker',
    name: 'Docker Hub & Container Registry',
    category: 'deployment',
    costBadge: 'Personal Free Plan',
    freeTierSummary: 'Unlimited public repositories, 1 free private repo & automated OCI container builds',
    description:
      'Authenticates Docker Hub (`hub.docker.com/v2`) & OCI container image publishing in GitHub Actions and multi-cloud deployments.',
    docsUrl: 'https://docs.docker.com/security/for-developers/access-tokens/',
    dashboardUrl: 'https://app.docker.com/settings/personal-access-tokens',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'DOCKERHUB_USERNAME',
        label: 'Docker Hub Username / Namespace',
        placeholder: 'eggysh',
        secret: false,
        required: true,
      },
      {
        key: 'DOCKERHUB_TOKEN',
        label: 'Docker Hub Personal Access Token (PAT)',
        placeholder: 'dckr_pat_...',
        secret: true,
        required: true,
      },
      {
        key: 'DOCKER_REGISTRY',
        label: 'Container Registry Host',
        placeholder: 'docker.io',
        secret: false,
        required: false,
      },
      {
        key: 'DOCKER_IMAGE_NAME',
        label: 'Target OCI Image Name (Optional)',
        placeholder: 'eggysh/my-awesome-app',
        secret: false,
        required: false,
      },
    ],
  },

  // 2. SERVERLESS POSTGRES DATABASES (SUPABASE + NEON)
  {
    id: 'supabase',
    name: 'Supabase PostgreSQL & Supavisor',
    category: 'database',
    costBadge: 'Free Tier (500 MB + Pooler)',
    freeTierSummary: '500 MB Postgres, Supavisor transaction pooler (:6543), Auth & 1 GB Storage',
    description:
      'Serverless-ready PostgreSQL for Vercel with Supavisor port 6543 runtime pooling (`max: 1`) and direct port 5432 Prisma migrations.',
    docsUrl: 'https://supabase.com/docs/guides/database/connecting-to-postgres',
    dashboardUrl: 'https://supabase.com/dashboard/account/tokens',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'SUPABASE_ACCESS_TOKEN',
        label: 'Supabase Personal Access Token (Management API)',
        placeholder: 'sbp_...',
        secret: true,
        required: false,
        helperText: 'Optional: verifies project ref & region live via api.supabase.com/v1/projects.',
      },
      {
        key: 'SUPABASE_PROJECT_REF',
        label: 'Supabase Project Ref',
        placeholder: 'abcdefghijklmnopqrst',
        secret: false,
        required: false,
      },
      {
        key: 'DATABASE_URL',
        label: 'Pooled Supavisor DATABASE_URL (:6543)',
        placeholder:
          'postgresql://postgres.[REF]:[PASS]@aws-0-[REGION].pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1',
        secret: true,
        required: true,
      },
      {
        key: 'DIRECT_URL',
        label: 'Direct Migration DIRECT_URL (:5432)',
        placeholder: 'postgresql://postgres.[REF]:[PASS]@db.[REF].supabase.co:5432/postgres',
        secret: true,
        required: false,
      },
      {
        key: 'NEXT_PUBLIC_SUPABASE_URL',
        label: 'Supabase Project HTTPS URL',
        placeholder: 'https://[REF].supabase.co',
        secret: false,
        required: false,
      },
      {
        key: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
        label: 'Supabase Public Anon Key',
        placeholder: 'eyJhbGciOi...',
        secret: false,
        required: false,
      },
      {
        key: 'SUPABASE_SERVICE_ROLE_KEY',
        label: 'Supabase Service Role Key (Server Only)',
        placeholder: 'eyJhbGciOi...',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'neon',
    name: 'Neon Serverless PostgreSQL',
    category: 'database',
    costBadge: 'Free Tier (0.5 GB + Branching)',
    freeTierSummary: 'Scale-to-zero Serverless Postgres, PgBouncer `-pooler` endpoints & instant PR DB branches',
    description:
      'First-class Vercel Serverless Postgres alternative with instant copy-on-write database branches for Preview deployments.',
    docsUrl: 'https://neon.tech/docs/connect/connect-pooling',
    dashboardUrl: 'https://console.neon.tech/app/settings/api-keys',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'NEON_API_KEY',
        label: 'Neon API Key (Management API v2)',
        placeholder: 'napi_...',
        secret: true,
        required: false,
        helperText: 'Optional: verifies or resolves Neon projects & branches via console.neon.tech/api/v2.',
      },
      {
        key: 'NEON_PROJECT_ID',
        label: 'Neon Project ID',
        placeholder: 'cool-meadow-123456',
        secret: false,
        required: false,
      },
      {
        key: 'DATABASE_URL',
        label: 'Pooled Neon DATABASE_URL (-pooler)',
        placeholder:
          'postgresql://neondb_owner:[PASS]@ep-example-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require',
        secret: true,
        required: true,
      },
      {
        key: 'DIRECT_URL',
        label: 'Direct Unpooled Neon DIRECT_URL',
        placeholder:
          'postgresql://neondb_owner:[PASS]@ep-example.us-east-2.aws.neon.tech/neondb?sslmode=require',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'mongodb-atlas',
    name: 'MongoDB Atlas Cloud Database',
    category: 'database',
    costBadge: 'Free Forever (M0 Cluster)',
    freeTierSummary: '512 MB M0 shared cluster on AWS/GCP/Azure, Atlas Search, Vector Search & Prisma/Mongoose',
    description:
      'Managed serverless-ready MongoDB Atlas cluster (`mongodb+srv://`) for Vercel & NestJS backends using Prisma or Mongoose.',
    docsUrl: 'https://www.mongodb.com/docs/atlas/driver-connection/',
    dashboardUrl: 'https://cloud.mongodb.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'DATABASE_URL',
        label: 'MongoDB Atlas SRV Connection String',
        placeholder:
          'mongodb+srv://app_user:[PASSWORD]@cluster0.abcde.mongodb.net/app?retryWrites=true&w=majority',
        secret: true,
        required: true,
      },
      {
        key: 'MONGODB_ATLAS_PROJECT_ID',
        label: 'Atlas Project / Group ID (Optional)',
        placeholder: '65f0...',
        secret: false,
        required: false,
      },
      {
        key: 'MONGODB_ATLAS_PUBLIC_KEY',
        label: 'Atlas Admin API Public Key (Optional)',
        placeholder: 'abcdefgh',
        secret: false,
        required: false,
      },
      {
        key: 'MONGODB_ATLAS_PRIVATE_KEY',
        label: 'Atlas Admin API Private Key (Optional)',
        placeholder: '00000000-0000-0000-0000-000000000000',
        secret: true,
        required: false,
      },
    ],
  },

  // 3. OFFICIAL NESTJS ECOSYSTEM SUITE (DEVTOOLS + OBSERVE)
  {
    id: 'nestjs-devtools',
    name: 'NestJS Devtools',
    category: 'nestjs',
    costBadge: 'Official NestJS Graph & Sandbox',
    freeTierSummary: 'Visual DI Module/Provider Graph, Interactive Playground & CI Graph Diffs',
    description:
      'Integrates `@nestjs/devtools-integration` (`snapshot: true`) for live Dependency Injection graph inspection and interactive debugging.',
    docsUrl: 'https://docs.nestjs.com/devtools/overview',
    dashboardUrl: 'https://devtools.nestjs.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'NESTJS_DEVTOOLS_ENABLED',
        label: 'Enable NestJS Devtools Snapshot',
        placeholder: 'true',
        secret: false,
        required: true,
      },
      {
        key: 'NESTJS_DEVTOOLS_PORT',
        label: 'Local Devtools Inspector Port',
        placeholder: '8000',
        secret: false,
        required: false,
      },
      {
        key: 'NESTJS_DEVTOOLS_API_KEY',
        label: 'NestJS Devtools Cloud CI API Key (Optional)',
        placeholder: 'ndev_...',
        secret: true,
        required: false,
        helperText: 'Publishes CI/CD graph previews and route audit snapshots to devtools.nestjs.com.',
      },
    ],
  },
  {
    id: 'nestjs-observe',
    name: 'NestJS Observe',
    category: 'nestjs',
    costBadge: 'Official NestJS Observability',
    freeTierSummary: 'DI bootstrap profiling, slow-route diagnostics & W3C traceparent correlation',
    description:
      'Correlates NestJS controller/provider execution timings and DI bootstrap diagnostics with Sentry & OpenTelemetry.',
    docsUrl: 'https://docs.nestjs.com/devtools/ci-cd-integration',
    dashboardUrl: 'https://devtools.nestjs.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'NESTJS_OBSERVE_ENABLED',
        label: 'Enable NestJS Observe Runtime Diagnostics',
        placeholder: 'true',
        secret: false,
        required: true,
      },
      {
        key: 'NESTJS_DEVTOOLS_API_KEY',
        label: 'NestJS Observe / Devtools API Key',
        placeholder: 'ndev_...',
        secret: true,
        required: false,
      },
      {
        key: 'NESTJS_OBSERVE_SLOW_THRESHOLD_MS',
        label: 'Slow Route Span Threshold (ms)',
        placeholder: '250',
        secret: false,
        required: false,
      },
    ],
  },

  // 3B. AI & FOUNDATION MODELS (GEMINI, CLAUDE, CHATGPT)
  {
    id: 'gemini',
    name: 'Google Gemini API (Gemini 4)',
    category: 'ai-llm',
    costBadge: 'Free Tier (Google AI Studio)',
    freeTierSummary: '1M-token context Gemini 4 Hydrogen / Neon / Carbon / Argon & Interactions API v1',
    description:
      'Official Google Gemini Interactions API v1 (`@google/genai` >= 3.5.0, default `gemini-4-hydrogen`) for multimodal AI, structured decisions & agents.',
    docsUrl: 'https://ai.google.dev/gemini-api/docs',
    dashboardUrl: 'https://aistudio.google.com/apikey',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'GEMINI_API_KEY',
        label: 'Google Gemini API Key',
        placeholder: 'AIzaSy...',
        secret: true,
        required: true,
        helperText: 'Verified via x-goog-api-key header (never exposed in query URLs).',
      },
      {
        key: 'GEMINI_MODEL',
        label: 'Default Gemini Model',
        placeholder: 'gemini-4-hydrogen',
        secret: false,
        required: false,
        helperText: 'Recommended: gemini-4-hydrogen, gemini-4-neon, gemini-4-carbon, gemini-4-argon, or gemini-3.5-flash-lite.',
      },
    ],
  },
  {
    id: 'claude',
    name: 'Anthropic Claude API',
    category: 'ai-llm',
    costBadge: 'Usage-Based (Claude 4.6)',
    freeTierSummary: '200K–1M context frontier coding, tool use & prompt caching via Messages API',
    description:
      'Integrates Anthropic Claude (`claude-sonnet-4-6` / `claude-opus-4-6`) into Vercel Next.js & NestJS backends.',
    docsUrl: 'https://docs.anthropic.com/en/api/messages',
    dashboardUrl: 'https://console.anthropic.com/settings/keys',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'ANTHROPIC_API_KEY',
        label: 'Anthropic API Key',
        placeholder: 'sk-ant-api03-...',
        secret: true,
        required: true,
      },
      {
        key: 'ANTHROPIC_MODEL',
        label: 'Default Claude Model',
        placeholder: 'claude-sonnet-4-6',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'chatgpt',
    name: 'OpenAI ChatGPT & Responses API',
    category: 'ai-llm',
    costBadge: 'Usage-Based (OpenAI Platform)',
    freeTierSummary: 'Responses API, Structured Outputs, Realtime audio & built-in web/file tools',
    description:
      'Connects OpenAI GPT models (`gpt-4.1-mini` / `gpt-4o`) with zero-token-cost `/v1/models` live credential verification.',
    docsUrl: 'https://platform.openai.com/docs/api-reference/responses',
    dashboardUrl: 'https://platform.openai.com/api-keys',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'OPENAI_API_KEY',
        label: 'OpenAI Secret API Key',
        placeholder: 'sk-proj-...',
        secret: true,
        required: true,
      },
      {
        key: 'OPENAI_MODEL',
        label: 'Default OpenAI Model',
        placeholder: 'gpt-4.1-mini',
        secret: false,
        required: false,
      },
      {
        key: 'OPENAI_ORG_ID',
        label: 'OpenAI Organization ID (Optional)',
        placeholder: 'org-...',
        secret: false,
        required: false,
      },
    ],
  },

  // 3C. TEAM CHATOPS & PROJECT MANAGEMENT (SLACK, DISCORD, LINEAR, NOTION, CLICKUP, JIRA)
  {
    id: 'slack',
    name: 'Slack Bot & Incoming Webhooks',
    category: 'collab-pm',
    costBadge: 'Free Slack Plan',
    freeTierSummary: 'Real-time release/incident notifications, slash commands & v0 HMAC request verification',
    description:
      'Connects Slack Web API (`auth.test` / `chat.postMessage`), Incoming Webhooks, and constant-time `X-Slack-Signature` HMAC verification.',
    docsUrl: 'https://api.slack.com/messaging/webhooks',
    dashboardUrl: 'https://api.slack.com/apps',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'SLACK_BOT_TOKEN',
        label: 'Slack Bot User OAuth Token',
        placeholder: 'xoxb-...',
        secret: true,
        required: false,
        helperText: 'Provide SLACK_BOT_TOKEN (live verified via slack.com/api/auth.test) and/or SLACK_WEBHOOK_URL.',
      },
      {
        key: 'SLACK_WEBHOOK_URL',
        label: 'Slack Incoming Webhook URL',
        placeholder: 'https://hooks.slack.com/services/T.../B.../...',
        secret: true,
        required: false,
      },
      {
        key: 'SLACK_SIGNING_SECRET',
        label: 'Slack App Signing Secret (Optional)',
        placeholder: '32-char hex signing secret',
        secret: true,
        required: false,
      },
      {
        key: 'SLACK_DEFAULT_CHANNEL',
        label: 'Default Channel (Optional)',
        placeholder: '#deployments',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'discord',
    name: 'Discord Bot v10 & Webhooks',
    category: 'collab-pm',
    costBadge: 'Free Forever',
    freeTierSummary: 'Instant deployment/error alerts, community webhooks & Ed25519 slash-command interactions',
    description:
      'Verifies Discord Bot tokens (`discord.com/api/v10/users/@me`) and Discord channel webhooks without sending spam test messages.',
    docsUrl: 'https://discord.com/developers/docs/resources/webhook',
    dashboardUrl: 'https://discord.com/developers/applications',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'DISCORD_WEBHOOK_URL',
        label: 'Discord Channel Webhook URL',
        placeholder: 'https://discord.com/api/webhooks/123456789/...',
        secret: true,
        required: false,
      },
      {
        key: 'DISCORD_BOT_TOKEN',
        label: 'Discord Bot Token (Optional)',
        placeholder: 'MTIzNDU2...',
        secret: true,
        required: false,
      },
      {
        key: 'DISCORD_PUBLIC_KEY',
        label: 'Discord Interactions Ed25519 Public Key (Optional)',
        placeholder: '64-char hex public key',
        secret: false,
        required: false,
      },
      {
        key: 'DISCORD_APPLICATION_ID',
        label: 'Discord Application ID (Optional)',
        placeholder: '123456789012345678',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'linear',
    name: 'Linear App (Issues & GitOps Sync)',
    category: 'collab-pm',
    costBadge: 'Free Plan',
    freeTierSummary: 'GraphQL Issue automation, PR/branch linking & signed Linear webhook sync',
    description:
      'Synchronizes customer bug reports, Sentry exceptions, and Eggy GitOps workflows with Linear GraphQL API.',
    docsUrl: 'https://developers.linear.app/docs/graphql/working-with-the-graphql-api',
    dashboardUrl: 'https://linear.app/settings/api',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'LINEAR_API_KEY',
        label: 'Linear Personal / Workspace API Key',
        placeholder: 'lin_api_...',
        secret: true,
        required: true,
      },
      {
        key: 'LINEAR_TEAM_KEY',
        label: 'Default Linear Team Key (Optional)',
        placeholder: 'ENG',
        secret: false,
        required: false,
      },
      {
        key: 'LINEAR_WEBHOOK_SECRET',
        label: 'Linear Webhook Signing Secret (Optional)',
        placeholder: 'lin_wh_...',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'notion',
    name: 'Notion API (Docs & Databases)',
    category: 'collab-pm',
    costBadge: 'Free Plan',
    freeTierSummary: 'REST API 2022-06-28 for syncing changelogs, CRM records, roadmaps & knowledge bases',
    description:
      'Connects internal Notion integrations (`api.notion.com/v1`) to read and write structured Notion Databases and pages.',
    docsUrl: 'https://developers.notion.com/reference/intro',
    dashboardUrl: 'https://www.notion.so/profile/integrations',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'NOTION_API_KEY',
        label: 'Notion Internal Integration Secret',
        placeholder: 'ntn_... or secret_...',
        secret: true,
        required: true,
      },
      {
        key: 'NOTION_DATABASE_ID',
        label: 'Default Notion Database ID (Optional)',
        placeholder: '32-char hex database id',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'clickup',
    name: 'ClickUp Tasks & Sprints API',
    category: 'collab-pm',
    costBadge: 'Free Forever Plan',
    freeTierSummary: 'Unlimited tasks, sprint lists & ClickUp REST API v2 webhook automation',
    description:
      'Automates ClickUp task creation, release notes tracking, and sprint status sync via `api.clickup.com/api/v2`.',
    docsUrl: 'https://developer.clickup.com/docs/authentication',
    dashboardUrl: 'https://app.clickup.com/settings/apps',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'CLICKUP_API_TOKEN',
        label: 'ClickUp Personal API Token',
        placeholder: 'pk_...',
        secret: true,
        required: true,
      },
      {
        key: 'CLICKUP_LIST_ID',
        label: 'Default ClickUp List ID (Optional)',
        placeholder: '901234567',
        secret: false,
        required: false,
      },
      {
        key: 'CLICKUP_WEBHOOK_SECRET',
        label: 'ClickUp Webhook Secret (Optional)',
        placeholder: 'wh_secret_...',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'jira',
    name: 'Jira Cloud (Atlassian REST API v3)',
    category: 'collab-pm',
    costBadge: 'Free up to 10 Users',
    freeTierSummary: 'Enterprise Agile issue tracking, JQL search & automated release ticket transitions',
    description:
      'Connects Atlassian Jira Cloud (`<org>.atlassian.net/rest/api/3`) with Basic API token verification and project key binding.',
    docsUrl: 'https://developer.atlassian.com/cloud/jira/platform/rest/v3/intro/',
    dashboardUrl: 'https://id.atlassian.com/manage-profile/security/api-tokens',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'JIRA_SITE_URL',
        label: 'Jira Cloud Site HTTPS URL',
        placeholder: 'https://your-org.atlassian.net',
        secret: false,
        required: true,
      },
      {
        key: 'JIRA_USER_EMAIL',
        label: 'Atlassian Account Email',
        placeholder: 'dev@example.com',
        secret: false,
        required: true,
      },
      {
        key: 'JIRA_API_TOKEN',
        label: 'Atlassian Jira API Token',
        placeholder: 'ATATT3xFfGF0...',
        secret: true,
        required: true,
      },
      {
        key: 'JIRA_PROJECT_KEY',
        label: 'Default Jira Project Key (Optional)',
        placeholder: 'ENG',
        secret: false,
        required: false,
      },
    ],
  },

  // 4. REDIS, QUEUES & WORKFLOWS
  {
    id: 'upstash-redis',
    name: 'Upstash Serverless Redis',
    category: 'cache-queue',
    costBadge: 'Free Tier (10,000 cmd/day)',
    freeTierSummary: 'HTTP REST Redis ideal for Vercel Edge/Serverless sliding-window rate limits & anti-replay',
    description:
      'Zero-TCP-connection-pool serverless Redis over HTTPS powering Eggy rate limiting, OAuth state locks, and webhook deduplication.',
    docsUrl: 'https://upstash.com/docs/redis/overall/getstarted',
    dashboardUrl: 'https://console.upstash.com/redis',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'UPSTASH_REDIS_REST_URL',
        label: 'Upstash Redis REST URL',
        placeholder: 'https://example.upstash.io',
        secret: false,
        required: true,
      },
      {
        key: 'UPSTASH_REDIS_REST_TOKEN',
        label: 'Upstash Redis REST Token',
        placeholder: 'AX...',
        secret: true,
        required: true,
      },
    ],
  },
  {
    id: 'upstash-qstash',
    name: 'Upstash QStash HTTP Queue & Cron',
    category: 'cache-queue',
    costBadge: 'Free Tier (500 msg/day)',
    freeTierSummary: 'Serverless HTTP message queue, automatic exponential retries & cron schedules for Vercel',
    description:
      'Delivers signed durable background webhooks and scheduled cron tasks to Vercel Serverless routes without worker servers.',
    docsUrl: 'https://upstash.com/docs/qstash/overall/getstarted',
    dashboardUrl: 'https://console.upstash.com/qstash',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'QSTASH_TOKEN',
        label: 'QStash API Token',
        placeholder: 'eyJVc2VySUQi...',
        secret: true,
        required: true,
      },
      {
        key: 'QSTASH_CURRENT_SIGNING_KEY',
        label: 'QStash Current Signing Key',
        placeholder: 'sig_...',
        secret: true,
        required: false,
      },
      {
        key: 'QSTASH_NEXT_SIGNING_KEY',
        label: 'QStash Next Signing Key',
        placeholder: 'sig_...',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'inngest',
    name: 'Inngest Durable Workflows',
    category: 'cache-queue',
    costBadge: 'Free Tier (50,000 runs/mo)',
    freeTierSummary: 'Multi-step durable background functions, sleeps & retries natively on Vercel',
    description:
      'Default Eggy fullstack background workflow engine executing reliable multi-step jobs outside Vercel HTTP request timeouts.',
    docsUrl: 'https://www.inngest.com/docs/deploy/vercel',
    dashboardUrl: 'https://app.inngest.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'INNGEST_EVENT_KEY',
        label: 'Inngest Event Key',
        placeholder: 'evt_...',
        secret: true,
        required: true,
      },
      {
        key: 'INNGEST_SIGNING_KEY',
        label: 'Inngest Signing Key',
        placeholder: 'signkey-prod-...',
        secret: true,
        required: true,
      },
    ],
  },
  {
    id: 'triggerdev',
    name: 'Trigger.dev v3 Background Jobs',
    category: 'cache-queue',
    costBadge: 'Free Developer Tier',
    freeTierSummary: 'Long-running AI & compute tasks with zero serverless execution timeout limits',
    description:
      'Runs heavy AI/media/data pipelines asynchronously alongside Vercel frontends and NestJS APIs.',
    docsUrl: 'https://trigger.dev/docs',
    dashboardUrl: 'https://cloud.trigger.dev',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'TRIGGER_SECRET_KEY',
        label: 'Trigger.dev Secret Key',
        placeholder: 'tr_prod_... or tr_dev_...',
        secret: true,
        required: true,
      },
      {
        key: 'TRIGGER_PROJECT_REF',
        label: 'Trigger.dev Project Ref (Optional)',
        placeholder: 'proj_...',
        secret: false,
        required: false,
      },
    ],
  },

  // 5. TRANSACTIONAL & INBOUND EMAIL
  {
    id: 'resend',
    name: 'Resend Email + Svix Inbound',
    category: 'email',
    costBadge: 'Free Tier (3,000/mo, 100/day)',
    freeTierSummary: 'Instant onboarding@resend.dev pre-domain sandbox + constant-time Svix inbound webhooks',
    description:
      'Handles transactional auth/verification emails with Idempotency-Key and verified Svix `whsec_` webhook ingestion.',
    docsUrl: 'https://resend.com/docs/send-with-nextjs',
    dashboardUrl: 'https://resend.com/api-keys',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'RESEND_API_KEY',
        label: 'Resend API Key',
        placeholder: 're_...',
        secret: true,
        required: true,
      },
      {
        key: 'RESEND_FROM_EMAIL',
        label: 'Sender From Address',
        placeholder: 'Eggy <onboarding@resend.dev>',
        secret: false,
        required: false,
        helperText: 'Leave as onboarding@resend.dev if you do not have a custom domain yet.',
      },
      {
        key: 'RESEND_WEBHOOK_SECRET',
        label: 'Svix Inbound/Delivery Webhook Secret',
        placeholder: 'whsec_...',
        secret: true,
        required: false,
      },
      {
        key: 'RESEND_REPLY_TO_EMAIL',
        label: 'Reply-To Email (Optional)',
        placeholder: 'support@example.com',
        secret: false,
        required: false,
      },
    ],
  },

  // 6. OBSERVABILITY & UPTIME
  {
    id: 'sentry',
    name: 'Sentry Error Monitoring (Envelope v7)',
    category: 'observability',
    costBadge: 'Developer Free (5,000 errors/mo)',
    freeTierSummary: 'Zero-PII scrubbed exception tracking (`sendDefaultPii: false`) + W3C trace correlation',
    description:
      'Built-in zero-bloat Sentry Envelope v7 client scrubbing tokens, PEM keys, and PII before transmission.',
    docsUrl: 'https://docs.sentry.io/platforms/javascript/guides/nextjs/',
    dashboardUrl: 'https://sentry.io/settings/projects/',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'SENTRY_DSN',
        label: 'Sentry Server DSN',
        placeholder: 'https://<publicKey>@o0.ingest.sentry.io/<projectId>',
        secret: false,
        required: true,
      },
      {
        key: 'NEXT_PUBLIC_SENTRY_DSN',
        label: 'Next.js Client DSN (Optional)',
        placeholder: 'https://<publicKey>@o0.ingest.sentry.io/<projectId>',
        secret: false,
        required: false,
      },
      {
        key: 'SENTRY_AUTH_TOKEN',
        label: 'Sentry Auth Token (Source Maps / API Verify)',
        placeholder: 'sntrys_...',
        secret: true,
        required: false,
      },
      {
        key: 'SENTRY_ENVIRONMENT',
        label: 'Environment Label',
        placeholder: 'production',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'opentelemetry',
    name: 'OpenTelemetry OTLP (Axiom / Grafana)',
    category: 'observability',
    costBadge: 'Free Tier (Axiom 500 GB/mo)',
    freeTierSummary: 'Vendor-neutral W3C `traceparent` distributed tracing across Vercel Next.js & NestJS',
    description:
      'Exports structured spans and NestJS Observe diagnostics to Axiom (500 GB/mo Free), Grafana Cloud, or Honeycomb.',
    docsUrl: 'https://vercel.com/docs/observability/otel-overview',
    dashboardUrl: 'https://app.axiom.co',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'OTEL_EXPORTER_OTLP_ENDPOINT',
        label: 'OTLP HTTPS Collector Endpoint',
        placeholder: 'https://api.axiom.co/v1/traces',
        secret: false,
        required: true,
      },
      {
        key: 'OTEL_EXPORTER_OTLP_HEADERS',
        label: 'OTLP Authorization Headers',
        placeholder: 'Authorization=Bearer xaat-...,X-Axiom-Dataset=eggy-prod',
        secret: true,
        required: false,
      },
      {
        key: 'OTEL_SERVICE_NAME',
        label: 'OTel Service Name',
        placeholder: 'eggy-app',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'betterstack',
    name: 'Better Stack Uptime & Status Page',
    category: 'observability',
    costBadge: 'Free Tier (10 Monitors)',
    freeTierSummary: '3-minute multi-region `/api/health` checks + free hosted `status.<domain>` page',
    description:
      'Automatically monitors your Vercel `/api/health` endpoint and powers live status badges.',
    docsUrl: 'https://betterstack.com/docs/uptime/api/getting-started/',
    dashboardUrl: 'https://uptime.betterstack.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'BETTERSTACK_API_KEY',
        label: 'Better Stack Uptime API Token',
        placeholder: 'bs_...',
        secret: true,
        required: false,
        helperText: 'Enables automatic `/api/health` monitor provisioning from `eggy vercel`.',
      },
      {
        key: 'BETTERSTACK_STATUS_PAGE_URL',
        label: 'Public Status Page URL',
        placeholder: 'https://status.mydomain.com',
        secret: false,
        required: false,
      },
      {
        key: 'BETTERSTACK_HEARTBEAT_URL',
        label: 'Heartbeat Cron URL (Optional)',
        placeholder: 'https://uptime.betterstack.com/api/v1/heartbeat/...',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'checkly',
    name: 'Checkly Synthetic Monitoring',
    category: 'observability',
    costBadge: 'Free Developer Plan',
    freeTierSummary: 'Playwright-powered synthetic browser & API checks on every Vercel deployment',
    description:
      'Runs scheduled multi-region Playwright & API assertions against Vercel Preview and Production URLs.',
    docsUrl: 'https://www.checklyhq.com/docs/integrations/vercel/',
    dashboardUrl: 'https://app.checklyhq.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'CHECKLY_API_KEY',
        label: 'Checkly User API Key',
        placeholder: 'cu_...',
        secret: true,
        required: true,
      },
      {
        key: 'CHECKLY_ACCOUNT_ID',
        label: 'Checkly Account UUID',
        placeholder: '00000000-0000-0000-0000-000000000000',
        secret: false,
        required: true,
      },
    ],
  },

  // 7. SECURITY, DNS & OBJECT STORAGE
  {
    id: 'turnstile',
    name: 'Cloudflare Turnstile Anti-Bot',
    category: 'security-storage',
    costBadge: 'Free Unlimited Assessments',
    freeTierSummary: 'Privacy-preserving invisible bot protection on signup, login & forgot-password',
    description:
      'Protects authentication and public mutation endpoints on Vercel without frustrating visual CAPTCHAs.',
    docsUrl: 'https://developers.cloudflare.com/turnstile/',
    dashboardUrl: 'https://dash.cloudflare.com/?to=/:account/turnstile',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'NEXT_PUBLIC_TURNSTILE_SITE_KEY',
        label: 'Turnstile Site Key',
        placeholder: '0x4AAAAAAA...',
        secret: false,
        required: true,
        tokenUrl: 'https://dash.cloudflare.com/?to=/:account/turnstile',
        tokenUrlLabel: 'Open Turnstile Dashboard',
      },
      {
        key: 'TURNSTILE_SECRET_KEY',
        label: 'Turnstile Secret Key',
        placeholder: '0x4AAAAAAA...',
        secret: true,
        required: true,
        tokenUrl: 'https://dash.cloudflare.com/?to=/:account/turnstile',
        tokenUrlLabel: 'Open Turnstile Dashboard',
      },
    ],
  },
  {
    id: 'cloudflare-r2',
    name: 'Cloudflare R2 Object Storage',
    category: 'security-storage',
    costBadge: 'Free Tier (10 GB/mo + Zero Egress)',
    freeTierSummary: 'S3-compatible media/file storage with zero egress bandwidth fees forever',
    description:
      'Uses Eggy pure-crypto AWS Signature V4 presigned URLs so large uploads bypass Vercel 4.5 MB serverless body limits.',
    docsUrl: 'https://developers.cloudflare.com/r2/',
    dashboardUrl: 'https://dash.cloudflare.com/?to=/:account/r2/overview',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'R2_ACCOUNT_ID',
        label: 'Cloudflare Account ID',
        placeholder: '32-char hex account id',
        secret: false,
        required: true,
      },
      {
        key: 'R2_ACCESS_KEY_ID',
        label: 'R2 S3 Access Key ID',
        placeholder: 'access_key_id',
        secret: true,
        required: true,
      },
      {
        key: 'R2_SECRET_ACCESS_KEY',
        label: 'R2 S3 Secret Access Key',
        placeholder: 'secret_access_key',
        secret: true,
        required: true,
      },
      {
        key: 'R2_BUCKET_NAME',
        label: 'R2 Bucket Name',
        placeholder: 'my-app-uploads',
        secret: false,
        required: true,
      },
    ],
  },
  {
    id: 'cloudflare-dns',
    name: 'Cloudflare Zone DNS (Custom Domains)',
    category: 'security-storage',
    costBadge: 'Free Anycast DNS',
    freeTierSummary: 'Automated CNAME (`cname.vercel-dns.com`) & TXT domain verification for Vercel',
    description:
      'Automatically binds your custom domain DNS records to Vercel when running `eggy vercel --user-domain`.',
    docsUrl: 'https://developers.cloudflare.com/api/',
    dashboardUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    vercelRecommended: true,
    includedInScaffolding: false,
    liveApiSupported: true,
    fields: [
      {
        key: 'CLOUDFLARE_API_TOKEN',
        label: 'Cloudflare Zone DNS API Token',
        placeholder: 'cf_...',
        secret: true,
        required: true,
      },
      {
        key: 'CLOUDFLARE_ZONE_ID',
        label: 'Cloudflare Zone ID (Optional — auto-detected)',
        placeholder: '32-char zone id',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'supabase-storage',
    name: 'Supabase Storage (RLS Buckets)',
    category: 'security-storage',
    costBadge: 'Free Tier (1 GB + CDN)',
    freeTierSummary: 'Row-Level Security integrated file buckets sharing your Supabase project',
    description:
      'Alternative object storage option tightly integrated with Supabase PostgreSQL RLS policies.',
    docsUrl: 'https://supabase.com/docs/guides/storage',
    dashboardUrl: 'https://supabase.com/dashboard',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'NEXT_PUBLIC_SUPABASE_URL',
        label: 'Supabase Project URL',
        placeholder: 'https://[REF].supabase.co',
        secret: false,
        required: true,
      },
      {
        key: 'SUPABASE_SERVICE_ROLE_KEY',
        label: 'Supabase Service Role Key',
        placeholder: 'eyJhbGciOi...',
        secret: true,
        required: true,
      },
      {
        key: 'SUPABASE_STORAGE_BUCKET',
        label: 'Default Storage Bucket Name',
        placeholder: 'avatars',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'uploadthing',
    name: 'UploadThing File Uploads',
    category: 'security-storage',
    costBadge: 'Free Tier (2 GB)',
    freeTierSummary: 'Type-safe Next.js App Router file upload endpoints & signed callbacks',
    description:
      'Zero-CORS type-safe upload router built specifically for Next.js App Router on Vercel.',
    docsUrl: 'https://docs.uploadthing.com',
    dashboardUrl: 'https://uploadthing.com/dashboard',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'UPLOADTHING_TOKEN',
        label: 'UploadThing v7 Base64 Token',
        placeholder: 'eyJhcGlLZXkiOiJza19saXZlXy4uLiJ9',
        secret: true,
        required: true,
      },
    ],
  },

  // 8. ANALYTICS, GLOBAL BILLING & GITOPS QA
  {
    id: 'posthog',
    name: 'PostHog Zero-PII Product Analytics',
    category: 'analytics-billing-qa',
    costBadge: 'Free Tier (1,000,000 events/mo)',
    freeTierSummary: '1M events/mo, 5k session replays & feature flags with `$ip: null` privacy scrubbing',
    description:
      'Default Eggy privacy-first analytics & feature-flag engine hashing actor IDs and dropping client IPs.',
    docsUrl: 'https://posthog.com/docs/libraries/next-js',
    dashboardUrl: 'https://us.posthog.com/settings/project',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'POSTHOG_PROJECT_API_KEY',
        label: 'PostHog Server Project API Key',
        placeholder: 'phc_...',
        secret: true,
        required: true,
      },
      {
        key: 'POSTHOG_PERSONAL_API_KEY',
        label: 'PostHog Personal API Key (Server Management / Query)',
        placeholder: 'phx_...',
        secret: true,
        required: false,
      },
      {
        key: 'POSTHOG_HOST',
        label: 'PostHog Ingestion Host',
        placeholder: 'https://us.i.posthog.com',
        secret: false,
        required: false,
      },
      {
        key: 'NEXT_PUBLIC_POSTHOG_KEY',
        label: 'Next.js Public PostHog Key (Optional)',
        placeholder: 'phc_...',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'plausible',
    name: 'Plausible GDPR Analytics',
    category: 'analytics-billing-qa',
    costBadge: 'Cookie-Free GDPR Compliant',
    freeTierSummary: 'Lightweight (< 1 KB) zero-cookie web analytics without consent banners',
    description:
      'Ultra-lightweight privacy analytics preset supported natively in Eggy Next.js scaffolding.',
    docsUrl: 'https://plausible.io/docs',
    dashboardUrl: 'https://plausible.io/settings',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'NEXT_PUBLIC_PLAUSIBLE_DOMAIN',
        label: 'Tracked Site Domain',
        placeholder: 'mydomain.com',
        secret: false,
        required: true,
      },
      {
        key: 'PLAUSIBLE_API_KEY',
        label: 'Plausible Stats API Key (Optional)',
        placeholder: 'plausible_...',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'vercel-analytics',
    name: 'Vercel Web Analytics & Speed Insights',
    category: 'analytics-billing-qa',
    costBadge: 'Hobby Included',
    freeTierSummary: 'Zero-cookie Core Web Vitals & visitor analytics built directly into Vercel Edge',
    description:
      'Native zero-secret analytics when deploying Next.js App Router on Vercel.',
    docsUrl: 'https://vercel.com/docs/analytics',
    dashboardUrl: 'https://vercel.com/dashboard',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: false,
    fields: [
      {
        key: 'NEXT_PUBLIC_VERCEL_ANALYTICS_ENABLED',
        label: 'Enable Vercel Web Analytics',
        placeholder: 'true',
        secret: false,
        required: true,
      },
    ],
  },
  {
    id: 'polar',
    name: 'Polar.sh Merchant of Record',
    category: 'analytics-billing-qa',
    costBadge: 'Developer MoR',
    freeTierSummary: 'Handles global SaaS VAT/GST taxes, subscriptions & Standard Webhooks automatically',
    description:
      'Default Eggy SaaS billing provider with built-in checkout session creator and constant-time Standard Webhooks HMAC verifier.',
    docsUrl: 'https://docs.polar.sh',
    dashboardUrl: 'https://polar.sh/settings',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'POLAR_ACCESS_TOKEN',
        label: 'Polar Organization Access Token',
        placeholder: 'polar_oat_...',
        secret: true,
        required: true,
      },
      {
        key: 'POLAR_WEBHOOK_SECRET',
        label: 'Polar Standard Webhook Secret',
        placeholder: 'whsec_...',
        secret: true,
        required: false,
      },
      {
        key: 'POLAR_PRO_PRODUCT_ID',
        label: 'Polar Pro Plan Product UUID',
        placeholder: '00000000-0000-0000-0000-000000000000',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'stripe',
    name: 'Stripe Global Subscriptions',
    category: 'analytics-billing-qa',
    costBadge: 'Pay-As-You-Earn',
    freeTierSummary: 'Global Checkout, Customer Portal & constant-time `stripe-signature` webhooks',
    description:
      'First-class Stripe Checkout & Webhook synchronization already wired in Eggy SaaS platform routes.',
    docsUrl: 'https://docs.stripe.com/webhooks',
    dashboardUrl: 'https://dashboard.stripe.com/apikeys',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'STRIPE_SECRET_KEY',
        label: 'Stripe Secret Key',
        placeholder: 'sk_live_... or sk_test_...',
        secret: true,
        required: true,
      },
      {
        key: 'STRIPE_WEBHOOK_SECRET',
        label: 'Stripe Webhook Signing Secret',
        placeholder: 'whsec_...',
        secret: true,
        required: false,
      },
      {
        key: 'STRIPE_PRO_PRICE_ID',
        label: 'Stripe Pro Plan Price ID',
        placeholder: 'price_...',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'lemonsqueezy',
    name: 'Lemon Squeezy Merchant of Record',
    category: 'analytics-billing-qa',
    costBadge: 'Global MoR',
    freeTierSummary: 'Global tax compliance, license keys & SaaS subscription management',
    description:
      'Alternative Merchant of Record preset supported in Eggy scaffolding.',
    docsUrl: 'https://docs.lemonsqueezy.com/api',
    dashboardUrl: 'https://app.lemonsqueezy.com/settings/api',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'LEMONSQUEEZY_API_KEY',
        label: 'Lemon Squeezy API Key',
        placeholder: 'eyJ0eXAiOiJKV1Qi...',
        secret: true,
        required: true,
      },
      {
        key: 'LEMONSQUEEZY_WEBHOOK_SECRET',
        label: 'Lemon Squeezy Webhook Secret',
        placeholder: 'whsec_...',
        secret: true,
        required: false,
      },
      {
        key: 'LEMONSQUEEZY_STORE_ID',
        label: 'Store ID',
        placeholder: '12345',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'github-oauth',
    name: 'GitHub OAuth + GitOps QA (CodeRabbit & Codecov)',
    category: 'analytics-billing-qa',
    costBadge: 'Free Plan + OIDC',
    freeTierSummary: 'GitHub OAuth 2.0 PKCE login + CodeRabbit AI PR review + Codecov OIDC coverage gates',
    description:
      'Connects GitHub OAuth sign-in credentials and optional Codecov token for private repositories.',
    docsUrl: 'https://docs.github.com/en/apps/oauth-apps',
    dashboardUrl: 'https://github.com/settings/developers',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'GITHUB_CLIENT_ID',
        label: 'GitHub OAuth Client ID',
        placeholder: 'Iv1.... or Ov23li...',
        secret: false,
        required: true,
        tokenUrl: 'https://github.com/settings/developers',
        tokenUrlLabel: 'Open GitHub OAuth Apps',
      },
      {
        key: 'GITHUB_CLIENT_SECRET',
        label: 'GitHub OAuth Client Secret',
        placeholder: 'github_oauth_secret',
        secret: true,
        required: true,
        tokenUrl: 'https://github.com/settings/developers',
        tokenUrlLabel: 'Open GitHub OAuth Apps',
      },
      {
        key: 'CODECOV_TOKEN',
        label: 'Codecov Upload Token (Optional — OIDC used by default)',
        placeholder: '00000000-0000-0000-0000-000000000000',
        secret: true,
        required: false,
        tokenUrl: 'https://app.codecov.io',
        tokenUrlLabel: 'Open Codecov',
      },
    ],
  },
  {
    id: 'google-oauth',
    name: 'Google OIDC / OAuth 2.0 + PKCE',
    category: 'analytics-billing-qa',
    costBadge: 'Built-In Identity',
    freeTierSummary: 'One-click Google Sign-In with PKCE S256 & verified email account linking',
    description:
      'Configures Google Cloud OAuth 2.0 credentials for `/auth/google/callback` on Vercel.',
    docsUrl: 'https://developers.google.com/identity/protocols/oauth2/web-server',
    dashboardUrl: 'https://console.cloud.google.com/apis/credentials',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: false,
    fields: [
      {
        key: 'GOOGLE_CLIENT_ID',
        label: 'Google OAuth Client ID',
        placeholder: '1234567890-abc.apps.googleusercontent.com',
        secret: false,
        required: true,
        tokenUrl: 'https://console.cloud.google.com/apis/credentials',
        tokenUrlLabel: 'Open Google Credentials',
      },
      {
        key: 'GOOGLE_CLIENT_SECRET',
        label: 'Google OAuth Client Secret',
        placeholder: 'GOCSPX-...',
        secret: true,
        required: true,
        tokenUrl: 'https://console.cloud.google.com/apis/credentials',
        tokenUrlLabel: 'Open Google Credentials',
      },
    ],
  },
  {
    id: 'playwright',
    name: 'Playwright End-to-End QA',
    category: 'analytics-billing-qa',
    costBadge: 'Open Source',
    freeTierSummary: 'Automated Chromium/API E2E verification against Vercel Preview Deployment URLs',
    description:
      'Configures `PLAYWRIGHT_BASE_URL` and Vercel Deployment Protection bypass secret for CI E2E runs.',
    docsUrl: 'https://playwright.dev/docs/ci-intro',
    dashboardUrl: 'https://playwright.dev',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'PLAYWRIGHT_BASE_URL',
        label: 'Target Base URL (Preview or Production)',
        placeholder: 'https://my-app.vercel.app',
        secret: false,
        required: true,
      },
      {
        key: 'VERCEL_AUTOMATION_BYPASS_SECRET',
        label: 'Vercel Protection Bypass Secret (Optional)',
        placeholder: '32-char secret',
        secret: true,
        required: false,
      },
    ],
  },
  // =========================================================================
  // SMS & WHATSAPP GATEWAYS (Global + Regional Unified Messaging Engine)
  // =========================================================================
  {
    id: 'whatsapp-cloud',
    name: 'Meta WhatsApp Cloud API (Official Direct)',
    category: 'sms-whatsapp',
    costBadge: '1k Free Service Msg',
    freeTierSummary:
      'Direct Meta Graph API v21+ with zero BSP markup, Copy-Code Authentication OTP templates & X-Hub-Signature-256 webhooks',
    description:
      'Recommended global primary channel for Europe, UK, LATAM, India, Southeast Asia, MENA, and Indonesia (>98% delivery rate).',
    docsUrl: 'https://developers.facebook.com/docs/whatsapp/cloud-api',
    dashboardUrl: 'https://developers.facebook.com/apps',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'WHATSAPP_ACCESS_TOKEN',
        label: 'System User Permanent Access Token',
        placeholder: 'EAAG...',
        secret: true,
        required: true,
        tokenUrl: 'https://business.facebook.com/settings/system-users',
        tokenUrlLabel: 'Open Meta Token Page',
        helperText:
          'Paste only your Meta Access Token (+ optional WhatsApp number below). Eggy automatically discovers your Phone Number ID and generates a Webhook Verify Token.',
      },
      {
        key: 'WHATSAPP_PUBLIC_NUMBER',
        label: 'Your Official WhatsApp Number (Optional — Auto-Detected or Selects Sender)',
        placeholder: '+6281234567890',
        secret: false,
        required: false,
        autoProvisioned: true,
        helperText:
          'Leave blank if your Meta account has 1 business number, or enter your WhatsApp number so Eggy picks the exact Phone Number ID automatically.',
      },
      {
        key: 'WHATSAPP_PHONE_NUMBER_ID',
        label: 'WhatsApp Phone Number ID (Auto-Discovered)',
        placeholder: 'Auto-discovered from Access Token',
        secret: false,
        required: false,
        autoProvisioned: true,
      },
      {
        key: 'WHATSAPP_APP_SECRET',
        label: 'Meta App Secret (Optional — For Inbound Webhook HMAC)',
        placeholder: '32-char hex app secret',
        secret: true,
        required: false,
        tokenUrl: 'https://developers.facebook.com/apps',
        tokenUrlLabel: 'Open Meta Apps',
      },
      {
        key: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
        label: 'Webhook Verify Token (Auto-Generated if Blank)',
        placeholder: 'Auto-generated 32-byte token',
        secret: true,
        required: false,
        autoProvisioned: true,
      },
      {
        key: 'WHATSAPP_OTP_TEMPLATE_NAME',
        label: 'Authentication OTP Template Name (Optional)',
        placeholder: 'eggy_otp_code',
        secret: false,
        required: false,
        helperText:
          'Meta AUTHENTICATION templates require an active WABA-linked payment method in WhatsApp Manager -> Billing (otherwise Meta returns 200 OK and drops asynchronously with 131042). Leave blank or use WHATSAPP_OTP_DELIVERY_MODE=auto|service_window for $0 free 24-hour Customer Service Window delivery (send "Hi" once via Open Official WhatsApp).',
      },
      {
        key: 'WHATSAPP_OTP_DELIVERY_MODE',
        label: 'WhatsApp OTP Delivery Mode (Optional — auto | service_window | template)',
        placeholder: 'auto',
        secret: false,
        required: false,
        helperText:
          'auto detects unverified/$0 WABAs and uses free 24h service-window text; set service_window to always use $0 24h chat text or template to force paid AUTHENTICATION templates.',
      },
    ],
  },
  {
    id: 'twilio',
    name: 'Twilio (Global #1 Verify & SMS — Default Non-Indonesia)',
    category: 'sms-whatsapp',
    costBadge: '~$15 Free Trial + Pay-As-You-Go',
    freeTierSummary:
      'Global >200 countries pre-registered Verify sender pool (no monthly fixed cost, ~$15 free trial credit) + Fraud Guard & Programmable SMS',
    description:
      'Default SMS gateway for non-Indonesian scaffolding users across North America, Europe, UK, Australia, Japan, and >200 countries.',
    docsUrl: 'https://www.twilio.com/docs/verify/api',
    dashboardUrl: 'https://console.twilio.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'TWILIO_ACCOUNT_SID',
        label: 'Account SID',
        placeholder: 'AC00000000000000000000000000000000',
        secret: false,
        required: true,
        tokenUrl: 'https://console.twilio.com',
        tokenUrlLabel: 'Open Twilio Console',
      },
      {
        key: 'TWILIO_AUTH_TOKEN',
        label: 'Auth Token',
        placeholder: '32-char auth token',
        secret: true,
        required: true,
        tokenUrl: 'https://console.twilio.com',
        tokenUrlLabel: 'Get Auth Token',
        helperText:
          'Paste only Account SID + Auth Token. Eggy automatically discovers or creates your Twilio Verify Service (VA...) for >200 countries.',
      },
      {
        key: 'TWILIO_VERIFY_SERVICE_SID',
        label: 'Verify Service SID (Auto-Created if Blank)',
        placeholder: 'Auto-created VA00000000000000000000000000000000',
        secret: false,
        required: false,
        autoProvisioned: true,
      },
      {
        key: 'TWILIO_FROM_NUMBER',
        label: 'Programmable SMS Sender Number (Auto-Detected if Owned)',
        placeholder: '+14155552671',
        secret: false,
        required: false,
        autoProvisioned: true,
      },
      {
        key: 'TWILIO_WHATSAPP_FROM',
        label: 'Twilio WhatsApp Sender (Optional)',
        placeholder: 'whatsapp:+14155238886',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'telnyx',
    name: 'Telnyx Messaging (US, Canada & Europe)',
    category: 'sms-whatsapp',
    costBadge: 'Free Trial + Pay-As-You-Go',
    freeTierSummary:
      'No setup or monthly fixed cost, free starter credit — Tier-1 carrier network with ~50% lower per-SMS rates across North America & Europe',
    description:
      'High-throughput, cost-optimized international SMS gateway for US, Canadian, and European developer products.',
    docsUrl: 'https://developers.telnyx.com/docs/messaging',
    dashboardUrl: 'https://portal.telnyx.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'TELNYX_API_KEY',
        label: 'Telnyx API v2 Key',
        placeholder: 'KEY018F...',
        secret: true,
        required: true,
        tokenUrl: 'https://portal.telnyx.com/#/app/api-keys',
        tokenUrlLabel: 'Open Telnyx API Keys',
      },
      {
        key: 'TELNYX_FROM_NUMBER',
        label: 'Sender Phone Number or Alphanumeric ID',
        placeholder: '+14155550199',
        secret: false,
        required: false,
      },
      {
        key: 'TELNYX_MESSAGING_PROFILE_ID',
        label: 'Messaging Profile UUID (Optional)',
        placeholder: '40017b8e-0000-4000-8000-000000000000',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'vonage',
    name: 'Vonage (Nexmo) Global SMS',
    category: 'sms-whatsapp',
    costBadge: 'Free Trial + Pay-As-You-Go',
    freeTierSummary:
      'No setup or monthly fixed cost, free trial credit — direct telco interconnections across Europe, UK, and Asia-Pacific',
    description:
      'Enterprise-grade international SMS delivery across European and APAC mobile networks.',
    docsUrl: 'https://developer.vonage.com/en/messaging/sms/overview',
    dashboardUrl: 'https://dashboard.nexmo.com',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'VONAGE_API_KEY',
        label: 'Vonage API Key',
        placeholder: 'a1b2c3d4',
        secret: false,
        required: true,
        tokenUrl: 'https://dashboard.nexmo.com/settings',
        tokenUrlLabel: 'Open Vonage API Settings',
      },
      {
        key: 'VONAGE_API_SECRET',
        label: 'Vonage API Secret',
        placeholder: '16-char secret',
        secret: true,
        required: true,
        tokenUrl: 'https://dashboard.nexmo.com/settings',
        tokenUrlLabel: 'Get Vonage Secret',
      },
      {
        key: 'VONAGE_FROM',
        label: 'Sender ID or E.164 Number',
        placeholder: 'Eggy',
        secret: false,
        required: true,
      },
    ],
  },
  {
    id: 'aws-sms',
    name: 'AWS End User Messaging (SNS SigV4)',
    category: 'sms-whatsapp',
    costBadge: 'Pay-As-You-Go',
    freeTierSummary:
      'No setup or monthly fixed cost — zero-dependency Node 24 AWS Signature v4 transactional SMS client without @aws-sdk bloat',
    description:
      'Cloud-native global transactional SMS via AWS SNS / End User Messaging with IAM access keys.',
    docsUrl: 'https://docs.aws.amazon.com/sms-voice/latest/userguide/what-is.html',
    dashboardUrl: 'https://console.aws.amazon.com/sms-voice',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'AWS_SMS_ACCESS_KEY_ID',
        label: 'IAM Access Key ID',
        placeholder: 'AWS Access Key ID (20-char AKIA...)',
        secret: false,
        required: true,
        tokenUrl: 'https://console.aws.amazon.com/iam/home#/security_credentials',
        tokenUrlLabel: 'Open AWS IAM Keys',
      },
      {
        key: 'AWS_SMS_SECRET_ACCESS_KEY',
        label: 'IAM Secret Access Key',
        placeholder: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        secret: true,
        required: true,
        tokenUrl: 'https://console.aws.amazon.com/iam/home#/security_credentials',
        tokenUrlLabel: 'Get IAM Secret Key',
      },
      {
        key: 'AWS_SMS_REGION',
        label: 'AWS Region',
        placeholder: 'us-east-1',
        secret: false,
        required: true,
      },
      {
        key: 'AWS_SMS_SENDER_ID',
        label: 'Alphanumeric Sender ID (Optional, up to 11 chars)',
        placeholder: 'EGGY',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'zenziva',
    name: 'Zenziva Direct-Bind SMS (Indonesia #1 +62 — Default ID)',
    category: 'sms-whatsapp',
    costBadge: 'Free Trial + Pay-As-You-Go',
    freeTierSummary:
      'No setup or monthly fixed cost, instant Rp5.000 free trial credit (no credit card / PT required) — official Indonesian telco `sendOTP` + Komdigi Masking',
    description:
      'Default SMS gateway for Indonesian (+62) scaffolding users & Eggy Indonesia (+62 Telkomsel, Indosat, XL, Tri, Smartfren direct routing).',
    docsUrl: 'https://console.zenziva.net',
    dashboardUrl: 'https://console.zenziva.net',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'ZENZIVA_USERKEY',
        label: 'Zenziva Userkey',
        placeholder: 'abc123xyz',
        secret: false,
        required: true,
        tokenUrl: 'https://console.zenziva.net',
        tokenUrlLabel: 'Open Zenziva API Settings',
      },
      {
        key: 'ZENZIVA_PASSKEY',
        label: 'Zenziva Passkey (API Secret)',
        placeholder: 'secret_passkey',
        secret: true,
        required: true,
        tokenUrl: 'https://console.zenziva.net',
        tokenUrlLabel: 'Get Zenziva Passkey',
        helperText:
          'Open console.zenziva.net -> Settings -> API Settings to copy your Userkey & Passkey.',
      },
      {
        key: 'ZENZIVA_MASKING',
        label: 'Use Official Komdigi Masking Endpoint (true/false)',
        placeholder: 'false',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'telegram-bot',
    name: 'Telegram Bot API (@BotFather — Instant Alerts & 2FA)',
    category: 'sms-whatsapp',
    costBadge: 'Free Forever',
    freeTierSummary:
      'Free forever — unlimited instant security alerts, release notifications, ChatOps & 1-click linked-account 2FA codes',
    description:
      'Official Telegram Bot API via @BotFather with custom circular brand avatar, 1-click deep-link pairing (works on localhost without tunnels), and X-Telegram-Bot-Api-Secret-Token webhooks.',
    docsUrl: 'https://core.telegram.org/bots/api',
    dashboardUrl: 'https://t.me/BotFather',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'TELEGRAM_BOT_TOKEN',
        label: 'Telegram Bot Token (@BotFather)',
        placeholder: '123456789:AAH...',
        secret: true,
        required: true,
        tokenUrl: 'https://t.me/BotFather',
        tokenUrlLabel: 'Open @BotFather',
        helperText:
          'Send /newbot to @BotFather and paste only the Bot Token. Eggy automatically detects your @username via getMe, generates a Webhook Secret, and registers your HTTPS webhook.',
      },
      {
        key: 'TELEGRAM_BOT_USERNAME',
        label: 'Bot Username (Auto-Detected via getMe)',
        placeholder: 'Auto-detected from Bot Token',
        secret: false,
        required: false,
        autoProvisioned: true,
      },
      {
        key: 'TELEGRAM_WEBHOOK_SECRET',
        label: 'Webhook Secret Token (Auto-Generated & Registered)',
        placeholder: 'Auto-generated 32-byte webhook secret',
        secret: true,
        required: false,
        autoProvisioned: true,
      },
      {
        key: 'TELEGRAM_DEFAULT_CHAT_ID',
        label: 'Default Team / Channel Chat ID (Optional ChatOps)',
        placeholder: '-1001234567890',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'telegram-gateway',
    name: 'Telegram Gateway API (Official Phone-Number OTP)',
    category: 'sms-whatsapp',
    costBadge: 'Free Self-Test + Pay-Per-Delivered-OTP',
    freeTierSummary:
      'No setup or monthly fixed cost, free testing to your own phone number, and automatic refund if undelivered',
    description:
      'Delivers 6-digit verification codes directly to any E.164 phone number inside Telegram’s official blue-badge Verification Codes chat without requiring /start.',
    docsUrl: 'https://core.telegram.org/gateway/api',
    dashboardUrl: 'https://gateway.telegram.org',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'TELEGRAM_GATEWAY_TOKEN',
        label: 'Telegram Gateway API Access Token',
        placeholder: 'AAH...',
        secret: true,
        required: true,
        tokenUrl: 'https://gateway.telegram.org/account/api',
        tokenUrlLabel: 'Open Telegram Gateway Token',
        helperText: 'Generate in 30 seconds at https://gateway.telegram.org (free testing to your own Telegram number).',
      },
      {
        key: 'TELEGRAM_GATEWAY_SENDER_USERNAME',
        label: 'Verified Channel / Sender Username (Optional)',
        placeholder: 'EggyOfficial',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'messaging-webhook',
    name: 'Custom SMS & Messaging Provider (Signed HMAC-SHA256 Webhook)',
    category: 'sms-whatsapp',
    costBadge: 'Custom BYO',
    freeTierSummary:
      'No setup or monthly fixed cost — bring your own custom SMS gateway (Infobip, Bird, Plivo, MSG91, Citcall, Fazpass, Fonnte, or custom telco API)',
    description:
      'Sends timestamped JSON payloads signed with `X-Eggy-Signature-256` (HMAC-SHA256) and SSRF host protection.',
    docsUrl: 'https://eggy.sh/terms',
    dashboardUrl: 'https://eggy.sh/integrations',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'MESSAGING_WEBHOOK_URL',
        label: 'HTTPS Gateway Endpoint URL',
        placeholder: 'https://gateway.example.com/v1/dispatch',
        secret: false,
        required: true,
      },
      {
        key: 'MESSAGING_WEBHOOK_SECRET',
        label: 'HMAC-SHA256 Signing Secret (Auto-Generated if Blank)',
        placeholder: 'Auto-generated whsec_... signing secret',
        secret: true,
        required: false,
        autoProvisioned: true,
        helperText:
          'Leave blank to auto-generate a cryptographic 32-byte whsec_... HMAC-SHA256 signing secret.',
      },
    ],
  },
  // =========================================================================
  // REALTIME & PUSH NOTIFICATIONS (Ably, Pusher Channels, & Zero-Token VAPID)
  // =========================================================================
  {
    id: 'ably',
    name: 'Ably Realtime (Global #1 Pub/Sub & SSE — Recommended)',
    category: 'realtime-push',
    costBadge: 'Free Tier (6M Msg/mo)',
    freeTierSummary:
      '6,000,000 messages/month, 200 concurrent connections, subscribe-only HS256 JWT & TokenRequest isolation (zero raw API key exposure)',
    description:
      'Enterprise edge pub/sub & Server-Sent Events transport for instant in-app Web & Eggy Desktop v0.2.0 notifications.',
    docsUrl: 'https://ably.com/docs/auth/token',
    dashboardUrl: 'https://ably.com/accounts/any/apps/any/app_keys',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'ABLY_API_KEY',
        label: 'Ably Root or Capability API Key',
        placeholder: 'appId.keyId:keySecret',
        secret: true,
        required: true,
        tokenUrl: 'https://ably.com/accounts/any/apps/any/app_keys',
        tokenUrlLabel: 'Open Ably API Keys',
        helperText:
          'Paste your Ably API key (<appId>.<keyId>:<keySecret>). Eggy never sends this key to browsers — it signs short-lived subscribe-only per-user tokens.',
      },
    ],
  },
  {
    id: 'pusher',
    name: 'Pusher Channels (Private WebSocket Pub/Sub)',
    category: 'realtime-push',
    costBadge: 'Free Sandbox (200k Msg/day)',
    freeTierSummary:
      '200,000 messages/day, 100 concurrent WebSocket connections & HMAC-SHA256 private-user channel authentication',
    description:
      'Real-time WebSocket notification delivery over authenticated `private-eggy-user-<id>` channels with strict anti-IDOR verification.',
    docsUrl: 'https://pusher.com/docs/channels/library_auth_reference/rest-api/',
    dashboardUrl: 'https://dashboard.pusher.com/channels',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'PUSHER_APP_ID',
        label: 'Pusher App ID',
        placeholder: '1900000',
        secret: false,
        required: true,
        tokenUrl: 'https://dashboard.pusher.com/channels',
        tokenUrlLabel: 'Open Pusher Dashboard',
      },
      {
        key: 'PUSHER_KEY',
        label: 'Pusher Key',
        placeholder: 'a1b2c3d4e5f60718293a',
        secret: false,
        required: true,
      },
      {
        key: 'PUSHER_SECRET',
        label: 'Pusher Secret',
        placeholder: '32-char secret',
        secret: true,
        required: true,
      },
      {
        key: 'PUSHER_CLUSTER',
        label: 'Cluster Region (Auto-Defaults to ap1 Singapore/Asia)',
        placeholder: 'ap1',
        secret: false,
        required: false,
        autoProvisioned: true,
      },
    ],
  },
  {
    id: 'web-push-vapid',
    name: 'W3C Browser & OS Web Push (Zero-Token VAPID ES256)',
    category: 'realtime-push',
    costBadge: 'Auto-Generated',
    freeTierSummary:
      '100% built-in RFC 8030 + RFC 8291 AES-128-GCM + RFC 8292 VAPID ES256 — zero external account or Firebase token required',
    description:
      'Delivers encrypted OS-level browser notifications directly via Apple, Mozilla, Microsoft, and Chromium W3C Push Services.',
    docsUrl: 'https://datatracker.ietf.org/doc/html/rfc8292',
    dashboardUrl: 'https://eggy.sh/integrations',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'VAPID_PUBLIC_KEY',
        label: 'VAPID P-256 Public Key (Auto-Generated if Blank)',
        placeholder: 'Leave blank and save to auto-generate',
        secret: false,
        required: false,
        autoProvisioned: true,
      },
      {
        key: 'VAPID_PRIVATE_KEY',
        label: 'VAPID P-256 Private Key (Auto-Generated if Blank)',
        placeholder: 'Leave blank and save to auto-generate',
        secret: true,
        required: false,
        autoProvisioned: true,
      },
      {
        key: 'VAPID_SUBJECT',
        label: 'VAPID Contact Subject (https:// or mailto:)',
        placeholder: 'https://eggy.sh',
        secret: false,
        required: false,
        autoProvisioned: true,
      },
    ],
  },
  {
    id: 'npm-registry',
    name: 'NPM Registry (npmjs.com) & SLSA Provenance',
    category: 'deployment',
    costBadge: 'Free Public Packages',
    freeTierSummary:
      'Direct npmjs.com publishing with Sigstore SLSA --provenance, @latest / @rc / @hotfix dist-tags, & GitHub Packages fallback',
    description:
      'Publishes CLI tools and NPM libraries directly to `registry.npmjs.org` with Granular Automation Tokens (2FA-bypass safe for CI) and OIDC Trusted Publisher provenance.',
    docsUrl: 'https://docs.npmjs.com/generating-provenance-statements',
    dashboardUrl: 'https://www.npmjs.com/settings/~/tokens',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'NPM_TOKEN',
        label: 'NPM Granular Automation Access Token',
        placeholder: 'npm_...',
        secret: true,
        required: true,
        tokenUrl: 'https://www.npmjs.com/settings/~/tokens',
        tokenUrlLabel: 'Create NPM Automation Token',
        helperText:
          'Generate a Granular Access Token (Packages: Read and write, Bypass 2FA enabled for CI) so Day-0 v0.0.1 and subsequent releases publish automatically.',
      },
    ],
  },
  {
    id: 'expo-eas',
    name: 'Expo EAS Build & Instant OTA Updates',
    category: 'deployment',
    costBadge: 'Free Tier (30 Builds/mo)',
    freeTierSummary:
      'Cloud iOS/Android native builds + instant cryptographic OTA updates across development, staging, hotfix, & production channels',
    description:
      'Powers 4-stage mobile delivery (`dev`, `stg`, `hot`, `prod`), QR preview sharing, and instant JS/UI hotfix OTA updates without waiting for app store review.',
    docsUrl: 'https://docs.expo.dev/eas-update/introduction/',
    dashboardUrl: 'https://expo.dev/settings/access-tokens',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'EXPO_TOKEN',
        label: 'Expo Personal / Robot Access Token',
        placeholder: 'expo_...',
        secret: true,
        required: true,
        tokenUrl: 'https://expo.dev/settings/access-tokens',
        tokenUrlLabel: 'Create Expo Access Token',
        helperText:
          'Create a Robot Access Token in Expo Account Settings -> Access Tokens for GitHub Actions CI/CD.',
      },
    ],
  },
  {
    id: 'google-play',
    name: 'Google Play Console (Android App Store)',
    category: 'deployment',
    costBadge: '$25 One-Time',
    freeTierSummary:
      'Automated Android .aab publishing to Internal, Closed Alpha, Open Beta, & Production tracks (v1.0.0 Store Gate protected)',
    description:
      'Authenticates Google Play Android Publisher API v3 and signs release Android App Bundles (`.aab`) inside isolated GitHub Actions runners.',
    docsUrl: 'https://developers.google.com/android-publisher',
    dashboardUrl: 'https://play.google.com/console/',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: false,
    fields: [
      {
        key: 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON',
        label: 'Google Play Service Account JSON',
        placeholder: '{"type":"service_account","project_id":"..."}',
        secret: true,
        required: true,
        tokenUrl: 'https://play.google.com/console/users-and-permissions',
        tokenUrlLabel: 'Open Google Play Permissions',
        helperText:
          'Paste the Google Cloud Service Account JSON granted Release Manager permission in Google Play Console.',
      },
      {
        key: 'ANDROID_KEYSTORE_BASE64',
        label: 'Android Upload Keystore (.jks Base64, Optional if Managed by EAS)',
        placeholder: 'MIIK... (base64 -i upload-keystore.jks)',
        secret: true,
        required: false,
      },
      {
        key: 'ANDROID_KEY_ALIAS',
        label: 'Keystore Key Alias (Optional)',
        placeholder: 'upload',
        secret: false,
        required: false,
      },
      {
        key: 'ANDROID_KEYSTORE_PASSWORD',
        label: 'Keystore Password (Optional)',
        placeholder: '••••••••••••',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'apple-app-store',
    name: 'Apple App Store Connect & Notarization (iOS & macOS)',
    category: 'deployment',
    costBadge: '$99/yr Apple Dev',
    freeTierSummary:
      'Automated iOS TestFlight, iOS App Store (v1.0.0+), Mac App Store, & macOS Developer ID DMG Notarization via App Store Connect API .p8',
    description:
      'Uses passwordless ES256 App Store Connect API Keys (`.p8`) — zero Apple ID password or SMS 2FA prompts in CI.',
    docsUrl: 'https://developer.apple.com/documentation/appstoreconnectapi/creating_api_keys_for_app_store_connect_api',
    dashboardUrl: 'https://appstoreconnect.apple.com/access/integrations/api',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: false,
    fields: [
      {
        key: 'ASC_KEY_ID',
        label: 'App Store Connect Key ID',
        placeholder: '2X9R4HXF34',
        secret: false,
        required: true,
        tokenUrl: 'https://appstoreconnect.apple.com/access/integrations/api',
        tokenUrlLabel: 'Create App Store Connect API Key',
      },
      {
        key: 'ASC_ISSUER_ID',
        label: 'App Store Connect Issuer ID (UUID)',
        placeholder: '69a6de70-0000-47e3-e053-5b8c7c11a4d1',
        secret: false,
        required: true,
      },
      {
        key: 'ASC_PRIVATE_KEY_P8',
        label: 'App Store Connect Private Key (.p8 PEM)',
        placeholder: 'PEM-encoded PKCS#8 private key',
        secret: true,
        required: true,
      },
      {
        key: 'APPLE_TEAM_ID',
        label: 'Apple Developer Team ID (10 Characters, Optional)',
        placeholder: 'ABCDE12345',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'microsoft-store',
    name: 'Microsoft Partner Center & Windows Store',
    category: 'deployment',
    costBadge: 'Official Windows Store',
    freeTierSummary:
      'Automated Windows .msix / MSI submission to Microsoft Store & Windows Package Manager (winget)',
    description:
      'Publishes signed Windows desktop installers to Microsoft Store via Entra ID Service Principal credentials.',
    docsUrl: 'https://learn.microsoft.com/en-us/windows/apps/publish/store-submission-api',
    dashboardUrl: 'https://partner.microsoft.com/dashboard',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: false,
    fields: [
      {
        key: 'MS_STORE_TENANT_ID',
        label: 'Entra ID (Azure AD) Tenant ID',
        placeholder: '00000000-0000-0000-0000-000000000000',
        secret: false,
        required: true,
        tokenUrl: 'https://partner.microsoft.com/dashboard',
        tokenUrlLabel: 'Open Microsoft Partner Center',
      },
      {
        key: 'MS_STORE_CLIENT_ID',
        label: 'Service Principal Client ID',
        placeholder: '11111111-1111-1111-1111-111111111111',
        secret: false,
        required: true,
      },
      {
        key: 'MS_STORE_CLIENT_SECRET',
        label: 'Service Principal Client Secret',
        placeholder: 'client-secret-value',
        secret: true,
        required: true,
      },
      {
        key: 'MS_STORE_SELLER_ID',
        label: 'Partner Center Seller ID (Optional)',
        placeholder: '12345678',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'coderabbit',
    name: 'CodeRabbit AI PR Reviewer',
    category: 'analytics-billing-qa',
    costBadge: 'Free for OSS',
    freeTierSummary: 'Automated AI code, security & architecture review on every Pull Request via GitHub App + optional CLI API key',
    description:
      'Connects optional CodeRabbit Pro/CLI API key and tracks CodeRabbit GitHub App installation.',
    docsUrl: 'https://docs.coderabbit.ai',
    dashboardUrl: 'https://app.coderabbit.ai/settings/api-keys',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'CODERABBIT_API_KEY',
        label: 'CodeRabbit API Key',
        placeholder: 'cr-...',
        secret: true,
        required: true,
        tokenUrl: 'https://app.coderabbit.ai/settings/api-keys',
        tokenUrlLabel: 'Open CodeRabbit API Keys',
      },
    ],
  },
  {
    id: 'codecov',
    name: 'Codecov Test Coverage Gate',
    category: 'analytics-billing-qa',
    costBadge: 'OIDC + Free OSS',
    freeTierSummary: 'Tokenless GitHub OIDC patch coverage gate + optional private repository upload token',
    description:
      'Connects Codecov repository upload token (or OIDC configuration) and tracks Codecov GitHub App installation.',
    docsUrl: 'https://docs.codecov.com',
    dashboardUrl: 'https://app.codecov.io',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'CODECOV_TOKEN',
        label: 'Codecov Repository Upload Token',
        placeholder: '00000000-0000-0000-0000-000000000000',
        secret: true,
        required: true,
        tokenUrl: 'https://app.codecov.io',
        tokenUrlLabel: 'Open Codecov Dashboard',
      },
    ],
  },
  {
    id: 'mergify',
    name: 'Mergify Merge Queue',
    category: 'analytics-billing-qa',
    costBadge: 'Free OSS Queue',
    freeTierSummary: 'Automated speculative merge queue & squash automation once CI and CodeRabbit pass',
    description:
      'Connects Mergify application key and tracks Mergify GitHub App installation.',
    docsUrl: 'https://docs.mergify.com',
    dashboardUrl: 'https://dashboard.mergify.com',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'MERGIFY_TOKEN',
        label: 'Mergify Application Key',
        placeholder: 'mergify_...',
        secret: true,
        required: true,
        tokenUrl: 'https://dashboard.mergify.com',
        tokenUrlLabel: 'Open Mergify Dashboard',
      },
    ],
  },
  {
    id: 'paypal',
    name: 'PayPal Checkout & Subscriptions',
    category: 'analytics-billing-qa',
    costBadge: 'Global Pay-As-You-Go',
    freeTierSummary: 'Global PayPal Checkout, Cards, Venmo & PayLater REST v2 API',
    description:
      'Configures PayPal REST API Client ID, Client Secret, and Webhook ID for global checkout.',
    docsUrl: 'https://developer.paypal.com/api/rest/',
    dashboardUrl: 'https://developer.paypal.com/dashboard/applications',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'PAYPAL_CLIENT_ID',
        label: 'PayPal REST Client ID',
        placeholder: 'AaBbCcDdEeFf...',
        secret: false,
        required: true,
        tokenUrl: 'https://developer.paypal.com/dashboard/applications',
        tokenUrlLabel: 'Open PayPal Developer Apps',
      },
      {
        key: 'PAYPAL_CLIENT_SECRET',
        label: 'PayPal REST Client Secret',
        placeholder: 'EEffGgHhIiJj...',
        secret: true,
        required: true,
      },
      {
        key: 'PAYPAL_WEBHOOK_ID',
        label: 'PayPal Webhook ID (Optional)',
        placeholder: '1AB23456CD789012E',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'paddle',
    name: 'Paddle Billing Merchant of Record',
    category: 'analytics-billing-qa',
    costBadge: 'Global MoR',
    freeTierSummary: 'Global SaaS Merchant of Record handling VAT/GST, invoicing & chargeback protection',
    description:
      'Configures Paddle Billing API Key and Webhook Secret for SaaS subscriptions.',
    docsUrl: 'https://developer.paddle.com/api-reference/overview',
    dashboardUrl: 'https://vendors.paddle.com/authentication-v2',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'PADDLE_API_KEY',
        label: 'Paddle API Key',
        placeholder: 'pdl_live_apikey_...',
        secret: true,
        required: true,
        tokenUrl: 'https://vendors.paddle.com/authentication-v2',
        tokenUrlLabel: 'Open Paddle Authentication',
      },
      {
        key: 'PADDLE_WEBHOOK_SECRET',
        label: 'Paddle Webhook Secret (Optional)',
        placeholder: 'pdl_ntfset_...',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'xendit',
    name: 'Xendit Payment Gateway (SEA & Indonesia)',
    category: 'analytics-billing-qa',
    costBadge: 'QRIS / VA / Cards',
    freeTierSummary: 'QRIS, Virtual Accounts, e-Wallets (OVO, DANA, ShopeePay) & Cards across Southeast Asia',
    description:
      'Configures Xendit Secret API Key and Webhook Verification Token.',
    docsUrl: 'https://developers.xendit.co/api-reference/',
    dashboardUrl: 'https://dashboard.xendit.co/settings/developers#api-keys',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'XENDIT_SECRET_KEY',
        label: 'Xendit Secret API Key',
        placeholder: 'xnd_production_... or xnd_development_...',
        secret: true,
        required: true,
        tokenUrl: 'https://dashboard.xendit.co/settings/developers#api-keys',
        tokenUrlLabel: 'Open Xendit API Keys',
      },
      {
        key: 'XENDIT_WEBHOOK_VERIFICATION_TOKEN',
        label: 'Webhook Verification Token (Optional)',
        placeholder: 'xendit_webhook_token',
        secret: true,
        required: false,
      },
    ],
  },
  {
    id: 'midtrans',
    name: 'Midtrans Snap & Core API',
    category: 'analytics-billing-qa',
    costBadge: 'GoPay / QRIS / VA',
    freeTierSummary: 'GoPay, QRIS, Bank Transfer Virtual Accounts & Credit Cards in Indonesia',
    description:
      'Configures Midtrans Server Key and Client Key for Snap & Core API checkout.',
    docsUrl: 'https://docs.midtrans.com',
    dashboardUrl: 'https://dashboard.midtrans.com/settings/config_info',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'MIDTRANS_SERVER_KEY',
        label: 'Midtrans Server Key',
        placeholder: 'Mid-server-... or SB-Mid-server-...',
        secret: true,
        required: true,
        tokenUrl: 'https://dashboard.midtrans.com/settings/config_info',
        tokenUrlLabel: 'Open Midtrans Access Keys',
      },
      {
        key: 'NEXT_PUBLIC_MIDTRANS_CLIENT_KEY',
        label: 'Midtrans Client Key (Optional)',
        placeholder: 'Mid-client-... or SB-Mid-client-...',
        secret: false,
        required: false,
      },
    ],
  },
  {
    id: 'doku',
    name: 'DOKU Checkout & Direct API',
    category: 'analytics-billing-qa',
    costBadge: 'Enterprise ID Gateway',
    freeTierSummary: 'QRIS, Virtual Accounts, Convenience Stores & Cards via DOKU Jokul API',
    description:
      'Configures DOKU Client ID and Secret Key with HMAC-SHA256 webhook signature verification.',
    docsUrl: 'https://dashboard.doku.com/docs/docs/jokul-checkout/',
    dashboardUrl: 'https://dashboard.doku.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'DOKU_CLIENT_ID',
        label: 'DOKU Client ID',
        placeholder: 'BRN-0000-0000000000000',
        secret: false,
        required: true,
        tokenUrl: 'https://dashboard.doku.com',
        tokenUrlLabel: 'Open DOKU Dashboard',
      },
      {
        key: 'DOKU_SECRET_KEY',
        label: 'DOKU Secret Key',
        placeholder: 'SK-...',
        secret: true,
        required: true,
      },
    ],
  },
  {
    id: 'redis-cloud',
    name: 'Redis Cloud Managed Database',
    category: 'cache-queue',
    costBadge: '30 MB Free Tier',
    freeTierSummary: 'Managed low-latency Redis Stack with TLS for caching, BullMQ queues & pub/sub',
    description:
      'Configures managed Redis Cloud TLS connection URI (`REDIS_URL`).',
    docsUrl: 'https://redis.io/docs/latest/operate/rc/',
    dashboardUrl: 'https://app.redislabs.com',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'REDIS_URL',
        label: 'Redis Cloud TLS Connection URL',
        placeholder: 'rediss://default:password@redis-12345.c1.us-east-1-2.ec2.redns.redis-cloud.com:12345',
        secret: true,
        required: true,
        tokenUrl: 'https://app.redislabs.com',
        tokenUrlLabel: 'Open Redis Cloud Console',
      },
    ],
  },
  {
    id: 'railway',
    name: 'Railway Managed Databases & Services',
    category: 'database',
    costBadge: 'Usage-Based Cloud',
    freeTierSummary: 'Managed PostgreSQL, MySQL, MongoDB & Redis with instant private networking',
    description:
      'Configures Railway database connection URL and optional Railway API Token.',
    docsUrl: 'https://docs.railway.com',
    dashboardUrl: 'https://railway.com/account/tokens',
    vercelRecommended: false,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'DATABASE_URL',
        label: 'Railway Database Connection URL',
        placeholder: 'postgresql://postgres:password@monorail.proxy.rlwy.net:12345/railway',
        secret: true,
        required: true,
        tokenUrl: 'https://railway.com/dashboard',
        tokenUrlLabel: 'Open Railway Dashboard',
      },
      {
        key: 'RAILWAY_TOKEN',
        label: 'Railway API Token (Optional)',
        placeholder: '00000000-0000-0000-0000-000000000000',
        secret: true,
        required: false,
        tokenUrl: 'https://railway.com/account/tokens',
        tokenUrlLabel: 'Create Railway Token',
      },
    ],
  },
  {
    id: 'rds',
    name: 'Amazon RDS (PostgreSQL / MySQL)',
    category: 'database',
    costBadge: 'AWS Free Tier 12m',
    freeTierSummary: 'Enterprise Multi-AZ Amazon RDS / Aurora PostgreSQL & MySQL with TLS enforcement',
    description:
      'Configures Amazon RDS TLS database connection string (`DATABASE_URL`).',
    docsUrl: 'https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Welcome.html',
    dashboardUrl: 'https://console.aws.amazon.com/rds',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'DATABASE_URL',
        label: 'Amazon RDS Connection String (SSL Required)',
        placeholder: 'postgresql://appuser:password@mydb.abc123xyz.us-east-1.rds.amazonaws.com:5432/appdb?sslmode=require',
        secret: true,
        required: true,
        tokenUrl: 'https://console.aws.amazon.com/rds',
        tokenUrlLabel: 'Open AWS RDS Console',
      },
    ],
  },
  {
    id: 'cloud-sql',
    name: 'Google Cloud SQL (PostgreSQL / MySQL)',
    category: 'database',
    costBadge: '$300 GCP Credit',
    freeTierSummary: 'Managed Google Cloud SQL for PostgreSQL & MySQL with IAM & TLS encryption',
    description:
      'Configures Google Cloud SQL connection string (`DATABASE_URL`).',
    docsUrl: 'https://cloud.google.com/sql/docs',
    dashboardUrl: 'https://console.cloud.google.com/sql',
    vercelRecommended: true,
    includedInScaffolding: true,
    liveApiSupported: true,
    fields: [
      {
        key: 'DATABASE_URL',
        label: 'Google Cloud SQL Connection String',
        placeholder: 'postgresql://appuser:password@34.120.0.10:5432/appdb?sslmode=require',
        secret: true,
        required: true,
        tokenUrl: 'https://console.cloud.google.com/sql',
        tokenUrlLabel: 'Open Cloud SQL Console',
      },
    ],
  },
] as const

export function getIntegrationProviderSpec(providerId: string): IntegrationProviderSpec | null {
  const normalized = String(providerId ?? '').trim().toLowerCase()
  const direct = STUDIO_INTEGRATION_CATALOG.find((p) => p.id === normalized)
  if (direct) return direct

  if (normalized.startsWith('oauth-')) {
    const socialId = normalized.slice('oauth-'.length)
    if (
      isSocialIdentityProviderId(socialId) &&
      socialId !== 'github' &&
      socialId !== 'google'
    ) {
      const def = getSocialIdentityProviderDefinition(socialId)
      const idKey = def.clientIdEnvKeys[0] ?? `${socialId.toUpperCase()}_CLIENT_ID`
      const secretKey =
        def.clientSecretEnvKeys[0] ?? `${socialId.toUpperCase()}_CLIENT_SECRET`
      return {
        id: `oauth-${socialId}`,
        name: `${def.label} OAuth 2.0 / OIDC`,
        category: 'security-storage',
        costBadge: 'Built-In Identity',
        freeTierSummary: def.purposeSummary,
        description: `Encrypted ${def.label} OAuth 2.0 / OIDC Client ID & Client Secret for sign-in.`,
        docsUrl: def.developerConsoleUrl,
        dashboardUrl: def.developerConsoleUrl,
        vercelRecommended: true,
        includedInScaffolding: true,
        liveApiSupported: true,
        fields: [
          {
            key: idKey,
            label: `${def.label} OAuth Client ID`,
            placeholder: `${socialId}-client-id`,
            secret: false,
            required: true,
            tokenUrl: def.developerConsoleUrl,
            tokenUrlLabel: `Open ${def.label} Developer Console`,
          },
          {
            key: secretKey,
            label: `${def.label} OAuth Client Secret`,
            placeholder: `${socialId}-client-secret`,
            secret: true,
            required: true,
            tokenUrl: def.developerConsoleUrl,
            tokenUrlLabel: `Open ${def.label} Developer Console`,
          },
        ],
      }
    }
  }

  return null
}

const SAFE_PLAINTEXT_URL_QUERY_KEYS = new Set(['sslmode', 'ssl', 'tls', 'pgbouncer', 'schema'])

function maskUrlQueryParameters(rawRest: string, isHttpScheme = false): { maskedRest: string; redactedAny: boolean } {
  const hIdx = isHttpScheme
    ? rawRest.indexOf('#')
    : rawRest.indexOf('#', Math.max(0, rawRest.indexOf('?')))
  const preHash = hIdx === -1 ? rawRest : rawRest.slice(0, hIdx)
  const qIdx = preHash.indexOf('?')
  if (qIdx === -1 && hIdx === -1) return { maskedRest: rawRest, redactedAny: false }
  let redactedAny = false
  let maskedHash = ''
  if (hIdx !== -1) {
    const hashBody = rawRest.slice(hIdx + 1)
    if (isHttpScheme && hashBody.length > 0) {
      redactedAny = true
      maskedHash = '#••••••••'
    } else {
      maskedHash = rawRest.slice(hIdx)
    }
  }
  if (qIdx === -1) {
    return { maskedRest: `${preHash}${maskedHash}`, redactedAny }
  }
  const pathPart = preHash.slice(0, qIdx)
  const queryPart = preHash.slice(qIdx + 1)
  if (!queryPart) {
    return { maskedRest: `${pathPart}?${maskedHash}`, redactedAny }
  }
  const maskedPairs = queryPart.split('&').map((pair) => {
    const eqIdx = pair.indexOf('=')
    if (eqIdx === -1) {
      if (isHttpScheme && pair.length > 0) {
        redactedAny = true
        return '••••••••'
      }
      return pair
    }
    const rawKey = pair.slice(0, eqIdx)
    const rawVal = pair.slice(eqIdx + 1)
    let cleanKey = rawKey.toLowerCase()
    try {
      cleanKey = decodeURIComponent(rawKey).trim().toLowerCase()
    } catch {
      // Preserve raw lowercase key on malformed percent encoding
    }
    if (SAFE_PLAINTEXT_URL_QUERY_KEYS.has(cleanKey)) return pair
    if (!rawVal || (isHttpScheme && /^=+$/.test(rawVal))) {
      if (isHttpScheme && rawKey.length > 0) {
        redactedAny = true
        return '••••••••'
      }
      return pair
    }
    redactedAny = true
    return `${rawKey}=••••••••`
  })
  return {
    maskedRest: `${pathPart}?${maskedPairs.join('&')}${maskedHash}`,
    redactedAny,
  }
}

export function maskIntegrationFieldValue(value: string, isSecret: boolean): string {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return ''
  if (!isSecret) return trimmed
  if (trimmed.length <= 4) {
    return '••••••••'
  }
  if (trimmed.length <= 12) {
    return `${trimmed.slice(0, 2)}••••••`
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    const schemeIdx = trimmed.indexOf('://')
    const scheme = trimmed.slice(0, schemeIdx).toLowerCase()
    const isHttpScheme = scheme === 'http' || scheme === 'https'
    const authorityStart = schemeIdx + 3
    let authorityEnd = trimmed.length
    for (const sep of ['/', '?', '#']) {
      const idx = trimmed.indexOf(sep, authorityStart)
      if (idx !== -1 && idx < authorityEnd) authorityEnd = idx
    }
    const authority = trimmed.slice(authorityStart, authorityEnd)
    const rest = trimmed.slice(authorityEnd)
    const atIdx = authority.lastIndexOf('@')
    const { maskedRest, redactedAny } = maskUrlQueryParameters(rest, isHttpScheme)
    if (atIdx >= 0) {
      const userinfo = authority.slice(0, atIdx)
      const hostPort = authority.slice(atIdx + 1)
      const colonIdx = userinfo.indexOf(':')
      const maskedUserinfo = isHttpScheme
        ? colonIdx > 0
          ? '••••••••:••••••••'
          : colonIdx === 0
            ? ':••••••••'
            : '••••••••'
        : colonIdx >= 0
          ? `${userinfo.slice(0, colonIdx)}:••••••••`
          : '••••••••'
      if (isHttpScheme) {
        const qOrHashIdx = maskedRest.search(/[?#]/)
        const pathOnly = qOrHashIdx === -1 ? maskedRest : maskedRest.slice(0, qOrHashIdx)
        const tailOnly = qOrHashIdx === -1 ? '' : maskedRest.slice(qOrHashIdx)
        const safeHttpPath = pathOnly && pathOnly !== '/' ? '/••••••••' : pathOnly
        return `${trimmed.slice(0, authorityStart)}${maskedUserinfo}@${hostPort}${safeHttpPath}${tailOnly}`
      }
      return `${trimmed.slice(0, authorityStart)}${maskedUserinfo}@${hostPort}${maskedRest}`
    }
    if (redactedAny) {
      if (isHttpScheme) {
        const qOrHashIdx = maskedRest.search(/[?#]/)
        const pathOnly = qOrHashIdx === -1 ? maskedRest : maskedRest.slice(0, qOrHashIdx)
        const tailOnly = qOrHashIdx === -1 ? '' : maskedRest.slice(qOrHashIdx)
        const safeHttpPath = pathOnly && pathOnly !== '/' ? '/••••••••' : pathOnly
        return `${trimmed.slice(0, authorityStart)}${authority}${safeHttpPath}${tailOnly}`
      }
      return `${trimmed.slice(0, authorityStart)}${authority}${maskedRest}`
    }
  }
  if (trimmed.length < 16) {
    return `${trimmed.slice(0, 3)}••••••••${trimmed.slice(-2)}`
  }
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`
}
