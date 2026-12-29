/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  buildBackendArchitectureMarkdown,
  buildBackendCoolifyComposeYaml,
  buildBackendCoolifyDeployWorkflowYaml,
  buildBackendCoolifyDockerfile,
  buildBackendDatabaseEnvLines,
  buildBackendDockerignoreContent,
  buildBackendMauDeployWorkflowYaml,
  buildBackendMauJsonContent,
  buildBackendVercelDeployWorkflowYaml,
  buildBackendVercelJsonContent,
  buildCoolifySelfHostingGuideMarkdown,
  buildNestCliJsonContent,
  buildNestJsInitCommand,
  buildNestJsMauGuideMarkdown,
  buildPnpmWorkspaceYaml,
  buildPrismaConfigTsContent,
  buildPrismaSchemaContent,
  buildVercelDeploymentGuideMarkdown,
  buildVerifyBackendArchitectureScript,
  validateBackendConfiguration,
} from '../backend-preset.js'
import {
  buildEggyAiAutopilotMarkdown,
  buildEggyCodeReviewZeroPingPongMarkdown,
  buildEggyDirectoryReadme,
  buildEggyGitflowStrictMarkdown,
  buildEggySecretEnvPolicyMarkdown,
  buildFullstackAppBlueprintMarkdown,
  buildFullstackUiBlocksTsx,
  buildIntegrationsBlueprintTs,
  buildPlaywrightBlueprintTs,
  buildPlaywrightE2ESpecBlueprintTs,
  buildProvisionAuthMfaScriptMjs,
  buildProvisionMessagingScriptMjs,
  buildProvisionNotificationsScriptMjs,
  buildProvisionOAuthScriptMjs,
  buildSecretEnvPolicyScaffoldTs,
  buildThirdPartyStackMarkdown,
  buildUnitAndUiTestBlueprintTs,
  buildVerifySecurityScriptMjs,
  stampEggyGeneratedFileHeader,
} from '../blueprints/index.js'
import {
  buildCloudProvisioningScript,
  buildCoolifyCloudInitYaml,
  getCoolifyCloudProviderPreset,
  normalizeCoolifyCloudProvider,
} from '../cloud-providers.js'
import {
  AUTH_OAUTH_FIELD_BY_PROVIDER,
  AUTH_OAUTH_PROVIDERS,
  buildCodecovYamlContent,
  buildCodeRabbitYamlContent,
  buildFeaturesEnvLines,
  buildFeaturesGuideMarkdown,
  buildMergifyYamlContent,
  createDefaultAuthFeatureConfiguration,
  createDefaultEmailFeatureConfiguration,
  createDefaultMonitoringFeatureConfiguration,
  createDefaultStackFeatureConfiguration,
  validateAuthFeatureConfiguration,
  validateEmailFeatureConfiguration,
  validateMergerFeatureConfiguration,
  validateMonitoringFeatureConfiguration,
  validateReviewerFeatureConfiguration,
  validateStackFeatureConfiguration,
  validateTesterFeatureConfiguration,
} from '../features-preset.js'
import {
  DEFAULT_HOTFIX_BRANCH_PATTERN,
  DEFAULT_RELEASE_BRANCH_PATTERN,
  formatVersionedBranchPattern,
  resolveDependabotPromoteConfig,
} from '../gitops.js'
import { buildRulesetPayloads, GITHUB_ACTIONS_INTEGRATION_ID } from '../governance.js'
import { normalizeBrokerUrl } from '../oidc-client.js'
import {
  buildDesignSystemMarkdown,
  buildNextJsBestPracticesMarkdown,
  buildShadcnInitCommand,
  buildVerifyDesignSystemScript,
  buildVerifyNextJsBestPracticesScript,
  DEFAULT_SHADCN_PRESET_CODE,
  projectHasBackend,
  projectHasWebFrontend,
  projectPublishesGitHubAction,
  projectPublishesGitHubApp,
  projectPublishesGitHubMarketplace,
  validateProjectType,
  validateShadcnConfiguration,
} from '../shadcn-preset.js'
import {
  buildEggyJsonContent,
  buildProductionReadinessMarkdown,
  buildTokenPolicyJsonContent,
  buildVerifyProductionReadinessScript,
  createDefaultCoolifyHostingConfiguration,
  createDefaultVercelHostingConfiguration,
  isLegacyStandaloneTokenBroker,
  isPlaceholderDomainInput,
  normalizeUserRootDomainInput,
  resolveEffectiveScaffoldingDependabotConfig,
  validateAppSlugInput,
  validateGitHubOwnerHandle,
  validateRepositorySlugName,
  validateRequiredCheckName,
  type EggyUserConfiguration,
  type GeneratedConfigFile,
} from './action-pins-and-config.js'
import {
  resolveExplicitFourStageDomains,
  resolveFourStageCustomDomains,
} from '../presets/preset-state-and-matrix.js'
import {
  buildPreCommitHookContent,
  buildPreMergeCommitHookContent,
  buildPrePushHookContent,
  buildReferenceTransactionHookContent,
  buildWorkflowFiles,
  normalizeSafeBranches,
} from './workflows-and-hooks.js'

function sanitizeNumericCsvEnv(raw: string): string {
  return String(raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{1,20}$/.test(s))
    .join(',')
}

export function buildServerEnvTemplate(cfg: EggyUserConfiguration): string {
  let audience = 'https://eggy.sh'
  if (cfg.brokerUrl.trim()) {
    try {
      audience = normalizeBrokerUrl(cfg.brokerUrl.trim())
    } catch {
      audience = cfg.brokerUrl.trim().replace(/[\s\x00-\x1f\x7f]+/g, '')
    }
  }
  const safeAppId = /^\d+$/.test(cfg.githubAppId.trim()) ? cfg.githubAppId.trim() : ''
  const repoLimit = Math.max(1, Math.floor(Number(cfg.rateLimitPerMinute) || 30))
  const ownerLimit = Math.max(1, Math.floor(Number(cfg.ownerRateLimitPerMinute) || 60))
  const globalLimit = Math.max(1, Math.floor(Number(cfg.globalRateLimitPerMinute) || 500))
  const projectType = validateProjectType(cfg.projectType ?? 'fullstack')
  const dbLines = projectHasBackend(projectType)
    ? [...buildBackendDatabaseEnvLines(validateBackendConfiguration(cfg.backend ?? {})), '']
    : []
  const validAuth = validateAuthFeatureConfiguration(cfg.auth, projectType)
  const validEmail = validateEmailFeatureConfiguration(cfg.email, projectType)
  const validMonitoring = validateMonitoringFeatureConfiguration(cfg.monitoring, projectType)
  const validStack = validateStackFeatureConfiguration(cfg.stack, projectType)
  const featureEnv = buildFeaturesEnvLines(
    validAuth,
    validEmail,
    cfg.repoName || 'eggy-app',
    validMonitoring,
    validStack
  )
  const featureLines = featureEnv.length > 0 ? [...featureEnv, ''] : []

  return [
    '# Eggy Secret & Environment Policy (eggy/SECRET_ENV_POLICY.md):',
    '# ALWAYS store server secrets as Private/Sensitive (Vercel type: "sensitive", gh secret set, Coolify is_shown_once); NEVER put secrets in NEXT_PUBLIC_* / VITE_* / EXPO_PUBLIC_*.',
    '',
    ...dbLines,
    ...featureLines,
    `GITHUB_APP_ID=${safeAppId}`,
    "# Encode locally: base64 -i private-key.pem | tr -d '\\n'",
    'GITHUB_PRIVATE_KEY_BASE64=',
    'GITHUB_WEBHOOK_SECRET=',
    `OIDC_AUDIENCE=${audience}`,
    '',
    'UPSTASH_REDIS_REST_URL=',
    'UPSTASH_REDIS_REST_TOKEN=',
    '',
    `ALLOWED_OWNER_IDS=${sanitizeNumericCsvEnv(cfg.allowedOwnerIds)}`,
    `ALLOWED_REPO_IDS=${sanitizeNumericCsvEnv(cfg.allowedRepoIds)}`,
    `BLOCKED_OWNER_IDS=${sanitizeNumericCsvEnv(cfg.blockedOwnerIds)}`,
    `BLOCKED_REPO_IDS=${sanitizeNumericCsvEnv(cfg.blockedRepoIds)}`,
    `RATE_LIMIT_PER_MINUTE=${repoLimit}`,
    `OWNER_RATE_LIMIT_PER_MINUTE=${ownerLimit}`,
    `GLOBAL_RATE_LIMIT_PER_MINUTE=${globalLimit}`,
    ''
  ].join('\n')
}

function shellQuoteIfNeeded(value: string): string {
  const clean = String(value ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim()
  if (/^[A-Za-z0-9_./:@-]+$/.test(clean)) return clean
  return `'${clean.replace(/'/g, "'\\''")}'`
}

export function buildEggyCreateCliCommand(
  cfg: EggyUserConfiguration,
  options?: { defaultTheme?: 'dark' | 'light' }
): string {
  const safeOwner = String(cfg.owner ?? '').trim()
  const safeRepoName = String(cfg.repoName ?? '').trim()
  const safeDescription = String(cfg.description ?? '').trim()
  const safeAppSlug = String(cfg.eggyAppSlug ?? '').trim()
  const target = safeOwner
    ? `${safeOwner}/${safeRepoName || 'my-repo'}`
    : safeRepoName || 'my-repo'
  const parts = ['eggy create', shellQuoteIfNeeded(target)]

  if (cfg.visibility === 'private') parts.push('--private')
  if (safeDescription && safeDescription !== 'Created by Eggy.') {
    parts.push(`--description ${shellQuoteIfNeeded(safeDescription)}`)
  }
  const cleanMainBranch = String(cfg.mainBranch ?? '').trim()
  if (cleanMainBranch && cleanMainBranch !== 'main') {
    parts.push(`--main-branch ${shellQuoteIfNeeded(cleanMainBranch)}`)
  }
  const cleanDevBranch = String(cfg.devBranch ?? '').trim()
  if (cleanDevBranch && cleanDevBranch !== 'dev') {
    parts.push(`--dev-branch ${shellQuoteIfNeeded(cleanDevBranch)}`)
  }
  const cleanReleaseBranch =
    typeof cfg.releaseBranch === 'string' ? cfg.releaseBranch.trim() : ''
  if (
    cleanReleaseBranch &&
    cleanReleaseBranch !== 'release' &&
    cleanReleaseBranch !== DEFAULT_RELEASE_BRANCH_PATTERN &&
    cleanReleaseBranch !== 'release/*'
  ) {
    parts.push(`--release-branch ${shellQuoteIfNeeded(cleanReleaseBranch)}`)
  }
  if (cfg.hotfixBranch === null) {
    parts.push('--hotfix-branch none')
  } else if (typeof cfg.hotfixBranch === 'string') {
    const cleanHotfixBranch = cfg.hotfixBranch.trim()
    if (!cleanHotfixBranch || cleanHotfixBranch.toLowerCase() === 'none') {
      parts.push('--hotfix-branch none')
    } else if (
      cleanHotfixBranch !== 'hotfix' &&
      cleanHotfixBranch !== DEFAULT_HOTFIX_BRANCH_PATTERN &&
      cleanHotfixBranch !== 'hotfix/*'
    ) {
      parts.push(`--hotfix-branch ${shellQuoteIfNeeded(cleanHotfixBranch)}`)
    }
  }
  if (cfg.accountType === 'organization') {
    parts.push('--account-type organization')
  }
  const resolvedReviewer = validateReviewerFeatureConfiguration(cfg.reviewer)
  if (resolvedReviewer.provider !== 'coderabbit') {
    parts.push(`--reviewer ${resolvedReviewer.provider}`)
  } else {
    if (resolvedReviewer.plan !== 'free') {
      parts.push(`--reviewer-plan ${resolvedReviewer.plan}`)
    }
    if (resolvedReviewer.reviewDrafts) {
      parts.push('--reviewer-drafts')
    }
  }
  const resolvedTester = validateTesterFeatureConfiguration(cfg.tester)
  if (resolvedTester.provider !== 'codecov') {
    parts.push(`--tester ${resolvedTester.provider}`)
  } else if (resolvedTester.plan !== 'free') {
    parts.push(`--tester-plan ${resolvedTester.plan}`)
  }
  const resolvedMerger = validateMergerFeatureConfiguration(cfg.merger)
  if (resolvedMerger.provider !== 'builtin') {
    parts.push(`--merger ${resolvedMerger.provider}`)
    if (resolvedMerger.plan !== 'free') {
      parts.push(`--merger-plan ${resolvedMerger.plan}`)
    }
  }
  if (cfg.license && cfg.license !== 'MIT') {
    parts.push(`--license ${cfg.license}`)
  }
  if (cfg.hashAlgorithm && cfg.hashAlgorithm !== 'sha-1') {
    parts.push(`--hash ${cfg.hashAlgorithm}`)
  }
  if (cfg.workflowMode === 'app') {
    parts.push('--gitops-mode app')
  }
  if (safeAppSlug && safeAppSlug !== 'eggysh') {
    parts.push(`--eggy ${shellQuoteIfNeeded(safeAppSlug)}`)
  }
  const resolvedProjectType = cfg.projectType ?? 'fullstack'
  if (resolvedProjectType !== 'fullstack') {
    parts.push(`--project-type ${resolvedProjectType}`)
  }
  const resolvedDefaultTheme =
    options?.defaultTheme ??
    cfg.defaultTheme ??
    (cfg.shadcn as { defaultTheme?: 'dark' | 'light' } | undefined)?.defaultTheme
  if (resolvedDefaultTheme === 'light') {
    parts.push('--default-theme light')
  }
  if (projectHasWebFrontend(resolvedProjectType)) {
    try {
      const validShadcn = validateShadcnConfiguration(cfg.shadcn ?? {})
      if (validShadcn.presetCode !== DEFAULT_SHADCN_PRESET_CODE) {
        parts.push(`--shadcn-preset ${shellQuoteIfNeeded(validShadcn.presetCode)}`)
      }
      if (validShadcn.base !== 'base') {
        parts.push(`--shadcn-base ${validShadcn.base}`)
      }
      if (validShadcn.template !== 'next') {
        parts.push(`--shadcn-template ${validShadcn.template}`)
      }
      if (!validShadcn.monorepo) {
        parts.push('--no-shadcn-monorepo')
      }
      if (!validShadcn.pointer) {
        parts.push('--no-shadcn-pointer')
      }
      if (validShadcn.rtl) {
        parts.push('--shadcn-rtl')
      }
    } catch {
      // Keep base `--project-type` flag if interactive draft has an incomplete token.
    }
  }
  if (projectHasBackend(resolvedProjectType)) {
    try {
      const validBackend = validateBackendConfiguration(cfg.backend ?? {})
      if (validBackend.database !== 'postgres') {
        parts.push(`--backend-database ${validBackend.database}`)
      }
      if (validBackend.orm !== 'prisma' && validBackend.database !== 'none') {
        parts.push(`--backend-orm ${validBackend.orm}`)
      }
      if (
        validBackend.databaseProvider !== 'supabase' &&
        validBackend.database !== 'none'
      ) {
        parts.push(`--backend-db-provider ${validBackend.databaseProvider}`)
      }
      if (validBackend.deployment !== 'vercel') {
        parts.push(`--backend-deployment ${validBackend.deployment}`)
      }
      if (validBackend.deployment === 'coolify' && cfg.coolify) {
        const provider = normalizeCoolifyCloudProvider(cfg.coolify.cloudProvider, 'google-cloud')
        if (provider !== 'google-cloud') {
          parts.push(`--coolify-provider ${provider}`)
        }
        if (cfg.coolify.provisionVm && provider !== 'custom-server') {
          parts.push('--provision-vm')
        }
        const cleanCoolifyDom = normalizeUserRootDomainInput(cfg.coolify.userDomain)
        if (cleanCoolifyDom) {
          parts.push(`--domain ${shellQuoteIfNeeded(cleanCoolifyDom)}`)
        }
      } else if (cfg.vercel) {
        const cleanVercelDom = normalizeUserRootDomainInput(cfg.vercel.userDomain)
        if (cleanVercelDom) {
          parts.push(`--domain ${shellQuoteIfNeeded(cleanVercelDom)}`)
        }
        if (cfg.vercel.dedupeBuilds) {
          parts.push('--vercel-dedupe-builds')
        }
      }
      if (!validBackend.monorepo) {
        parts.push('--no-backend-monorepo')
      }
      if (!validBackend.strict) {
        parts.push('--no-backend-strict')
      }
      if (validBackend.nestjsDevtools) {
        parts.push('--nestjs-devtools')
      }
      if (validBackend.nestjsObserve) {
        parts.push('--nestjs-observe')
      }
      if (validBackend.nestjsMau && validBackend.deployment !== 'mau') {
        parts.push('--nestjs-mau')
      }
    } catch {
      // Keep base `--project-type` flag while draft has incompatible combinations.
    }
  } else if (
    projectHasWebFrontend(resolvedProjectType) ||
    projectPublishesGitHubApp(resolvedProjectType)
  ) {
    if (cfg.backend?.deployment === 'coolify') {
      parts.push('--deployment coolify')
      const cleanCoolifyDom = normalizeUserRootDomainInput(cfg.coolify?.userDomain)
      if (cleanCoolifyDom) {
        parts.push(`--domain ${shellQuoteIfNeeded(cleanCoolifyDom)}`)
      }
    } else if (cfg.vercel) {
      const cleanVercelDom = normalizeUserRootDomainInput(cfg.vercel.userDomain)
      if (cleanVercelDom) {
        parts.push(`--domain ${shellQuoteIfNeeded(cleanVercelDom)}`)
      }
      if (cfg.vercel.dedupeBuilds) {
        parts.push('--vercel-dedupe-builds')
      }
    }
  } else if (cfg.vercel?.dedupeBuilds) {
    parts.push('--vercel-dedupe-builds')
  }
  try {
    const defaultAuth = createDefaultAuthFeatureConfiguration(resolvedProjectType)
    const validAuth = validateAuthFeatureConfiguration(cfg.auth, resolvedProjectType)
    if (validAuth.enabled !== defaultAuth.enabled) {
      parts.push(validAuth.enabled ? '--auth' : '--no-auth')
    }
    if (validAuth.enabled) {
      if (!validAuth.credentials) parts.push('--no-auth-credentials')
      if (validAuth.credentials && !validAuth.allowUsernameLogin) {
        parts.push('--no-auth-username')
      }
      for (const prov of AUTH_OAUTH_PROVIDERS) {
        const field = AUTH_OAUTH_FIELD_BY_PROVIDER[prov]
        if (validAuth[field] !== defaultAuth[field]) {
          parts.push(validAuth[field] ? `--auth-${prov}` : `--no-auth-${prov}`)
        }
      }
      if (!validAuth.passkeys) parts.push('--no-auth-passkeys')
      if (!validAuth.mfaTotp) parts.push('--no-auth-mfa')
    }
  } catch {
    // Ignore transient auth combinations while editing in UI
  }
  try {
    const defaultEmail = createDefaultEmailFeatureConfiguration(resolvedProjectType)
    const validEmail = validateEmailFeatureConfiguration(cfg.email, resolvedProjectType)
    if (validEmail.provider !== defaultEmail.provider) {
      parts.push(`--email-provider ${validEmail.provider}`)
    }
    if (validEmail.provider === 'resend') {
      if (validEmail.plan !== 'free') parts.push(`--email-plan ${validEmail.plan}`)
      if (!validEmail.outbound) parts.push('--no-email-outbound')
      if (!validEmail.inboundWebhook) parts.push('--no-email-inbound')
    }
  } catch {
    // Ignore transient email combinations while editing in UI
  }
  try {
    const defaultMonitoring = createDefaultMonitoringFeatureConfiguration(resolvedProjectType)
    const validMonitoring = validateMonitoringFeatureConfiguration(
      cfg.monitoring,
      resolvedProjectType
    )
    if (validMonitoring.provider !== defaultMonitoring.provider) {
      parts.push(`--monitoring-provider ${validMonitoring.provider}`)
    }
    if (validMonitoring.provider !== 'none') {
      if (validMonitoring.plan !== 'free') {
        parts.push(`--monitoring-plan ${validMonitoring.plan}`)
      }
      if (!validMonitoring.performanceTracing) {
        parts.push('--no-monitoring-tracing')
      }
      if (!validMonitoring.uptimeHealthCheck) {
        parts.push('--no-monitoring-uptime')
      }
    }
  } catch {
    // Ignore transient monitoring combinations while editing in UI
  }
  try {
    const defaultStack = createDefaultStackFeatureConfiguration(resolvedProjectType)
    const validStack = validateStackFeatureConfiguration(cfg.stack, resolvedProjectType)
    if (validStack.botProtection !== defaultStack.botProtection) {
      parts.push(`--bot-protection ${validStack.botProtection}`)
    }
    if (validStack.uptime !== defaultStack.uptime) {
      parts.push(`--uptime-provider ${validStack.uptime}`)
    }
    if (validStack.analytics !== defaultStack.analytics) {
      parts.push(`--analytics-provider ${validStack.analytics}`)
    }
    if (validStack.cache !== defaultStack.cache) {
      parts.push(`--cache-provider ${validStack.cache}`)
    }
    if (validStack.queue !== defaultStack.queue) {
      parts.push(`--queue-provider ${validStack.queue}`)
    }
    if (validStack.billing !== defaultStack.billing) {
      parts.push(`--billing-provider ${validStack.billing}`)
    }
    if (validStack.storage !== defaultStack.storage) {
      parts.push(`--storage-provider ${validStack.storage}`)
    }
    if (validStack.e2e !== defaultStack.e2e) {
      parts.push(`--e2e-provider ${validStack.e2e}`)
    }
    if (validStack.ai && validStack.ai !== 'none') {
      parts.push(`--ai-provider ${validStack.ai}`)
    }
    if (validStack.messaging && validStack.messaging !== 'none') {
      parts.push(`--messaging-provider ${validStack.messaging}`)
    }
    if (validStack.projectManagement && validStack.projectManagement !== 'none') {
      parts.push(`--pm-provider ${validStack.projectManagement}`)
    }
    if (validStack.containerRegistry && validStack.containerRegistry !== 'none') {
      parts.push(`--container-registry ${validStack.containerRegistry}`)
    }
    if (validStack.whatsappGateway && validStack.whatsappGateway !== 'none') {
      parts.push(`--whatsapp-gateway ${validStack.whatsappGateway}`)
    }
    if (validStack.smsGateway && validStack.smsGateway !== 'none') {
      parts.push(`--sms-gateway ${validStack.smsGateway}`)
    }
    if (validStack.telegramGateway && validStack.telegramGateway !== 'none') {
      parts.push(`--telegram-gateway ${validStack.telegramGateway}`)
    }
    if (validStack.messagingRouting) {
      parts.push(`--messaging-routing ${validStack.messagingRouting}`)
    }
  } catch {
    // Ignore transient stack combinations while editing in UI
  }
  parts.push('--yes')

  return parts.join(' ')
}

export function buildEggyCoolifyCliCommand(cfg: EggyUserConfiguration): string {
  const safeRepo = cfg.repoName.trim() || 'my-repo'
  const coolifyCfg = cfg.coolify ?? createDefaultCoolifyHostingConfiguration(safeRepo)
  const provider = normalizeCoolifyCloudProvider(coolifyCfg.cloudProvider, 'google-cloud')
  const preset = getCoolifyCloudProviderPreset(provider)
  const parts = ['eggy coolify', `--provider ${provider}`]

  if (provider === 'custom-server') {
    parts.push('--host <YOUR_SERVER_IP>')
  } else {
    if (coolifyCfg.region.trim() && coolifyCfg.region.trim() !== preset.defaultRegion) {
      parts.push(`--region ${shellQuoteIfNeeded(coolifyCfg.region.trim())}`)
    }
    if (
      coolifyCfg.instanceType.trim() &&
      coolifyCfg.instanceType.trim() !== preset.defaultInstanceType
    ) {
      parts.push(`--instance-type ${shellQuoteIfNeeded(coolifyCfg.instanceType.trim())}`)
    }
    if (coolifyCfg.provisionVm) {
      parts.push('--provision-vm')
    } else {
      parts.push('--host <YOUR_CLOUD_VM_IP>')
    }
  }
  const cleanUserDomain = normalizeUserRootDomainInput(coolifyCfg.userDomain)
  if (cleanUserDomain) {
    parts.push(`--user-domain ${shellQuoteIfNeeded(cleanUserDomain)}`)
  }
  const trimmedAppDom = coolifyCfg.appDomain.trim()
  if (
    trimmedAppDom &&
    !isPlaceholderDomainInput(trimmedAppDom) &&
    (!cleanUserDomain || trimmedAppDom.toLowerCase() !== `app.${cleanUserDomain}`)
  ) {
    parts.push(`--domain ${shellQuoteIfNeeded(trimmedAppDom)}`)
  }
  const trimmedCoolifyDom = coolifyCfg.coolifyDomain.trim()
  if (
    trimmedCoolifyDom &&
    !isPlaceholderDomainInput(trimmedCoolifyDom) &&
    (!cleanUserDomain || trimmedCoolifyDom.toLowerCase() !== `coolify.${cleanUserDomain}`)
  ) {
    parts.push(`--coolify-domain ${shellQuoteIfNeeded(trimmedCoolifyDom)}`)
  }
  if (coolifyCfg.networkSecurity !== 'tailscale') {
    parts.push(`--network-security ${coolifyCfg.networkSecurity}`)
  }
  if (coolifyCfg.ingress !== 'traefik') {
    parts.push(`--ingress ${coolifyCfg.ingress}`)
  }
  if (cfg.mainBranch !== 'main') {
    parts.push(`--main-branch ${shellQuoteIfNeeded(cfg.mainBranch)}`)
  }
  parts.push('--generate-ssh-key', '--yes')
  return parts.join(' ')
}

export function buildEggyVercelCliCommand(cfg: EggyUserConfiguration): string {
  const safeRepo = cfg.repoName.trim() || 'my-repo'
  const vercelCfg = cfg.vercel ?? createDefaultVercelHostingConfiguration(safeRepo)
  const validBackend = projectHasBackend(cfg.projectType ?? 'fullstack')
    ? validateBackendConfiguration(cfg.backend ?? {})
    : null
  const dbProvider =
    validBackend?.databaseProvider === 'neon'
      ? 'neon'
      : validBackend?.databaseProvider === 'mongodb-atlas'
        ? 'mongodb-atlas'
        : validBackend?.databaseProvider === 'supabase'
          ? 'supabase'
          : vercelCfg.databaseProvider
  const parts = ['eggy vercel']
  const cleanProject = vercelCfg.projectName.trim()
  if (cleanProject && cleanProject !== safeRepo) {
    parts.push(`--project ${shellQuoteIfNeeded(cleanProject)}`)
  }
  if (vercelCfg.teamSlug.trim()) {
    parts.push(`--team ${shellQuoteIfNeeded(vercelCfg.teamSlug.trim())}`)
  }
  parts.push(`--db-provider ${dbProvider}`)
  const cleanUserDomain = normalizeUserRootDomainInput(vercelCfg.userDomain)
  if (cleanUserDomain) {
    parts.push(`--user-domain ${shellQuoteIfNeeded(cleanUserDomain)}`)
  }
  const trimmedAppDom = vercelCfg.appDomain.trim()
  if (
    trimmedAppDom &&
    !isPlaceholderDomainInput(trimmedAppDom) &&
    (!cleanUserDomain || trimmedAppDom.toLowerCase() !== cleanUserDomain)
  ) {
    parts.push(`--domain ${shellQuoteIfNeeded(trimmedAppDom)}`)
  }
  if (vercelCfg.dedupeBuilds) {
    parts.push('--dedupe-builds')
  }
  if (validBackend?.nestjsDevtools ?? vercelCfg.nestjsDevtools) {
    parts.push('--nestjs-devtools')
  }
  if (validBackend?.nestjsObserve ?? vercelCfg.nestjsObserve) {
    parts.push('--nestjs-observe')
  }
  if (
    validBackend?.deployment === 'mau' ||
    Boolean(validBackend?.nestjsMau ?? vercelCfg.nestjsMau)
  ) {
    parts.push('--nestjs-mau')
  }
  if (cfg.mainBranch !== 'main') {
    parts.push(`--main-branch ${shellQuoteIfNeeded(cfg.mainBranch)}`)
  }
  parts.push('--yes')
  return parts.join(' ')
}

export function generateAllConfigurationArtifacts(
  cfg: EggyUserConfiguration
): GeneratedConfigFile[] {
  const { mainBranch, devBranch, hotfixBranch } = normalizeSafeBranches(cfg)
  const cleanHandle = validateGitHubOwnerHandle(cfg.owner || 'owner')
  const safeRepoName = validateRepositorySlugName(cfg.repoName || 'my-awesome-repo')
  const safeDescription =
    String(cfg.description ?? '')
      .replace(/[\r\n\x00-\x1f\x7f]+/g, ' ')
      .trim() || 'Created by Eggy.'
  const safeReviewer = validateAppSlugInput(cfg.botReviewer, 'bot reviewer')
  const safeChecks = cfg.requiredChecks.map(validateRequiredCheckName)
  const projectType = validateProjectType(cfg.projectType ?? 'fullstack')
  const validShadcn = projectHasWebFrontend(projectType)
    ? validateShadcnConfiguration(cfg.shadcn ?? {})
    : null
  const hasNextJs = Boolean(validShadcn && validShadcn.template === 'next')
  const validBackend = projectHasBackend(projectType)
    ? validateBackendConfiguration(cfg.backend ?? {})
    : null
  const validAuth = validateAuthFeatureConfiguration(cfg.auth, projectType)
  const validEmail = validateEmailFeatureConfiguration(cfg.email, projectType)
  const validMonitoring = validateMonitoringFeatureConfiguration(cfg.monitoring, projectType)
  const validStack = validateStackFeatureConfiguration(cfg.stack, projectType)

  const out: GeneratedConfigFile[] = []

  out.push({
    path: '.github/eggy.json',
    category: 'config',
    description: 'Repository GitOps branch matrix, commit types, bot rules, and release checks.',
    content: buildEggyJsonContent(cfg)
  })

  if (
    cfg.workflowMode !== 'app' &&
    (!cfg.inlinePoliciesInEggyJson || isLegacyStandaloneTokenBroker(cfg.brokerUrl))
  ) {
    out.push({
      path: '.github/eggy-token-policy.json',
      category: 'config',
      description: 'Least-privilege OIDC workflow-to-permission policy for Eggy Token Broker.',
      content: buildTokenPolicyJsonContent(cfg)
    })
  }

  out.push(...buildWorkflowFiles(cfg))

  const codeownersLines = [
    '# Protect repository governance, CI/GitOps workflows, AI blueprints (eggy/), and security hooks',
    `/.github/ @${cleanHandle}`,
    `/.githooks/ @${cleanHandle}`,
    `/eggy/ @${cleanHandle}`,
    `/eggy/GITFLOW_STRICT.md @${cleanHandle}`,
    `/eggy/SECRET_ENV_POLICY.md @${cleanHandle}`,
    `/.gitattributes @${cleanHandle}`,
    `/.editorconfig @${cleanHandle}`,
    `/SECURITY.md @${cleanHandle}`,
    `/scripts/verify-security.mjs @${cleanHandle}`,
    `/scripts/verify-production-readiness.mjs @${cleanHandle}`,
    `/AGENTS.md @${cleanHandle}`,
    `/CLAUDE.md @${cleanHandle}`,
    `/GEMINI.md @${cleanHandle}`
  ]
  if (validShadcn) {
    codeownersLines.push(
      `/eggy/DESIGN_SYSTEM.md @${cleanHandle}`,
      `/scripts/verify-design-system.mjs @${cleanHandle}`
    )
    if (hasNextJs) {
      codeownersLines.push(
        `/eggy/NEXTJS_BEST_PRACTICES.md @${cleanHandle}`,
        `/scripts/verify-nextjs-best-practices.mjs @${cleanHandle}`
      )
    }
    if (validShadcn.monorepo) {
      codeownersLines.push(
        `/apps/web/AGENTS.md @${cleanHandle}`,
        `/packages/ui/AGENTS.md @${cleanHandle}`
      )
    }
  }
  if (validBackend) {
    codeownersLines.push(
      `/eggy/BACKEND_ARCHITECTURE.md @${cleanHandle}`,
      `/nest-cli.json @${cleanHandle}`,
      `/scripts/verify-backend-architecture.mjs @${cleanHandle}`
    )
    if (validBackend.monorepo) {
      codeownersLines.push(
        `/pnpm-workspace.yaml @${cleanHandle}`,
        `/apps/api/AGENTS.md @${cleanHandle}`
      )
    }
  }
  if (projectPublishesGitHubMarketplace(projectType)) {
    codeownersLines.push(
      `/MARKETPLACE.md @${cleanHandle}`,
      `/assets/ @${cleanHandle}`,
      `/scripts/verify-marketplace-readiness.mjs @${cleanHandle}`
    )
    if (projectPublishesGitHubAction(projectType)) {
      codeownersLines.push(`/action.yml @${cleanHandle}`)
    }
    if (projectPublishesGitHubApp(projectType)) {
      codeownersLines.push(
        `/app-manifest.json @${cleanHandle}`,
        `/github-apps/ @${cleanHandle}`
      )
    }
  }
  codeownersLines.push('')

  out.push({
    path: '.github/CODEOWNERS',
    category: 'governance',
    description: 'Mandatory code-owner protection for workflows, hooks, and security files.',
    content: codeownersLines.join('\n')
  })

  const effectiveDependabot = resolveEffectiveScaffoldingDependabotConfig(cfg)
  const dependabotTargetBranch = effectiveDependabot.dependabotPoolBranch ?? devBranch
  const dependabotCooldownDays = effectiveDependabot.dependabotPoolBranch
    ? resolveDependabotPromoteConfig(cfg.dependabotPromote).cooldownDays
    : 7

  out.push({
    path: '.github/dependabot.yml',
    category: 'governance',
    description: `Automated weekly grouped Dependabot updates targeting '${dependabotTargetBranch}'.`,
    content: `version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    target-branch: ${JSON.stringify(dependabotTargetBranch)}
    open-pull-requests-limit: 5
    commit-message:
      prefix: "chore"
    labels:
      - "dependencies"
    schedule:
      interval: weekly
      day: monday
    cooldown:
      default-days: ${dependabotCooldownDays}
      exclude:
        - "eggysh/*"
    groups:
      eggysh:
        patterns:
          - "eggysh/*"
      codeql-action:
        patterns:
          - "github/codeql-action*"
      github-actions:
        patterns:
          - "*"
        exclude-patterns:
          - "eggysh/*"
        update-types:
          - "minor"
          - "patch"
  - package-ecosystem: npm
    directory: /
    target-branch: ${JSON.stringify(dependabotTargetBranch)}
    open-pull-requests-limit: 5
    commit-message:
      prefix: "chore"
    labels:
      - "dependencies"
    schedule:
      interval: weekly
      day: monday
    cooldown:
      default-days: ${dependabotCooldownDays}
      exclude:
        - "@eggysh/*"
    groups:
      eggysh:
        patterns:
          - "@eggysh/*"
      npm-minor-and-patch:
        patterns:
          - "*"
        exclude-patterns:
          - "@eggysh/*"
        update-types:
          - "minor"
          - "patch"
`
  })

  out.push({
    path: '.github/release.yml',
    category: 'governance',
    description: 'GitHub Auto-Generated Release Notes category mapping for release tags.',
    content: `# GitHub Auto-Generated Release Notes categories (used by 'eggy release' & Eggy App)
changelog:
  exclude:
    authors:
      - dependabot
  categories:
    - title: "Breaking Changes"
      labels:
        - breaking
        - breaking-change
    - title: "Features"
      labels:
        - enhancement
        - feat
    - title: "Bug Fixes"
      labels:
        - bug
        - fix
        - hotfix
    - title: "Security"
      labels:
        - security
    - title: "Other Changes"
      labels:
        - "*"
`
  })

  out.push({
    path: '.githooks/pre-commit',
    category: 'governance',
    description: 'Local Git pre-commit guard blocking protected branches, leaked secrets, & Trojan Source.',
    content: buildPreCommitHookContent([mainBranch, devBranch, hotfixBranch ?? 'none', 'release'])
  })

  out.push({
    path: '.githooks/pre-push',
    category: 'governance',
    description: `Local Git pre-push guard blocking direct pushes to '${mainBranch}', '${devBranch}', 'release/*',${hotfixBranch ? ` '${hotfixBranch}/*',` : ''} and 'v*.*.*' release tags.`,
    content: buildPrePushHookContent([mainBranch, devBranch, hotfixBranch ?? 'none', 'release'])
  })

  out.push({
    path: '.githooks/pre-merge-commit',
    category: 'governance',
    description: `Local Git pre-merge-commit lock rejecting local merges into '${mainBranch}', '${devBranch}', 'release/*'${hotfixBranch ? `, and '${hotfixBranch}/*'` : ''}.`,
    content: buildPreMergeCommitHookContent(devBranch, [mainBranch, 'release', hotfixBranch])
  })

  out.push({
    path: '.githooks/reference-transaction',
    category: 'governance',
    description: `Low-level Git ref-transaction lock rejecting fast-forward & --no-verify merges into local '${mainBranch}', '${devBranch}', 'release/*'${hotfixBranch ? `, and '${hotfixBranch}/*'` : ''}.`,
    content: buildReferenceTransactionHookContent(devBranch, [mainBranch, 'release', hotfixBranch])
  })

  const validReviewer = validateReviewerFeatureConfiguration(
    cfg.reviewer ?? {
      provider:
        cfg.botReviewer.trim().toLowerCase() === 'none' || !cfg.botReviewer.trim()
          ? 'none'
          : 'coderabbit'
    }
  )
  const validTester = validateTesterFeatureConfiguration(cfg.tester)
  const validMerger = validateMergerFeatureConfiguration(cfg.merger)

  if (validReviewer.provider === 'coderabbit') {
    out.push({
      path: '.coderabbit.yaml',
      category: 'governance',
      description: `CodeRabbit AI Pull Request auto-reviewer configuration (${validReviewer.plan} plan).`,
      content: buildCodeRabbitYamlContent({
        reviewer: validReviewer,
        mainBranch,
        devBranch,
        releaseBranch: cfg.releaseBranch,
        hotfixBranch,
        isPublic: cfg.visibility !== 'private'
      })
    })
  }

  if (validTester.provider === 'codecov') {
    out.push({
      path: 'codecov.yml',
      category: 'governance',
      description: `Codecov automated test coverage & patch gate configuration (${validTester.plan} plan).`,
      content: buildCodecovYamlContent(validTester)
    })
  }

  if (validMerger.provider === 'mergify') {
    out.push({
      path: '.mergify.yml',
      category: 'governance',
      description: `Mergify automated squash-merge queue configuration (${validMerger.plan} plan).`,
      content: buildMergifyYamlContent({
        devBranch,
        mainBranch,
        requiredChecks: safeChecks,
        accountType: cfg.accountType,
        mergerPlan: validMerger.plan
      })
    })
  }

  const blueprintParams = {
    repoName: safeRepoName,
    owner: cleanHandle,
    mainBranch,
    devBranch,
    hotfixBranch,
    projectType,
    workflowMode: cfg.workflowMode,
    hasShadcn: Boolean(validShadcn),
    shadcnPresetCode: validShadcn?.presetCode,
    hasNextJs,
    hasBackend: Boolean(validBackend),
    auth: validAuth,
    email: validEmail,
    monitoring: validMonitoring,
    stack: validStack
  }

  const resolvedConfigDomains = (() => {
    if (cfg.domains === null) return null
    if (cfg.domains?.production) {
      const explicitDomains = resolveExplicitFourStageDomains(cfg.domains)
      if (explicitDomains) {
        return explicitDomains
      }
    }
    const candidate =
      [
        cfg.vercel?.appDomain,
        cfg.vercel?.userDomain,
        cfg.coolify?.appDomain,
        cfg.coolify?.userDomain,
      ]
        .map((v) => String(v ?? '').trim())
        .find(
          (v) =>
            Boolean(v) &&
            !isPlaceholderDomainInput(v) &&
            !v.toLowerCase().endsWith('.vercel.app')
        ) ?? ''
    if (candidate) {
      const parsed = resolveFourStageCustomDomains(candidate)
      if (parsed) {
        return {
          production: parsed.production,
          staging: parsed.staging,
          hotfix: parsed.hotfix,
          development: parsed.development,
        }
      }
    }
    return null
  })()

  out.push({
    path: 'eggy/README.md',
    category: 'governance',
    description:
      'Centralized Eggy World-Class Production Hub index (Non-AI CLI mode + Prompt-Only AI Autopilot mode).',
    content: buildEggyDirectoryReadme(blueprintParams)
  })
  out.push({
    path: 'eggy/GITFLOW_STRICT.md',
    category: 'governance',
    description:
      'Zero-exception Eggy GitFlow & deployment discipline specification prohibiting out-of-band deployments before governed PR merge & SemVer release.',
    content: buildEggyGitflowStrictMarkdown({
      repoName: safeRepoName,
      mainBranch,
      devBranch,
      hotfixBranch,
      releaseBranch: formatVersionedBranchPattern(cfg.releaseBranch, 'release', 'release-branch'),
      projectType,
      domains: resolvedConfigDomains
    })
  })
  out.push({
    path: 'eggy/AI_AUTOPILOT.md',
    category: 'governance',
    description:
      'Prompt-only feature development protocol for AI coding agents (zero Git/setup friction for users).',
    content: buildEggyAiAutopilotMarkdown(blueprintParams)
  })
  out.push({
    path: 'eggy/CODE_REVIEW_ZERO_PING_PONG.md',
    category: 'governance',
    description:
      'Zero-Ping-Pong automated code review protocol (Micro-PR sizing, Critical/Major-only fixes, & Hard 2-Round Circuit Breaker).',
    content: buildEggyCodeReviewZeroPingPongMarkdown({
      repoName: safeRepoName,
      mainBranch,
      devBranch
    })
  })
  out.push({
    path: 'scripts/verify-security.mjs',
    category: 'governance',
    description:
      'Automated Node 24 zero-risk security verifier scanning for hardcoded secrets, Trojan Source BiDi characters, tracked secret files, and unsafe code execution.',
    content: buildVerifySecurityScriptMjs(safeRepoName)
  })
  out.push({
    path: 'eggy/PRODUCTION_READINESS.md',
    category: 'governance',
    description:
      'Non-negotiable GitHub supply-chain, CodeQL, security headers, rate limiting, & production readiness specification.',
    content: buildProductionReadinessMarkdown({
      repoName: safeRepoName,
      mainBranch,
      devBranch,
      dependabotTargetBranch,
      dependabotCooldownDays,
      projectType
    })
  })
  out.push({
    path: 'eggy/SECRET_ENV_POLICY.md',
    category: 'governance',
    description:
      'Universal always-private secret & sensitive environment variable policy across Vercel and all 3rd-party platforms.',
    content: buildEggySecretEnvPolicyMarkdown({ repoName: safeRepoName })
  })
  out.push({
    path: 'eggy/THIRD_PARTY_STACK.md',
    category: 'governance',
    description:
      'World-Class 3rd-Party Stack matrix and integration invariants.',
    content: buildThirdPartyStackMarkdown(blueprintParams)
  })
  out.push({
    path: 'eggy/FEATURES_SETUP.md',
    category: 'config',
    description:
      'Step-by-step zero-cost account activation & .env wiring guide for Auth, Resend, Sentry+OTel, Turnstile, PostHog, Polar/Stripe, & Cloudflare R2.',
    content: buildFeaturesGuideMarkdown({
      repoName: safeRepoName,
      auth: validAuth,
      email: validEmail,
      monitoring: validMonitoring,
      stack: validStack,
      projectType,
      workflowMode: cfg.workflowMode,
      domains: resolvedConfigDomains
    })
  })
  out.push({
    path: 'eggy/scaffolding/integrations-blueprint.ts',
    category: 'config',
    description:
      'Zero-dependency Node 24 TypeScript production blueprint for Sentry+OTel, Turnstile, Resend+Svix, PostHog, Polar/Stripe, & Cloudflare R2 SigV4.',
    content: buildIntegrationsBlueprintTs()
  })
  out.push({
    path: 'eggy/scaffolding/secret-env-policy.ts',
    category: 'config',
    description:
      'Zero-dependency TypeScript classifier & payload helpers enforcing private/Sensitive env vars across Vercel, Coolify, GitHub Actions, Cloudflare, Expo EAS, and Netlify.',
    content: buildSecretEnvPolicyScaffoldTs()
  })
  out.push({
    path: 'eggy/scaffolding/unit-and-ui.test.ts',
    category: 'config',
    description:
      'Mandatory Node 24 Unit + UI Component & Selectable-Text Cursor Hygiene test suite blueprint.',
    content: buildUnitAndUiTestBlueprintTs(safeRepoName)
  })
  out.push({
    path: 'eggy/scaffolding/e2e.spec.ts',
    category: 'config',
    description:
      'Mandatory Playwright Browser UI & API End-to-End test suite blueprint (Open Source).',
    content: buildPlaywrightE2ESpecBlueprintTs(safeRepoName)
  })
  out.push({
    path: 'eggy/scaffolding/playwright.config.ts',
    category: 'config',
    description:
      'Production Playwright End-to-End browser & API testing configuration blueprint (Open Source).',
    content: buildPlaywrightBlueprintTs()
  })
  out.push({
    path: 'scripts/verify-production-readiness.mjs',
    category: 'governance',
    description:
      'Automated Node 24 verifier enforcing 40-char SHA workflows, CodeQL, CODEOWNERS, eggy/ hub, & production readiness invariants.',
    content: buildVerifyProductionReadinessScript()
  })
  out.push({
    path: 'scripts/provision-auth-mfa.mjs',
    category: 'config',
    description:
      'Zero-Touch Node 24 auto-provisioner for 2FA (RFC 6238 TOTP + AES-256-GCM + 10 Keyed HMAC-SHA256 Recovery Codes) & Passkeys (WebAuthn/FIDO2 + GET /.well-known/webauthn) — zero external keys needed, plus 1-click links for optional Turnstile/OAuth tokens.',
    content: buildProvisionAuthMfaScriptMjs(safeRepoName)
  })
  out.push({
    path: 'scripts/provision-oauth.mjs',
    category: 'config',
    description:
      'Zero-Touch Node 24 auto-provisioner for all 14 Social Auth Providers (auto-encodes Apple AuthKey_<KID>.p8 & verifies non-expiring runtime ES256 JWTs, defaults MICROSOFT_TENANT_ID=common, clears stale localhost redirect overrides in HTTPS production, live-verifies Client ID/Secret credentials, & prints exact Callback URLs + 1-click official Developer Console links).',
    content: buildProvisionOAuthScriptMjs(safeRepoName)
  })
  out.push({
    path: 'scripts/provision-messaging.mjs',
    category: 'config',
    description:
      'Zero-Manual-ID Node 24 auto-provisioner for WhatsApp, Telegram & SMS channels (auto-discovers Meta Phone IDs, creates Twilio Verify VA... Service, detects @BotFather username, & registers webhooks).',
    content: buildProvisionMessagingScriptMjs(safeRepoName)
  })
  out.push({
    path: 'scripts/provision-notifications.mjs',
    category: 'config',
    description:
      'Zero-Touch Node 24 auto-provisioner for Realtime & Push Notifications (auto-generates ECDSA P-256 W3C Web Push VAPID keys, live-verifies Ably Realtime & Pusher Channels, & prints 1-click official console links).',
    content: buildProvisionNotificationsScriptMjs(safeRepoName)
  })

  {
    const protectedList = [
      ...new Set(
        [mainBranch, devBranch, hotfixBranch ?? '', 'release'].filter(
          (b) => Boolean(b) && b.toLowerCase() !== 'none'
        )
      )
    ]

    if (validShadcn) {
      out.push({
        path: 'eggy/DESIGN_SYSTEM.md',
        category: 'governance',
        description: `Non-negotiable shadcn UI Design System specification locked to preset '${validShadcn.presetCode}'.`,
        content: buildDesignSystemMarkdown(validShadcn)
      })
      out.push({
        path: 'eggy/FULLSTACK_APP_BLUEPRINT.md',
        category: 'governance',
        description:
          'Full-stack Surface & UX blueprint: Landing Page, Sticky Headers, Universal Legal Footer, Brand->Landing UX, Google/Apple/Microsoft OAuth + Passkeys, & Profile MFA.',
        content: buildFullstackAppBlueprintMarkdown(blueprintParams)
      })
      out.push({
        path: 'eggy/scaffolding/fullstack-ui-blocks.tsx',
        category: 'config',
        description:
          'Copy-pasteable shadcn/ui React 19 blocks: DoubleSubmitGuard, StickyPageHeader, SiteLegalFooter (Docs/Support/Status/Terms/Privacy/Feedback/Cookie, no Studio), FeedbackActionLink, CookieConsentDialog, HistoryBackButton, Google/Apple/Microsoft OAuth + Passkeys, & 6-Digit Auto-Verify MFA.',
        content: buildFullstackUiBlocksTsx(blueprintParams)
      })
      out.push({
        path: 'scripts/verify-design-system.mjs',
        category: 'governance',
        description: `Automated Node 24 verifier enforcing shadcn preset '${validShadcn.presetCode}' in pre-commit & CI.`,
        content: buildVerifyDesignSystemScript(validShadcn)
      })
      if (hasNextJs) {
        out.push({
          path: 'eggy/NEXTJS_BEST_PRACTICES.md',
          category: 'governance',
          description:
            'Non-negotiable Next.js App Router, React 19 purity, shareable URL state, & SEO specification.',
          content: buildNextJsBestPracticesMarkdown(validShadcn)
        })
        out.push({
          path: 'scripts/verify-nextjs-best-practices.mjs',
          category: 'governance',
          description:
            'Automated Node 24 verifier enforcing Next.js App Router best practices in pre-commit & CI.',
          content: buildVerifyNextJsBestPracticesScript(validShadcn)
        })
      }
    }

    if (validBackend) {
      out.push({
        path: 'eggy/BACKEND_ARCHITECTURE.md',
        category: 'governance',
        description: `Non-negotiable NestJS + pnpm + ${validBackend.database}/${validBackend.orm}/${validBackend.databaseProvider} + ${validBackend.deployment} backend specification.`,
        content: buildBackendArchitectureMarkdown(validBackend)
      })
      out.push({
        path: 'scripts/verify-backend-architecture.mjs',
        category: 'governance',
        description: 'Automated Node 24 verifier enforcing NestJS, pnpm, database, and deployment preset invariants.',
        content: buildVerifyBackendArchitectureScript(validBackend)
      })
      if (validBackend.monorepo || validShadcn?.monorepo) {
        out.push({
          path: 'pnpm-workspace.yaml',
          category: 'config',
          description: 'pnpm monorepo workspace configuration (`apps/*` & `packages/*`).',
          content: buildPnpmWorkspaceYaml({
            includePrismaBuilds: validBackend.database !== 'none' && validBackend.orm === 'prisma'
          })
        })
      }
      out.push({
        path: 'nest-cli.json',
        category: 'config',
        description: `Official NestJS CLI configuration (${validBackend.monorepo ? 'monorepo mode -> apps/api' : 'single-package mode'}).`,
        content: buildNestCliJsonContent(validBackend)
      })
      if (validBackend.database !== 'none' && validBackend.orm === 'prisma') {
        const prismaPrefix = validBackend.monorepo ? 'apps/api/' : ''
        out.push({
          path: `${prismaPrefix}prisma/schema.prisma`,
          category: 'config',
          description: `Prisma 7 schema targeting '${validBackend.database}' (${validBackend.databaseProvider}).`,
          content: buildPrismaSchemaContent(validBackend)
        })
        out.push({
          path: `${prismaPrefix}prisma.config.ts`,
          category: 'config',
          description: 'Prisma 7 CLI & migration configuration (`DIRECT_URL` / `DATABASE_URL`).',
          content: buildPrismaConfigTsContent(validBackend)
        })
      }
      if (validBackend.deployment === 'vercel') {
        const vercelPrefix = validBackend.monorepo ? 'apps/api/' : ''
        out.push(
          {
            path: `${vercelPrefix}vercel.json`,
            category: 'config',
            description:
              'Vercel Serverless deployment configuration locking native builds to main (prod), dev, release/* (stg), and hotfix/* (hot).',
            content: buildBackendVercelJsonContent(validBackend, {
              mainBranch,
              devBranch,
              hotfixBranch,
              dedupeBuilds: Boolean(cfg.vercel?.dedupeBuilds)
            })
          },
          {
            path: '.github/workflows/vercel-deploy.yml',
            category: 'workflow',
            description: `Multi-environment Vercel deploy & ephemeral PR preview workflow (prod='${mainBranch}', dev='${devBranch}', stg='release/*', hot='hotfix/*', plus Draft/PR previews into '${devBranch}').`,
            content: buildBackendVercelDeployWorkflowYaml(mainBranch, devBranch)
          },
          {
            path: 'eggy/VERCEL_INTEGRATIONS.md',
            category: 'governance',
            description: 'Zero-Ops Vercel deployment, multi-domain (prod / stg / dev), & 3rd-party stack guide.',
            content: buildVercelDeploymentGuideMarkdown(safeRepoName, mainBranch)
          }
        )
        if (validBackend.nestjsMau) {
          out.push(
            {
              path: `${vercelPrefix}mau.json`,
              category: 'config',
              description: 'Official NestJS Mau hybrid cloud API configuration (`https://mau.nestjs.com`).',
              content: buildBackendMauJsonContent(validBackend, safeRepoName)
            },
            {
              path: '.github/workflows/mau-deploy.yml',
              category: 'workflow',
              description: `Release-gated Official NestJS Mau deployment workflow triggered on '${mainBranch}'.`,
              content: buildBackendMauDeployWorkflowYaml(validBackend, mainBranch)
            },
            {
              path: 'eggy/NESTJS_MAU_DEPLOYMENT.md',
              category: 'governance',
              description: 'Official NestJS Mau, Devtools & Observe deployment and diagnostics guide.',
              content: buildNestJsMauGuideMarkdown(safeRepoName, mainBranch)
            }
          )
        }
      } else if (validBackend.deployment === 'mau') {
        const mauPrefix = validBackend.monorepo ? 'apps/api/' : ''
        out.push(
          {
            path: `${mauPrefix}mau.json`,
            category: 'config',
            description: 'Official NestJS Mau Managed Cloud deployment configuration (`https://mau.nestjs.com`).',
            content: buildBackendMauJsonContent(validBackend, safeRepoName)
          },
          {
            path: '.github/workflows/mau-deploy.yml',
            category: 'workflow',
            description: `Release-gated Official NestJS Mau deployment workflow triggered on '${mainBranch}'.`,
            content: buildBackendMauDeployWorkflowYaml(validBackend, mainBranch)
          },
          {
            path: 'eggy/NESTJS_MAU_DEPLOYMENT.md',
            category: 'governance',
            description: 'Official NestJS Mau, Devtools & Observe deployment and diagnostics guide.',
            content: buildNestJsMauGuideMarkdown(safeRepoName, mainBranch)
          }
        )
      } else if (validBackend.deployment === 'coolify') {
        const coolifyCfg = cfg.coolify ?? createDefaultCoolifyHostingConfiguration(safeRepoName)
        const normalizedCloud = normalizeCoolifyCloudProvider(coolifyCfg.cloudProvider, 'google-cloud')
        const cloudPreset = getCoolifyCloudProviderPreset(normalizedCloud)
        out.push(
          {
            path: 'Dockerfile',
            category: 'config',
            description: 'Hardened multi-stage Node 24 Alpine production Dockerfile for Coolify v4 (non-root, /api/health).',
            content: buildBackendCoolifyDockerfile(validBackend)
          },
          {
            path: '.dockerignore',
            category: 'config',
            description: 'Excludes secrets, git metadata, and local build caches from Docker build context.',
            content: buildBackendDockerignoreContent({
              backofficeStaffStorePath: cfg.backofficeStaffStorePath,
              contextRoot: cfg.backofficeStaffStoreContextRoot
            })
          },
          {
            path: 'coolify.compose.yaml',
            category: 'config',
            description: 'Coolify v4 production Docker Compose stack with healthchecks, log rotation, and 3rd-party env bindings.',
            content: buildBackendCoolifyComposeYaml(validBackend, safeRepoName, mainBranch)
          },
          {
            path: 'infra/coolify-cloud-init.yaml',
            category: 'config',
            description: `Zero-Trust #cloud-config bootstrap for ${cloudPreset.name} (Ed25519 SSH, 2 GB swap, Tailscale, UFW blocking :8000, Coolify v4).`,
            content: buildCoolifyCloudInitYaml({
              networkSecurity: coolifyCfg.networkSecurity,
              ingress: coolifyCfg.ingress
            })
          },
          {
            path: 'infra/provision-coolify-vm.sh',
            category: 'config',
            description: `Automated VM provisioning script targeting ${cloudPreset.name} (${cloudPreset.costBadge}).`,
            content: buildCloudProvisioningScript({
              provider: normalizedCloud,
              instanceName: `${safeRepoName}-coolify`,
              region: coolifyCfg.region || cloudPreset.defaultRegion,
              instanceType: coolifyCfg.instanceType || cloudPreset.defaultInstanceType,
              ingress: coolifyCfg.ingress
            })
          },
          {
            path: '.github/workflows/coolify-deploy.yml',
            category: 'workflow',
            description: `Multi-environment Coolify v4 auto-deploy workflow (prod on '${mainBranch}', stg strictly on 'release/*', dev on '${devBranch}') + live /api/health probe.`,
            content: buildBackendCoolifyDeployWorkflowYaml(mainBranch, devBranch)
          },
          {
            path: 'eggy/COOLIFY_SELF_HOSTING.md',
            category: 'governance',
            description: 'Zero-Trust Coolify self-hosting guide (Ed25519 SSH, Tailscale, Cloudflare Tunnel, Resend SMTP, R2 backups).',
            content: buildCoolifySelfHostingGuideMarkdown(safeRepoName, mainBranch)
          }
        )
        if (validBackend.nestjsMau) {
          const coolifyMauPrefix = validBackend.monorepo ? 'apps/api/' : ''
          out.push(
            {
              path: `${coolifyMauPrefix}mau.json`,
              category: 'config',
              description: 'Official NestJS Mau hybrid cloud API configuration (`https://mau.nestjs.com`).',
              content: buildBackendMauJsonContent(validBackend, safeRepoName)
            },
            {
              path: '.github/workflows/mau-deploy.yml',
              category: 'workflow',
              description: `Release-gated Official NestJS Mau deployment workflow triggered on '${mainBranch}'.`,
              content: buildBackendMauDeployWorkflowYaml(validBackend, mainBranch)
            },
            {
              path: 'eggy/NESTJS_MAU_DEPLOYMENT.md',
              category: 'governance',
              description: 'Official NestJS Mau, Devtools & Observe deployment and diagnostics guide.',
              content: buildNestJsMauGuideMarkdown(safeRepoName, mainBranch)
            }
          )
        }
      }
    }

    const importHeaders = [
      '@eggy/GITFLOW_STRICT.md',
      '@eggy/AI_AUTOPILOT.md',
      '@eggy/CODE_REVIEW_ZERO_PING_PONG.md',
      ...(validShadcn ? ['@eggy/DESIGN_SYSTEM.md'] : []),
      ...(hasNextJs ? ['@eggy/NEXTJS_BEST_PRACTICES.md'] : []),
      ...(validBackend ? ['@eggy/BACKEND_ARCHITECTURE.md'] : []),
      '@eggy/THIRD_PARTY_STACK.md',
      '@eggy/PRODUCTION_READINESS.md',
      '@eggy/SECRET_ENV_POLICY.md'
    ].join('\n')

    const bootstrapSections = [
      ...(validShadcn
        ? [
            `## Frontend Bootstrap (\`shadcn\` Preset \`${validShadcn.presetCode}\`)\n\n\`\`\`sh\n${buildShadcnInitCommand(validShadcn)}\n\`\`\``
          ]
        : []),
      ...(validBackend
        ? [
            `## Backend Bootstrap (\`nestjs\` + \`pnpm\`)\n\n\`\`\`sh\n${buildNestJsInitCommand(validBackend)}\n\`\`\``
          ]
        : [])
    ].join('\n\n')
    const bootstrapBlock = bootstrapSections ? `\n${bootstrapSections}\n` : ''

    const verifyCmdLines = [
      'node scripts/verify-security.mjs',
      'node scripts/verify-production-readiness.mjs',
      ...(validShadcn ? ['node scripts/verify-design-system.mjs'] : []),
      ...(hasNextJs ? ['node scripts/verify-nextjs-best-practices.mjs'] : []),
      ...(validBackend ? ['node scripts/verify-backend-architecture.mjs'] : []),
      'pnpm lint',
      'pnpm test'
    ].join('\n')

    const ruleItems = [
      '1. **Exclusive `pnpm`, GitHub supply-chain, & production safety (`eggy/PRODUCTION_READINESS.md` & `eggy/THIRD_PARTY_STACK.md`).** Use `pnpm` exclusively (`package-lock.json` and `yarn.lock` are forbidden). Never commit secrets (`.env*`, `*.pem`), never bypass `.githooks/pre-commit`, pin third-party GitHub Actions to full 40-char commit SHAs with `persist-credentials: false`, keep CodeQL & Dependency Review active, reuse zero-bloat blueprints in `eggy/scaffolding/*`, and pass `node scripts/verify-production-readiness.mjs`.',
      `2. **Strict Eggy GitFlow, \`release/*\` & \`hotfix/v*\` \`fix/*\`-ONLY Rule, Mandatory Auto-\`${devBranch}\` Task Creation, Cloud-Signed Tags, & Zero Out-of-Band Deployments (\`eggy/GITFLOW_STRICT.md\` & \`eggy/AI_AUTOPILOT.md\`).** Direct commits and local merges on ${protectedList.map((b) => `\`${b}\``).join(', ')} are blocked, and manual \`git checkout -b\` / \`git switch -c\` is forbidden. **Every \`release/*\` (\`release/vX.Y.Z\`) and \`${hotfixBranch ?? 'hotfix'}/v*\` branch strictly accepts ONLY non-breaking \`fix/*\` (\`fix: <summary>\`) changes** — whenever a user requests ANY non-\`fix\` task (\`feat\`, \`docs\`, \`refactor\`, \`perf\`, \`test\`, \`chore\`, \`ci\`, \`build\`, \`style\`, \`revert\`, or any breaking \`!\` change), even while currently checked out on \`release/*\`, \`${hotfixBranch ?? 'hotfix'}/v*\`, \`${mainBranch}\`, \`${devBranch}\`, or an active \`fix/*\` staging/hotfix branch, the AI agent **MUST** immediately run \`eggy task <non-fix-type> "<summary>"\` (add \`--carry\` only if uncommitted edits already exist) to automatically create the 1:1 GitHub Issue and create-or-checkout \`<type>/<slug>\` from \`origin/${devBranch}\`. For bugfixes specifically targeting an active staged \`release/vX.Y.Z\`, run \`eggy task fix "<bug>" --release\`; for urgent production fixes, run \`eggy hotfix "<bug>"\` (or \`eggy task fix "<bug>" --hotfix\`). Keep 1:1 Issue<->branch naming (\`<type>: <summary>\` <-> \`<type>/<slug>\`; multiple commits allowed inside that branch via \`eggy commit\`), keep only standing \`${mainBranch}\` and \`${devBranch}\` branches locally once tasks/releases merge, never ask users for local GPG keys (Eggy signs release & floating tags in the cloud on \`api.eggy.sh\`), and use 1-time \`eggy npm trust\` (never manual browser \`/access\` clicks) for public npm packages. NEVER deploy uncommitted or unmerged code to \`dev\`, \`stg\`, \`hot\`, or \`prod\` via ad-hoc CLI commands (\`vercel deploy\`, \`vercel --prod\`, \`npm publish\`, \`docker push\`, etc.) before governed PR merge & SemVer release, and NEVER tag, push, merge into protected branches, release, or deploy (\`eggy push\`, \`git push\`, \`eggy release\`, \`eggy production\`) unless explicitly requested by the user.`,
      `3. **Mandatory Per-Prompt Remote-First Base Sync, Conflict Resolution, Fast Uncommitted Re-Check, & Local Auto-Commit (\`1 Prompt Completed = 1 New Commit\` via \`eggy commit\`) + 5 Strict Eggy Task Rules.** Every new task started via \`eggy task\` or Eggy Studio **MUST**: (1) always add/update **unit tests** (plus **integration**, **component**, and **E2E tests** when applicable); (2) always update **\`README.md\`** whenever the task relates to documented behavior or affects repository users/readers; (3) always run **unit, integration, component, and E2E test suites** at the end of the task (100% pass); (4) always run **code lint checks** (\`eslint\` by default, zero errors/warnings); and (5) always run **security checks** (secret/Trojan-Source scan + \`scripts/verify-production-readiness.mjs\` / security verifiers). Every single time you finish executing **any** user prompt that modifies, adds, or deletes any file (\`git status --porcelain\` non-empty; pure read-only Q&A with 0 changed files skips committing) on a governed work branch (\`<type>/<slug>\` or \`<type>/<scope>/<slug>\`; if dirty edits occurred on a protected branch, rescue them first via \`eggy task feat "<short-task-title>" --carry\`) and **100%** of all 5 checks pass: (a) always sync/pull from its base branch first — prioritizing its remote \`origin/<baseBranch>\` (e.g. \`origin/${devBranch}\`), falling back to local \`<baseBranch>\` only when offline; (b) if any conflict markers (\`<<<<<<< / ======= / >>>>>>>\`) occur, immediately resolve all conflicts semantically preserving both upstream \`origin/<baseBranch>\` changes and the branch's intent (never blindly drop code with \`--ours\`/\`--theirs\`); (c) re-run non-committing checks scoped strictly to **only the uncommitted / newly affected files** (incremental lint/security/typecheck, targeted verifiers, and targeted tests) so checking stays fast while guaranteeing **100% pass**; and (d) **before ending your reply**, auto-commit locally once via \`eggy commit --check --title "<type>[(<scope>)]: <summary>" --desc "<concise change description>"\` (or \`npx --yes @eggysh/cli@latest commit --check ...\` if \`eggy\` is not globally in \`PATH\`; following the task's scope when applicable or omitting scope when unscoped/unrelated, without pushing — **1 completed prompt = 1 new local commit**, all squashing cleanly when merged into \`${devBranch}\`).`
    ]
    if (validShadcn) {
      ruleItems.push(
        `${ruleItems.length + 1}. **Immutable UI Design System, Universal Scrollability & Shell Standards (\`eggy/DESIGN_SYSTEM.md\` — \`shadcn\` preset \`${validShadcn.presetCode}\`, \`rtl: ${validShadcn.rtl}\`).** Every UI change MUST strictly obey \`eggy/DESIGN_SYSTEM.md\` (universal width/height scrollability via \`min-w-0 grid-cols-1\` + horizontal-scroll \`<Table>\`/\`<TabsList>\`/\`<pre>\` + vertical-scroll overlays, direct \`<CardAction>\` inside \`<CardHeader>\`, top-left Brand click -> Landing Page, zero redundant \`Surfaces\`/\`Ecosystem\` groups in Left \`<Sidebar>\`, zero env/stage badges or switchers in any header, zero app-name double naming in header breadcrumbs, standardized \`SiteLegalFooter\` across every route including error/not-found boundaries, and a default-collapsed \`defaultOpen={false}\` Right Activity Sidebar for Notifications + Chatbox on every authenticated workspace/backoffice shell) and pass \`node scripts/verify-design-system.mjs\`.`
      )
    }
    if (hasNextJs) {
      ruleItems.push(
        `${ruleItems.length + 1}. **Immutable Next.js App Router Thin-RSC + Client-Side First Best Practices (\`eggy/NEXTJS_BEST_PRACTICES.md\`).** Preserve official \`shadcn\` primitives untouched; keep \`layout.tsx\`/\`page.tsx\` as thin Server Components (Metadata/SEO, \`0ms\` cookie/session/VPN gates) while building non-SEO interactive dashboards, tables, tabs, forms, and modals Client-Side First (\`"use client"\`, \`next/dynamic\`, per-tab client SWR fetching, \`useDeferredValue\`), and pass \`node scripts/verify-nextjs-best-practices.mjs\`.`
      )
    }
    if (validBackend) {
      ruleItems.push(
        `${ruleItems.length + 1}. **Immutable Backend Architecture (\`eggy/BACKEND_ARCHITECTURE.md\` — \`${validBackend.framework}\` + \`${validBackend.packageManager}\` + \`${validBackend.database}/${validBackend.orm}/${validBackend.databaseProvider}\` + \`${validBackend.deployment}\`).** Every backend or database change MUST strictly obey \`eggy/BACKEND_ARCHITECTURE.md\` and pass \`node scripts/verify-backend-architecture.mjs\`.`
      )
    }

    out.push({
      path: 'AGENTS.md',
      category: 'governance',
      description: 'Thin root AI agent entrypoint importing all specifications and blueprints from eggy/.',
      content: `${importHeaders}

# AGENTS.md

Instructions for AI coding agents working in **${safeRepoName}** (${safeDescription}). All detailed AI specifications and reference blueprints live in \`eggy/\`.
${bootstrapBlock}
## Required Verification

\`\`\`sh
${verifyCmdLines}
\`\`\`

## Non-Negotiable Rules

${ruleItems.join('\n')}
`
    })

    const agentEntrypointImports = [
      '@AGENTS.md',
      '@eggy/GITFLOW_STRICT.md',
      '@eggy/AI_AUTOPILOT.md',
      '@eggy/CODE_REVIEW_ZERO_PING_PONG.md',
      ...(validShadcn ? ['@eggy/DESIGN_SYSTEM.md'] : []),
      ...(hasNextJs ? ['@eggy/NEXTJS_BEST_PRACTICES.md'] : []),
      ...(validBackend ? ['@eggy/BACKEND_ARCHITECTURE.md'] : []),
      '@eggy/THIRD_PARTY_STACK.md',
      '@eggy/PRODUCTION_READINESS.md',
      '@eggy/SECRET_ENV_POLICY.md'
    ].join('\n')

    out.push({
      path: 'CLAUDE.md',
      category: 'governance',
      description: 'Claude Code instruction entrypoint importing eggy/ specifications.',
      content: `${agentEntrypointImports}\n`
    })

    out.push({
      path: 'GEMINI.md',
      category: 'governance',
      description: 'Gemini CLI / Antigravity instruction entrypoint importing eggy/ specifications.',
      content: `${agentEntrypointImports}\n`
    })

    if (validShadcn?.monorepo) {
      const webAgentsImports = [
        '@../../AGENTS.md',
        '@../../eggy/DESIGN_SYSTEM.md',
        ...(hasNextJs ? ['@../../eggy/NEXTJS_BEST_PRACTICES.md'] : [])
      ].join('\n')
      const webAgentsNextTail = hasNextJs
        ? `, strictly obey \`eggy/NEXTJS_BEST_PRACTICES.md\`, and pass both \`node scripts/verify-design-system.mjs\` and \`node scripts/verify-nextjs-best-practices.mjs\`.`
        : ` and pass \`node scripts/verify-design-system.mjs\`.`
      out.push({
        path: 'apps/web/AGENTS.md',
        category: 'governance',
        description: hasNextJs
          ? 'Web workspace agent instructions enforcing eggy/DESIGN_SYSTEM.md and eggy/NEXTJS_BEST_PRACTICES.md.'
          : 'Web workspace agent instructions enforcing eggy/DESIGN_SYSTEM.md.',
        content: `${webAgentsImports}

# Web Application UI Rule (\`apps/web\`)

All pages, layouts, charts, and components in \`apps/web\` MUST strictly follow \`eggy/DESIGN_SYSTEM.md\` (official \`shadcn\` preset \`${validShadcn.presetCode}\`, \`rtl: ${validShadcn.rtl}\`, \`pointer: ${validShadcn.pointer}\`, universal width/height scrollability with \`min-w-0 grid-cols-1\` & direct \`<CardAction>\`, top-left Brand -> Landing Page, zero redundant \`Surfaces\` menus in Left \`<Sidebar>\`, zero env/stage badges in headers, zero app-name double naming in header breadcrumbs, standardized \`SiteLegalFooter\` across all routes, and a default-collapsed Right Activity Sidebar for Notifications & Chatbox on workspace/backoffice shells)${webAgentsNextTail} For every task, add unit/component (+ integration/E2E) tests, update \`README.md\` when user-facing behavior changes, run unit/integration/component/E2E tests, code lint (\`eslint\` default), and security checks, and finish every completed prompt that modifies any file by running \`eggy commit --check\` (or \`npx --yes @eggysh/cli@latest commit --check\`) from the repository root without pushing (\`1 prompt completed = 1 new local commit\`).
`
      })

      out.push({
        path: 'packages/ui/AGENTS.md',
        category: 'governance',
        description: 'UI package agent instructions enforcing eggy/DESIGN_SYSTEM.md.',
        content: `@../../AGENTS.md
@../../eggy/DESIGN_SYSTEM.md

# Shared UI Package Rule (\`packages/ui\`)

\`packages/ui\` is locked to official \`shadcn\` preset \`${validShadcn.presetCode}\` (\`rtl: ${validShadcn.rtl}\`, \`pointer: ${validShadcn.pointer}\`). Never drift from \`eggy/DESIGN_SYSTEM.md\`, add/update unit & component tests for every task, update \`README.md\` when relevant, run tests, \`eslint\` lint, security checks, and \`node scripts/verify-design-system.mjs\`, and finish every prompt that changes files with \`eggy commit --check\` (or \`npx --yes @eggysh/cli@latest commit --check\`) without pushing (\`1 prompt completed = 1 new local commit\`).
`
      })
    }

    if (validBackend?.monorepo) {
      out.push({
        path: 'apps/api/AGENTS.md',
        category: 'governance',
        description: 'NestJS API workspace agent instructions enforcing eggy/BACKEND_ARCHITECTURE.md.',
        content: `@../../AGENTS.md
@../../eggy/BACKEND_ARCHITECTURE.md

# NestJS Monorepo Backend Rule (\`apps/api\`)

All modules, controllers, services, database schemas, and serverless entrypoints in \`apps/api\` MUST strictly follow \`eggy/BACKEND_ARCHITECTURE.md\` (\`${validBackend.framework}\`, \`${validBackend.packageManager}\`, \`${validBackend.database}/${validBackend.orm}/${validBackend.databaseProvider}\`, \`${validBackend.deployment}\`), add/update unit & integration/E2E tests for every task, update \`README.md\` when relevant, pass \`eslint\` lint, security checks, full test suites, and \`node scripts/verify-backend-architecture.mjs\`, and finish every prompt that changes files with \`eggy commit --check\` (or \`npx --yes @eggysh/cli@latest commit --check\`) without pushing (\`1 prompt completed = 1 new local commit\`).
`
      })
    }

    const reviewerBullet =
      safeReviewer && safeReviewer !== 'none'
        ? `\n- Configured automated PR reviewer app: \`${safeReviewer}\`.`
        : ''
    const copilotRefs = [
      '[AGENTS.md](../AGENTS.md)',
      '[eggy/GITFLOW_STRICT.md](../eggy/GITFLOW_STRICT.md)',
      '[eggy/AI_AUTOPILOT.md](../eggy/AI_AUTOPILOT.md)',
      '[eggy/CODE_REVIEW_ZERO_PING_PONG.md](../eggy/CODE_REVIEW_ZERO_PING_PONG.md)',
      ...(validShadcn ? ['[eggy/DESIGN_SYSTEM.md](../eggy/DESIGN_SYSTEM.md)'] : []),
      ...(hasNextJs ? ['[eggy/NEXTJS_BEST_PRACTICES.md](../eggy/NEXTJS_BEST_PRACTICES.md)'] : []),
      ...(validBackend ? ['[eggy/BACKEND_ARCHITECTURE.md](../eggy/BACKEND_ARCHITECTURE.md)'] : []),
      '[eggy/THIRD_PARTY_STACK.md](../eggy/THIRD_PARTY_STACK.md)',
      '[eggy/PRODUCTION_READINESS.md](../eggy/PRODUCTION_READINESS.md)',
      '[eggy/SECRET_ENV_POLICY.md](../eggy/SECRET_ENV_POLICY.md)'
    ].join(', ')
    const copilotPresetBullets = [
      `- **Strict Eggy GitFlow, Cloud Signing, & Zero Out-of-Band Deployments (\`eggy/GITFLOW_STRICT.md\`)**: Never violate Eggy GitFlow — keep 1:1 Issue<->branch naming, prune merged local branches down to standing \`${mainBranch}\`/\`${devBranch}\`, never ask users for local GPG keys or manual \`npmjs.com/.../access\` steps (use cloud-signed tags & \`eggy npm trust\`), never commit directly on protected branches, never run ad-hoc CLI deployments (\`vercel deploy\`, \`vercel --prod\`, \`npm publish\`, \`docker push\`) before governed PR merge & SemVer release, and never tag, push, merge into protected branches, release, or deploy unless explicitly requested by the user.`,
      `- **GitHub & Production Readiness (\`eggy/PRODUCTION_READINESS.md\` & \`eggy/THIRD_PARTY_STACK.md\`)**: Keep CodeQL, Dependency Review, 40-char SHA workflow pins, security headers, rate limiting, and \`X-Request-Id\` correlation passing \`node scripts/verify-production-readiness.mjs\`.`,
      `- **Universal Private Secret & Env Policy (\`eggy/SECRET_ENV_POLICY.md\`)**: Always store secrets & unknown server env vars as private/Sensitive (\`type: "sensitive"\` on Vercel with isolated \`["production"]\`, encrypted Secrets on GitHub Actions, \`is_shown_once: true\` runtime-only on Coolify, \`secret_text\` on Cloudflare, \`--visibility secret\` on Expo EAS), and never expose secrets in \`NEXT_PUBLIC_*\` or CLI flags.`,
      ...(validShadcn
        ? [
            `- **UI Design System (\`eggy/DESIGN_SYSTEM.md\` — \`shadcn\` preset \`${validShadcn.presetCode}\`, \`rtl: ${validShadcn.rtl}\`)**: Every frontend or UI change MUST obey [eggy/DESIGN_SYSTEM.md](../eggy/DESIGN_SYSTEM.md) and pass \`node scripts/verify-design-system.mjs\`.`
          ]
        : []),
      ...(hasNextJs
        ? [
            `- **Next.js App Router Best Practices (\`eggy/NEXTJS_BEST_PRACTICES.md\`)**: Preserve official \`shadcn\` primitives untouched and ensure all custom Next.js pages, layouts, hooks, Server Actions, URL state, and SEO metadata obey [eggy/NEXTJS_BEST_PRACTICES.md](../eggy/NEXTJS_BEST_PRACTICES.md) and pass \`node scripts/verify-nextjs-best-practices.mjs\`.`
          ]
        : []),
      ...(validBackend
        ? [
            `- **Backend Architecture (\`eggy/BACKEND_ARCHITECTURE.md\` — \`${validBackend.framework}\` + \`${validBackend.packageManager}\` + \`${validBackend.database}/${validBackend.orm}/${validBackend.databaseProvider}\` + \`${validBackend.deployment}\`)**: Every backend or database change MUST obey [eggy/BACKEND_ARCHITECTURE.md](../eggy/BACKEND_ARCHITECTURE.md) and pass \`node scripts/verify-backend-architecture.mjs\`.`
          ]
        : [])
    ].join('\n')

    out.push({
      path: '.github/copilot-instructions.md',
      category: 'governance',
      description: 'GitHub Copilot repository instructions enforcing preset specifications and GitOps.',
      content: `# GitHub Copilot Instructions — ${safeRepoName}

See ${copilotRefs} for full repository rules.

## Key Guidelines

- Use \`pnpm\` exclusively across all packages and workflows; never commit \`package-lock.json\` or \`yarn.lock\`.
- Never log or hardcode tokens, credentials, or private keys.
- Pin all GitHub Actions in \`.github/workflows/*.yml\` to full 40-char commit SHAs with minimal \`permissions\` and \`persist-credentials: false\`.
${copilotPresetBullets}
- Follow governed GitFlow branch rules: **\`release/*\` and \`${hotfixBranch ?? 'hotfix'}/v*\` accept ONLY non-breaking \`fix/*\` (\`fix: <summary>\`) tasks**. Whenever asked for any non-\`fix\` task (\`feat\`, \`docs\`, \`refactor\`, \`perf\`, \`test\`, \`chore\`, \`ci\`, \`build\`, \`style\`, \`revert\`, or breaking \`!\`) — even while on \`release/*\` or \`${hotfixBranch ?? 'hotfix'}/v*\` — immediately run \`eggy task <type> "<summary>"\` to create the 1:1 GitHub Issue and create-or-checkout \`<type>/<slug>\` from \`origin/${devBranch}\` (never manual \`git checkout -b\`). Squash-merge \`<type>: <summary>\` PRs into \`${devBranch}\`, use \`eggy task fix "<bug>" --release\` for staging fixes, use \`eggy hotfix "<bug>"\` (\`fix/<slug> -> ${hotfixBranch ?? 'hotfix'}/v* -> ${mainBranch}\`) for signed production hotfixes, and merge-commit \`release: v<version>\` PRs into \`${mainBranch}\`.
- **Per-Prompt Base-Branch Sync, Fast Uncommitted Re-Check, & Local Auto-Commit (\`1 Prompt Completed = 1 New Commit\` via \`eggy commit\`) + 5 Strict Eggy Task Rules**: For every task started via \`eggy task\` or Eggy Studio, ALWAYS: (1) add/update unit tests (+ integration, component, & E2E tests as needed), (2) update \`README.md\` when related to documented behavior or affecting users/readers, (3) execute unit, integration, component, and E2E test suites at task completion, (4) run code lint (\`eslint\` by default), and (5) run security checks. Every single time you finish executing **any** user prompt that changes files (\`git status --porcelain\` non-empty) and passes 100% of all checks, always sync from the task's base branch first (\`origin/<baseBranch>\`, e.g. \`origin/${devBranch}\`, falling back to local \`<baseBranch>\` only when offline; resolving any conflicts semantically while preserving both \`origin/<baseBranch>\` and branch intent), re-run fast non-committing checks scoped to uncommitted changes (incremental lint/security/typecheck and targeted tests) until 100% pass, and auto-commit locally once before ending your reply via \`eggy commit --check\` (or \`npx --yes @eggysh/cli@latest commit --check\` if \`eggy\` is not globally installed; following task scope when relevant or omitting unrelated scope, without pushing unless requested).${reviewerBullet}
`
    })
  }

  const parsedPreviewAppId =
    cfg.workflowMode === 'app' && /^\d+$/.test(cfg.githubAppId.trim())
      ? Number(cfg.githubAppId.trim())
      : null

  const rulesets = buildRulesetPayloads({
    mode: cfg.accountType,
    botReviewer: safeReviewer === 'none' ? '' : safeReviewer,
    mainBranch,
    devBranch,
    releaseBranch: cfg.releaseBranch,
    hotfixBranch,
    dependabotPoolBranch: effectiveDependabot.dependabotPoolBranch,
    requiredStatusChecks: ['validate', ...safeChecks.filter((c) => c !== 'validate')],
    statusCheckIntegrationId: GITHUB_ACTIONS_INTEGRATION_ID,
    eggyAppId: parsedPreviewAppId,
    gitopsMode: cfg.workflowMode === 'app' ? 'app' : 'actions'
  })

  out.push({
    path: 'rulesets.preview.json',
    category: 'governance',
    description: 'GitHub Repository Branch & Tag Rulesets payload (signed commits, merge/squash gates).',
    content: `${JSON.stringify(rulesets, null, 2)}\n`
  })

  out.push({
    path: '.env.example',
    category: 'server',
    description: 'Environment template for self-hosting Eggy App / OIDC Token Broker.',
    content: buildServerEnvTemplate(cfg)
  })

  return out.map((item) => ({
    ...item,
    content: stampEggyGeneratedFileHeader(item.path, item.content, {
      license: cfg.license,
    }),
  }))
}
