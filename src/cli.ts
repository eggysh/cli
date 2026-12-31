#!/usr/bin/env node
/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */

import { existsSync, fstatSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { CliError } from './auth.js'
import {
  AUTH_OAUTH_FIELD_BY_PROVIDER,
  AUTH_OAUTH_PROVIDERS,
  type AiStackProvider,
  type ContainerRegistryStackProvider,
  type MessagingRoutingStackStrategy,
  type MessagingStackProvider,
  type ProjectManagementStackProvider,
  type SmsGatewayStackProvider,
  type TelegramGatewayStackProvider,
  type WhatsAppGatewayStackProvider,
  validateAuthFeatureConfiguration,
  validateEmailFeatureConfiguration,
  validateMergerFeatureConfiguration,
  validateMonitoringFeatureConfiguration,
  validateReviewerFeatureConfiguration,
  validateStackFeatureConfiguration,
  validateTesterFeatureConfiguration,
  type AnalyticsProvider,
  type AuthFeatureConfiguration,
  type BillingStackProvider,
  type BotProtectionProvider,
  type CacheProvider,
  type E2EProvider,
  type EmailFeatureConfiguration,
  type EmailPlan,
  type EmailProvider,
  type MergerFeatureConfiguration,
  type MergerPlan,
  type MergerProvider,
  type MonitoringFeatureConfiguration,
  type MonitoringPlan,
  type MonitoringProvider,
  type QueueProvider,
  type ReviewerFeatureConfiguration,
  type ReviewerPlan,
  type ReviewerProvider,
  type StorageProvider,
  type TesterFeatureConfiguration,
  type TesterPlan,
  type TesterProvider,
  type UptimeProvider,
  type WorldClassStackConfiguration
} from './features-preset.js'
import {
  validateBackendConfiguration,
  type BackendConfiguration,
  type BackendDatabase,
  type BackendDatabaseProvider,
  type BackendDeploymentProvider,
  type BackendOrm
} from './backend-preset.js'
import {
  createEmptyRepository,
  normalizeOptionalPhoneE164,
  parseRepoTarget,
  resolveDefaultRepoNameFromCwd,
  resolveInitialAiPromptInput,
  resolveMarketplaceIconFileInput,
  resolveMultiEnvDomains,
  runFullCreateWorkflow,
  validateBotAssigneeInput,
  validateBotReviewerInput,
  validateBranchNameInput,
  validateCreateDeploymentInput,
  validateEggyAppInput,
  validateGitopsModeInput,
  validateLicenseInput,
  validateVersionedBranchPatternInput,
  type CreateDeploymentMethod,
  type RepoVisibility
} from './commands/create.js'
import {
  AUDIT_HELP,
  BILLING_HELP,
  CHAT_HELP,
  CONFIG_HELP,
  DEVICE_HELP,
  GRAPH_HELP,
  INTEGRATIONS_HELP,
  MONITORING_HELP,
  NOTIFICATIONS_HELP,
  ORG_HELP,
  PROFILE_HELP,
  REPO_HELP,
  runCloudParityCommand,
  SPACES_HELP,
  TEAM_HELP
} from './commands/cloud.js'
import {
  CREATE_AI_MODELS,
  CREATE_AI_THINKING_LEVELS,
  CREATE_ANDROID_PLAY_TRACKS,
  CREATE_DEFAULT_THEMES,
  CREATE_DESKTOP_FRAMEWORKS,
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
  CREATE_MOBILE_FRAMEWORKS,
  CREATE_MOBILE_PLATFORMS,
  CREATE_NOTIFICATION_TRANSPORTS,
  CREATE_NPM_REGISTRY_TARGETS,
  CREATE_PROD_SUBDOMAIN_MODES,
  CREATE_SHELL_MODES,
  createDefaultCustomLayers,
  createDefaultCustomProjectLayers,
  createDefaultDistributionConfig,
  createDefaultDomainSubdomainConfig,
  createDefaultEggyCreatePresetState,
  createDefaultGovernanceSelection,
  createDefaultNotificationSelection,
  createDefaultSurfaceSelection,
  decodeEggyCreatePresetToken,
  DESKTOP_ONLY_CLI_WARNING_TEXT,
  encodeEggyCreatePresetToken,
  getRegisteredEggyPresetTokenPayload,
  isRegistryBackedEggyPresetToken,
  resolveEggyCreatePresetTokenAsync,
  syncEggyPresetTokenToRegistryAsync,
  isValidAppleTeamId,
  isValidDockerImageNamespace,
  isValidIosAppStoreNumericId,
  isValidNpmPackageName,
  isValidReverseDnsAppId,
  MAX_SOCIAL_AUTH_PROVIDERS,
  parseAdditionalDatabaseSpec,
  parsePaymentGatewaysCsv,
  parseProgrammingLanguagesCsv,
  parseSurfacesCsv,
  resolveCustomDomainSubdomainsPreview,
  resolveMappedProjectTypeForArchitecture,
  resolveZeroDomainFallbackPreview,
  sanitizeCustomLanguageLabel,
  sanitizeDistributionConfig,
  sanitizeGitHubWebhookEventsCsv,
  architectureContainsFullstack,
  sanitizeSubdomainLabel,
  type EggyCreateAdditionalDatabase,
  type EggyCreateAiModelId,
  type EggyCreateAiPromptConfig,
  type EggyCreateAiThinkingLevel,
  type EggyCreateAndroidPlayTrack,
  type EggyCreateArchitecturePresetId,
  type EggyCreateCustomLayers,
  type EggyCreateDefaultTheme,
  type EggyCreateDesktopFramework,
  type EggyCreateDesktopTargetOs,
  type EggyCreateDistributionConfig,
  type EggyCreateDockerBaseRuntime,
  type EggyCreateDockerPlatform,
  type EggyCreateDockerRegistryTarget,
  type EggyCreateDomainSubdomainConfig,
  type EggyCreateGitHubActionBrandingColor,
  type EggyCreateGitHubActionBrandingIcon,
  type EggyCreateGitHubAppPermissionPreset,
  type EggyCreateGitHubMarketplaceCategory,
  type EggyCreateGitHubMarketplaceSecondaryCategory,
  type EggyCreateIosReleaseTrack,
  type EggyCreateMobileFramework,
  type EggyCreateMobilePlatform,
  type EggyCreateNotificationSelection,
  type EggyCreateNotificationTransport,
  type EggyCreateNpmRegistryTarget,
  type EggyCreatePaymentGatewayId,
  type EggyCreateProdSubdomainMode,
  type EggyCreateShellMode,
  type EggyCreateSurfaceSelection
} from './eggy-preset-token.js'
import {
  inspectWorkspaceTelemetry,
  queryLocalDaemonStatus,
  readRegisteredWorkspacePaths,
  registerWorkspacePath,
  runDaemonForegroundServer,
  spawnDetachedLocalDaemon,
  stopLocalDaemon,
  unregisterWorkspacePath
} from './commands/daemon.js'
import {
  runHotfixWorkflow
} from './commands/hotfix.js'
import {
  runCoolifyWorkflow
} from './commands/coolify.js'
import {
  normalizeSlackConflictPolicy,
  normalizeSlackPreset,
  runSlackWorkflow
} from './commands/slack.js'
import {
  runVercelEnvSetWorkflow,
  runVercelDeepsecWorkflow,
  runVercelHardenSecretsWorkflow,
  runVercelWorkflow
} from './commands/vercel.js'
import {
  clearEggyCloudCredentials,
  maskEggyAccessToken,
  runEggyLoginWorkflow,
  runEggyLogoutWorkflow,
  runEggyWhoamiWorkflow
} from './commands/login.js'
import {
  parseCloneRepoInput,
  runCloneWorkflow
} from './commands/clone.js'
import {
  runInitWorkflow,
  runRollbackWorkflow,
  runStatusWorkflow,
  runSyncWorkflow
} from './commands/ops.js'
import { runStashWorkflow, type StashSubcommand } from './commands/stash.js'
import { runDepsWorkflow, type DepsSubaction } from './commands/deps.js'
import {
  runNpmApproveWorkflow,
  runNpmStatusWorkflow,
  runNpmTrustWorkflow,
  type InteractiveExecRunner
} from './commands/npm.js'
import { parseConventionalCommitHeader, runCommitWorkflow } from './commands/commit.js'
import {
  extractActionableReviewBodyForTerminal,
  loadRepoEggyPushConfig,
  runPushWorkflow,
  runWatchPrReviewWorkflow
} from './commands/push.js'
import {
  runProductionWorkflow,
  runReleaseWorkflow,
  type PrereleaseChannel
} from './commands/release.js'
import {
  buildInteractiveTaskChoices,
  DEFAULT_TASK_TYPES,
  isSupportedTaskType,
  parseInteractiveTaskChoice,
  parseTaskHeaderShorthand,
  resolveCandidateTaskConfig,
  runTaskWorkflow,
  stripRedundantTaskTitlePrefix,
  validateTaskTitleAndScope
} from './commands/task.js'
import { defaultExecRunner, validateHashAlgorithm, type ExecRunner } from './git.js'
import {
  createGitHubClient,
  inspectRemoteRepositoryProtection,
  type GovernanceAccountMode
} from './github.js'
import { parseGitHubRepoFromRemoteUrl } from './commands/commit.js'
import { displayManPage } from './man.js'
import { createReadlinePrompter, createStaticPrompter, type Prompter } from './prompts.js'
import {
  projectHasBackend,
  projectHasWebFrontend,
  projectPublishesGitHubApp,
  validateProjectTypeInput,
  validateShadcnConfiguration,
  type ShadcnBase,
  type ShadcnBaseColor,
  type ShadcnChartColor,
  type ShadcnFont,
  type ShadcnFontHeading,
  type ShadcnIconLibrary,
  type ShadcnMenuAccent,
  type ShadcnMenuColor,
  type ShadcnRadius,
  type ShadcnStyle,
  type ShadcnTemplate,
  type ShadcnTheme,
  type ShadcnUiConfiguration
} from './shadcn-preset.js'

import {
  CLI_COMMAND_CATALOG,
  CLONE_HELP,
  collectVersionDiagnostics,
  COMMIT_HELP,
  COOLIFY_HELP,
  CREATE_HELP,
  DAEMON_HELP,
  getTopicHelp,
  HELP_HELP,
  HOTFIX_HELP,
  INIT_HELP,
  LOGIN_HELP,
  LOGOUT_HELP,
  MAN_HELP,
  PRODUCTION_HELP,
  PUSH_HELP,
  readPackageVersion,
  RELEASE_HELP,
  renderAllCommandsHelpReference,
  renderTopicHelpByCanonicalName,
  resolveCanonicalHelpTopic,
  ROLLBACK_HELP,
  ROOT_HELP,
  SLACK_HELP,
  STATUS_HELP,
  stripControlChars,
  suggestClosestCliCommand,
  SYNC_HELP,
  TASK_HELP,
  validateAccountTypeFlag,
  VERCEL_HELP,
  VERSION_HELP,
  WHOAMI_HELP
} from './cli-help-catalog.js'

export { readPackageVersion }

export interface CliIo {
  stdout: (line: string) => void
  stderr: (line: string) => void
  env?: NodeJS.ProcessEnv
  cwd?: string
  homeDirectory?: string
  allowNestedGit?: boolean
  sshDir?: string
  exec?: ExecRunner
  interactiveExec?: InteractiveExecRunner
  prompter?: Prompter
  stdinText?: string
  isInteractiveTty?: boolean
  readGhCliToken?: (hostname: string) => string | null
  fetchImpl?: typeof fetch
  openBrowserImpl?: (url: string) => boolean
}

export async function runCli(rawArgv: string[], rawIo?: Partial<CliIo>): Promise<number> {
  const stdout = rawIo?.stdout ?? ((line: string) => console.log(line))
  const stderr = rawIo?.stderr ?? ((line: string) => console.error(line))
  const env = rawIo?.env ?? process.env

  try {
    let argv = rawArgv
    let io = rawIo
    const VALUE_TAKING_FLAGS = new Set([
      '-m', '-t', '-d', '-s', '-f', '-b',
      '--title', '--message', '--desc', '--description', '--scope', '--file',
      '--repo', '--base', '--dev-branch', '--main-branch', '--release-branch', '--hotfix-branch',
      '--ai-prompt', '--dir', '--domain', '--reviewer', '--reviewer-plan', '--timeout-ms',
      '--poll-timeout-ms', '--wait-timeout-ms', '--poll-interval-ms', '--confirm', '--pr'
    ])
    const hoistedArgv: string[] = []
    for (let i = 0; i < argv.length; i += 1) {
      const tok = argv[i]!
      if (tok === '--') {
        hoistedArgv.push(...argv.slice(i))
        break
      }
      const prevTok = i > 0 ? argv[i - 1]! : ''
      const consumedByPrev = VALUE_TAKING_FLAGS.has(prevTok)
      if (!consumedByPrev && (tok === '-C' || tok === '--cwd')) {
        const nextDir = argv[i + 1]
        if (!nextDir || !nextDir.trim()) {
          throw new CliError(`Option '${tok}' requires a directory path (e.g. 'eggy -C ./my-repo commit').`)
        }
        io = { ...(io ?? {}), cwd: resolve(io?.cwd ?? process.cwd(), nextDir.trim()) }
        i += 1
        continue
      }
      if (!consumedByPrev && tok.startsWith('--cwd=')) {
        const eqDir = tok.slice('--cwd='.length).trim()
        if (!eqDir) {
          throw new CliError("Option '--cwd' requires a directory path (e.g. 'eggy --cwd=./my-repo commit').")
        }
        io = { ...(io ?? {}), cwd: resolve(io?.cwd ?? process.cwd(), eqDir) }
        continue
      }
      hoistedArgv.push(tok)
    }
    argv = hoistedArgv

    if (argv.length === 0 || argv[0] === '-h' || argv[0] === '--help') {
      stdout(ROOT_HELP.trimEnd())
      return 0
    }

    const rawLeadSubcommand = argv[0]!.trim().toLowerCase()
    if (rawLeadSubcommand === 'doctor') {
      argv = ['version', '--doctor', ...argv.slice(1)]
    } else if (!rawLeadSubcommand.startsWith('-')) {
      const matchedCatalogEntry = CLI_COMMAND_CATALOG.find((entry) =>
        entry.aliases.includes(rawLeadSubcommand)
      )
      if (matchedCatalogEntry) {
        argv = [matchedCatalogEntry.command, ...argv.slice(1)]
      }
    }

    if (argv[0] === 'help') {
      const rest = argv.slice(1)
      let parsedHelpArgs: ReturnType<typeof parseArgs>
      try {
        parsedHelpArgs = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            all: { type: 'boolean', short: 'a' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const hFlags = parsedHelpArgs.values
      const pos = parsedHelpArgs.positionals
      if (hFlags.help && pos.length === 0 && !hFlags.all && !hFlags.json) {
        stdout(HELP_HELP.trimEnd())
        return 0
      }
      if (pos.length > 2) {
        throw new CliError(
          `Unexpected extra argument '${stripControlChars(pos[2]!).slice(0, 80)}' on 'eggy help'. Usage: eggy help [command] [--all] [--json].`
        )
      }
      if (pos.length === 2) {
        const primaryCanonical = resolveCanonicalHelpTopic(pos[0]!, io?.cwd)
        if (primaryCanonical === 'task') {
          const allowedTypes = resolveCandidateTaskConfig(io?.cwd).allowedTypes
          const sub = stripControlChars(pos[1]!).trim().toLowerCase()
          if (!isSupportedTaskType(sub, allowedTypes)) {
            throw new CliError(
              `Unknown 'eggy task' convention '${stripControlChars(pos[1]!).slice(0, 80)}'. Supported types: ${allowedTypes.join(', ')}.`
            )
          }
        } else if (primaryCanonical === 'daemon') {
          const sub = stripControlChars(pos[1]!).trim().toLowerCase()
          if (!['start', 'stop', 'status', 'list', 'workspaces', 'register', 'unregister', 'run'].includes(sub)) {
            throw new CliError(
              `Unknown 'eggy daemon' action '${stripControlChars(pos[1]!).slice(0, 80)}'. Supported actions: start, stop, status, list, register, unregister, run.`
            )
          }
        } else if (primaryCanonical === 'npm') {
          const sub = stripControlChars(pos[1]!).trim().toLowerCase()
          if (!['trust', 'setup', 'status', 'approve'].includes(sub)) {
            throw new CliError(
              `Unknown 'eggy npm' action '${stripControlChars(pos[1]!).slice(0, 80)}'. Supported actions: trust, status, approve.`
            )
          }
        } else if (
          primaryCanonical &&
          [
            'org',
            'team',
            'repo',
            'integrations',
            'config',
            'monitoring',
            'audit',
            'notifications',
            'profile',
            'billing',
            'device'
          ].includes(primaryCanonical)
        ) {
          // Valid subcommand help lookup (`eggy help profile phone`, `eggy help config simulate`, etc.)
        } else {
          throw new CliError(
            `Unexpected extra argument '${stripControlChars(pos[1]!).slice(0, 80)}' on 'eggy help ${stripControlChars(pos[0]!).slice(0, 80)}'.`
          )
        }
      }
      if (hFlags.all && pos.length > 0) {
        throw new CliError("Cannot combine '--all' with a specific help command topic.")
      }

      const rawTopic = pos[0]
      const resolvedText = hFlags.all
        ? renderAllCommandsHelpReference()
        : getTopicHelp(rawTopic, io?.cwd)
      const canonicalTopic = hFlags.all
        ? 'all'
        : rawTopic
          ? (resolveCanonicalHelpTopic(rawTopic, io?.cwd) ?? 'root')
          : 'root'

      if (hFlags.json) {
        stdout(
          JSON.stringify(
            {
              cli: 'eggy',
              name: '@eggysh/cli',
              version: readPackageVersion(),
              topic: canonicalTopic,
              commands:
                canonicalTopic === 'root' || canonicalTopic === 'all'
                  ? CLI_COMMAND_CATALOG.map((c) => ({
                      command: c.command,
                      category: c.category,
                      usage: c.usage,
                      summary: c.summary,
                      aliases: c.aliases,
                      ...(hFlags.all ? { helpText: renderTopicHelpByCanonicalName(c.command) } : {})
                    }))
                  : CLI_COMMAND_CATALOG.filter((c) => c.command === canonicalTopic),
              helpText: resolvedText
            },
            null,
            2
          )
        )
        return 0
      }

      stdout(resolvedText)
      return 0
    }

    if (argv[0] === '-v' || argv[0] === '--version' || argv[0] === 'version') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(VERSION_HELP.trimEnd())
        return 0
      }
      let parsedVersionArgs: ReturnType<typeof parseArgs>
      try {
        parsedVersionArgs = parseArgs({
          args: rest,
          allowPositionals: false,
          strict: true,
          options: {
            short: { type: 'boolean', short: 's' },
            verbose: { type: 'boolean', short: 'V' },
            doctor: { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const vFlags = parsedVersionArgs.values
      const version = readPackageVersion()
      const includeDetails = Boolean(vFlags.verbose || vFlags.doctor)
      const snapshot = collectVersionDiagnostics({
        version,
        includeToolsAndWorkspace: includeDetails,
        cwd: io?.cwd,
        env,
        exec: io?.exec
      })

      const doctorIssues: string[] = []
      const doctorWarnings: string[] = []
      if (vFlags.doctor) {
        if (!snapshot.nodeCompatible) {
          doctorIssues.push(
            `Node.js ${snapshot.node} is below required engine ${snapshot.nodeEngineRequired}. Upgrade to Node 24 LTS or newer.`
          )
        }
        if (!snapshot.tools?.git) {
          doctorIssues.push("Required binary 'git' was not found on PATH (https://git-scm.com).")
        }
        if (!snapshot.tools?.gh) {
          doctorIssues.push("Required binary 'gh' (GitHub CLI) was not found on PATH (https://cli.github.com).")
        }
        const doctorToken = (env.GH_TOKEN || env.GITHUB_TOKEN || '').trim()
        if (snapshot.workspace?.governed && doctorToken && snapshot.tools?.git) {
          try {
            const originUrl = (io?.exec ?? defaultExecRunner)(
              'git',
              ['remote', 'get-url', 'origin'],
              { cwd: io?.cwd ?? process.cwd(), env }
            ).trim()
            const parsedOrigin = parseGitHubRepoFromRemoteUrl(originUrl)
            if (parsedOrigin) {
              const ghClient = createGitHubClient({
                token: doctorToken,
                apiUrl: env.GITHUB_API_URL,
                graphqlUrl: env.GITHUB_GRAPHQL_URL
              })
              const prot = await inspectRemoteRepositoryProtection(ghClient, {
                owner: parsedOrigin.owner,
                repo: parsedOrigin.repo,
                mainBranch: snapshot.workspace.mainBranch ?? 'main',
                devBranch: snapshot.workspace.devBranch ?? 'dev',
                checkRulesetsEndpoint: true
              })
              if (prot.warning) {
                doctorWarnings.push(prot.warning)
              }
            }
          } catch {
            // Non-fatal: doctor remains offline-safe and never blocks on protection checks
          }
        }
      }

      if (vFlags.json) {
        stdout(
          JSON.stringify(
            vFlags.doctor
              ? {
                  ...snapshot,
                  healthy: doctorIssues.length === 0,
                  issues: doctorIssues,
                  ...(doctorWarnings.length > 0 ? { warnings: doctorWarnings } : {})
                }
              : snapshot,
            null,
            2
          )
        )
        if (doctorIssues.length > 0) {
          throw new CliError(doctorIssues.join(' '))
        }
        return 0
      }

      if (!includeDetails || vFlags.short) {
        stdout(version)
        return 0
      }

      stdout(`Eggy CLI      : ${snapshot.name} v${snapshot.version}`)
      stdout(
        `Node Runtime  : ${snapshot.node} (required ${snapshot.nodeEngineRequired} — ${snapshot.nodeCompatible ? 'OK' : 'UNSUPPORTED'})`
      )
      stdout(
        `OS / Arch     : ${snapshot.platform}/${snapshot.arch}${snapshot.openssl ? ` (OpenSSL ${stripControlChars(snapshot.openssl)})` : ''}`
      )
      stdout(`Git Toolchain : ${snapshot.tools?.git ?? 'not found on PATH'}`)
      stdout(`GitHub CLI    : ${snapshot.tools?.gh ?? 'not found on PATH'}`)
      stdout(`CodeRabbit CLI: ${snapshot.tools?.coderabbit ?? 'not installed (optional)'}`)
      stdout(
        snapshot.workspace?.governed
          ? `Workspace     : governed (${snapshot.workspace.projectType ?? 'general'}, ${snapshot.workspace.devBranch ?? 'dev'} -> ${snapshot.workspace.mainBranch ?? 'main'}${snapshot.workspace.gitopsMode ? `, mode=${snapshot.workspace.gitopsMode}` : ''})`
          : 'Workspace     : not inside an Eggy-governed repository (.github/eggy.json not found)'
      )
      for (const warn of doctorWarnings) {
        stdout(`Warning       : ⚠️  ${warn}`)
      }
      if (doctorIssues.length > 0) {
        throw new CliError(doctorIssues.join(' '))
      }
      return 0
    }

    if (argv[0] === 'man') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(MAN_HELP.trimEnd())
        return 0
      }
      let parsedManArgs: ReturnType<typeof parseArgs>
      try {
        parsedManArgs = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            raw: { type: 'boolean' },
            plain: { type: 'boolean' },
            'no-pager': { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      if (parsedManArgs.positionals.length > 1) {
        throw new CliError(
          `Unexpected extra argument '${stripControlChars(parsedManArgs.positionals[1]!)}' on 'eggy man'. Usage: eggy man [command] [--raw|--plain|--json].`
        )
      }
      const rawManTopic = parsedManArgs.positionals[0]
      let canonicalManTopic: string | undefined
      let manTopicHelpText: string | undefined
      if (rawManTopic) {
        const resolved = resolveCanonicalHelpTopic(rawManTopic, io?.cwd)
        if (!resolved) {
          getTopicHelp(rawManTopic, io?.cwd)
        } else {
          canonicalManTopic = resolved
          manTopicHelpText = renderTopicHelpByCanonicalName(resolved)
        }
      }
      return displayManPage({
        raw: Boolean(parsedManArgs.values.raw),
        plain: Boolean(parsedManArgs.values.plain || parsedManArgs.values['no-pager']),
        json: Boolean(parsedManArgs.values.json),
        topic: canonicalManTopic,
        topicHelpText: manTopicHelpText,
        env,
        isInteractiveTty: io?.isInteractiveTty,
        stdout
      })
    }

    if (argv[0] === 'clone' || argv[0] === 'checkout-repo') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(CLONE_HELP.trimEnd())
        return 0
      }

      let parsedCloneArgs: ReturnType<typeof parseArgs>
      try {
        parsedCloneArgs = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            dir: { type: 'string' },
            branch: { type: 'string', short: 'b' },
            'main-branch': { type: 'string' },
            'dev-branch': { type: 'string' },
            ssh: { type: 'boolean' },
            host: { type: 'string' },
            'skip-install': { type: 'boolean' },
            'no-install': { type: 'boolean' },
            'trust-hooks': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            json: { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const cVals = parsedCloneArgs.values
      const cPos = parsedCloneArgs.positionals
      if (cPos.length === 0) {
        throw new CliError(
          "Missing repository argument. Usage: eggy clone <owner/repo | https://github.com/owner/repo> [directory]"
        )
      }
      if (cPos.length > 2) {
        throw new CliError(
          `Unexpected extra argument '${stripControlChars(cPos[2]!)}' on 'eggy clone'. Usage: eggy clone <owner/repo> [directory]`
        )
      }
      if (cVals.dir && cPos[1]) {
        throw new CliError(
          "Specify target directory either positionally ('eggy clone <repo> <dir>') or via '--dir <dir>', not both."
        )
      }

      parseCloneRepoInput(cPos[0]!, {
        ssh: Boolean(cVals.ssh),
        host: (cVals.host as string | undefined) ?? env.GH_HOST,
        cwd: io?.cwd
      })

      const result = await runCloneWorkflow({
        target: cPos[0]!,
        dir: (cVals.dir as string | undefined) ?? cPos[1],
        branch: cVals.branch as string | undefined,
        mainBranch: cVals['main-branch'] as string | undefined,
        devBranch: cVals['dev-branch'] as string | undefined,
        ssh: Boolean(cVals.ssh),
        host: cVals.host as string | undefined,
        skipInstall: Boolean(cVals['skip-install'] || cVals['no-install']),
        trustHooks: Boolean(cVals['trust-hooks']),
        dryRun: Boolean(cVals['dry-run']),
        timeoutMs: cVals['timeout-ms'] as string | undefined,
        cwd: io?.cwd,
        homeDirectory: io?.homeDirectory,
        allowNestedGit: io?.allowNestedGit,
        env,
        exec: io?.exec,
        readGhCliToken: io?.readGhCliToken,
        log: cVals.json ? () => {} : (msg) => stderr(`→ ${msg}`)
      })

      if (cVals.json) {
        stdout(JSON.stringify(result, null, 2))
        return 0
      }

      for (const w of result.warnings) {
        stderr(`Warning: ${stripControlChars(w)}`)
      }

      if (result.dryRun) {
        stdout('')
        stdout(`🔍 Clone Dry-Run — ${stripControlChars(result.repository)}`)
        stdout(`  Remote URL   : ${stripControlChars(result.remoteUrl)}`)
        stdout(`  Local Folder : ${stripControlChars(result.localPath)}`)
        stdout(`  Work Branch  : ${stripControlChars(result.checkedOutBranch)}`)
        return 0
      }

      stdout('')
      stdout(
        `✅ Cloned '${stripControlChars(result.repository)}' — checked out '${stripControlChars(result.checkedOutBranch)}' ready for coding!`
      )
      stdout('')
      stdout(`  Local Folder : ${stripControlChars(result.localPath)}`)
      stdout(
        `  Work Branch  : ${stripControlChars(result.checkedOutBranch)}${result.trackedRemoteBranch ? ` (tracking ${stripControlChars(result.trackedRemoteBranch)})` : ''}${result.linkedIssueNumber !== null ? ` [Issue #${result.linkedIssueNumber}]` : ''}`
      )
      stdout(
        `  Git Hooks    : ${result.hooksActivated ? 'active (.githooks/*)' : 'not enabled'}`
      )
      stdout(
        `  Local .env   : ${result.envBootstrapped ? 'bootstrapped (0600 cryptographic AUTH_SECRET)' : 'skipped (.env.example absent or .env already exists)'}`
      )
      stdout('')
      stdout(`  Next step    : cd ${stripControlChars(result.localPath)} && pnpm dev`)
      return 0
    }

    if (argv[0] === 'create') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(CREATE_HELP.trimEnd())
        return 0
      }

      for (const arg of rest) {
        if (arg === '--password' || arg.startsWith('--password=')) {
          throw new CliError(
            "Flag '--password' is strictly forbidden for security (exposes server credentials in process tables). Use Ed25519 SSH key authentication ('--coolify-ssh-key <path>' or '--coolify-generate-ssh-key')."
          )
        }
        for (const forbiddenSecretFlag of [
          '--tailscale-auth-key',
          '--coolify-token',
          '--coolify-api-token',
          '--cloudflare-tunnel-token',
          '--cloudflare-api-token',
          '--resend-api-key',
          '--npm-token',
          '--expo-token',
          '--dockerhub-token',
          '--ai-api-key',
          '--gemini-api-key',
          '--openai-api-key',
          '--anthropic-api-key'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes secrets in process tables and shell history). Pass secrets via environment variables (e.g. TAILSCALE_AUTH_KEY, COOLIFY_API_TOKEN, NPM_TOKEN, EXPO_TOKEN, DOCKERHUB_TOKEN) or interactive prompt.`
            )
          }
        }
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            dir: { type: 'string' },
            public: { type: 'boolean' },
            private: { type: 'boolean' },
            description: { type: 'string', short: 'd' },
            homepage: { type: 'string' },
            hash: { type: 'string' },
            license: { type: 'string' },
            'main-branch': { type: 'string' },
            'dev-branch': { type: 'string' },
            'release-branch': { type: 'string' },
            'hotfix-branch': { type: 'string' },
            'commit-message': { type: 'string' },
            'commit-description': { type: 'string' },
            'account-type': { type: 'string' },
            'bot-reviewer': { type: 'string' },
            eggy: { type: 'string' },
            reviewer: { type: 'string' },
            'reviewer-plan': { type: 'string' },
            'reviewer-drafts': { type: 'boolean' },
            'no-reviewer-drafts': { type: 'boolean' },
            tester: { type: 'string' },
            'tester-plan': { type: 'string' },
            merger: { type: 'string' },
            'merger-plan': { type: 'string' },
            'gitops-mode': { type: 'string' },
            'broker-url': { type: 'string' },
            'eggy-preset': { type: 'string' },
            preset: { type: 'string' },
            'print-preset': { type: 'boolean' },
            'project-type': { type: 'string' },
            'custom-layers': { type: 'string' },
            languages: { type: 'string' },
            'custom-languages': { type: 'string' },
            'web-framework': { type: 'string' },
            'use-shadcn': { type: 'boolean' },
            'no-use-shadcn': { type: 'boolean' },
            'use-tailwind': { type: 'boolean' },
            'no-use-tailwind': { type: 'boolean' },
            'use-nestjs': { type: 'boolean' },
            'no-use-nestjs': { type: 'boolean' },
            'mobile-framework': { type: 'string' },
            'mobile-platforms': { type: 'string' },
            'bundle-id': { type: 'string' },
            'apple-team-id': { type: 'string' },
            'ios-app-store-id': { type: 'string' },
            'play-track': { type: 'string' },
            'ios-track': { type: 'string' },
            'play-store-url': { type: 'string' },
            'desktop-framework': { type: 'string' },
            'desktop-app-id': { type: 'string' },
            'desktop-os': { type: 'string' },
            'download-url': { type: 'string' },
            'mac-app-store': { type: 'boolean' },
            'no-mac-app-store': { type: 'boolean' },
            'microsoft-store': { type: 'boolean' },
            'no-microsoft-store': { type: 'boolean' },
            'homebrew-tap': { type: 'boolean' },
            'no-homebrew-tap': { type: 'boolean' },
            'npm-registry': { type: 'string' },
            'npm-package-name': { type: 'string' },
            'docker-registry': { type: 'string' },
            'docker-namespace': { type: 'string' },
            'docker-runtime': { type: 'string' },
            'docker-platforms': { type: 'string' },
            'marketplace-category': { type: 'string' },
            'marketplace-secondary-category': { type: 'string' },
            'marketplace-icon': { type: 'string' },
            'action-icon': { type: 'string' },
            'action-color': { type: 'string' },
            'app-permissions': { type: 'string' },
            'app-events': { type: 'string' },
            'floating-action-tags': { type: 'boolean' },
            'no-floating-action-tags': { type: 'boolean' },
            'shell-mode': { type: 'string' },
            'default-theme': { type: 'string' },
            'shadcn-default-theme': { type: 'string' },
            'preview-ui': { type: 'boolean' },
            'add-db': { type: 'string', multiple: true },
            'prod-subdomain': { type: 'string' },
            'stg-subdomain': { type: 'string' },
            'hotfix-subdomain': { type: 'string' },
            'no-hotfix-subdomain': { type: 'boolean' },
            'dev-subdomain': { type: 'string' },
            'api-subdomain': { type: 'boolean' },
            'no-api-subdomain': { type: 'boolean' },
            'api-subdomain-prefix': { type: 'string' },
            'backoffice-subdomain': { type: 'boolean' },
            'no-backoffice-subdomain': { type: 'boolean' },
            'backoffice-subdomain-prefix': { type: 'string' },
            'coolify-subdomain': { type: 'boolean' },
            'no-coolify-subdomain': { type: 'boolean' },
            'coolify-subdomain-prefix': { type: 'string' },
            subdomains: { type: 'string' },
            surfaces: { type: 'string' },
            'coderabbit-cli': { type: 'boolean' },
            'no-coderabbit-cli': { type: 'boolean' },
            'surface-landing': { type: 'boolean' },
            'no-surface-landing': { type: 'boolean' },
            'surface-auth': { type: 'boolean' },
            'no-surface-auth': { type: 'boolean' },
            'surface-dashboard': { type: 'boolean' },
            'no-surface-dashboard': { type: 'boolean' },
            'surface-profile': { type: 'boolean' },
            'no-surface-profile': { type: 'boolean' },
            'surface-cookie-dialog': { type: 'boolean' },
            'no-surface-cookie-dialog': { type: 'boolean' },
            'surface-backoffice': { type: 'boolean' },
            'no-surface-backoffice': { type: 'boolean' },
            backoffice: { type: 'boolean' },
            'no-backoffice': { type: 'boolean' },
            'social-auth': { type: 'string' },
            'auth-password-reset': { type: 'boolean' },
            'no-auth-password-reset': { type: 'boolean' },
            'notif-in-app': { type: 'boolean' },
            'no-notif-in-app': { type: 'boolean' },
            'notif-web-push': { type: 'boolean' },
            'no-notif-web-push': { type: 'boolean' },
            'notif-email': { type: 'boolean' },
            'no-notif-email': { type: 'boolean' },
            'notif-desktop-ipc': { type: 'boolean' },
            'no-notif-desktop-ipc': { type: 'boolean' },
            'notif-transport': { type: 'string' },
            'test-desktop-tray': { type: 'boolean' },
            'payment-gateways': { type: 'string' },
            'no-payment-gateways': { type: 'boolean' },
            'ai-model': { type: 'string' },
            'thinking-level': { type: 'string' },
            'ai-prompt': { type: 'string' },
            'execute-ai-prompt': { type: 'boolean' },
            deployment: { type: 'string' },
            'vercel-dedupe-builds': { type: 'boolean' },
            'no-vercel-dedupe-builds': { type: 'boolean' },
            'coolify-provider': { type: 'string' },
            'coolify-host': { type: 'string' },
            'coolify-user': { type: 'string' },
            'coolify-port': { type: 'string' },
            'coolify-ssh-key': { type: 'string' },
            'coolify-generate-ssh-key': { type: 'boolean' },
            'provision-vm': { type: 'boolean' },
            domain: { type: 'string' },
            phone: { type: 'string' },
            'bot-assignee': { type: 'string' },
            'shadcn-preset': { type: 'string' },
            'shadcn-style': { type: 'string' },
            'shadcn-base': { type: 'string' },
            'shadcn-base-color': { type: 'string' },
            'shadcn-theme': { type: 'string' },
            'shadcn-chart-color': { type: 'string' },
            'shadcn-heading': { type: 'string' },
            'shadcn-font': { type: 'string' },
            'shadcn-icon-library': { type: 'string' },
            'shadcn-radius': { type: 'string' },
            'shadcn-menu': { type: 'string' },
            'shadcn-menu-color': { type: 'string' },
            'shadcn-menu-accent': { type: 'string' },
            'shadcn-template': { type: 'string' },
            'shadcn-monorepo': { type: 'boolean' },
            'no-shadcn-monorepo': { type: 'boolean' },
            'shadcn-pointer': { type: 'boolean' },
            'no-shadcn-pointer': { type: 'boolean' },
            'shadcn-rtl': { type: 'boolean' },
            'no-shadcn-rtl': { type: 'boolean' },
            'backend-database': { type: 'string' },
            'backend-orm': { type: 'string' },
            'backend-db-provider': { type: 'string' },
            'backend-deployment': { type: 'string' },
            'backend-monorepo': { type: 'boolean' },
            'no-backend-monorepo': { type: 'boolean' },
            'backend-strict': { type: 'boolean' },
            'no-backend-strict': { type: 'boolean' },
            'nestjs-devtools': { type: 'boolean' },
            'no-nestjs-devtools': { type: 'boolean' },
            'nestjs-observe': { type: 'boolean' },
            'no-nestjs-observe': { type: 'boolean' },
            'nestjs-mau': { type: 'boolean' },
            'no-nestjs-mau': { type: 'boolean' },
            'dedupe-builds': { type: 'boolean' },
            'no-dedupe-builds': { type: 'boolean' },
            auth: { type: 'boolean' },
            'no-auth': { type: 'boolean' },
            'auth-credentials': { type: 'boolean' },
            'no-auth-credentials': { type: 'boolean' },
            'auth-username': { type: 'boolean' },
            'no-auth-username': { type: 'boolean' },
            'auth-github': { type: 'boolean' },
            'no-auth-github': { type: 'boolean' },
            'auth-google': { type: 'boolean' },
            'no-auth-google': { type: 'boolean' },
            'auth-apple': { type: 'boolean' },
            'no-auth-apple': { type: 'boolean' },
            'auth-microsoft': { type: 'boolean' },
            'no-auth-microsoft': { type: 'boolean' },
            'auth-meta': { type: 'boolean' },
            'no-auth-meta': { type: 'boolean' },
            'auth-gitlab': { type: 'boolean' },
            'no-auth-gitlab': { type: 'boolean' },
            'auth-bitbucket': { type: 'boolean' },
            'no-auth-bitbucket': { type: 'boolean' },
            'auth-linkedin': { type: 'boolean' },
            'no-auth-linkedin': { type: 'boolean' },
            'auth-slack': { type: 'boolean' },
            'no-auth-slack': { type: 'boolean' },
            'auth-discord': { type: 'boolean' },
            'no-auth-discord': { type: 'boolean' },
            'auth-x': { type: 'boolean' },
            'no-auth-x': { type: 'boolean' },
            'auth-amazon': { type: 'boolean' },
            'no-auth-amazon': { type: 'boolean' },
            'auth-figma': { type: 'boolean' },
            'no-auth-figma': { type: 'boolean' },
            'auth-vercel': { type: 'boolean' },
            'no-auth-vercel': { type: 'boolean' },
            'auth-passkeys': { type: 'boolean' },
            'no-auth-passkeys': { type: 'boolean' },
            'auth-mfa': { type: 'boolean' },
            'no-auth-mfa': { type: 'boolean' },
            'email-provider': { type: 'string' },
            'email-plan': { type: 'string' },
            'email-outbound': { type: 'boolean' },
            'no-email-outbound': { type: 'boolean' },
            'email-inbound': { type: 'boolean' },
            'no-email-inbound': { type: 'boolean' },
            'monitoring-provider': { type: 'string' },
            monitoring: { type: 'string' },
            'monitoring-plan': { type: 'string' },
            'monitoring-tracing': { type: 'boolean' },
            'no-monitoring-tracing': { type: 'boolean' },
            'monitoring-uptime': { type: 'boolean' },
            'no-monitoring-uptime': { type: 'boolean' },
            'bot-protection': { type: 'string' },
            'uptime-provider': { type: 'string' },
            'analytics-provider': { type: 'string' },
            'cache-provider': { type: 'string' },
            'queue-provider': { type: 'string' },
            'billing-provider': { type: 'string' },
            'storage-provider': { type: 'string' },
            'e2e-provider': { type: 'string' },
            'ai-provider': { type: 'string' },
            'messaging-provider': { type: 'string' },
            slack: { type: 'boolean' },
            'slack-preset': { type: 'string' },
            'slack-prefix': { type: 'string' },
            'slack-on-conflict': { type: 'string' },
            'pm-provider': { type: 'string' },
            'container-registry': { type: 'string' },
            'whatsapp-gateway': { type: 'string' },
            'telegram-gateway': { type: 'string' },
            'sms-gateway': { type: 'string' },
            'messaging-routing': { type: 'string' },
            'skip-install': { type: 'boolean' },
            async: { type: 'boolean' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const { values, positionals } = parsed
      if (positionals.length > 1) {
        throw new CliError(`Unexpected extra argument '${positionals[1]}'.`)
      }
      if (values.public && values.private) {
        throw new CliError('Cannot specify both --public and --private.')
      }
      if (values['shadcn-monorepo'] && values['no-shadcn-monorepo']) {
        throw new CliError('Cannot specify both --shadcn-monorepo and --no-shadcn-monorepo.')
      }
      if (values['shadcn-pointer'] && values['no-shadcn-pointer']) {
        throw new CliError('Cannot specify both --shadcn-pointer and --no-shadcn-pointer.')
      }
      if (values['shadcn-rtl'] && values['no-shadcn-rtl']) {
        throw new CliError('Cannot specify both --shadcn-rtl and --no-shadcn-rtl.')
      }
      if (values['backend-monorepo'] && values['no-backend-monorepo']) {
        throw new CliError('Cannot specify both --backend-monorepo and --no-backend-monorepo.')
      }
      if (values['backend-strict'] && values['no-backend-strict']) {
        throw new CliError('Cannot specify both --backend-strict and --no-backend-strict.')
      }
      for (const flagBase of [
        'auth',
        'auth-credentials',
        'auth-username',
        'auth-github',
        'auth-google',
        'auth-apple',
        'auth-microsoft',
        'auth-meta',
        'auth-gitlab',
        'auth-bitbucket',
        'auth-linkedin',
        'auth-slack',
        'auth-discord',
        'auth-x',
        'auth-amazon',
        'auth-figma',
        'auth-vercel',
        'auth-passkeys',
        'auth-mfa',
        'email-outbound',
        'email-inbound',
        'monitoring-tracing',
        'monitoring-uptime',
        'reviewer-drafts',
        'nestjs-devtools',
        'nestjs-observe',
        'nestjs-mau',
        'use-shadcn',
        'use-tailwind',
        'use-nestjs',
        'api-subdomain',
        'backoffice-subdomain',
        'coolify-subdomain',
        'mac-app-store',
        'microsoft-store',
        'homebrew-tap',
        'floating-action-tags',
        'surface-landing',
        'surface-auth',
        'surface-dashboard',
        'surface-profile',
        'surface-cookie-dialog',
        'surface-backoffice',
        'backoffice',
        'auth-password-reset',
        'notif-in-app',
        'notif-web-push',
        'notif-email',
        'notif-desktop-ipc',
        'vercel-dedupe-builds',
        'dedupe-builds'
      ] as const) {
        if (values[flagBase] && values[`no-${flagBase}`]) {
          throw new CliError(`Cannot specify both --${flagBase} and --no-${flagBase}.`)
        }
      }

      if (values['payment-gateways'] !== undefined && values['no-payment-gateways']) {
        throw new CliError('Cannot specify both --payment-gateways and --no-payment-gateways.')
      }
      if (values['hotfix-subdomain'] !== undefined && values['no-hotfix-subdomain']) {
        throw new CliError('Cannot specify both --hotfix-subdomain and --no-hotfix-subdomain.')
      }

      const rawEggyPresetToken =
        (values['eggy-preset'] as string | undefined) ??
        (values.preset as string | undefined)
      const decodedEggyPreset = rawEggyPresetToken?.trim()
        ? await resolveEggyCreatePresetTokenAsync(rawEggyPresetToken.trim(), {
            brokerUrl:
              typeof values['broker-url'] === 'string'
                ? values['broker-url']
                : env.EGGY_PLATFORM_URL,
            fetchImpl: io?.fetchImpl,
          })
        : null

      const rawProjectTypeStr =
        values['project-type'] !== undefined
          ? String(values['project-type']).trim().toLowerCase()
          : undefined
      const isCustomArchitecture =
        rawProjectTypeStr === 'custom' ||
        (rawProjectTypeStr === undefined && decodedEggyPreset?.architecture === 'custom')

      const customLayersPatch: Partial<EggyCreateCustomLayers> = {}
      if (values['custom-layers'] !== undefined) {
        const layerItems = String(values['custom-layers'])
          .toLowerCase()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        customLayersPatch.webFrontend = false
        customLayersPatch.backendApi = false
        customLayersPatch.mobileApp = false
        customLayersPatch.desktopApp = false
        customLayersPatch.publishPackage = false
        customLayersPatch.dockerImage = false
        customLayersPatch.githubApp = false
        customLayersPatch.githubAction = false
        customLayersPatch.customStack = false
        for (const item of layerItems) {
          if (item === 'web' || item === 'frontend' || item === 'web-frontend') {
            customLayersPatch.webFrontend = true
          } else if (item === 'backend' || item === 'api') {
            customLayersPatch.backendApi = true
          } else if (item === 'mobile') {
            customLayersPatch.mobileApp = true
          } else if (item === 'desktop') {
            customLayersPatch.desktopApp = true
          } else if (item === 'package' || item === 'cli' || item === 'npm' || item === 'npm-library') {
            customLayersPatch.publishPackage = true
          } else if (item === 'docker' || item === 'docker-image' || item === 'container' || item === 'oci') {
            customLayersPatch.dockerImage = true
          } else if (item === 'github-app' || item === 'gh-app' || item === 'githubapp') {
            customLayersPatch.githubApp = true
          } else if (
            item === 'github-action' ||
            item === 'gh-action' ||
            item === 'githubaction' ||
            item === 'action'
          ) {
            customLayersPatch.githubAction = true
          } else if (item === 'custom' || item === 'polyglot') {
            customLayersPatch.customStack = true
          } else {
            throw new CliError(
              `Invalid --custom-layers token '${item}'. Allowed: web, backend, mobile, desktop, package, docker, github-app, github-action, custom.`
            )
          }
        }
      }
      if (values.languages !== undefined) {
        customLayersPatch.programmingLanguages = parseProgrammingLanguagesCsv(
          String(values.languages)
        )
      }
      if (values['custom-languages'] !== undefined) {
        customLayersPatch.customProgrammingLanguages = String(values['custom-languages'])
          .split(',')
          .map(sanitizeCustomLanguageLabel)
          .filter(Boolean)
          .slice(0, 8)
        if (customLayersPatch.customProgrammingLanguages.length > 0) {
          customLayersPatch.customStack = true
        }
      }
      if (values['web-framework'] !== undefined) {
        const wf = String(values['web-framework']).trim().toLowerCase()
        if (!['next', 'start', 'vite', 'react-router', 'laravel', 'astro'].includes(wf)) {
          throw new CliError(
            `Invalid --web-framework '${values['web-framework']}'. Allowed: next, start, vite, react-router, laravel, astro.`
          )
        }
        customLayersPatch.webFramework = wf as ShadcnTemplate
      }
      if (values['use-shadcn']) customLayersPatch.useShadcn = true
      else if (values['no-use-shadcn']) customLayersPatch.useShadcn = false
      if (values['use-tailwind']) customLayersPatch.useTailwind = true
      else if (values['no-use-tailwind']) customLayersPatch.useTailwind = false
      if (values['use-nestjs']) customLayersPatch.useNestJs = true
      else if (values['no-use-nestjs']) customLayersPatch.useNestJs = false
      if (values['mobile-framework'] !== undefined) {
        const mf = String(values['mobile-framework']).trim().toLowerCase()
        if (!(CREATE_MOBILE_FRAMEWORKS as readonly string[]).includes(mf)) {
          throw new CliError(
            `Invalid --mobile-framework '${values['mobile-framework']}'. Allowed: ${CREATE_MOBILE_FRAMEWORKS.join(', ')}.`
          )
        }
        customLayersPatch.mobileFramework = mf as EggyCreateMobileFramework
      }
      if (values['mobile-platforms'] !== undefined) {
        const mp = String(values['mobile-platforms']).trim().toLowerCase()
        if (!(CREATE_MOBILE_PLATFORMS as readonly string[]).includes(mp)) {
          throw new CliError(
            `Invalid --mobile-platforms '${values['mobile-platforms']}'. Allowed: ${CREATE_MOBILE_PLATFORMS.join(', ')}.`
          )
        }
        customLayersPatch.mobilePlatforms = mp as EggyCreateMobilePlatform
      }
      if (values['desktop-framework'] !== undefined) {
        const df = String(values['desktop-framework']).trim().toLowerCase()
        if (!(CREATE_DESKTOP_FRAMEWORKS as readonly string[]).includes(df)) {
          throw new CliError(
            `Invalid --desktop-framework '${values['desktop-framework']}'. Allowed: ${CREATE_DESKTOP_FRAMEWORKS.join(', ')}.`
          )
        }
        customLayersPatch.desktopFramework = df as EggyCreateDesktopFramework
      }
      if (values['shell-mode'] !== undefined) {
        const sm = String(values['shell-mode']).trim().toLowerCase()
        if (!(CREATE_SHELL_MODES as readonly string[]).includes(sm)) {
          throw new CliError(
            `Invalid --shell-mode '${values['shell-mode']}'. Allowed: ${CREATE_SHELL_MODES.join(', ')}.`
          )
        }
        customLayersPatch.shellMode = sm as EggyCreateShellMode
      }
      const hasCustomLayersFlags = Object.keys(customLayersPatch).length > 0

      const mergedCustomLayersForCli: EggyCreateCustomLayers = {
        ...(isCustomArchitecture && !decodedEggyPreset
          ? createDefaultCustomProjectLayers()
          : createDefaultCustomLayers()),
        ...(decodedEggyPreset?.customLayers ?? {}),
        ...customLayersPatch
      }

      const parsedProjectType =
        rawProjectTypeStr === 'custom'
          ? resolveMappedProjectTypeForArchitecture('custom', mergedCustomLayersForCli)
          : values['project-type'] !== undefined
            ? validateProjectTypeInput(String(values['project-type']))
            : decodedEggyPreset
              ? resolveMappedProjectTypeForArchitecture(
                  decodedEggyPreset.architecture,
                  mergedCustomLayersForCli
                )
              : undefined

      const parsedArchitecture: EggyCreateArchitecturePresetId | undefined = isCustomArchitecture
        ? 'custom'
        : parsedProjectType !== undefined
          ? parsedProjectType === 'web-frontend'
            ? 'frontend'
            : parsedProjectType === 'general'
              ? 'custom'
              : parsedProjectType
          : decodedEggyPreset?.architecture

      const rawThemeFlag = values['default-theme'] ?? values['shadcn-default-theme']
      let parsedDefaultTheme: EggyCreateDefaultTheme | undefined
      if (rawThemeFlag !== undefined) {
        const dt = String(rawThemeFlag).trim().toLowerCase()
        if (!(CREATE_DEFAULT_THEMES as readonly string[]).includes(dt)) {
          throw new CliError(`Invalid --default-theme '${rawThemeFlag}'. Allowed: dark, light.`)
        }
        parsedDefaultTheme = dt as EggyCreateDefaultTheme
      }

      const rawAddDbs = Array.isArray(values['add-db'])
        ? (values['add-db'] as string[])
        : values['add-db'] !== undefined
          ? [String(values['add-db'])]
          : []
      const parsedAdditionalDatabases: EggyCreateAdditionalDatabase[] | undefined =
        rawAddDbs.length > 0 ? rawAddDbs.map(parseAdditionalDatabaseSpec) : undefined

      const domainConfigPatch: Partial<EggyCreateDomainSubdomainConfig> = {}
      if (values['prod-subdomain'] !== undefined) {
        const pm = String(values['prod-subdomain']).trim().toLowerCase()
        if ((CREATE_PROD_SUBDOMAIN_MODES as readonly string[]).includes(pm)) {
          domainConfigPatch.prodSubdomainMode = pm as EggyCreateProdSubdomainMode
        } else {
          domainConfigPatch.prodSubdomainMode = 'custom'
          domainConfigPatch.prodCustomSubdomain = sanitizeSubdomainLabel(pm, 'app')
        }
      }
      if (values['stg-subdomain'] !== undefined) {
        const stgRaw = String(values['stg-subdomain']).trim().toLowerCase()
        if (stgRaw === 'none' || stgRaw === 'off' || stgRaw === 'false') {
          domainConfigPatch.enableStaging = false
        } else {
          domainConfigPatch.enableStaging = true
          domainConfigPatch.stagingSubdomain = sanitizeSubdomainLabel(stgRaw, 'stg')
        }
      }
      if (values['no-hotfix-subdomain']) {
        domainConfigPatch.enableHotfix = false
      } else if (values['hotfix-subdomain'] !== undefined) {
        const hotRaw = String(values['hotfix-subdomain']).trim().toLowerCase()
        if (hotRaw === 'none' || hotRaw === 'off' || hotRaw === 'false') {
          domainConfigPatch.enableHotfix = false
        } else {
          domainConfigPatch.enableHotfix = true
          domainConfigPatch.hotfixSubdomain = sanitizeSubdomainLabel(hotRaw, 'hot')
        }
      }
      if (values['dev-subdomain'] !== undefined) {
        const devRaw = String(values['dev-subdomain']).trim().toLowerCase()
        if (devRaw === 'none' || devRaw === 'off' || devRaw === 'false') {
          domainConfigPatch.enableDev = false
        } else {
          domainConfigPatch.enableDev = true
          domainConfigPatch.devSubdomain = sanitizeSubdomainLabel(devRaw, 'dev')
        }
      }
      if (values['api-subdomain']) domainConfigPatch.enableApi = true
      else if (values['no-api-subdomain']) domainConfigPatch.enableApi = false
      if (values['api-subdomain-prefix'] !== undefined) {
        domainConfigPatch.apiSubdomain = sanitizeSubdomainLabel(
          String(values['api-subdomain-prefix']),
          'api'
        )
      }
      if (values['backoffice-subdomain']) domainConfigPatch.enableBackoffice = true
      else if (values['no-backoffice-subdomain']) domainConfigPatch.enableBackoffice = false
      if (values['backoffice-subdomain-prefix'] !== undefined) {
        domainConfigPatch.backofficeSubdomain = sanitizeSubdomainLabel(
          String(values['backoffice-subdomain-prefix']),
          'backoffice'
        )
      }
      if (values['coolify-subdomain']) domainConfigPatch.enableCoolify = true
      else if (values['no-coolify-subdomain']) domainConfigPatch.enableCoolify = false
      if (values['coolify-subdomain-prefix'] !== undefined) {
        domainConfigPatch.coolifySubdomain = sanitizeSubdomainLabel(
          String(values['coolify-subdomain-prefix']),
          'coolify'
        )
      }
      if (values.subdomains !== undefined) {
        const rawSubs = String(values.subdomains).trim().toLowerCase()
        domainConfigPatch.additionalSubdomains =
          !rawSubs || rawSubs === 'none'
            ? []
            : rawSubs
                .split(',')
                .map((s) => sanitizeSubdomainLabel(s, ''))
                .filter(Boolean)
      }
      const hasDomainConfigFlags = Object.keys(domainConfigPatch).length > 0

      let surfacesPatch: Partial<EggyCreateSurfaceSelection> | undefined
      if (values.surfaces !== undefined) {
        surfacesPatch = parseSurfacesCsv(String(values.surfaces))
      }
      const applySurfaceFlag = (
        key: keyof EggyCreateSurfaceSelection,
        posFlag: string,
        negFlag: string
      ) => {
        const vRec = values as Record<string, unknown>
        if (vRec[posFlag]) {
          surfacesPatch = { ...(surfacesPatch ?? {}), [key]: true }
        } else if (vRec[negFlag]) {
          surfacesPatch = { ...(surfacesPatch ?? {}), [key]: false }
        }
      }
      applySurfaceFlag('landingPage', 'surface-landing', 'no-surface-landing')
      applySurfaceFlag('authPages', 'surface-auth', 'no-surface-auth')
      applySurfaceFlag('dashboard', 'surface-dashboard', 'no-surface-dashboard')
      applySurfaceFlag('profile', 'surface-profile', 'no-surface-profile')
      applySurfaceFlag('cookieDialog', 'surface-cookie-dialog', 'no-surface-cookie-dialog')
      applySurfaceFlag('backoffice', 'surface-backoffice', 'no-surface-backoffice')
      applySurfaceFlag('backoffice', 'backoffice', 'no-backoffice')
      if (
        (values['backoffice'] && values['no-surface-backoffice']) ||
        (values['surface-backoffice'] && values['no-backoffice'])
      ) {
        throw new CliError('Conflicting Backoffice surface flags provided.')
      }
      if (domainConfigPatch.enableBackoffice) {
        surfacesPatch = { ...(surfacesPatch ?? {}), backoffice: true }
      } else if (
        surfacesPatch?.backoffice === true &&
        domainConfigPatch.enableBackoffice === undefined &&
        !values['no-backoffice-subdomain']
      ) {
        domainConfigPatch.enableBackoffice = true
      } else if (
        surfacesPatch?.backoffice === false &&
        domainConfigPatch.enableBackoffice === undefined
      ) {
        domainConfigPatch.enableBackoffice = false
      }

      let notificationsPatch: Partial<EggyCreateNotificationSelection> | undefined
      const applyNotifBool = (
        key: 'inAppCenter' | 'webPushVapid' | 'emailAlerts' | 'desktopIpc',
        posFlag: string,
        negFlag: string
      ) => {
        const vRec = values as Record<string, unknown>
        if (vRec[posFlag]) notificationsPatch = { ...(notificationsPatch ?? {}), [key]: true }
        else if (vRec[negFlag]) notificationsPatch = { ...(notificationsPatch ?? {}), [key]: false }
      }
      applyNotifBool('inAppCenter', 'notif-in-app', 'no-notif-in-app')
      applyNotifBool('webPushVapid', 'notif-web-push', 'no-notif-web-push')
      applyNotifBool('emailAlerts', 'notif-email', 'no-notif-email')
      applyNotifBool('desktopIpc', 'notif-desktop-ipc', 'no-notif-desktop-ipc')
      if (values['notif-transport'] !== undefined) {
        const tr = String(values['notif-transport']).trim().toLowerCase()
        if (!(CREATE_NOTIFICATION_TRANSPORTS as readonly string[]).includes(tr)) {
          throw new CliError(
            `Invalid --notif-transport '${values['notif-transport']}'. Allowed: ${CREATE_NOTIFICATION_TRANSPORTS.join(', ')}.`
          )
        }
        notificationsPatch = {
          ...(notificationsPatch ?? {}),
          realtimeTransport: tr as EggyCreateNotificationTransport
        }
      }

      const parsedPaymentGateways: EggyCreatePaymentGatewayId[] | undefined = values[
        'no-payment-gateways'
      ]
        ? []
        : values['payment-gateways'] !== undefined
          ? parsePaymentGatewaysCsv(String(values['payment-gateways']))
          : undefined

      const distDefaults = createDefaultDistributionConfig()
      const baseDist = sanitizeDistributionConfig(decodedEggyPreset?.distribution)
      const mobileDistPatch: Partial<EggyCreateDistributionConfig['mobile']> = {}
      if (values['bundle-id'] !== undefined) {
        const bid = String(values['bundle-id']).trim()
        if (bid && !isValidReverseDnsAppId(bid)) {
          throw new CliError(
            `Invalid --bundle-id '${bid}'. Expected reverse-DNS format such as 'com.myteam.myapp'.`
          )
        }
        mobileDistPatch.appBundleId = bid
      }
      if (values['apple-team-id'] !== undefined) {
        const tid = String(values['apple-team-id']).trim().toUpperCase()
        if (tid && !isValidAppleTeamId(tid)) {
          throw new CliError(
            `Invalid --apple-team-id '${values['apple-team-id']}'. Expected 10-char uppercase alphanumeric Team ID.`
          )
        }
        mobileDistPatch.appleTeamId = tid
      }
      if (values['ios-app-store-id'] !== undefined) {
        const aid = String(values['ios-app-store-id']).trim()
        if (aid && !isValidIosAppStoreNumericId(aid)) {
          throw new CliError(
            `Invalid --ios-app-store-id '${aid}'. Expected 6-16 digit numeric App Store ID.`
          )
        }
        mobileDistPatch.iosAppStoreId = aid
      }
      if (values['play-track'] !== undefined) {
        const pt = String(values['play-track']).trim().toLowerCase()
        if (!(CREATE_ANDROID_PLAY_TRACKS as readonly string[]).includes(pt)) {
          throw new CliError(
            `Invalid --play-track '${values['play-track']}'. Allowed: ${CREATE_ANDROID_PLAY_TRACKS.join(', ')}.`
          )
        }
        mobileDistPatch.androidPlayTrack = pt as EggyCreateAndroidPlayTrack
      }
      if (values['ios-track'] !== undefined) {
        const it = String(values['ios-track']).trim().toLowerCase()
        if (!(CREATE_IOS_RELEASE_TRACKS as readonly string[]).includes(it)) {
          throw new CliError(
            `Invalid --ios-track '${values['ios-track']}'. Allowed: ${CREATE_IOS_RELEASE_TRACKS.join(', ')}.`
          )
        }
        mobileDistPatch.iosReleaseTrack = it as EggyCreateIosReleaseTrack
      }
      if (values['play-store-url'] !== undefined) {
        mobileDistPatch.androidPlayStoreUrl = String(values['play-store-url']).trim()
      }

      const desktopDistPatch: Partial<EggyCreateDistributionConfig['desktop']> = {}
      if (values['desktop-app-id'] !== undefined) {
        const did = String(values['desktop-app-id']).trim()
        if (did && !isValidReverseDnsAppId(did)) {
          throw new CliError(
            `Invalid --desktop-app-id '${did}'. Expected reverse-DNS format such as 'com.myteam.myapp.desktop'.`
          )
        }
        desktopDistPatch.desktopAppId = did
      }
      if (values['desktop-os'] !== undefined) {
        const dos = String(values['desktop-os']).trim().toLowerCase()
        if (!(CREATE_DESKTOP_TARGET_OS as readonly string[]).includes(dos)) {
          throw new CliError(
            `Invalid --desktop-os '${values['desktop-os']}'. Allowed: ${CREATE_DESKTOP_TARGET_OS.join(', ')}.`
          )
        }
        desktopDistPatch.targetOs = dos as EggyCreateDesktopTargetOs
      }
      if (values['download-url'] !== undefined) {
        desktopDistPatch.directDownloadUrl = String(values['download-url']).trim()
      }
      if (values['mac-app-store']) desktopDistPatch.macAppStore = true
      else if (values['no-mac-app-store']) desktopDistPatch.macAppStore = false
      if (values['microsoft-store']) desktopDistPatch.microsoftStore = true
      else if (values['no-microsoft-store']) desktopDistPatch.microsoftStore = false
      if (values['homebrew-tap']) desktopDistPatch.homebrewTap = true
      else if (values['no-homebrew-tap']) desktopDistPatch.homebrewTap = false

      const npmDistPatch: Partial<EggyCreateDistributionConfig['npm']> = {}
      if (values['npm-registry'] !== undefined) {
        const nr = String(values['npm-registry']).trim().toLowerCase()
        if (!(CREATE_NPM_REGISTRY_TARGETS as readonly string[]).includes(nr)) {
          throw new CliError(
            `Invalid --npm-registry '${values['npm-registry']}'. Allowed: ${CREATE_NPM_REGISTRY_TARGETS.join(', ')}.`
          )
        }
        npmDistPatch.registryTarget = nr as EggyCreateNpmRegistryTarget
      }
      if (values['npm-package-name'] !== undefined) {
        const np = String(values['npm-package-name']).trim().toLowerCase()
        if (np && !isValidNpmPackageName(np)) {
          throw new CliError(
            `Invalid --npm-package-name '${values['npm-package-name']}'. Expected lowercase npm package name.`
          )
        }
        npmDistPatch.packageName = np
      }

      const dockerDistPatch: Partial<EggyCreateDistributionConfig['docker']> = {}
      if (values['docker-registry'] !== undefined) {
        const dr = String(values['docker-registry']).trim().toLowerCase()
        if (!(CREATE_DOCKER_REGISTRY_TARGETS as readonly string[]).includes(dr)) {
          throw new CliError(
            `Invalid --docker-registry '${values['docker-registry']}'. Allowed: ${CREATE_DOCKER_REGISTRY_TARGETS.join(', ')}.`
          )
        }
        dockerDistPatch.registryTarget = dr as EggyCreateDockerRegistryTarget
      }
      if (values['docker-namespace'] !== undefined) {
        const dn = String(values['docker-namespace']).trim().toLowerCase()
        if (dn && !isValidDockerImageNamespace(dn)) {
          throw new CliError(
            `Invalid --docker-namespace '${values['docker-namespace']}'. Expected lowercase 'namespace/image' format.`
          )
        }
        dockerDistPatch.imageNamespace = dn
      }
      if (values['docker-runtime'] !== undefined) {
        const drt = String(values['docker-runtime']).trim().toLowerCase()
        if (!(CREATE_DOCKER_BASE_RUNTIMES as readonly string[]).includes(drt)) {
          throw new CliError(
            `Invalid --docker-runtime '${values['docker-runtime']}'. Allowed: ${CREATE_DOCKER_BASE_RUNTIMES.join(', ')}.`
          )
        }
        dockerDistPatch.baseRuntime = drt as EggyCreateDockerBaseRuntime
      }
      if (values['docker-platforms'] !== undefined) {
        const dpl = String(values['docker-platforms']).trim().toLowerCase()
        if (!(CREATE_DOCKER_PLATFORMS as readonly string[]).includes(dpl)) {
          throw new CliError(
            `Invalid --docker-platforms '${values['docker-platforms']}'. Allowed: ${CREATE_DOCKER_PLATFORMS.join(' | ')}.`
          )
        }
        dockerDistPatch.platforms = dpl as EggyCreateDockerPlatform
      }

      const ghMarketplacePatch: Partial<EggyCreateDistributionConfig['githubMarketplace']> = {}
      if (values['marketplace-category'] !== undefined) {
        const mc = String(values['marketplace-category']).trim().toLowerCase()
        if (!(CREATE_GITHUB_MARKETPLACE_CATEGORIES as readonly string[]).includes(mc)) {
          throw new CliError(
            `Invalid --marketplace-category '${values['marketplace-category']}'. Allowed: ${CREATE_GITHUB_MARKETPLACE_CATEGORIES.join(', ')}.`
          )
        }
        ghMarketplacePatch.primaryCategory = mc as EggyCreateGitHubMarketplaceCategory
      }
      if (values['marketplace-secondary-category'] !== undefined) {
        const msc = String(values['marketplace-secondary-category']).trim().toLowerCase()
        if (!(CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES as readonly string[]).includes(msc)) {
          throw new CliError(
            `Invalid --marketplace-secondary-category '${values['marketplace-secondary-category']}'. Allowed: ${CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES.join(', ')}.`
          )
        }
        ghMarketplacePatch.secondaryCategory =
          msc as EggyCreateGitHubMarketplaceSecondaryCategory
      }
      if (values['action-icon'] !== undefined) {
        const ai = String(values['action-icon']).trim().toLowerCase()
        if (!(CREATE_GITHUB_ACTION_BRANDING_ICONS as readonly string[]).includes(ai)) {
          throw new CliError(
            `Invalid --action-icon '${values['action-icon']}'. Allowed: ${CREATE_GITHUB_ACTION_BRANDING_ICONS.join(', ')}.`
          )
        }
        ghMarketplacePatch.actionBrandingIcon = ai as EggyCreateGitHubActionBrandingIcon
      }
      if (values['action-color'] !== undefined) {
        const ac = String(values['action-color']).trim().toLowerCase()
        if (!(CREATE_GITHUB_ACTION_BRANDING_COLORS as readonly string[]).includes(ac)) {
          throw new CliError(
            `Invalid --action-color '${values['action-color']}'. Allowed: ${CREATE_GITHUB_ACTION_BRANDING_COLORS.join(', ')}.`
          )
        }
        ghMarketplacePatch.actionBrandingColor = ac as EggyCreateGitHubActionBrandingColor
      }
      if (values['app-permissions'] !== undefined) {
        const ap = String(values['app-permissions']).trim().toLowerCase()
        if (!(CREATE_GITHUB_APP_PERMISSION_PRESETS as readonly string[]).includes(ap)) {
          throw new CliError(
            `Invalid --app-permissions '${values['app-permissions']}'. Allowed: ${CREATE_GITHUB_APP_PERMISSION_PRESETS.join(', ')}.`
          )
        }
        ghMarketplacePatch.appPermissionPreset = ap as EggyCreateGitHubAppPermissionPreset
      }
      if (values['app-events'] !== undefined) {
        ghMarketplacePatch.appWebhookEvents = sanitizeGitHubWebhookEventsCsv(values['app-events'])
      }
      if (values['floating-action-tags']) ghMarketplacePatch.syncFloatingMajorMinorTags = true
      else if (values['no-floating-action-tags']) ghMarketplacePatch.syncFloatingMajorMinorTags = false

      const rawMarketplaceIconPath =
        values['marketplace-icon'] !== undefined ? String(values['marketplace-icon']).trim() : undefined
      if (rawMarketplaceIconPath) {
        resolveMarketplaceIconFileInput(rawMarketplaceIconPath, io?.cwd ?? process.cwd())
      }

      const hasDistributionFlags =
        Object.keys(mobileDistPatch).length > 0 ||
        Object.keys(desktopDistPatch).length > 0 ||
        Object.keys(npmDistPatch).length > 0 ||
        Object.keys(dockerDistPatch).length > 0 ||
        Object.keys(ghMarketplacePatch).length > 0
      const mergedDistributionForCli: EggyCreateDistributionConfig = sanitizeDistributionConfig({
        mobile: { ...distDefaults.mobile, ...baseDist.mobile, ...mobileDistPatch },
        desktop: { ...distDefaults.desktop, ...baseDist.desktop, ...desktopDistPatch },
        npm: { ...distDefaults.npm, ...baseDist.npm, ...npmDistPatch },
        docker: { ...distDefaults.docker, ...baseDist.docker, ...dockerDistPatch },
        githubMarketplace: {
          ...distDefaults.githubMarketplace,
          ...baseDist.githubMarketplace,
          ...ghMarketplacePatch
        }
      })

      const aiPromptPatch: Partial<EggyCreateAiPromptConfig> = {}
      if (values['ai-model'] !== undefined) {
        const m = String(values['ai-model']).trim().toLowerCase()
        if (!(CREATE_AI_MODELS as readonly string[]).includes(m)) {
          throw new CliError(
            `Invalid --ai-model '${values['ai-model']}'. Allowed: ${CREATE_AI_MODELS.join(', ')}.`
          )
        }
        aiPromptPatch.model = m as EggyCreateAiModelId
      }
      if (values['thinking-level'] !== undefined) {
        const tl = String(values['thinking-level']).trim().toLowerCase()
        if (!(CREATE_AI_THINKING_LEVELS as readonly string[]).includes(tl)) {
          throw new CliError(
            `Invalid --thinking-level '${values['thinking-level']}'. Allowed: ${CREATE_AI_THINKING_LEVELS.join(', ')}.`
          )
        }
        aiPromptPatch.thinkingLevel = tl as EggyCreateAiThinkingLevel
      }
      if (values['ai-prompt'] !== undefined) {
        aiPromptPatch.prompt = resolveInitialAiPromptInput(
          String(values['ai-prompt']),
          io?.cwd ?? process.cwd()
        )
      }
      const hasAiPromptFlags = Object.keys(aiPromptPatch).length > 0
      const parsedDeployment: CreateDeploymentMethod | undefined =
        values.deployment !== undefined
          ? validateCreateDeploymentInput(String(values.deployment))
          : undefined
      if (
        parsedDeployment !== undefined &&
        values['backend-deployment'] !== undefined &&
        parsedDeployment !== 'none' &&
        parsedDeployment !== String(values['backend-deployment']).trim().toLowerCase()
      ) {
        throw new CliError(
          `Conflicting deployment flags: '--deployment ${parsedDeployment}' vs '--backend-deployment ${values['backend-deployment']}'.`
        )
      }

      const rawMenuFlag = values['shadcn-menu-color'] ?? values['shadcn-menu']
      const shadcnPatch: Partial<ShadcnUiConfiguration> & { presetToken?: string } = {
        ...(values['shadcn-preset'] !== undefined
          ? { presetToken: String(values['shadcn-preset']) }
          : {}),
        ...(values['shadcn-style'] !== undefined
          ? { style: String(values['shadcn-style']) as ShadcnStyle }
          : {}),
        ...(values['shadcn-base'] !== undefined
          ? { base: String(values['shadcn-base']) as ShadcnBase }
          : {}),
        ...(values['shadcn-base-color'] !== undefined
          ? { baseColor: String(values['shadcn-base-color']) as ShadcnBaseColor }
          : {}),
        ...(values['shadcn-theme'] !== undefined
          ? { theme: String(values['shadcn-theme']) as ShadcnTheme }
          : {}),
        ...(values['shadcn-chart-color'] !== undefined
          ? { chartColor: String(values['shadcn-chart-color']) as ShadcnChartColor }
          : {}),
        ...(values['shadcn-heading'] !== undefined
          ? { heading: String(values['shadcn-heading']) as ShadcnFontHeading }
          : {}),
        ...(values['shadcn-font'] !== undefined
          ? { font: String(values['shadcn-font']) as ShadcnFont }
          : {}),
        ...(values['shadcn-icon-library'] !== undefined
          ? { iconLibrary: String(values['shadcn-icon-library']) as ShadcnIconLibrary }
          : {}),
        ...(values['shadcn-radius'] !== undefined
          ? { radius: String(values['shadcn-radius']) as ShadcnRadius }
          : {}),
        ...(rawMenuFlag !== undefined ? { menuColor: String(rawMenuFlag) as ShadcnMenuColor } : {}),
        ...(values['shadcn-menu-accent'] !== undefined
          ? { menuAccent: String(values['shadcn-menu-accent']) as ShadcnMenuAccent }
          : {}),
        ...(values['shadcn-template'] !== undefined
          ? { template: String(values['shadcn-template']) as ShadcnTemplate }
          : {}),
        ...(values['shadcn-monorepo']
          ? { monorepo: true }
          : values['no-shadcn-monorepo']
            ? { monorepo: false }
            : {}),
        ...(values['shadcn-pointer']
          ? { pointer: true }
          : values['no-shadcn-pointer']
            ? { pointer: false }
            : {}),
        ...(values['shadcn-rtl']
          ? { rtl: true }
          : values['no-shadcn-rtl']
            ? { rtl: false }
            : {})
      }
      const hasShadcnFlags = Object.keys(shadcnPatch).length > 0
      if (
        hasShadcnFlags ||
        (parsedProjectType !== undefined && projectHasWebFrontend(parsedProjectType))
      ) {
        validateShadcnConfiguration(shadcnPatch)
      }

      const backendPatch: Partial<BackendConfiguration> = {
        ...(values['backend-database'] !== undefined
          ? { database: String(values['backend-database']) as BackendDatabase }
          : {}),
        ...(values['backend-orm'] !== undefined
          ? { orm: String(values['backend-orm']) as BackendOrm }
          : {}),
        ...(values['backend-db-provider'] !== undefined
          ? { databaseProvider: String(values['backend-db-provider']) as BackendDatabaseProvider }
          : {}),
        ...(values['backend-deployment'] !== undefined
          ? { deployment: String(values['backend-deployment']) as BackendDeploymentProvider }
          : {}),
        ...(values['backend-monorepo']
          ? { monorepo: true }
          : values['no-backend-monorepo']
            ? { monorepo: false }
            : {}),
        ...(values['backend-strict']
          ? { strict: true }
          : values['no-backend-strict']
            ? { strict: false }
            : {}),
        ...(values['nestjs-devtools']
          ? { nestjsDevtools: true }
          : values['no-nestjs-devtools']
            ? { nestjsDevtools: false }
            : {}),
        ...(values['nestjs-observe']
          ? { nestjsObserve: true }
          : values['no-nestjs-observe']
            ? { nestjsObserve: false }
            : {}),
        ...(values['nestjs-mau']
          ? { nestjsMau: true }
          : values['no-nestjs-mau']
            ? { nestjsMau: false }
            : {})
      }
      const hasBackendFlags = Object.keys(backendPatch).length > 0
      if (
        hasBackendFlags ||
        (parsedProjectType !== undefined && projectHasBackend(parsedProjectType))
      ) {
        validateBackendConfiguration(backendPatch)
      }

      const authPatch: Partial<AuthFeatureConfiguration> = {}
      if (values.auth) authPatch.enabled = true
      else if (values['no-auth']) authPatch.enabled = false
      if (values['auth-credentials']) authPatch.credentials = true
      else if (values['no-auth-credentials']) authPatch.credentials = false
      if (values['auth-username']) authPatch.allowUsernameLogin = true
      else if (values['no-auth-username']) authPatch.allowUsernameLogin = false
      for (const prov of AUTH_OAUTH_PROVIDERS) {
        const field = AUTH_OAUTH_FIELD_BY_PROVIDER[prov]
        const vals = values as Record<string, unknown>
        if (vals[`auth-${prov}`]) authPatch[field] = true
        else if (vals[`no-auth-${prov}`]) authPatch[field] = false
      }
      if (values['auth-passkeys']) authPatch.passkeys = true
      else if (values['no-auth-passkeys']) authPatch.passkeys = false
      if (values['auth-mfa']) authPatch.mfaTotp = true
      else if (values['no-auth-mfa']) authPatch.mfaTotp = false
      if (values['auth-password-reset']) authPatch.passwordReset = true
      else if (values['no-auth-password-reset']) authPatch.passwordReset = false
      if (values['social-auth'] !== undefined) {
        const rawSocialCsv = String(values['social-auth']).trim().toLowerCase()
        const pickedSocials =
          !rawSocialCsv || rawSocialCsv === 'none'
            ? []
            : rawSocialCsv
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
        if (pickedSocials.length > MAX_SOCIAL_AUTH_PROVIDERS) {
          throw new CliError(
            `--social-auth accepts at most ${MAX_SOCIAL_AUTH_PROVIDERS} providers for optimal sign-in UX (got ${pickedSocials.length}).`
          )
        }
        for (const s of pickedSocials) {
          if (!(AUTH_OAUTH_PROVIDERS as readonly string[]).includes(s)) {
            throw new CliError(
              `Invalid --social-auth provider '${s}'. Allowed: ${AUTH_OAUTH_PROVIDERS.join(', ')}.`
            )
          }
        }
        for (const prov of AUTH_OAUTH_PROVIDERS) {
          authPatch[AUTH_OAUTH_FIELD_BY_PROVIDER[prov]] = pickedSocials.includes(prov)
        }
      }
      const hasAuthFlags = Object.keys(authPatch).length > 0
      if (hasAuthFlags) {
        validateAuthFeatureConfiguration(authPatch, parsedProjectType ?? 'fullstack')
      }

      const emailPatch: Partial<EmailFeatureConfiguration> = {
        ...(values['email-provider'] !== undefined
          ? { provider: String(values['email-provider']) as EmailProvider }
          : {}),
        ...(values['email-plan'] !== undefined
          ? { plan: String(values['email-plan']) as EmailPlan }
          : {}),
        ...(values['email-outbound']
          ? { outbound: true }
          : values['no-email-outbound']
            ? { outbound: false }
            : {}),
        ...(values['email-inbound']
          ? { inboundWebhook: true }
          : values['no-email-inbound']
            ? { inboundWebhook: false }
            : {})
      }
      const hasEmailFlags = Object.keys(emailPatch).length > 0
      if (hasEmailFlags) {
        validateEmailFeatureConfiguration(emailPatch, parsedProjectType ?? 'fullstack')
      }

      const rawMonitoringProv = values['monitoring-provider'] ?? values.monitoring
      const monitoringPatch: Partial<MonitoringFeatureConfiguration> = {
        ...(rawMonitoringProv !== undefined
          ? { provider: String(rawMonitoringProv) as MonitoringProvider }
          : {}),
        ...(values['monitoring-plan'] !== undefined
          ? { plan: String(values['monitoring-plan']) as MonitoringPlan }
          : {}),
        ...(values['monitoring-tracing']
          ? { performanceTracing: true }
          : values['no-monitoring-tracing']
            ? { performanceTracing: false }
            : {}),
        ...(values['monitoring-uptime']
          ? { uptimeHealthCheck: true }
          : values['no-monitoring-uptime']
            ? { uptimeHealthCheck: false }
            : {})
      }
      const hasMonitoringFlags = Object.keys(monitoringPatch).length > 0
      if (hasMonitoringFlags) {
        validateMonitoringFeatureConfiguration(monitoringPatch, parsedProjectType ?? 'fullstack')
      }

      const stackPatch: Partial<WorldClassStackConfiguration> = {
        ...(values['bot-protection'] !== undefined
          ? { botProtection: String(values['bot-protection']) as BotProtectionProvider }
          : {}),
        ...(values['uptime-provider'] !== undefined
          ? { uptime: String(values['uptime-provider']) as UptimeProvider }
          : {}),
        ...(values['analytics-provider'] !== undefined
          ? { analytics: String(values['analytics-provider']) as AnalyticsProvider }
          : {}),
        ...(values['cache-provider'] !== undefined
          ? { cache: String(values['cache-provider']) as CacheProvider }
          : {}),
        ...(values['queue-provider'] !== undefined
          ? { queue: String(values['queue-provider']) as QueueProvider }
          : {}),
        ...(values['billing-provider'] !== undefined
          ? { billing: String(values['billing-provider']) as BillingStackProvider }
          : {}),
        ...(values['storage-provider'] !== undefined
          ? { storage: String(values['storage-provider']) as StorageProvider }
          : {}),
        ...(values['e2e-provider'] !== undefined
          ? { e2e: String(values['e2e-provider']) as E2EProvider }
          : {}),
        ...(values['ai-provider'] !== undefined
          ? { ai: String(values['ai-provider']) as AiStackProvider }
          : {}),
        ...(values['messaging-provider'] !== undefined
          ? { messaging: String(values['messaging-provider']) as MessagingStackProvider }
          : {}),
        ...(values['pm-provider'] !== undefined
          ? {
              projectManagement: String(
                values['pm-provider']
              ) as ProjectManagementStackProvider
            }
          : {}),
        ...(values['container-registry'] !== undefined
          ? {
              containerRegistry: String(
                values['container-registry']
              ) as ContainerRegistryStackProvider
            }
          : {}),
        ...(values['whatsapp-gateway'] !== undefined
          ? {
              whatsappGateway: String(
                values['whatsapp-gateway']
              ) as WhatsAppGatewayStackProvider
            }
          : {}),
        ...(values['telegram-gateway'] !== undefined
          ? {
              telegramGateway: String(
                values['telegram-gateway']
              ) as TelegramGatewayStackProvider
            }
          : {}),
        ...(values['sms-gateway'] !== undefined
          ? {
              smsGateway: String(
                values['sms-gateway']
              ) as SmsGatewayStackProvider
            }
          : {}),
        ...(values['messaging-routing'] !== undefined
          ? {
              messagingRouting: String(
                values['messaging-routing']
              ) as MessagingRoutingStackStrategy
            }
          : {})
      }
      const hasStackFlags = Object.keys(stackPatch).length > 0
      if (hasStackFlags) {
        validateStackFeatureConfiguration(stackPatch, parsedProjectType ?? 'fullstack')
      }

      const reviewerPatch: Partial<ReviewerFeatureConfiguration> = {
        ...(values.reviewer !== undefined
          ? { provider: String(values.reviewer) as ReviewerProvider }
          : {}),
        ...(values['reviewer-plan'] !== undefined
          ? { plan: String(values['reviewer-plan']) as ReviewerPlan }
          : {}),
        ...(values['reviewer-drafts']
          ? { reviewDrafts: true }
          : values['no-reviewer-drafts']
            ? { reviewDrafts: false }
            : {})
      }
      const hasReviewerFlags = Object.keys(reviewerPatch).length > 0
      if (hasReviewerFlags) {
        validateReviewerFeatureConfiguration(reviewerPatch)
      }

      const testerPatch: Partial<TesterFeatureConfiguration> = {
        ...(values.tester !== undefined
          ? { provider: String(values.tester) as TesterProvider }
          : {}),
        ...(values['tester-plan'] !== undefined
          ? { plan: String(values['tester-plan']) as TesterPlan }
          : {})
      }
      const hasTesterFlags = Object.keys(testerPatch).length > 0
      if (hasTesterFlags) {
        validateTesterFeatureConfiguration(testerPatch)
      }

      const mergerPatch: Partial<MergerFeatureConfiguration> = {
        ...(values.merger !== undefined
          ? { provider: String(values.merger) as MergerProvider }
          : {}),
        ...(values['merger-plan'] !== undefined
          ? { plan: String(values['merger-plan']) as MergerPlan }
          : {})
      }
      const hasMergerFlags = Object.keys(mergerPatch).length > 0
      if (hasMergerFlags) {
        validateMergerFeatureConfiguration(mergerPatch)
      }

      const visibility: RepoVisibility | undefined = values.private
        ? 'private'
        : values.public
          ? 'public'
          : undefined

      const computeCliEggyPresetToken = (
        projType: typeof parsedProjectType,
        deployMode: CreateDeploymentMethod
      ): string => {
        const base = decodedEggyPreset
          ? { ...decodedEggyPreset }
          : createDefaultEggyCreatePresetState()
        const resolvedShadcnForToken = validateShadcnConfiguration({
          ...base.shadcn,
          ...shadcnPatch
        })
        const resolvedBackendForToken = validateBackendConfiguration({
          database: base.database.engine,
          databaseProvider: base.database.provider,
          orm: base.database.orm,
          monorepo: base.database.monorepo,
          strict: base.database.strict,
          ...backendPatch
        })
        const socialList = hasAuthFlags
          ? AUTH_OAUTH_PROVIDERS.filter((p) => {
              const f = AUTH_OAUTH_FIELD_BY_PROVIDER[p]
              return authPatch[f] !== undefined
                ? Boolean(authPatch[f])
                : base.socialProviders.includes(p)
            }).slice(0, MAX_SOCIAL_AUTH_PROVIDERS)
          : base.socialProviders
        const effectiveArchForToken: EggyCreateArchitecturePresetId =
          parsedArchitecture ??
          (projType === 'web-frontend'
            ? 'frontend'
            : projType === 'general'
              ? 'custom'
              : (projType ?? base.architecture))
        const containsFullstackForToken = architectureContainsFullstack(
          effectiveArchForToken,
          mergedCustomLayersForCli
        )
        const defaultBackofficeDomainForToken =
          decodedEggyPreset !== null
            ? Boolean(base.domainConfig.enableBackoffice)
            : containsFullstackForToken
        const defaultBackofficeSurfaceForToken =
          decodedEggyPreset !== null
            ? Boolean(base.surfaces.backoffice)
            : containsFullstackForToken
        return encodeEggyCreatePresetToken({
          ...base,
          architecture: effectiveArchForToken,
          customLayers: mergedCustomLayersForCli,
          shadcn: resolvedShadcnForToken,
          defaultTheme: parsedDefaultTheme ?? base.defaultTheme,
          deployment: {
            ...base.deployment,
            target:
              deployMode === 'coolify'
                ? 'coolify'
                : deployMode === 'none'
                  ? 'none'
                  : 'vercel',
            ...(values['coolify-provider']
              ? {
                  coolifyProvider: String(
                    values['coolify-provider']
                  ) as typeof base.deployment.coolifyProvider
                }
              : {}),
            ...(values['provision-vm'] ? { provisionVm: true } : {}),
            nestjsMau:
              deployMode === 'mau' ||
              Boolean(backendPatch.nestjsMau ?? base.deployment.nestjsMau),
            nestjsDevtools: Boolean(
              backendPatch.nestjsDevtools ?? base.deployment.nestjsDevtools
            ),
            nestjsObserve: Boolean(
              backendPatch.nestjsObserve ?? base.deployment.nestjsObserve
            )
          },
          database: {
            engine: resolvedBackendForToken.database,
            provider: resolvedBackendForToken.databaseProvider,
            orm: resolvedBackendForToken.orm,
            monorepo: resolvedBackendForToken.monorepo,
            strict: resolvedBackendForToken.strict
          },
          additionalDatabases:
            parsedAdditionalDatabases ?? base.additionalDatabases ?? [],
          domainConfig: {
            ...createDefaultDomainSubdomainConfig(),
            ...base.domainConfig,
            enableBackoffice: defaultBackofficeDomainForToken,
            ...domainConfigPatch,
            rootDomain: ''
          },
          socialProviders: socialList,
          additionalAuth: {
            ...base.additionalAuth,
            ...(authPatch.passkeys !== undefined ? { passkeys: authPatch.passkeys } : {}),
            ...(authPatch.mfaTotp !== undefined ? { mfaTotp: authPatch.mfaTotp } : {}),
            ...(authPatch.credentials !== undefined
              ? { credentials: authPatch.credentials }
              : {}),
            ...(authPatch.allowUsernameLogin !== undefined
              ? { allowUsernameLogin: authPatch.allowUsernameLogin }
              : {}),
            ...(authPatch.passwordReset !== undefined
              ? { passwordReset: authPatch.passwordReset }
              : {})
          },
          surfaces: {
            ...createDefaultSurfaceSelection(),
            ...base.surfaces,
            backoffice: defaultBackofficeSurfaceForToken,
            ...(surfacesPatch ?? {})
          },
          notifications: {
            ...createDefaultNotificationSelection(),
            ...(base.notifications ?? {}),
            ...(notificationsPatch ?? {})
          },
          paymentGateways: parsedPaymentGateways ?? base.paymentGateways ?? [],
          distribution: mergedDistributionForCli,
          governance: {
            ...createDefaultGovernanceSelection(),
            ...(base.governance ?? {}),
            ...(values['main-branch'] !== undefined
              ? {
                  mainBranch: validateBranchNameInput(
                    String(values['main-branch']),
                    'main branch'
                  )
                }
              : {}),
            ...(values['dev-branch'] !== undefined
              ? {
                  devBranch: validateBranchNameInput(
                    String(values['dev-branch']),
                    'dev branch'
                  )
                }
              : {}),
            ...(values['release-branch'] !== undefined
              ? {
                  releaseBranch: validateVersionedBranchPatternInput(
                    String(values['release-branch']),
                    'release branch'
                  )
                }
              : {}),
            ...(values['hotfix-branch'] !== undefined
              ? {
                  hotfixBranch: validateVersionedBranchPatternInput(
                    String(values['hotfix-branch']),
                    'hotfix branch',
                    { allowNone: true }
                  )
                }
              : {}),
            ...(values['account-type'] !== undefined
              ? {
                  accountType: validateAccountTypeFlag(String(values['account-type']))
                }
              : {})
          }
        })
      }

      if (values['print-preset']) {
        const previewProjType =
          parsedProjectType ??
          (decodedEggyPreset
            ? resolveMappedProjectTypeForArchitecture(
                decodedEggyPreset.architecture,
                mergedCustomLayersForCli
              )
            : 'fullstack')
        const previewDeploy =
          parsedDeployment ??
          (decodedEggyPreset
            ? decodedEggyPreset.deployment.nestjsMau &&
              decodedEggyPreset.deployment.target === 'vercel'
              ? 'mau'
              : decodedEggyPreset.deployment.target
            : projectHasWebFrontend(previewProjType) ||
                projectHasBackend(previewProjType) ||
                projectPublishesGitHubApp(previewProjType) ||
                (isCustomArchitecture && Boolean(mergedCustomLayersForCli.githubApp))
              ? 'vercel'
              : 'none')
        const token = computeCliEggyPresetToken(previewProjType, previewDeploy)
        // Registry-backed short tokens only reference a payload stored locally.
        // Publish them before presenting them as portable, and keep the
        // self-contained payload available when publication fails.
        let registryPublished: boolean | null = null
        let fallbackPayload: string | null = null
        if (isRegistryBackedEggyPresetToken(token)) {
          registryPublished = await syncEggyPresetTokenToRegistryAsync(token, {
            brokerUrl:
              typeof values['broker-url'] === 'string'
                ? values['broker-url']
                : env.EGGY_PLATFORM_URL,
            fetchImpl: io?.fetchImpl
          })
          if (!registryPublished) {
            fallbackPayload = getRegisteredEggyPresetTokenPayload(token)
            stderr(
              `Warning: Eggy preset token ${token} could not be published to the Eggy Preset Registry, so it resolves only on this machine. ` +
                'Re-run with network access (or a reachable EGGY_PLATFORM_URL) to publish it' +
                (fallbackPayload
                  ? `, or share the self-contained preset payload instead: ${fallbackPayload}`
                  : '.')
            )
          }
        }
        if (values.json) {
          stdout(
            JSON.stringify(
              {
                eggy_preset_token: token,
                ...(registryPublished !== null
                  ? { registry_published: registryPublished }
                  : {}),
                ...(fallbackPayload ? { eggy_preset_payload: fallbackPayload } : {})
              },
              null,
              2
            )
          )
        } else {
          stdout(registryPublished === false && fallbackPayload ? fallbackPayload : token)
        }
        return 0
      }

      const dryRun = Boolean(values['dry-run'])
      if (dryRun) {
        if (values['preview-ui']) {
          stderr(
            `Warning: Interactive Live Design System visual preview is ${DESKTOP_ONLY_CLI_WARNING_TEXT}.`
          )
        }
        if (values['execute-ai-prompt']) {
          stderr(
            `Warning: Autonomous AI coding agent execution is ${DESKTOP_ONLY_CLI_WARNING_TEXT}.`
          )
        }
        if (values['test-desktop-tray']) {
          stderr(
            `Warning: Native OS tray notification testing is ${DESKTOP_ONLY_CLI_WARNING_TEXT}.`
          )
        }
        const dryTarget =
          positionals[0]?.trim() || resolveDefaultRepoNameFromCwd(io?.cwd ?? process.cwd())
        if (!dryTarget) {
          throw new CliError(
            'Missing repository name for --dry-run (and current directory name is not a valid repository name). Usage: `eggy create [name|owner/name] --dry-run`.'
          )
        }
        const dryMainBranch =
          values['main-branch'] !== undefined
            ? validateBranchNameInput(String(values['main-branch']), 'main branch')
            : decodedEggyPreset?.governance?.mainBranch || 'main'
        const dryDevBranch =
          values['dev-branch'] !== undefined
            ? validateBranchNameInput(String(values['dev-branch']), 'dev branch')
            : decodedEggyPreset?.governance?.devBranch || 'dev'
        const dryReleaseBranch =
          values['release-branch'] !== undefined
            ? validateVersionedBranchPatternInput(String(values['release-branch']), 'release branch')
            : decodedEggyPreset?.governance?.releaseBranch || 'release/v*'
        const dryHotfixBranch =
          values['hotfix-branch'] !== undefined
            ? validateVersionedBranchPatternInput(String(values['hotfix-branch']), 'hotfix branch', {
                allowNone: true
              })
            : decodedEggyPreset?.governance?.hotfixBranch || 'hotfix/v*'
        if (dryMainBranch === dryDevBranch) {
          throw new CliError(
            `Development branch '${dryDevBranch}' must be different from main branch '${dryMainBranch}'.`
          )
        }
        const dryDomains =
          values.domain !== undefined ? resolveMultiEnvDomains(String(values.domain)) : null
        if (values.phone !== undefined && String(values.phone).trim() !== '') {
          normalizeOptionalPhoneE164(String(values.phone))
        }
        if (values['bot-assignee'] !== undefined && String(values['bot-assignee']).trim() !== '') {
          validateBotAssigneeInput(String(values['bot-assignee']))
        }
        const dryEggySlug =
          values.eggy !== undefined
            ? validateEggyAppInput(String(values.eggy))
            : decodedEggyPreset?.governance?.workflowMode &&
                decodedEggyPreset.governance.workflowMode !== 'app'
              ? 'none'
              : decodedEggyPreset?.governance?.eggyAppSlug || 'eggysh'
        const dryGitopsMode =
          values['gitops-mode'] !== undefined
            ? validateGitopsModeInput(String(values['gitops-mode']))
            : decodedEggyPreset?.governance?.workflowMode
              ? decodedEggyPreset.governance.workflowMode === 'app'
                ? 'app'
                : 'actions'
              : dryEggySlug === 'none'
                ? 'actions'
                : 'app'
        const dryProjectType =
          parsedProjectType ??
          (decodedEggyPreset
            ? resolveMappedProjectTypeForArchitecture(
                decodedEggyPreset.architecture,
                mergedCustomLayersForCli
              )
            : 'fullstack')
        const dryDeployment =
          parsedDeployment ??
          (values['backend-deployment'] !== undefined
            ? validateCreateDeploymentInput(String(values['backend-deployment']))
            : decodedEggyPreset
              ? decodedEggyPreset.deployment.nestjsMau &&
                decodedEggyPreset.deployment.target === 'vercel'
                ? 'mau'
                : decodedEggyPreset.deployment.target
              : projectHasWebFrontend(dryProjectType) ||
                  projectHasBackend(dryProjectType) ||
                  projectPublishesGitHubApp(dryProjectType) ||
                  (isCustomArchitecture && Boolean(mergedCustomLayersForCli.githubApp))
                ? 'vercel'
                : 'none')

        const previewClient = createGitHubClient({
          token: 'dry-run-placeholder-token',
          apiUrl: env.GITHUB_API_URL,
          timeoutMs: values['timeout-ms'] as string | undefined
        })
        const preview = await createEmptyRepository(previewClient, {
          target: dryTarget,
          visibility: visibility ?? 'public',
          description: (values.description as string | undefined) ?? 'Created by Eggy.',
          homepage: values.homepage as string | undefined,
          dryRun: true
        })

        const dryIsDeployable =
          projectHasWebFrontend(dryProjectType) ||
          projectHasBackend(dryProjectType) ||
          projectPublishesGitHubApp(dryProjectType) ||
          (isCustomArchitecture && Boolean(mergedCustomLayersForCli.githubApp))
        const dryMergedDomainConfig = {
          ...createDefaultDomainSubdomainConfig(),
          ...(decodedEggyPreset?.domainConfig ?? {}),
          ...domainConfigPatch,
          rootDomain: values.domain !== undefined ? String(values.domain) : ''
        }
        const drySubdomainMatrix =
          values.domain !== undefined
            ? resolveCustomDomainSubdomainsPreview(dryMergedDomainConfig, {
                hasBackend: projectHasBackend(dryProjectType),
                isCoolify: dryDeployment === 'coolify'
              })
            : dryIsDeployable && dryDeployment !== 'none'
              ? resolveZeroDomainFallbackPreview(
                  parseRepoTarget(dryTarget).name,
                  dryMergedDomainConfig,
                  {
                    target: dryDeployment === 'coolify' ? 'coolify' : 'vercel',
                    hasBackend: projectHasBackend(dryProjectType)
                  }
                )
              : null
        const dryEggyPresetToken = computeCliEggyPresetToken(dryProjectType, dryDeployment)
        const dryFallbackPresetPayload = isRegistryBackedEggyPresetToken(dryEggyPresetToken)
          ? getRegisteredEggyPresetTokenPayload(dryEggyPresetToken)
          : null
        const dryPlan = {
          project_type: dryProjectType,
          architecture: parsedArchitecture ?? dryProjectType,
          eggy_preset_token: dryEggyPresetToken,
          ...(dryFallbackPresetPayload
            ? { eggy_preset_payload: dryFallbackPresetPayload }
            : {}),
          default_theme: parsedDefaultTheme ?? decodedEggyPreset?.defaultTheme ?? 'dark',
          deployment: dryDeployment,
          main_branch: dryMainBranch,
          dev_branch: dryDevBranch,
          release_branch: dryReleaseBranch,
          hotfix_branch: dryHotfixBranch,
          gitops_mode: dryGitopsMode,
          eggy_app: dryEggySlug,
          async_handoff: Boolean(values.async),
          ...(parsedAdditionalDatabases && parsedAdditionalDatabases.length > 0
            ? { additional_databases: parsedAdditionalDatabases }
            : {}),
          ...(parsedPaymentGateways && parsedPaymentGateways.length > 0
            ? { payment_gateways: parsedPaymentGateways }
            : {}),
          ...(dryDomains ? { domains: dryDomains } : {}),
          ...(drySubdomainMatrix ? { domain_subdomains: drySubdomainMatrix } : {})
        }

        if (values.json) {
          stdout(
            JSON.stringify(
              { dry_run: true, endpoint: preview.endpoint, payload: preview.payload, plan: dryPlan },
              null,
              2
            )
          )
        } else {
          stdout(`[dry-run] POST ${preview.endpoint}`)
          stdout(JSON.stringify(preview.payload, null, 2))
          stdout(
            `[dry-run] Plan: project=${dryProjectType}, preset=${dryEggyPresetToken}, branches=${dryMainBranch}->${dryDevBranch}->feat/init-feat, gitops=${dryGitopsMode}${dryDomains ? `, domains=${dryDomains.production}|${dryDomains.staging}|${dryDomains.development}` : ''}`
          )
        }
        return 0
      }

      const yes = Boolean(values.yes)
      const isCreateTty =
        io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
      if (!isCreateTty && !yes && !positionals[0]?.trim() && !io?.prompter) {
        throw new CliError(
          "Interactive 'eggy create' requires a TTY terminal (or pass 'eggy create <repo-name> --yes' for non-interactive mode)."
        )
      }
      const ownedPrompter = !io?.prompter
      const prompter: Prompter =
        io?.prompter ?? (yes || !isCreateTty ? createStaticPrompter() : createReadlinePrompter())

      try {
        const result = await runFullCreateWorkflow({
          target: positionals[0],
          dir: values.dir as string | undefined,
          description: values.description as string | undefined,
          visibility,
          homepage: values.homepage as string | undefined,
          hashAlgorithm:
            values.hash !== undefined ? validateHashAlgorithm(String(values.hash)) : undefined,
          license:
            values.license !== undefined ? validateLicenseInput(String(values.license)) : undefined,
          mainBranch:
            values['main-branch'] !== undefined
              ? validateBranchNameInput(String(values['main-branch']), 'main branch')
              : undefined,
          devBranch:
            values['dev-branch'] !== undefined
              ? validateBranchNameInput(String(values['dev-branch']), 'dev branch')
              : undefined,
          releaseBranch:
            values['release-branch'] !== undefined
              ? validateVersionedBranchPatternInput(String(values['release-branch']), 'release branch')
              : undefined,
          hotfixBranch:
            values['hotfix-branch'] !== undefined
              ? validateVersionedBranchPatternInput(String(values['hotfix-branch']), 'hotfix branch', {
                  allowNone: true
                })
              : undefined,
          commitMessage: values['commit-message'] as string | undefined,
          commitDescription: values['commit-description'] as string | undefined,
          accountType:
            values['account-type'] !== undefined
              ? validateAccountTypeFlag(String(values['account-type']))
              : undefined,
          botReviewer:
            values['bot-reviewer'] !== undefined
              ? validateBotReviewerInput(String(values['bot-reviewer']))
              : undefined,
          eggyApp:
            values.eggy !== undefined
              ? validateEggyAppInput(String(values.eggy))
              : undefined,
          gitopsMode:
            values['gitops-mode'] !== undefined
              ? validateGitopsModeInput(String(values['gitops-mode']))
              : undefined,
          projectType: parsedProjectType,
          eggyPresetToken: rawEggyPresetToken,
          architecture: parsedArchitecture,
          customLayers: hasCustomLayersFlags ? customLayersPatch : undefined,
          defaultTheme: parsedDefaultTheme,
          additionalDatabases: parsedAdditionalDatabases,
          domainConfig: hasDomainConfigFlags ? domainConfigPatch : undefined,
          surfaces: surfacesPatch,
          notifications: notificationsPatch,
          paymentGateways: parsedPaymentGateways,
          distribution: hasDistributionFlags ? mergedDistributionForCli : undefined,
          marketplaceIconPath: rawMarketplaceIconPath,
          aiPromptConfig: hasAiPromptFlags ? aiPromptPatch : undefined,
          previewUi: Boolean(values['preview-ui']),
          executeAiPrompt: Boolean(values['execute-ai-prompt']),
          testDesktopTray: Boolean(values['test-desktop-tray']),
          deployment: parsedDeployment,
          slack: Boolean(values.slack),
          slackPreset:
            values['slack-preset'] !== undefined
              ? normalizeSlackPreset(String(values['slack-preset']))
              : undefined,
          slackPrefix: values['slack-prefix'] as string | undefined,
          slackOnConflict:
            values['slack-on-conflict'] !== undefined
              ? normalizeSlackConflictPolicy(String(values['slack-on-conflict']))
              : undefined,
          vercelDedupeBuilds:
            values['vercel-dedupe-builds'] || values['dedupe-builds']
              ? true
              : values['no-vercel-dedupe-builds'] || values['no-dedupe-builds']
                ? false
                : undefined,
          coolifyProvider: values['coolify-provider'] as string | undefined,
          coolifyHost: values['coolify-host'] as string | undefined,
          coolifyUser: values['coolify-user'] as string | undefined,
          coolifyPort: values['coolify-port'] as string | undefined,
          coolifySshKeyPath: values['coolify-ssh-key'] as string | undefined,
          coolifyGenerateSshKey: Boolean(values['coolify-generate-ssh-key']),
          coolifyProvisionVm: Boolean(values['provision-vm']),
          fetchImpl: io?.fetchImpl,
          openBrowserImpl: io?.openBrowserImpl,
          domain: values.domain as string | undefined,
          phoneNumber: values.phone as string | undefined,
          skipInstall: Boolean(values['skip-install']),
          asyncMode: Boolean(values.async),
          coderabbitCli: values['no-coderabbit-cli']
            ? false
            : values['coderabbit-cli']
              ? true
              : undefined,
          botAssignee: values['bot-assignee'] as string | undefined,
          shadcn: hasShadcnFlags ? shadcnPatch : undefined,
          backend: hasBackendFlags ? backendPatch : undefined,
          auth: hasAuthFlags ? authPatch : undefined,
          email: hasEmailFlags ? emailPatch : undefined,
          monitoring: hasMonitoringFlags ? monitoringPatch : undefined,
          stack: hasStackFlags ? stackPatch : undefined,
          reviewer: hasReviewerFlags ? reviewerPatch : undefined,
          tester: hasTesterFlags ? testerPatch : undefined,
          merger: hasMergerFlags ? mergerPatch : undefined,
          isInteractiveTty:
            io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY),
          yes,
          timeoutMs: values['timeout-ms'] as string | undefined,
          cwd: io?.cwd,
          homeDirectory: io?.homeDirectory,
          allowNestedGit: io?.allowNestedGit,
          sshDir: io?.sshDir,
          env,
          prompter,
          exec: io?.exec,
          readGhCliToken: io?.readGhCliToken,
          log: values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
        })

        for (const warning of result.warnings) {
          stderr(`Warning: ${stripControlChars(warning)}`)
        }

        if (values.json) {
          stdout(
            JSON.stringify(
              {
                message: 'Happy coding on your initial feature!',
                repository: result.repository,
                local_path: result.localPath,
                project_type: result.projectType,
                eggy_preset_token: result.eggyPresetToken,
                default_theme: result.defaultTheme,
                ...(result.additionalDatabases.length > 0
                  ? { additional_databases: result.additionalDatabases }
                  : {}),
                ...(result.paymentGateways.length > 0
                  ? { payment_gateways: result.paymentGateways }
                  : {}),
                ...(result.domainSubdomains
                  ? { domain_subdomains: result.domainSubdomains }
                  : {}),
                surfaces: result.surfaces,
                notifications: result.notifications,
                ...(result.shadcn
                  ? {
                      shadcn: result.shadcn,
                      shadcn_init_command: result.shadcnInitCommand
                    }
                  : {}),
                ...(result.backend
                  ? {
                      backend: result.backend,
                      nestjs_init_command: result.nestjsInitCommand
                    }
                  : {}),
                ...(result.auth.enabled ? { auth: result.auth } : {}),
                ...(result.email.provider !== 'none' ? { email: result.email } : {}),
                ...(result.monitoring.provider !== 'none'
                  ? { monitoring: result.monitoring }
                  : {}),
                ...(Object.values(result.stack).some((v) => v !== 'none')
                  ? { stack: result.stack }
                  : {}),
                gitops_mode: result.gitopsMode,
                eggy_app: result.eggyApp,
                reviewer: result.reviewer,
                reviewer_app: result.reviewerApp,
                tester: result.tester,
                tester_app: result.testerApp,
                merger: result.merger,
                merger_app: result.mergerApp,
                signing_configured: result.signingConfigured,
                ...(result.domains ? { domains: result.domains } : {}),
                deployment_provisioning: result.deploymentProvisioning,
                ...(result.slackProvisioning
                  ? { slack_provisioning: result.slackProvisioning }
                  : {}),
                ...(result.initProjectPullRequest
                  ? { init_project_pull_request: result.initProjectPullRequest }
                  : {}),
                ...(result.localTestsVerified !== undefined
                  ? { local_tests_verified: result.localTestsVerified }
                  : {}),
                branches: {
                  local: result.localBranches.map((b) => b.replace(/^[*+]\s*/, '').trim()),
                  remote: result.remoteBranches,
                  current: result.featureBranch
                },
                issue: result.issue,
                creator: {
                  login: result.creator.login,
                  name: result.creator.name,
                  email: result.creator.email
                }
              },
              null,
              2
            )
          )
        } else {
          stdout('')
          stdout(
            `🎉 Repository ready! Happy coding on your initial feature (${stripControlChars(result.featureBranch)})!`
          )
          stdout('')
          stdout(
            `  GitHub Repo  : ${stripControlChars(result.repository.full_name)} (${stripControlChars(result.repository.html_url)})`
          )
          stdout(`  Local Path   : ${stripControlChars(result.localPath)}`)
          stdout(
            `  Created By   : ${stripControlChars(result.creator.name)} (@${stripControlChars(result.creator.login)}) <${stripControlChars(result.creator.email)}>`
          )
          stdout(
            `  Initial Issue: #${result.issue.number} — ${stripControlChars(result.issue.title)}`
          )
          if (result.initProjectPullRequest) {
            stdout(
              `  Init PR      : #${result.initProjectPullRequest.number} (${
                result.initProjectPullRequest.merged
                  ? 'squash-merged into ' + stripControlChars(result.devBranch)
                  : 'queued for background CI & Auto-Merge -> ' +
                    stripControlChars(result.initProjectPullRequest.htmlUrl)
              })`
            )
          }
          stdout(
            `  Rulesets     : Signed commits enforced (${stripControlChars(result.mainBranch)}=merge-only, ${stripControlChars(result.devBranch)}/hotfix=squash-only)`
          )
          if (result.eggyApp.status !== 'skipped') {
            stdout(
              `  Eggy App     : ${stripControlChars(result.eggyApp.appSlug)} (${result.eggyApp.installed ? 'installed' : `action needed -> ${stripControlChars(result.eggyApp.installUrl)}`})`
            )
          }
          if (result.reviewerApp.status !== 'skipped') {
            stdout(
              `  CodeRabbit   : ${stripControlChars(result.reviewerApp.appSlug)} [${stripControlChars(result.reviewer.plan)}] (${result.reviewerApp.installed ? 'installed' : `action needed -> ${stripControlChars(result.reviewerApp.installUrl)}`})`
            )
          }
          if (result.testerApp.status !== 'skipped') {
            stdout(
              `  Codecov      : ${stripControlChars(result.testerApp.appSlug)} [${stripControlChars(result.tester.plan)}] (${result.testerApp.installed ? 'installed' : `action needed -> ${stripControlChars(result.testerApp.installUrl)}`})`
            )
          }
          if (result.mergerApp.status !== 'skipped') {
            stdout(
              `  Mergify      : ${stripControlChars(result.mergerApp.appSlug)} [${stripControlChars(result.merger.plan)}] (${result.mergerApp.installed ? 'installed' : `action needed -> ${stripControlChars(result.mergerApp.installUrl)}`})`
            )
          }
          if (result.monitoring.provider !== 'none') {
            stdout(
              `  Monitoring   : ${stripControlChars(result.monitoring.provider)} [${stripControlChars(result.monitoring.plan)}] (sendDefaultPii=false, tracing=${result.monitoring.performanceTracing})`
            )
          }
          if (result.projectType !== 'general') {
            stdout(`  Project Type : ${stripControlChars(result.projectType)}`)
          }
          stdout(`  Eggy Preset  : ${stripControlChars(result.eggyPresetToken)}`)
          if (result.domains) {
            stdout(
              `  Domains      : prod=${stripControlChars(result.domains.production)}, stg=${stripControlChars(result.domains.staging)}, dev=${stripControlChars(result.domains.development)}`
            )
          }
          if (result.deploymentProvisioning.executed) {
            stdout(
              `  Deployment   : ${stripControlChars(result.deploymentProvisioning.provider)} [${result.deploymentProvisioning.mode}]${
                result.deploymentProvisioning.deploymentUrl
                  ? ` -> ${stripControlChars(result.deploymentProvisioning.deploymentUrl)}`
                  : ''
              }${
                result.deploymentProvisioning.syncedGitHubSecrets.length > 0
                  ? ` (${result.deploymentProvisioning.syncedGitHubSecrets.length} GitHub secret(s) synced)`
                  : ''
              }`
            )
          }
          if (result.shadcn && result.shadcnInitCommand) {
            stdout(
              `  UI Preset    : shadcn ${stripControlChars(result.shadcn.presetCode)} (rtl=${result.shadcn.rtl})`
            )
            stdout(`  UI Bootstrap : ${stripControlChars(result.shadcnInitCommand)}`)
          }
          if (result.backend && result.nestjsInitCommand) {
            stdout(
              `  Backend      : ${stripControlChars(result.backend.framework)} + ${stripControlChars(result.backend.packageManager)} (${stripControlChars(result.backend.database)}/${stripControlChars(result.backend.orm)}/${stripControlChars(result.backend.databaseProvider)}, deploy=${stripControlChars(result.backend.deployment)})`
            )
            stdout(`  API Bootstrap: ${stripControlChars(result.nestjsInitCommand)}`)
          }
          stdout('')
          stdout('  Local Branches:')
          for (const lb of result.localBranches) {
            stdout(`    ${stripControlChars(lb)}`)
          }
          stdout('  Remote Branches:')
          for (const rb of result.remoteBranches) {
            stdout(`    ${stripControlChars(rb)}`)
          }
          stdout('')
          stdout('  Next Steps:')
          const effectiveBaseCwd = resolve(io?.cwd ?? process.cwd())
          if (resolve(result.localPath) !== effectiveBaseCwd) {
            stdout(`    1. cd ${stripControlChars(result.localPath)}`)
            stdout('    2. Build your feature on `feat/init-feat`, then ship to `' + stripControlChars(result.devBranch) + '`: eggy push')
            stdout('    3. Start additional tasks anytime: eggy task (or eggy task feat "<title>")')
          } else {
            stdout('    1. Build your feature on `feat/init-feat`, then ship to `' + stripControlChars(result.devBranch) + '`: eggy push')
            stdout('    2. Start additional tasks anytime: eggy task (or eggy task feat "<title>")')
            stdout('    3. Stage & release to production: eggy release -> eggy production')
          }
          if (!result.signingConfigured) {
            stdout('')
            stdout(
              '  Note: Configure local SSH/GPG commit signing (`git config --global commit.gpgsign true`) so your local commits show as Verified on GitHub.'
            )
          }
        }
        return 0
      } finally {
        if (ownedPrompter) {
          prompter.close()
        }
      }
    }

    if (argv[0] === 'commit' || argv[0] === 'ci-local' || argv[0] === 'checkpoint') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(COMMIT_HELP.trimEnd())
        return 0
      }

      for (const arg of rest) {
        if (arg === '--password' || arg.startsWith('--password=')) {
          throw new CliError(
            "Flag '--password' is strictly forbidden for security (exposes credentials in process tables)."
          )
        }
        for (const forbiddenSecretFlag of [
          '--tailscale-auth-key',
          '--coolify-token',
          '--coolify-api-token',
          '--cloudflare-tunnel-token',
          '--cloudflare-api-token',
          '--resend-api-key',
          '--npm-token',
          '--expo-token',
          '--dockerhub-token',
          '--ai-api-key',
          '--gemini-api-key',
          '--openai-api-key',
          '--anthropic-api-key'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes secrets in process tables and shell history). Pass API keys via environment variables instead.`
            )
          }
        }
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            cwd: { type: 'string', short: 'C' },
            repo: { type: 'string' },
            base: { type: 'string' },
            hotfix: { type: 'boolean' },
            'dev-branch': { type: 'string' },
            title: { type: 'string', short: 't' },
            message: { type: 'string', short: 'm' },
            desc: { type: 'string', short: 'd' },
            description: { type: 'string' },
            scope: { type: 'string', short: 's' },
            'no-scope': { type: 'boolean' },
            breaking: { type: 'boolean', short: 'b' },
            ai: { type: 'boolean' },
            staged: { type: 'boolean' },
            tracked: { type: 'boolean', short: 'u' },
            file: { type: 'string', short: 'f', multiple: true },
            check: { type: 'boolean' },
            'skip-verify': { type: 'boolean' },
            'no-sync': { type: 'boolean' },
            'allow-empty': { type: 'boolean' },
            'set-task-title': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const { values, positionals } = parsed
      if (values.title !== undefined && values.message !== undefined) {
        throw new CliError('Specify at most one of --title (-t) or --message (-m).')
      }
      if (values.desc !== undefined && values.description !== undefined) {
        throw new CliError('Specify at most one of --desc (-d) or --description.')
      }
      if (values.hotfix && (values.base || values['dev-branch'])) {
        throw new CliError('Cannot combine --hotfix with --base or --dev-branch.')
      }
      if (values.scope !== undefined && values['no-scope']) {
        throw new CliError('Cannot combine --scope with --no-scope.')
      }
      if (values.check && values['skip-verify']) {
        throw new CliError('Cannot combine --check with --skip-verify.')
      }

      let explicitTitle =
        (values.title as string | undefined) ?? (values.message as string | undefined)
      const explicitDesc =
        (values.desc as string | undefined) ?? (values.description as string | undefined)
      const explicitFileFlags = Array.isArray(values.file) ? (values.file as string[]) : []
      const targetPaths: string[] = [...explicitFileFlags]

      const effectiveCommitCwd =
        typeof values.cwd === 'string' && values.cwd.trim()
          ? resolve(io?.cwd ?? process.cwd(), values.cwd.trim())
          : io?.cwd

      if (positionals.length > 0) {
        const commitCwd = resolve(effectiveCommitCwd ?? process.cwd())
        const singlePos = positionals.length === 1 ? positionals[0]!.trim() : ''
        const isConventionalMsg =
          parseConventionalCommitHeader(singlePos) !== null ||
          /^[A-Za-z][A-Za-z0-9-]{0,31}(?:\([^)]+\))?!?:\s+\S/.test(singlePos)
        const looksLikeFilesystemPath =
          !isConventionalMsg &&
          !singlePos.includes(' ') &&
          (singlePos.includes('/') ||
            singlePos.includes('\\') ||
            /\.[A-Za-z0-9]{1,8}$/.test(singlePos))
        const looksLikeCommitMessage =
          positionals.length === 1 &&
          explicitTitle === undefined &&
          explicitFileFlags.length === 0 &&
          Boolean(singlePos) &&
          !existsSync(resolve(commitCwd, singlePos)) &&
          !looksLikeFilesystemPath &&
          (isConventionalMsg || singlePos.includes(' '))

        if (looksLikeCommitMessage) {
          explicitTitle = singlePos
        } else {
          targetPaths.push(...positionals)
        }
      }

      if (
        [
          Boolean(values.staged),
          Boolean(values.tracked),
          targetPaths.length > 0,
          Boolean(values['allow-empty'])
        ].filter(Boolean).length > 1
      ) {
        throw new CliError(
          'Specify at most one of --staged, --tracked (-u), explicit file paths (--file), or --allow-empty.'
        )
      }

      const result = await runCommitWorkflow({
        cwd: effectiveCommitCwd,
        repo: values.repo as string | undefined,
        baseBranch: values.base as string | undefined,
        hotfix: Boolean(values.hotfix),
        devBranch: values['dev-branch'] as string | undefined,
        dryRun: Boolean(values['dry-run']),
        stagedOnly: Boolean(values.staged),
        trackedOnly: Boolean(values.tracked),
        ...(targetPaths.length > 0 ? { targetPaths } : {}),
        skipVerify: Boolean(values['skip-verify']),
        runUncommittedChecks: Boolean(values.check),
        noSync: Boolean(values['no-sync']),
        allowEmpty: Boolean(values['allow-empty']),
        persistBranchEggyTitle: Boolean(values['set-task-title']),
        requireExplicitTaskTitleBranchMatch: Boolean(values['set-task-title']),
        title: explicitTitle,
        description: explicitDesc,
        scope: values.scope as string | undefined,
        noScope: Boolean(values['no-scope']),
        breaking: Boolean(values.breaking),
        ai: Boolean(values.ai),
        fetchImpl: io?.fetchImpl,
        timeoutMs: values['timeout-ms'] as string | undefined,
        yes: Boolean(values.yes),
        isInteractiveTty:
          io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY),
        env,
        exec: io?.exec,
        readGhCliToken: io?.readGhCliToken,
        log: values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
      })

      for (const warning of result.warnings) {
        stderr(`Warning: ${stripControlChars(warning)}`)
      }

      if (values.json) {
        const {
          gitLocalEnv: _gl,
          gitNetEnv: _gn,
          credArgs: _ca,
          repoCfg: _rc,
          ...publicResult
        } = result
        stdout(JSON.stringify(publicResult, null, 2))
        return 0
      }

      if (result.status === 'dry-run') {
        stdout('')
        stdout(
          `🔍 Commit Dry-Run — ${stripControlChars(result.repository)} (${stripControlChars(result.featureBranch)} <- ${stripControlChars(result.baseBranch)})`
        )
        stdout(`  Commit Title : ${stripControlChars(result.commitTitle)}`)
        if (result.scopeOmittedAsUnrelated && result.taskScope) {
          stdout(
            `  Scope Rule   : omitted task scope '(${stripControlChars(result.taskScope)})' because changed paths are outside '${stripControlChars(result.taskScope)}'`
          )
        }
        stdout(`  Files Ready  : ${result.stagedFiles.length} file(s)`)
        if (result.commitDescription) {
          stdout('  Description  :')
          for (const descLine of result.commitDescription.split('\n')) {
            stdout(`    ${stripControlChars(descLine)}`)
          }
        }
        return 0
      }

      stdout('')
      if (result.commitCreated) {
        stdout(
          `✅ Committed on '${stripControlChars(result.featureBranch)}' (${stripControlChars(result.commitSha.slice(0, 7))}) — local only, not pushed!`
        )
      } else if (result.aheadOfBase > 0) {
        stdout(
          `✅ Workspace on '${stripControlChars(result.featureBranch)}' is clean and synced with '${stripControlChars(result.baseBranch)}' (${stripControlChars(result.commitSha.slice(0, 7))}) — ${result.aheadOfBase} local commit(s) ready (not pushed).`
        )
      } else {
        stdout(
          `✅ Synced '${stripControlChars(result.featureBranch)}' with '${stripControlChars(result.baseBranch)}' (${stripControlChars(result.commitSha.slice(0, 7))}) — no new local file changes to commit.`
        )
      }
      stdout('')
      stdout(`  Repository   : ${stripControlChars(result.repository)}`)
      stdout(
        `  Work Branch  : ${stripControlChars(result.featureBranch)} (base: ${stripControlChars(result.baseBranch)} [${result.baseSyncSource}])`
      )
      if (result.commitCreated) {
        stdout(`  Commit Title : ${stripControlChars(result.commitTitle)}`)
        if (result.scopeOmittedAsUnrelated && result.taskScope) {
          stdout(
            `  Scope Rule   : omitted task scope '(${stripControlChars(result.taskScope)})' (changes unrelated to '${stripControlChars(result.taskScope)}')`
          )
        }
        if (result.commitDescription) {
          stdout('  Description  :')
          for (const descLine of result.commitDescription.split('\n')) {
            stdout(`    ${stripControlChars(descLine)}`)
          }
        }
      }
      stdout('  Next Step    : Continue coding locally or run `eggy push` when ready to open/merge a Pull Request.')
      return 0
    }

    if (argv[0] === 'push' || argv[0] === 'pr' || argv[0] === 'ship') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(PUSH_HELP.trimEnd())
        return 0
      }

      for (const arg of rest) {
        if (arg === '--password' || arg.startsWith('--password=')) {
          throw new CliError(
            "Flag '--password' is strictly forbidden for security (exposes server credentials in process tables). Use Ed25519 SSH key authentication ('--coolify-ssh-key <path>' or '--coolify-generate-ssh-key')."
          )
        }
        for (const forbiddenSecretFlag of [
          '--tailscale-auth-key',
          '--coolify-token',
          '--coolify-api-token',
          '--cloudflare-tunnel-token',
          '--cloudflare-api-token',
          '--resend-api-key',
          '--npm-token',
          '--expo-token',
          '--dockerhub-token',
          '--ai-api-key',
          '--gemini-api-key',
          '--openai-api-key',
          '--anthropic-api-key'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes secrets in process tables and shell history). Pass secrets via environment variables (e.g. TAILSCALE_AUTH_KEY, COOLIFY_API_TOKEN, NPM_TOKEN, EXPO_TOKEN, DOCKERHUB_TOKEN) or interactive prompt.`
            )
          }
        }
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            cwd: { type: 'string', short: 'C' },
            repo: { type: 'string' },
            base: { type: 'string' },
            hotfix: { type: 'boolean' },
            'dev-branch': { type: 'string' },
            title: { type: 'string', short: 't' },
            message: { type: 'string', short: 'm' },
            desc: { type: 'string', short: 'd' },
            description: { type: 'string' },
            scope: { type: 'string', short: 's' },
            'no-scope': { type: 'boolean' },
            breaking: { type: 'boolean', short: 'b' },
            ai: { type: 'boolean' },
            check: { type: 'boolean' },
            staged: { type: 'boolean' },
            tracked: { type: 'boolean', short: 'u' },
            file: { type: 'string', short: 'f', multiple: true },
            'skip-verify': { type: 'boolean' },
            'coderabbit-cli': { type: 'boolean' },
            'no-coderabbit-cli': { type: 'boolean' },
            next: { type: 'string' },
            'draft-only': { type: 'boolean' },
            'ready-only': { type: 'boolean' },
            async: { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            'create-issue': { type: 'boolean' },
            'no-create-issue': { type: 'boolean' },
            'wait-timeout-ms': { type: 'string' },
            'poll-interval-ms': { type: 'string' },
            'timeout-ms': { type: 'string' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const { values, positionals } = parsed
      if (positionals.length > 0) {
        throw new CliError(`Unexpected extra argument '${positionals[0]}'.`)
      }
      if (values.title !== undefined && values.message !== undefined) {
        throw new CliError('Specify at most one of --title (-t) or --message (-m).')
      }
      if (values.desc !== undefined && values.description !== undefined) {
        throw new CliError('Specify at most one of --desc (-d) or --description.')
      }
      if (values.scope !== undefined && values['no-scope']) {
        throw new CliError('Cannot combine --scope with --no-scope.')
      }
      if (values.check && values['skip-verify']) {
        throw new CliError('Cannot combine --check with --skip-verify.')
      }
      const pushFileFlags = Array.isArray(values.file) ? (values.file as string[]) : []
      if (
        [Boolean(values.staged), Boolean(values.tracked), pushFileFlags.length > 0].filter(Boolean)
          .length > 1
      ) {
        throw new CliError(
          'Specify at most one of --staged, --tracked (-u), or explicit --file (-f) paths.'
        )
      }
      if (values['create-issue'] && values['no-create-issue']) {
        throw new CliError('Cannot specify both --create-issue and --no-create-issue.')
      }
      if (values.hotfix && (values.base || values['dev-branch'])) {
        throw new CliError('Cannot combine --hotfix with --base or --dev-branch.')
      }
      if (
        [values['draft-only'], values['ready-only'], values.async, values['dry-run']].filter(
          Boolean
        ).length > 1
      ) {
        throw new CliError('Specify at most one of --dry-run, --draft-only, --ready-only, or --async.')
      }

      let waitTimeoutMs: number | undefined
      if (values['wait-timeout-ms'] !== undefined) {
        const num = Number(values['wait-timeout-ms'])
        if (!Number.isFinite(num) || num < 1000) {
          throw new CliError('--wait-timeout-ms must be a number >= 1000.')
        }
        waitTimeoutMs = Math.round(num)
      }

      let pollIntervalMs: number | undefined
      if (values['poll-interval-ms'] !== undefined) {
        const num = Number(values['poll-interval-ms'])
        if (!Number.isFinite(num) || num < 25) {
          throw new CliError('--poll-interval-ms must be a number >= 25.')
        }
        pollIntervalMs = Math.round(num)
      }

      const yes = Boolean(values.yes)
      const isInteractiveTty =
        io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)

      const effectivePushCwd =
        typeof values.cwd === 'string' && values.cwd.trim()
          ? resolve(io?.cwd ?? process.cwd(), values.cwd.trim())
          : io?.cwd

      const result = await runPushWorkflow({
        cwd: effectivePushCwd,
        repo: values.repo as string | undefined,
        baseBranch: values.base as string | undefined,
        hotfix: Boolean(values.hotfix),
        draftOnly: Boolean(values['draft-only']),
        readyOnly: Boolean(values['ready-only']),
        asyncMode: Boolean(values.async),
        dryRun: Boolean(values['dry-run']),
        stagedOnly: Boolean(values.staged),
        trackedOnly: Boolean(values.tracked),
        ...(pushFileFlags.length > 0 ? { targetPaths: pushFileFlags } : {}),
        skipVerify: Boolean(values['skip-verify']),
        coderabbitCli: Boolean(values['coderabbit-cli']) && !values['no-coderabbit-cli'],
        runUncommittedChecks: Boolean(values.check),
        title: (values.title as string | undefined) ?? (values.message as string | undefined),
        description:
          (values.desc as string | undefined) ?? (values.description as string | undefined),
        scope: values.scope as string | undefined,
        noScope: Boolean(values['no-scope']),
        breaking: Boolean(values.breaking),
        ai: Boolean(values.ai),
        fetchImpl: io?.fetchImpl,
        nextBranch: values.next as string | undefined,
        devBranch: values['dev-branch'] as string | undefined,
        createIssue: values['no-create-issue'] ? false : true,
        waitTimeoutMs,
        pollIntervalMs,
        timeoutMs: values['timeout-ms'] as string | undefined,
        yes,
        isInteractiveTty,
        env,
        exec: io?.exec,
        readGhCliToken: io?.readGhCliToken,
        log: values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
      })

      for (const warning of result.warnings) {
        stderr(`Warning: ${stripControlChars(warning)}`)
      }

      if (values.json) {
        stdout(JSON.stringify(result, null, 2))
        return result.status === 'merged' ||
          result.status === 'dry-run' ||
          result.status === 'draft-opened' ||
          result.status === 'async-queued' ||
          result.status === 'ready-for-review'
          ? 0
          : 1
      }

      if (result.status === 'dry-run') {
        stdout('')
        stdout(
          `🔍 Push Dry-Run — ${stripControlChars(result.repository)} (${stripControlChars(result.featureBranch)} -> ${stripControlChars(result.devBranch)})`
        )
        stdout(`  Commit / PR  : ${stripControlChars(result.commitTitle)}`)
        stdout(`  Target Base  : ${stripControlChars(result.devBranch)}`)
        stdout(
          `  Post-Merge   : checkout ${stripControlChars(result.checkedOutBranch || result.devBranch)}`
        )
        return 0
      }

      if (result.status === 'draft-checks-failed') {
        stderr('')
        stderr(
          `✖ Checks failed on Pull Request #${result.pullRequest.number} (${stripControlChars(result.pullRequest.htmlUrl)}):`
        )
        for (const check of result.failedChecks) {
          const category = check.category ? `[${stripControlChars(check.category)}] ` : ''
          const detail = check.summary ? ` — ${stripControlChars(check.summary)}` : ''
          stderr(
            `  • ${category}${stripControlChars(check.name)} [${stripControlChars(check.conclusion)}]${detail}`
          )
          const directLink =
            check.detailsUrl ||
            (check.name.toLowerCase().includes('codeql')
              ? `https://github.com/${stripControlChars(result.repository)}/security/code-scanning?query=pr%3A${result.pullRequest.number}`
              : `${stripControlChars(result.pullRequest.htmlUrl)}/checks`)
          stderr(`    Link: ${stripControlChars(directLink)}`)
          if (
            check.category === 'CodeQL Security Analysis Failure' &&
            check.detailsUrl
          ) {
            stderr(
              `    Alerts: https://github.com/${stripControlChars(result.repository)}/security/code-scanning?query=pr%3A${result.pullRequest.number}`
            )
          }
          if (Array.isArray(check.annotations)) {
            for (const ann of check.annotations) {
              const loc = `${stripControlChars(ann.path)}${ann.line ? `:${ann.line}` : ''}`
              const titlePart = ann.title ? `${stripControlChars(ann.title)}: ` : ''
              stderr(`    ↳ ${loc} — ${titlePart}${stripControlChars(ann.message)}`)
            }
          }
        }
        if (result.reviewFindings.length > 0) {
          stderr('')
          stderr('Also reported by CodeRabbit / PR review:')
          for (const finding of result.reviewFindings) {
            const loc = finding.path
              ? `${stripControlChars(finding.path)}${finding.line ? `:${finding.line}` : ''}`
              : 'PR Review'
            stderr(
              `  • [${loc}] @${stripControlChars(finding.author)}: ${stripControlChars(finding.body.replace(/\s+/g, ' '))}`
            )
            stderr(`    Link: ${stripControlChars(finding.htmlUrl || result.pullRequest.htmlUrl)}`)
          }
        }
        stderr('')
        stderr(`Checks & Logs: ${stripControlChars(result.pullRequest.htmlUrl)}/checks`)
        stderr('Fix the failing checks locally and run `eggy push` again.')
        return 1
      }

      if (result.status === 'review-changes-requested') {
        const compactAgentOut = env.EGGY_AGENT === '1' || !(io?.isInteractiveTty ?? process.stderr.isTTY)
        stderr('')
        stderr(
          `✖ PR review requested fixes on Pull Request #${result.pullRequest.number} (${stripControlChars(result.pullRequest.htmlUrl)}):`
        )
        if (result.reviewFindings.length === 0) {
          stderr(
            `  • [PR Review] Changes requested on Pull Request #${result.pullRequest.number} (no detailed comment body).`
          )
          stderr(`    Link: ${stripControlChars(result.pullRequest.htmlUrl)}`)
        } else {
          for (const finding of result.reviewFindings) {
            const loc = finding.path
              ? `${stripControlChars(finding.path)}${finding.line ? `:${finding.line}` : ''}`
              : 'PR Review'
            const formattedBody = extractActionableReviewBodyForTerminal(finding.body, {
              compact: compactAgentOut
            })
            stderr(
              `  • [${loc}] @${stripControlChars(finding.author)}: ${stripControlChars(formattedBody)}`
            )
            stderr(
              `    Link: ${stripControlChars(finding.htmlUrl || result.pullRequest.htmlUrl)}`
            )
          }
        }
        stderr('')
        stderr(`Pull Request Review: ${stripControlChars(result.pullRequest.htmlUrl)}`)
        stderr('Apply the requested fixes locally and run `eggy push` again.')
        return 1
      }

      if (result.status === 'async-queued') {
        stdout('')
        stdout(
          `☁️  Pull Request #${result.pullRequest.number} queued with Eggy Cloud Auto-Merge targeting '${stripControlChars(result.devBranch)}' (--async)!`
        )
        stdout('')
        stdout(`  Repository   : ${stripControlChars(result.repository)}`)
        stdout(
          `  Pull Request : #${result.pullRequest.number} — ${stripControlChars(result.pullRequest.title)} (${stripControlChars(result.pullRequest.htmlUrl)})`
        )
        stdout('  Cloud Engine : Draft CI -> Ready for Review -> CodeRabbit -> Auto-Squash will complete automatically.')
        return 0
      }

      if (result.status === 'draft-opened') {
        stdout('')
        stdout(
          `📝 Draft Pull Request #${result.pullRequest.number} opened targeting '${stripControlChars(result.devBranch)}' (--draft-only)!`
        )
        stdout('')
        stdout(`  Repository   : ${stripControlChars(result.repository)}`)
        stdout(
          `  Pull Request : #${result.pullRequest.number} — ${stripControlChars(result.pullRequest.title)} (${stripControlChars(result.pullRequest.htmlUrl)})`
        )
        if (result.issue) {
          stdout(
            `  Linked Issue : #${result.issue.number} — ${stripControlChars(result.issue.title)}${result.issueAutoCreated ? ' (auto-created)' : ''}`
          )
        }
        return 0
      }

      if (result.status === 'ready-for-review') {
        stdout('')
        stdout(
          result.awaitingHumanReview
            ? `✅ Pull Request #${result.pullRequest.number} passed CI & CodeRabbit review and awaits Organization peer approval targeting '${stripControlChars(result.devBranch)}' (${stripControlChars(result.pullRequest.htmlUrl)})!`
            : `✅ Pull Request #${result.pullRequest.number} passed checks & CodeRabbit review and is Ready for Review targeting '${stripControlChars(result.devBranch)}' (--ready-only)!`
        )
        stdout('')
        stdout(`  Repository   : ${stripControlChars(result.repository)}`)
        stdout(
          `  Pull Request : #${result.pullRequest.number} — ${stripControlChars(result.pullRequest.title)} (${stripControlChars(result.pullRequest.htmlUrl)})`
        )
        if (result.issue) {
          stdout(
            `  Linked Issue : #${result.issue.number} — ${stripControlChars(result.issue.title)}${result.issueAutoCreated ? ' (auto-created)' : ''}`
          )
        }
        if (result.awaitingHumanReview) {
          stdout(
            '  Next Step    : Request 1 approving review from a teammate; Eggy App will auto-squash once approved.'
          )
        }
        return 0
      }

      stdout('')
      stdout(
        `🚀 Pull Request #${result.pullRequest.number} squash-merged into '${stripControlChars(result.devBranch)}' and local workspace synced!`
      )
      stdout('')
      stdout(`  Repository   : ${stripControlChars(result.repository)}`)
      stdout(
        `  Pull Request : #${result.pullRequest.number} — ${stripControlChars(result.pullRequest.title)} (${stripControlChars(result.pullRequest.htmlUrl)})`
      )
      if (result.issue) {
        stdout(
          `  Linked Issue : #${result.issue.number} — ${stripControlChars(result.issue.title)}${result.issueAutoCreated ? ' (auto-created)' : ''}`
        )
      }
      stdout(
        `  Pruned Local : ${result.deletedLocalBranches.length > 0 ? stripControlChars(result.deletedLocalBranches.join(', ')) : 'none'}`
      )
      if (result.preservedLocalBranches.length > 0) {
        for (const preserved of result.preservedLocalBranches) {
          stdout(
            `  Preserved    : ${stripControlChars(preserved.branch)} (${stripControlChars(preserved.reason)})`
          )
        }
      }
      const activeCheckedOut = result.checkedOutBranch || result.devBranch
      if (activeCheckedOut === result.devBranch) {
        stdout(
          `  Active Branch: ${stripControlChars(result.devBranch)} (up to date with origin/${stripControlChars(result.devBranch)})`
        )
        stdout(
          '  Next Step    : Run `eggy task feat "<title>"` (or `eggy task`) to start your next task, or `eggy release` to stage a release.'
        )
      } else {
        stdout(
          `  Active Branch: ${stripControlChars(activeCheckedOut)} (branched from latest ${stripControlChars(result.devBranch)})`
        )
        stdout(
          "  Next Step    : Implement your changes on this branch and run `eggy push` when ready."
        )
      }
      return 0
    }

    if (argv[0] === 'release') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(RELEASE_HELP.trimEnd())
        return 0
      }

      for (const arg of rest) {
        if (arg === '--password' || arg.startsWith('--password=')) {
          throw new CliError(
            "Flag '--password' is strictly forbidden for security (exposes server credentials in process tables). Use Ed25519 SSH key authentication ('--coolify-ssh-key <path>' or '--coolify-generate-ssh-key')."
          )
        }
        for (const forbiddenSecretFlag of [
          '--tailscale-auth-key',
          '--coolify-token',
          '--coolify-api-token',
          '--cloudflare-tunnel-token',
          '--cloudflare-api-token',
          '--resend-api-key',
          '--npm-token',
          '--expo-token',
          '--dockerhub-token',
          '--ai-api-key',
          '--gemini-api-key',
          '--openai-api-key',
          '--anthropic-api-key'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes secrets in process tables and shell history). Pass secrets via environment variables (e.g. TAILSCALE_AUTH_KEY, COOLIFY_API_TOKEN, NPM_TOKEN, EXPO_TOKEN, DOCKERHUB_TOKEN) or interactive prompt.`
            )
          }
        }
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            breaking: { type: 'boolean', short: 'b' },
            major: { type: 'boolean' },
            minor: { type: 'boolean' },
            prerelease: { type: 'string' },
            version: { type: 'string' },
            confirm: { type: 'string' },
            yes: { type: 'boolean', short: 'y' },
            domain: { type: 'string' },
            hotfix: { type: 'boolean' },
            resume: { type: 'boolean' },
            'sync-dev': { type: 'boolean' },
            'sync-main': { type: 'boolean' },
            'allow-failing-source': { type: 'boolean' },
            'allow-dirty-remote': { type: 'boolean' },
            'ignore-stashes': { type: 'boolean' },
            cwd: { type: 'string', short: 'C' },
            merge: { type: 'boolean' },
            stage: { type: 'boolean' },
            'draft-only': { type: 'boolean' },
            'ready-only': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            repo: { type: 'string' },
            'main-branch': { type: 'string' },
            'dev-branch': { type: 'string' },
            'wait-timeout-ms': { type: 'string' },
            'poll-interval-ms': { type: 'string' },
            'timeout-ms': { type: 'string' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const { values, positionals } = parsed
      if (positionals.length > 0) {
        throw new CliError(
          `Unexpected positional argument '${positionals[0]}' on 'eggy release'. Use '--version <vX.Y.Z>' or '--confirm <owner/repo@vX.Y.Z>' instead.`
        )
      }

      let prereleaseChannel: PrereleaseChannel | undefined
      if (values.prerelease !== undefined) {
        const ch = String(values.prerelease).trim().toLowerCase()
        if (ch !== 'alpha' && ch !== 'beta' && ch !== 'rc') {
          throw new CliError(
            `Invalid --prerelease '${values.prerelease}'. Expected 'alpha', 'beta', or 'rc'.`
          )
        }
        prereleaseChannel = ch
      }

      let waitTimeoutMs: number | undefined
      if (values['wait-timeout-ms'] !== undefined) {
        const n = Number(values['wait-timeout-ms'])
        if (!Number.isFinite(n) || n < 100) {
          throw new CliError('--wait-timeout-ms must be a number >= 100.')
        }
        waitTimeoutMs = Math.floor(n)
      }

      let pollIntervalMs: number | undefined
      if (values['poll-interval-ms'] !== undefined) {
        const n = Number(values['poll-interval-ms'])
        if (!Number.isFinite(n) || n < 25) {
          throw new CliError('--poll-interval-ms must be a number >= 25.')
        }
        pollIntervalMs = Math.floor(n)
      }

      const isTty = io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
      let ownedPrompter: Prompter | null = null
      const activePrompter =
        values.confirm !== undefined || values.yes || values['dry-run']
          ? undefined
          : io?.prompter ??
            (isTty
              ? (() => {
                  ownedPrompter = createReadlinePrompter()
                  return ownedPrompter
                })()
              : undefined)

      try {
        const effectiveReleaseCwd =
          typeof values.cwd === 'string' && values.cwd.trim()
            ? resolve(io?.cwd ?? process.cwd(), values.cwd.trim())
            : io?.cwd
        const result = await runReleaseWorkflow({
          cwd: effectiveReleaseCwd,
          repo: values.repo as string | undefined,
          mainBranch: values['main-branch'] as string | undefined,
          devBranch: values['dev-branch'] as string | undefined,
          hotfix: Boolean(values.hotfix),
          breaking: Boolean(values.breaking || values.major),
          minor: Boolean(values.minor),
          prerelease: prereleaseChannel,
          explicitVersion: values.version as string | undefined,
          confirmToken: values.confirm as string | undefined,
          autoConfirmWhenYes: Boolean(values.yes),
          resume: Boolean(values.resume),
          syncDev: Boolean(values['sync-dev']),
          syncMain: Boolean(values['sync-main']),
          allowFailingSource: Boolean(values['allow-failing-source']),
          allowDirtyRemote: Boolean(values['allow-dirty-remote']),
          ignoreStashes: Boolean(values['ignore-stashes']),
          healthFetch: io?.fetchImpl,
          domain: values.domain as string | undefined,
          mergeToMain: Boolean(values.merge),
          dryRun: Boolean(values['dry-run']),
          draftOnly: Boolean(values['draft-only']),
          stageOnly: Boolean(values.stage),
          readyOnly: Boolean(values['ready-only']),
          waitTimeoutMs,
          pollIntervalMs,
          timeoutMs: values['timeout-ms'] as string | undefined,
          prompter: activePrompter,
          isInteractiveTty: isTty,
          env,
          exec: io?.exec,
          readGhCliToken: io?.readGhCliToken,
          log: values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
        })

        if (values.json) {
          stdout(JSON.stringify(result, null, 2))
          return result.status === 'checks-failed' || result.status === 'changes-requested' ? 1 : 0
        }

        if (result.warnings.length > 0) {
          for (const w of result.warnings) {
            stderr(`Warning: ${stripControlChars(w)}`)
          }
        }

        if (result.status === 'dry-run') {
          stdout('')
          stdout(
            `🔍 Release Dry-Run — ${stripControlChars(result.repository)} ${stripControlChars(result.versionPlan.nextTag)}`
          )
          stdout(
            `  Version      : ${stripControlChars(result.versionPlan.previousTag ?? '(first release)')} -> ${stripControlChars(result.versionPlan.nextTag)} (${stripControlChars(result.versionPlan.reason)})`
          )
          stdout(
            `  Branch Flow  : ${stripControlChars(result.sourceBranch)} -> ${stripControlChars(result.releaseBranch)} -> ${stripControlChars(result.mainBranch)}`
          )
          if (result.hasWebDeployment !== false && result.stagingUrl) {
            stdout(`  Staging URL  : ${stripControlChars(result.stagingUrl)}`)
          }
          if (result.productionUrl) {
            stdout(
              `  ${result.hasWebDeployment === false ? 'Publish Dest' : 'Production  '} : ${stripControlChars(result.productionUrl)}`
            )
          }
          if (result.versionPlan.breakingNotes.length > 0) {
            for (const note of result.versionPlan.breakingNotes) {
              stdout(`  BREAKING     : ${stripControlChars(note)}`)
            }
          }
          stdout(`  Commits      : ${result.commits.length} commit(s) included`)
          for (const c of result.commits.slice(0, 8)) {
            stdout(`    - ${stripControlChars(c.subject)} (${stripControlChars(c.sha.slice(0, 7))})`)
          }
          if (result.commits.length > 8) {
            stdout(`    ... and ${result.commits.length - 8} more commit(s)`)
          }
          stdout(
            `  One-Liner    : eggy release --confirm ${stripControlChars(result.repository)}@${stripControlChars(result.versionPlan.nextTag)}`
          )
          return 0
        }

        if (result.status === 'checks-failed') {
          stderr('')
          stderr(
            `⛔ Release Pull Request #${result.pullRequest?.number} checks failed on '${stripControlChars(result.releaseBranch)}':`
          )
          for (const fail of result.failedChecks) {
            stderr(
              `  • ${stripControlChars(fail.name)} [${stripControlChars(fail.conclusion)}]${fail.summary ? ` — ${stripControlChars(fail.summary)}` : ''}`
            )
          }
          stderr('')
          stderr(
            `Fix via 'eggy task fix "<title>" --${values.hotfix ? 'hotfix' : 'release'}' + 'eggy push', then re-run 'eggy release'.`
          )
          return 1
        }

        if (result.status === 'changes-requested') {
          stderr('')
          stderr(
            `⛔ CodeRabbit / reviewers requested changes on Release Pull Request #${result.pullRequest?.number}:`
          )
          for (const finding of result.reviewFindings) {
            const loc = finding.path
              ? `${stripControlChars(finding.path)}${finding.line ? `:${finding.line}` : ''}`
              : 'PR Review'
            stderr(
              `  • [${loc}] @${stripControlChars(finding.author)}: ${stripControlChars(finding.body.replace(/\s+/g, ' '))}`
            )
          }
          stderr('')
          stderr(
            `Fix via 'eggy task fix "<title>" --${values.hotfix ? 'hotfix' : 'release'}' + 'eggy push', then re-run 'eggy release'.`
          )
          return 1
        }

        if (result.status === 'draft-opened') {
          stdout('')
          stdout(
            `📝 Draft Release Pull Request #${result.pullRequest?.number} ('${stripControlChars(result.pullRequest?.title ?? '')}') opened (${stripControlChars(result.releaseBranch)} -> ${stripControlChars(result.mainBranch)})!`
          )
          return 0
        }

        if (result.status === 'staged-for-uat') {
          stdout('')
          stdout(
            `🧪 Release '${stripControlChars(result.versionPlan.nextTag)}' staged on '${stripControlChars(result.releaseBranch)}' (PR #${result.pullRequest?.number}) with Draft CI/Codecov checks passing (--stage)!`
          )
          stdout(
            `  • Verify UAT${result.hasWebDeployment !== false && result.stagingUrl ? ` (${stripControlChars(result.stagingUrl)})` : ''}. If a UAT bug is found, run: eggy task fix "<bug title>" --release && eggy push`
          )
          stdout(
            `  • Gate CodeRabbit review on Staging: eggy release --confirm ${stripControlChars(result.repository)}@${stripControlChars(result.versionPlan.nextTag)}`
          )
          stdout(
            `  • Once UAT is verified, ship to '${stripControlChars(result.mainBranch)}' with: eggy production --confirm ${stripControlChars(result.repository)}@${stripControlChars(result.versionPlan.nextTag)}`
          )
          return 0
        }

        if (result.status === 'ready-for-review') {
          stdout('')
          stdout(
            `✅ Release Pull Request #${result.pullRequest?.number} ('${stripControlChars(result.pullRequest?.title ?? '')}') passed checks & CodeRabbit review and is Ready for Review (--ready-only)!`
          )
          return 0
        }

        if (result.status === 'ready-for-production') {
          stdout('')
          if (result.awaitingHumanReview) {
            stdout(
              `⏸ Release '${stripControlChars(result.versionPlan.nextTag)}' passed CI & CodeRabbit review and is awaiting peer human approval!`
            )
          } else if (result.hasWebDeployment === false) {
            stdout(
              `🧪 Release '${stripControlChars(result.versionPlan.nextTag)}' passed CI & CodeRabbit review and is ready to ship!`
            )
          } else {
            stdout(
              `🧪 Release '${stripControlChars(result.versionPlan.nextTag)}' passed CI & CodeRabbit review and is deployed to Staging (stg)!`
            )
          }
          stdout('')
          if (result.hasWebDeployment !== false && result.stagingUrl) {
            stdout(`  Staging URL  : ${stripControlChars(result.stagingUrl)}`)
          } else if (result.productionUrl) {
            stdout(`  Publish Dest : ${stripControlChars(result.productionUrl)}`)
          }
          stdout(
            `  Pull Request : #${result.pullRequest?.number} — ${stripControlChars(result.pullRequest?.title ?? '')} (${stripControlChars(result.pullRequest?.htmlUrl ?? '')})`
          )
          stdout(`  UAT Bug Fix  : eggy task fix "<bug title>" --release && eggy push`)
          stdout(
            `  Ship to Prod : eggy production --confirm ${stripControlChars(result.repository)}@${stripControlChars(result.versionPlan.nextTag)}`
          )
          return 0
        }

        stdout('')
        stdout(
          `🚀 Released ${stripControlChars(result.repository)} ${stripControlChars(result.versionPlan.nextTag)} into '${stripControlChars(result.mainBranch)}'!`
        )
        stdout('')
        stdout(
          `  ${result.hasWebDeployment === false ? 'Publish Dest' : 'Production  '} : ${stripControlChars(result.productionUrl)}`
        )
        stdout(`  Version Tag  : ${stripControlChars(result.versionPlan.nextTag)} (Verified: ${result.verification?.tagVerified ? 'yes' : 'pending'})`)
        stdout(`  Merge Commit : ${stripControlChars(result.pullRequest?.mergedSha?.slice(0, 7) ?? '')} (Verified: ${result.verification?.mergeCommitVerified ? 'yes' : 'pending'})`)
        if (result.verification?.releaseUrl) {
          stdout(`  Release URL  : ${stripControlChars(result.verification.releaseUrl)} (${result.verification.releaseNotesSource})`)
        }
        stdout(`  Dev Hash Sync: ${result.devSyncStatus} ('${stripControlChars(result.mainBranch)}' -> '${stripControlChars(result.devBranch)}')`)
        return 0
      } finally {
        ;(ownedPrompter as Prompter | null)?.close()
      }
    }

    if (argv[0] === 'production') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(PRODUCTION_HELP.trimEnd())
        return 0
      }

      for (const arg of rest) {
        if (arg === '--password' || arg.startsWith('--password=')) {
          throw new CliError(
            "Flag '--password' is strictly forbidden for security (exposes server credentials in process tables). Use Ed25519 SSH key authentication ('--coolify-ssh-key <path>' or '--coolify-generate-ssh-key')."
          )
        }
        for (const forbiddenSecretFlag of [
          '--tailscale-auth-key',
          '--coolify-token',
          '--coolify-api-token',
          '--cloudflare-tunnel-token',
          '--cloudflare-api-token',
          '--resend-api-key',
          '--npm-token',
          '--expo-token',
          '--dockerhub-token',
          '--ai-api-key',
          '--gemini-api-key',
          '--openai-api-key',
          '--anthropic-api-key'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes secrets in process tables and shell history). Pass secrets via environment variables (e.g. TAILSCALE_AUTH_KEY, COOLIFY_API_TOKEN, NPM_TOKEN, EXPO_TOKEN, DOCKERHUB_TOKEN) or interactive prompt.`
            )
          }
        }
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            confirm: { type: 'string' },
            yes: { type: 'boolean', short: 'y' },
            hotfix: { type: 'boolean' },
            'sync-main': { type: 'boolean' },
            'allow-draft': { type: 'boolean' },
            'ignore-stashes': { type: 'boolean' },
            cwd: { type: 'string', short: 'C' },
            'wait-deploy': { type: 'boolean' },
            'health-check': { type: 'boolean' },
            'health-path': { type: 'string' },
            domain: { type: 'string' },
            'dry-run': { type: 'boolean' },
            repo: { type: 'string' },
            'main-branch': { type: 'string' },
            'dev-branch': { type: 'string' },
            'wait-timeout-ms': { type: 'string' },
            'poll-interval-ms': { type: 'string' },
            'timeout-ms': { type: 'string' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const { values, positionals } = parsed
      if (positionals.length > 0) {
        throw new CliError(
          `Unexpected positional argument '${positionals[0]}' on 'eggy production'. Use '--confirm <owner/repo@vX.Y.Z>' or '--yes' instead.`
        )
      }

      let waitTimeoutMs: number | undefined
      if (values['wait-timeout-ms'] !== undefined) {
        const n = Number(values['wait-timeout-ms'])
        if (!Number.isFinite(n) || n < 100) {
          throw new CliError('--wait-timeout-ms must be a number >= 100.')
        }
        waitTimeoutMs = Math.floor(n)
      }

      let pollIntervalMs: number | undefined
      if (values['poll-interval-ms'] !== undefined) {
        const n = Number(values['poll-interval-ms'])
        if (!Number.isFinite(n) || n < 25) {
          throw new CliError('--poll-interval-ms must be a number >= 25.')
        }
        pollIntervalMs = Math.floor(n)
      }

      const isTty = io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
      let ownedPrompter: Prompter | null = null
      const activePrompter =
        values.confirm !== undefined || values.yes || values['dry-run']
          ? undefined
          : io?.prompter ??
            (isTty
              ? (() => {
                  ownedPrompter = createReadlinePrompter()
                  return ownedPrompter
                })()
              : undefined)

      try {
        const effectiveProductionCwd =
          typeof values.cwd === 'string' && values.cwd.trim()
            ? resolve(io?.cwd ?? process.cwd(), values.cwd.trim())
            : io?.cwd
        const result = await runProductionWorkflow({
          cwd: effectiveProductionCwd,
          repo: values.repo as string | undefined,
          mainBranch: values['main-branch'] as string | undefined,
          devBranch: values['dev-branch'] as string | undefined,
          hotfix: Boolean(values.hotfix),
          syncMain: Boolean(values['sync-main']),
          allowDraft: Boolean(values['allow-draft']),
          ignoreStashes: Boolean(values['ignore-stashes']),
          waitDeploy: Boolean(values['wait-deploy']),
          healthCheck: Boolean(values['health-check'] || values['health-path']),
          healthPath: values['health-path'] as string | undefined,
          healthFetch: io?.fetchImpl,
          domain: values.domain as string | undefined,
          confirmToken: values.confirm as string | undefined,
          yes: Boolean(values.yes),
          dryRun: Boolean(values['dry-run']),
          waitTimeoutMs,
          pollIntervalMs,
          timeoutMs: values['timeout-ms'] as string | undefined,
          prompter: activePrompter,
          isInteractiveTty: isTty,
          env,
          exec: io?.exec,
          readGhCliToken: io?.readGhCliToken,
          log: values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
        })

        if (values.json) {
          stdout(JSON.stringify(result, null, 2))
          return result.status === 'checks-failed' || result.status === 'changes-requested' ? 1 : 0
        }

        if (result.warnings.length > 0) {
          for (const w of result.warnings) {
            stderr(`Warning: ${stripControlChars(w)}`)
          }
        }

        if (result.status === 'dry-run') {
          stdout('')
          stdout(
            `🔍 Production Dry-Run — ${stripControlChars(result.repository)} ${stripControlChars(result.versionPlan.nextTag)}`
          )
          stdout(
            `  Version      : ${stripControlChars(result.versionPlan.previousTag ?? '(first release)')} -> ${stripControlChars(result.versionPlan.nextTag)} (${stripControlChars(result.versionPlan.reason)})`
          )
          stdout(
            `  ${result.hasWebDeployment === false ? 'Publish Dest' : 'Production  '} : ${stripControlChars(result.productionUrl)}`
          )
          stdout(
            `  Branch Flow  : ${stripControlChars(result.releaseBranch)} -> ${stripControlChars(result.mainBranch)} (Signed Merge Commit)`
          )
          if (result.versionPlan.breakingNotes.length > 0) {
            for (const note of result.versionPlan.breakingNotes) {
              stdout(`  BREAKING     : ${stripControlChars(note)}`)
            }
          }
          stdout(`  Commits      : ${result.commits.length} commit(s) ready to ship`)
          for (const c of result.commits.slice(0, 8)) {
            stdout(`    - ${stripControlChars(c.subject)} (${stripControlChars(c.sha.slice(0, 7))})`)
          }
          if (result.commits.length > 8) {
            stdout(`    ... and ${result.commits.length - 8} more commit(s)`)
          }
          stdout(
            `  One-Liner    : eggy production --confirm ${stripControlChars(result.repository)}@${stripControlChars(result.versionPlan.nextTag)}`
          )
          return 0
        }

        if (result.status === 'checks-failed') {
          stderr('')
          stderr(
            `⛔ Production Release Pull Request #${result.pullRequest?.number} checks failed on '${stripControlChars(result.releaseBranch)}':`
          )
          for (const fail of result.failedChecks) {
            stderr(
              `  • ${stripControlChars(fail.name)} [${stripControlChars(fail.conclusion)}]${fail.summary ? ` — ${stripControlChars(fail.summary)}` : ''}`
            )
          }
          return 1
        }

        if (result.status === 'changes-requested') {
          stderr('')
          stderr(
            `⛔ CodeRabbit / reviewers requested changes on Production Release Pull Request #${result.pullRequest?.number}:`
          )
          for (const finding of result.reviewFindings) {
            const loc = finding.path
              ? `${stripControlChars(finding.path)}${finding.line ? `:${finding.line}` : ''}`
              : 'PR Review'
            stderr(
              `  • [${loc}] @${stripControlChars(finding.author)}: ${stripControlChars(finding.body.replace(/\s+/g, ' '))}`
            )
          }
          return 1
        }

        stdout('')
        stdout(
          `🚀 Shipped ${stripControlChars(result.repository)} ${stripControlChars(result.versionPlan.nextTag)} to Production ('${stripControlChars(result.mainBranch)}')!`
        )
        stdout('')
        stdout(
          `  ${result.hasWebDeployment === false ? 'Publish Dest' : 'Production  '} : ${stripControlChars(result.productionUrl)}`
        )
        stdout(
          `  Version Tag  : ${stripControlChars(result.versionPlan.nextTag)} (Verified: ${result.verification?.tagVerified ? 'yes' : 'pending'})`
        )
        stdout(
          `  Merge Commit : ${stripControlChars(result.pullRequest?.mergedSha?.slice(0, 7) ?? '')} (Verified: ${result.verification?.mergeCommitVerified ? 'yes' : 'pending'})`
        )
        if (result.verification?.releaseUrl) {
          stdout(
            `  Release URL  : ${stripControlChars(result.verification.releaseUrl)} (${result.verification.releaseNotesSource})`
          )
        }
        stdout(
          `  Dev Hash Sync: ${result.devSyncStatus} ('${stripControlChars(result.mainBranch)}' -> '${stripControlChars(result.devBranch)}')`
        )
        if (result.verification?.deployWorkflowsStatus === 'passed') {
          stdout('  Deploy Flow  : passed (post-release CD & package workflows verified)')
        }
        if (result.verification?.healthCheckStatus === 'passed' && result.verification.healthCheckUrl) {
          stdout(`  Health Check : passed (${stripControlChars(result.verification.healthCheckUrl)})`)
        }
        if (result.activeLocalBranch) {
          stdout(
            `  Active Branch: ${stripControlChars(result.activeLocalBranch)} (local '${stripControlChars(result.mainBranch)}' & '${stripControlChars(result.devBranch)}' synced)`
          )
        }
        stdout(`  Rollback Cmd : eggy rollback ${stripControlChars(result.versionPlan.nextTag)}`)
        return 0
      } finally {
        ;(ownedPrompter as Prompter | null)?.close()
      }
    }

    if (argv[0] === 'hotfix') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(HOTFIX_HELP.trimEnd())
        return 0
      }

      for (const arg of rest) {
        if (arg === '--password' || arg.startsWith('--password=')) {
          throw new CliError(
            "Flag '--password' is strictly forbidden for security (exposes server credentials in process tables). Use Ed25519 SSH key authentication ('--coolify-ssh-key <path>' or '--coolify-generate-ssh-key')."
          )
        }
        for (const forbiddenSecretFlag of [
          '--tailscale-auth-key',
          '--coolify-token',
          '--coolify-api-token',
          '--cloudflare-tunnel-token',
          '--cloudflare-api-token',
          '--resend-api-key',
          '--npm-token',
          '--expo-token',
          '--dockerhub-token',
          '--ai-api-key',
          '--gemini-api-key',
          '--openai-api-key',
          '--anthropic-api-key'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes secrets in process tables and shell history). Pass secrets via environment variables (e.g. TAILSCALE_AUTH_KEY, COOLIFY_API_TOKEN, NPM_TOKEN, EXPO_TOKEN, DOCKERHUB_TOKEN) or interactive prompt.`
            )
          }
        }
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            repo: { type: 'string' },
            'main-branch': { type: 'string' },
            'hotfix-branch': { type: 'string' },
            'create-issue': { type: 'boolean' },
            'no-create-issue': { type: 'boolean' },
            desc: { type: 'string', short: 'd' },
            carry: { type: 'boolean' },
            'allow-stacked': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const { values, positionals } = parsed
      if (positionals.length === 0) {
        throw new CliError(
          "Missing hotfix name. Usage: 'eggy hotfix <slug>' (e.g. 'eggy hotfix urgent-auth-bug')."
        )
      }
      if (positionals.length > 1) {
        throw new CliError(`Unexpected extra argument '${positionals[1]}'.`)
      }
      if (values['create-issue'] && values['no-create-issue']) {
        throw new CliError('Cannot specify both --create-issue and --no-create-issue.')
      }

      const result = await runHotfixWorkflow({
        target: positionals[0]!,
        cwd: io?.cwd,
        repo: values.repo as string | undefined,
        mainBranch: values['main-branch'] as string | undefined,
        hotfixBranch: values['hotfix-branch'] as string | undefined,
        createIssue: values['no-create-issue'] ? false : true,
        description: values.desc as string | undefined,
        carry: Boolean(values.carry),
        allowStacked: Boolean(values['allow-stacked']),
        dryRun: Boolean(values['dry-run']),
        timeoutMs: values['timeout-ms'] as string | undefined,
        env,
        exec: io?.exec,
        readGhCliToken: io?.readGhCliToken,
        log: values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
      })

      if (values.json) {
        stdout(JSON.stringify(result, null, 2))
        return 0
      }

      for (const w of result.warnings) {
        stderr(`Warning: ${stripControlChars(w)}`)
      }

      if (result.dryRun) {
        stdout('')
        stdout(
          `🔍 Hotfix Dry-Run — ${stripControlChars(result.repository)} (${stripControlChars(result.mainBranch)} -> ${stripControlChars(result.hotfixBranch)} -> ${stripControlChars(result.fixBranch)})`
        )
        stdout(`  Issue Title  : ${stripControlChars(result.issueTitle)}`)
        stdout(`  Work Branch  : ${stripControlChars(result.fixBranch)} (eggyBase=${stripControlChars(result.hotfixBranch)})`)
        return 0
      }

      stdout('')
      stdout(
        `🚑 Hotfix work branch '${stripControlChars(result.fixBranch)}' ready (branched from '${stripControlChars(result.hotfixBranch)}' @ ${result.hotfixSha.slice(0, 7)})!`
      )
      stdout('')
      stdout(`  Repository   : ${stripControlChars(result.repository)}`)
      stdout(
        `  Hotfix Base  : ${stripControlChars(result.hotfixBranch)} (${result.hotfixBranchStatus} from '${stripControlChars(result.mainBranch)}')`
      )
      stdout(`  Work Branch  : ${stripControlChars(result.fixBranch)} (eggyBase=${stripControlChars(result.hotfixBranch)})`)
      if (result.issue) {
        stdout(
          `  Linked Issue : #${result.issue.number} — ${stripControlChars(result.issue.title)}${result.issueAutoCreated ? ' (auto-created)' : ''}`
        )
      }
      if (result.stashed) {
        stdout(
          result.stashCarried
            ? `  Auto-Stash   : Carried uncommitted changes onto '${stripControlChars(result.fixBranch)}' (--carry)`
            : "  Auto-Stash   : Kept in 'git stash list'"
        )
      }
      stdout('')
      stdout('  Next steps:')
      stdout('    1. Implement your fix locally (local commits may be unsigned).')
      stdout(
        `    2. Run 'eggy push' -> Squash & Merges '${stripControlChars(result.fixBranch)}' into '${stripControlChars(result.hotfixBranch)}' (GitHub-signed Verified commit).`
      )
      stdout(
        `    3. Ship '${stripControlChars(result.hotfixBranch)} -> ${stripControlChars(result.mainBranch)}' via 'eggy production --hotfix' (Signed Merge Commit, Signed Tag/Release, auto-deletes ephemeral '${stripControlChars(result.hotfixBranch)}', & syncs 100% of '${stripControlChars(result.mainBranch)}' commit hashes into dev).`
      )
      return 0
    }

    if (argv[0] === 'coolify') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(COOLIFY_HELP.trimEnd())
        return 0
      }
      for (const arg of rest) {
        if (arg === '--password' || arg.startsWith('--password=')) {
          throw new CliError(
            "Flag '--password' is strictly forbidden for security (exposes server credentials in process tables and enables SSH brute-force surface). Use Ed25519 SSH key authentication ('--ssh-key <path>' or '--generate-ssh-key')."
          )
        }
        for (const forbiddenSecretFlag of [
          '--api-token',
          '--coolify-token',
          '--coolify-api-token',
          '--tailscale-auth-key',
          '--cloudflare-tunnel-token',
          '--cloudflare-api-token',
          '--resend-api-key',
          '--admin-password'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes secrets in process tables and shell history). Pass secrets via environment variables (e.g. COOLIFY_API_TOKEN, TAILSCALE_AUTH_KEY, CLOUDFLARE_TUNNEL_TOKEN, RESEND_API_KEY) or interactive prompt.`
            )
          }
        }
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: false,
          strict: true,
          options: {
            provider: { type: 'string' },
            region: { type: 'string' },
            'instance-type': { type: 'string' },
            'instance-name': { type: 'string' },
            'provision-vm': { type: 'boolean' },
            host: { type: 'string' },
            user: { type: 'string' },
            port: { type: 'string' },
            'ssh-key': { type: 'string' },
            'generate-ssh-key': { type: 'boolean' },
            'host-fingerprint': { type: 'string' },
            'user-domain': { type: 'string' },
            'root-domain': { type: 'string' },
            domain: { type: 'string' },
            'coolify-domain': { type: 'string' },
            'coolify-url': { type: 'string' },
            'coolify-app-uuid': { type: 'string' },
            'admin-email': { type: 'string' },
            'network-security': { type: 'string' },
            ingress: { type: 'string' },
            'db-mode': { type: 'string' },
            'redis-mode': { type: 'string' },
            'backup-provider': { type: 'string' },
            'email-provider': { type: 'string' },
            'billing-provider': { type: 'string' },
            'app-port': { type: 'string' },
            repo: { type: 'string' },
            'main-branch': { type: 'string' },
            'no-browser': { type: 'boolean' },
            'overwrite-dockerfile': { type: 'boolean' },
            'scaffold-only': { type: 'boolean' },
            'no-scaffold': { type: 'boolean' },
            'no-sync-secrets': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const { values } = parsed
      if (values['scaffold-only'] && values['no-scaffold']) {
        throw new CliError('Cannot specify both --scaffold-only and --no-scaffold.')
      }

      const isInteractive = io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
      const ownedPrompter =
        !io?.prompter && !values.yes && !values.json && isInteractive
          ? createReadlinePrompter()
          : null
      const prompter = io?.prompter ?? ownedPrompter ?? createStaticPrompter()

      try {
        const result = await runCoolifyWorkflow({
          cwd: io?.cwd,
          homeDirectory: io?.homeDirectory,
          sshDir: io?.sshDir,
          env,
          exec: io?.exec,
          fetchImpl: io?.fetchImpl,
          openBrowserImpl: io?.openBrowserImpl,
          prompter,
          isInteractiveTty: isInteractive,
          yes: Boolean(values.yes),
          dryRun: Boolean(values['dry-run']),
          scaffoldOnly: Boolean(values['scaffold-only']),
          noScaffold: Boolean(values['no-scaffold']),
          noBrowser: Boolean(values['no-browser']),
          overwriteDockerfile: Boolean(values['overwrite-dockerfile']),
          syncGithubSecrets: !values['no-sync-secrets'],
          generateSshKey: Boolean(values['generate-ssh-key']),
          cloudProvider: values.provider as string | undefined,
          region: values.region as string | undefined,
          instanceType: values['instance-type'] as string | undefined,
          instanceName: values['instance-name'] as string | undefined,
          provisionVm: Boolean(values['provision-vm']),
          host: values.host as string | undefined,
          user: values.user as string | undefined,
          port: values.port as string | undefined,
          sshKeyPath: values['ssh-key'] as string | undefined,
          hostFingerprint: values['host-fingerprint'] as string | undefined,
          userDomain:
            (values['user-domain'] as string | undefined) ??
            (values['root-domain'] as string | undefined),
          appDomain: values.domain as string | undefined,
          coolifyDomain: values['coolify-domain'] as string | undefined,
          coolifyUrl: values['coolify-url'] as string | undefined,
          coolifyAppUuid: values['coolify-app-uuid'] as string | undefined,
          adminEmail: values['admin-email'] as string | undefined,
          networkSecurity: values['network-security'] as string | undefined,
          ingress: values.ingress as string | undefined,
          databaseMode: values['db-mode'] as string | undefined,
          redisMode: values['redis-mode'] as string | undefined,
          backupProvider: values['backup-provider'] as string | undefined,
          emailProvider: values['email-provider'] as string | undefined,
          billingProvider: values['billing-provider'] as string | undefined,
          appPort: values['app-port'] as string | undefined,
          repo: values.repo as string | undefined,
          mainBranch: values['main-branch'] as string | undefined,
          log: values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
        })

        if (values.json) {
          stdout(JSON.stringify(result, null, 2))
          return 0
        }

        for (const w of result.warnings) {
          stderr(`Warning: ${stripControlChars(w)}`)
        }

        stdout('')
        stdout(
          result.mode === 'dry-run'
            ? `🔎 Coolify v4 Self-Hosted Production Plan (dry-run — no SSH or file changes executed)`
            : result.mode === 'scaffold-only'
              ? `🚀 Coolify v4 Production Scaffolding ready (${result.writtenFiles.length} file(s) written)!`
              : `🚀 Coolify v4 Self-Hosted Server '${stripControlChars(result.server.host)}' provisioned, hardened, & wired for '${stripControlChars(result.mainBranch)}' release auto-deploy!`
        )
        stdout('')
        stdout(
          `  Cloud Host     : ${stripControlChars(result.cloud.providerName)} [${stripControlChars(result.cloud.costBadge)}] (${stripControlChars(result.cloud.region)}, ${stripControlChars(result.cloud.instanceType)})${result.cloud.vmProvisioned ? ` [VM provisioned via ${result.cloud.provisionMethod}]` : ''}`
        )
        stdout(`  SSH Target     : ${stripControlChars(result.server.user)}@${stripControlChars(result.server.host)}:${result.server.port} (Ed25519 key: ${stripControlChars(result.server.sshKeyPath)})`)
        if (result.server.preflight) {
          stdout(
            `  Server OS      : ${stripControlChars(result.server.preflight.distroId)} ${stripControlChars(result.server.preflight.distroVersion)} (${stripControlChars(result.server.preflight.architecture)}, ${result.server.preflight.totalRamMb} MB RAM, ${result.server.preflight.freeDiskGb} GB free)${result.server.preflight.tailscaleIpv4 ? ` [Tailscale: ${stripControlChars(result.server.preflight.tailscaleIpv4)}]` : ''}`
          )
        }
        if (result.domains.userDomain) {
          stdout(`  User Domain    : ${stripControlChars(result.domains.userDomain)}`)
        }
        stdout(`  App URL        : ${stripControlChars(result.domains.appOrigin)} (Health: ${stripControlChars(result.domains.healthcheckUrl)})`)
        stdout(`  Coolify Admin  : ${stripControlChars(result.domains.coolifyUrl)} (public :8000 blocked via Zero-Trust firewall)`)
        stdout(
          `  Access Mode    : ${
            result.domains.zeroDomainMode === 'custom-domain'
              ? 'Custom Domain HTTPS (Let\'s Encrypt / Cloudflare)'
              : result.domains.zeroDomainMode === 'sslip-https'
                ? 'Free sslip.io Wildcard HTTPS (zero custom domain required)'
                : result.domains.zeroDomainMode === 'tailscale-private'
                  ? 'Tailscale Zero-Trust Private Mesh (:8000)'
                  : 'Private Loopback via SSH Port-Forwarding Tunnel (:8000)'
          }`
        )
        if (result.domains.sshTunnelCommand) {
          stdout(`  SSH Tunnel     : ${stripControlChars(result.domains.sshTunnelCommand)}`)
        }
        if (result.thirdPartyReadiness.adminBootstrapped && result.thirdPartyReadiness.adminCredentialsFile) {
          const safeCredsPath = stripControlChars(result.thirdPartyReadiness.adminCredentialsFile)
          const shownAdminEmail = stripControlChars(result.thirdPartyReadiness.adminEmail || 'admin@coolify.local')
          stdout(
            `  Admin Login    : ${shownAdminEmail} (0600 credentials at ${safeCredsPath} — view password: jq -r .initialPassword '${safeCredsPath.replace(/'/g, "'\\''")}')`
          )
        } else if (result.thirdPartyReadiness.existingAdminPreserved && result.thirdPartyReadiness.adminEmail) {
          stdout(
            `  Admin Login    : Existing Coolify root admin preserved (${stripControlChars(result.thirdPartyReadiness.adminEmail)})`
          )
        }
        if (result.thirdPartyReadiness.tailscaleLoginUrl) {
          stdout(
            `  Tailscale Auth : ${stripControlChars(result.thirdPartyReadiness.tailscaleLoginUrl)}`
          )
        }
        stdout(`  Zero-Trust Net : ${result.integrations.networkSecurity}${result.thirdPartyReadiness.tailscaleReady ? ' (active)' : ''} + ${result.integrations.ingress} ingress`)
        stdout(
          `  3rd-Party Stack: Resend (${result.integrations.resendSmtpHost}:${result.integrations.resendSmtpPort}${result.thirdPartyReadiness.resendSystemSmtpConfigured ? ' live SMTP' : ''}), Cloudflare R2 S3 Backups (${result.integrations.backupProvider}${result.thirdPartyReadiness.r2CoolifyBackupConfigured ? ' registered' : ''}${result.thirdPartyReadiness.r2BackupScheduled ? ' + daily cron' : ''}), Sentry+OTel, Better Stack${result.thirdPartyReadiness.betterStackMonitorCreated ? ' (monitor active)' : ''}, Turnstile, PostHog, ${result.integrations.billing}, DB=${result.integrations.databaseMode}, Redis=${result.integrations.redisMode}${result.thirdPartyReadiness.deployKeyConfigured ? ', GitHub Deploy Key (active)' : ''}`
        )
        if (result.thirdPartyReadiness.cloudflareDnsSynced.length > 0) {
          stdout(
            `  Cloudflare DNS : Auto-pointed ${stripControlChars(result.thirdPartyReadiness.cloudflareDnsSynced.join(', '))} -> ${stripControlChars(result.server.host)}`
          )
        }
        stdout(`  Auto-Deploy    : ${stripControlChars(result.autoDeployTrigger)}`)
        if (result.writtenFiles.length > 0) {
          stdout(`  Files Written  : ${stripControlChars(result.writtenFiles.join(', '))}`)
        }
        if (result.syncedGithubSecrets.length > 0) {
          stdout(`  GitHub Secrets : ${stripControlChars(result.syncedGithubSecrets.join(', '))}`)
        }
        if (result.browserOpened && result.openedBrowserUrl) {
          stdout(`  Browser Tab    : Opened ${stripControlChars(result.openedBrowserUrl)}`)
        }
        if (result.mode !== 'dry-run') {
          stdout('')
          stdout('  Next Steps     :')
          if (result.writtenFiles.length > 0) {
            stdout(
              "    1. Commit & merge Coolify scaffolding to dev via 'eggy task chore \"configure coolify self-hosting\"' -> 'eggy push'."
            )
            stdout(
              `    2. Stage & promote production release via 'eggy release' -> 'eggy production' (triggers .github/workflows/coolify-deploy.yml on '${stripControlChars(result.mainBranch)}').`
            )
          } else {
            stdout(
              `    1. Ship your next release via 'eggy release' -> 'eggy production' to trigger zero-downtime deployment on '${stripControlChars(result.mainBranch)}'.`
            )
          }
        }
        return 0
      } finally {
        ;(ownedPrompter as Prompter | null)?.close()
      }
    }

    if (argv[0] === 'slack' || argv[0] === 'chatops' || argv[0] === 'slack-ops') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(SLACK_HELP.trimEnd())
        return 0
      }
      for (const arg of rest) {
        for (const forbiddenSecretFlag of [
          '--token',
          '--bot-token',
          '--slack-token',
          '--slack-bot-token',
          '--webhook-secret',
          '--vercel-token',
          '--telegram-token'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes credentials in process tables and shell history). Pass secrets via environment variables (e.g. SLACK_BOT_TOKEN, VERCEL_TOKEN), 0600 .env, or interactive prompt.`
            )
          }
        }
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: false,
          strict: true,
          options: {
            prefix: { type: 'string' },
            'no-prefix': { type: 'boolean' },
            'on-conflict': { type: 'string' },
            'rename-legacy-prefix': { type: 'boolean' },
            preset: { type: 'string' },
            'app-name': { type: 'string' },
            'app-domain': { type: 'string' },
            domain: { type: 'string' },
            'owner-email': { type: 'string' },
            'owner-user-id': { type: 'string' },
            repo: { type: 'string' },
            'main-branch': { type: 'string' },
            'all-stages': { type: 'boolean' },
            private: { type: 'boolean' },
            'setup-local': { type: 'boolean' },
            'with-tern': { type: 'boolean' },
            'test-ping': { type: 'boolean' },
            'scaffold-only': { type: 'boolean' },
            'no-scaffold': { type: 'boolean' },
            'no-mount-routes': { type: 'boolean' },
            'no-sync-secrets': { type: 'boolean' },
            'no-sync-vercel': { type: 'boolean' },
            'no-sync-webhooks': { type: 'boolean' },
            'no-browser': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const { values } = parsed
      if (values['scaffold-only'] && values['no-scaffold']) {
        throw new CliError('Cannot specify both --scaffold-only and --no-scaffold.')
      }

      const isInteractive = io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
      const ownedPrompter =
        !io?.prompter && !values.yes && !values.json && isInteractive
          ? createReadlinePrompter()
          : null
      const prompter = io?.prompter ?? ownedPrompter ?? createStaticPrompter()

      try {
        const result = await runSlackWorkflow({
          cwd: io?.cwd,
          homeDirectory: io?.homeDirectory,
          env,
          exec: io?.exec,
          fetchImpl: io?.fetchImpl,
          openBrowserImpl: io?.openBrowserImpl,
          prompter,
          isInteractiveTty: isInteractive,
          yes: Boolean(values.yes),
          dryRun: Boolean(values['dry-run']),
          scaffoldOnly: Boolean(values['scaffold-only']),
          noScaffold: Boolean(values['no-scaffold']),
          noMountRoutes: Boolean(values['no-mount-routes']),
          noBrowser: Boolean(values['no-browser']),
          noSyncSecrets: Boolean(values['no-sync-secrets']),
          noSyncVercel: Boolean(values['no-sync-vercel']),
          noSyncWebhooks: Boolean(values['no-sync-webhooks']),
          noPrefix: Boolean(values['no-prefix']),
          renameLegacyPrefix: Boolean(values['rename-legacy-prefix']),
          onConflict: values['on-conflict'] as string | undefined,
          allStages: Boolean(values['all-stages']),
          allPrivate: Boolean(values.private),
          setupLocal: Boolean(values['setup-local']),
          withTern: Boolean(values['with-tern']),
          testPing: Boolean(values['test-ping']),
          prefix: values.prefix as string | undefined,
          preset: values.preset as string | undefined,
          appName: values['app-name'] as string | undefined,
          appDomain:
            (values['app-domain'] as string | undefined) ??
            (values.domain as string | undefined),
          ownerEmail: values['owner-email'] as string | undefined,
          ownerUserId: values['owner-user-id'] as string | undefined,
          repo: values.repo as string | undefined,
          mainBranch: values['main-branch'] as string | undefined,
          log: values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
        })

        if (values.json) {
          stdout(JSON.stringify(result, null, 2))
          return 0
        }

        for (const w of result.warnings) {
          stderr(`Warning: ${stripControlChars(w)}`)
        }

        stdout('')
        stdout(
          result.mode === 'dry-run'
            ? `🔎 Slack Operations Hub Plan (dry-run — no Slack API or file changes executed)`
            : result.mode === 'scaffold-only'
              ? `🚀 Slack Operations Hub scaffolding ready (${result.writtenFiles.length} file(s) written)!`
              : `🚀 Slack Operations Hub '${stripControlChars(result.appName)}' provisioned in '${stripControlChars(result.workspaceName || 'Slack')}' (${result.channelCount} channel(s) ready)!`
        )
        stdout('')
        const channelStyle = result.prefix
          ? `#${stripControlChars(result.prefix)}-*`
          : 'unprefixed (#github, #ci, #executive, ...)'
        stdout(`  Channels / Mode : ${channelStyle} (${result.preset}, ${result.channelCount} channel(s), conflict: ${result.conflictPolicy})`)
        stdout(`  Project License : ${stripControlChars(result.license)}`)
        if (result.repository) {
          stdout(`  Repository      : ${stripControlChars(result.repository)} (main: ${stripControlChars(result.mainBranch)})`)
        }
        if (result.writtenFiles.length > 0) {
          stdout(`  Files Written   : ${stripControlChars(result.writtenFiles.join(', '))}`)
        }
        if (result.mountedRouteFiles.length > 0) {
          stdout(`  Mounted Routes  : ${stripControlChars(result.mountedRouteFiles.join(', '))}`)
        }
        if (result.updatedEnvFiles.length > 0) {
          stdout(`  Updated Env(s)  : ${stripControlChars(result.updatedEnvFiles.join(', '))} (mode 0600)`)
        }
        if (result.syncedGithubSecrets.length > 0) {
          stdout(`  GitHub Secrets  : ${stripControlChars(result.syncedGithubSecrets.join(', '))}`)
        }
        if (result.registeredWebhooks.length > 0) {
          stdout(`  API Webhooks    : ${stripControlChars(result.registeredWebhooks.join(', '))}`)
        }
        if (result.syncedVercelProjects.length > 0) {
          stdout(`  Vercel Synced   : ${stripControlChars(result.syncedVercelProjects.join(', '))}${result.vercelWebhookRegistered ? ' (+ account webhook registered)' : ''}`)
        }
        if (result.localBridgesInstalled.length > 0) {
          stdout(`  Local Bridges   : ${stripControlChars(result.localBridgesInstalled.join(', '))}`)
        }
        if (result.testPingSentCount > 0) {
          stdout(`  Test Pings      : ${result.testPingSentCount} channel(s) verified`)
        }
        return 0
      } finally {
        ;(ownedPrompter as Prompter | null)?.close()
      }
    }

    if (argv[0] === 'vercel') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('vercel'))
        return 0
      }
      for (const arg of rest) {
        for (const forbiddenSecretFlag of [
          '--token',
          '--vercel-token',
          '--supabase-token',
          '--supabase-access-token',
          '--neon-api-key',
          '--resend-api-key',
          '--database-url',
          '--direct-url',
          '--auth-secret',
          '--mau-api-key',
          '--value',
          '--secret'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes secrets in process tables and shell history). Pass secrets via environment variables (e.g. VERCEL_TOKEN, SUPABASE_ACCESS_TOKEN, NEON_API_KEY, RESEND_API_KEY), stdin, or interactive prompt.`
            )
          }
        }
      }
      if (rest[0] === 'env') {
        const subParsed = parseArgs({
          args: rest.slice(1),
          allowPositionals: true,
          strict: true,
          options: {
            project: { type: 'string' },
            team: { type: 'string' },
            target: { type: 'string' },
            'git-branch': { type: 'string' },
            'from-env': { type: 'boolean' },
            plain: { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            json: { type: 'boolean' }
          }
        })
        const action = (subParsed.positionals[0] || '').trim().toLowerCase()
        const keyArg = (subParsed.positionals[1] || '').trim()
        if (action !== 'set' || !keyArg) {
          throw new CliError("Usage: eggy vercel env set <KEY> [--from-env] [--project <name>] [--team <slug>] [--target production,preview] [--plain] [--dry-run] [--json]")
        }
        const fromEnvFlag = Boolean(subParsed.values['from-env'])
        const isInteractive = io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
        let pipedStdinText = io?.stdinText
        let hasPipedFd0 = false
        if (pipedStdinText === undefined && !fromEnvFlag && !subParsed.values['dry-run'] && env[keyArg] === undefined && !isInteractive && io?.isInteractiveTty === undefined && io?.prompter === undefined && !process.stdin.isTTY) {
          try { const st = fstatSync(0); hasPipedFd0 = st.isFIFO() || (st.isFile() && st.size > 0) } catch { hasPipedFd0 = false }
        }
        if (hasPipedFd0) {
          pipedStdinText = await new Promise<string | undefined>((res, rej) => {
            const chunks: Buffer[] = []
            const cleanup = () => { clearTimeout(timer); process.stdin.off('data', onData); process.stdin.off('end', onEnd); process.stdin.off('error', onErr) }
            const timer = setTimeout(() => { cleanup(); rej(new CliError('Timed out after 30s waiting for piped stdin value.')) }, 30_000)
            const onData = (c: Buffer | string) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c), 'utf8'))
            const onEnd = () => { cleanup(); res(chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : undefined) }
            const onErr = (e: Error) => { cleanup(); rej(e) }
            process.stdin.on('data', onData); process.stdin.on('end', onEnd); process.stdin.on('error', onErr); process.stdin.resume()
          })
        }
        const ownedPrompter = !io?.prompter && isInteractive ? createReadlinePrompter() : null
        try {
          const result = await runVercelEnvSetWorkflow({
            key: keyArg, fromEnv: fromEnvFlag, stdinText: pipedStdinText,
            projectName: subParsed.values.project as string | undefined, team: subParsed.values.team as string | undefined,
            targets: subParsed.values.target ? String(subParsed.values.target).split(',').map((s) => s.trim()).filter(Boolean) : undefined,
            gitBranch: subParsed.values['git-branch'] as string | undefined, plain: Boolean(subParsed.values.plain),
            dryRun: Boolean(subParsed.values['dry-run']),
            timeoutMs: subParsed.values['timeout-ms'] !== undefined ? Number(subParsed.values['timeout-ms']) : undefined,
            env,
            prompter: io?.prompter ?? ownedPrompter ?? undefined,
            fetchFn: io?.fetchImpl
          })
          if (subParsed.values.json) {
            stdout(JSON.stringify(result, null, 2))
          } else {
            stdout(
              `Vercel env '${stripControlChars(result.key)}' (${result.mode}) -> type=${result.envType}, targets=${result.targetGroups.map((g) => g.join('+')).join(' | ')}`
            )
          }
          return 0
        } finally {
          ;(ownedPrompter as Prompter | null)?.close()
        }
      }
      if (rest[0] === 'harden-secrets') {
        const subParsed = parseArgs({
          args: rest.slice(1),
          allowPositionals: false,
          strict: true,
          options: {
            project: { type: 'string' },
            all: { type: 'boolean' },
            team: { type: 'string' },
            'dry-run': { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            json: { type: 'boolean' }
          }
        })
        const result = await runVercelHardenSecretsWorkflow({
          projectName: subParsed.values.project as string | undefined,
          allProjects: Boolean(subParsed.values.all) || !subParsed.values.project,
          team: subParsed.values.team as string | undefined,
          dryRun: Boolean(subParsed.values['dry-run']),
          timeoutMs:
            subParsed.values['timeout-ms'] !== undefined
              ? Number(subParsed.values['timeout-ms'])
              : undefined,
          env,
          fetchFn: io?.fetchImpl
        })
        if (subParsed.values.json) {
          stdout(JSON.stringify(result, null, 2))
        } else {
          stdout(
            `Vercel secret hardening (${result.mode}): scanned ${result.scannedProjects.length} project(s), ${result.hardenedCount} variable(s) ${result.mode === 'dry-run' ? 'flagged' : 'converted to sensitive'}.`
          )
        }
        return 0
      }
      if (rest[0] === 'deepsec') {
        const subParsed = parseArgs({
          args: rest.slice(1),
          allowPositionals: false,
          strict: true,
          options: {
            'max-cost-usd': { type: 'string' },
            'max-duration': { type: 'string' },
            agent: { type: 'string' },
            'model-auth': { type: 'string' },
            diff: { type: 'string' },
            'package-manager': { type: 'string' },
            headless: { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            json: { type: 'boolean' }
          }
        })
        const result = await runVercelDeepsecWorkflow({
          cwd: io?.cwd,
          packageManager: subParsed.values['package-manager'] as 'pnpm' | 'npm' | undefined,
          maxCostUsd:
            subParsed.values['max-cost-usd'] !== undefined
              ? Number(subParsed.values['max-cost-usd'])
              : undefined,
          maxDuration: subParsed.values['max-duration'] as string | undefined,
          agent: subParsed.values.agent as 'claude' | 'codex' | undefined,
          modelAuth: subParsed.values['model-auth'] as 'gateway' | 'direct' | 'local' | undefined,
          diff: subParsed.values.diff as 'working' | 'staged' | 'branch' | undefined,
          headless: Boolean(subParsed.values.headless),
          dryRun: Boolean(subParsed.values['dry-run'])
        })
        if (subParsed.values.json) {
          stdout(JSON.stringify(result, null, 2))
        } else {
          stdout(
            `Deepsec (${result.mode}): ${result.command} ${result.args.join(' ')} (gitignoreHasDeepsec=${result.gitignoreHasDeepsec}, gitignoreUpdated=${result.gitignoreUpdated})`
          )
        }
        return 0
      }
      let parsed
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: false,
          strict: true,
          options: {
            project: { type: 'string' },
            team: { type: 'string' },
            'db-provider': { type: 'string' },
            'user-domain': { type: 'string' },
            domain: { type: 'string' },
            'nestjs-devtools': { type: 'boolean' },
            'no-nestjs-devtools': { type: 'boolean' },
            'nestjs-observe': { type: 'boolean' },
            'no-nestjs-observe': { type: 'boolean' },
            'nestjs-mau': { type: 'boolean' },
            'no-nestjs-mau': { type: 'boolean' },
            'dedupe-builds': { type: 'boolean' },
            'no-dedupe-builds': { type: 'boolean' },
            backoffice: { type: 'boolean' },
            'no-backoffice': { type: 'boolean' },
            'isolate-production-secrets': { type: 'boolean' },
            'no-isolate-production-secrets': { type: 'boolean' },
            repo: { type: 'string' },
            'main-branch': { type: 'string' },
            'scaffold-only': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            'no-browser': { type: 'boolean' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      const { values } = parsed
      for (const flagBase of ['nestjs-devtools', 'nestjs-observe', 'nestjs-mau', 'dedupe-builds', 'backoffice', 'isolate-production-secrets'] as const) {
        if (values[flagBase] && values[`no-${flagBase}`]) {
          throw new CliError(`Cannot specify both --${flagBase} and --no-${flagBase}.`)
        }
      }

      const isInteractive =
        io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
      const jsonMode = Boolean(values.json)
      const nonInteractiveFlag =
        Boolean(values.yes) ||
        Boolean(values['dry-run']) ||
        Boolean(values['scaffold-only']) ||
        jsonMode
      const yesMode = nonInteractiveFlag || (!isInteractive && !io?.prompter)
      const ownedPrompter =
        !io?.prompter && !yesMode && isInteractive ? createReadlinePrompter() : null
      const activePrompter = io?.prompter ?? ownedPrompter ?? undefined

      try {
        const result = await runVercelWorkflow({
          cwd: io?.cwd,
          repo: values.repo as string | undefined,
          mainBranch: values['main-branch'] as string | undefined,
          projectName: values.project as string | undefined,
          team: values.team as string | undefined,
          dbProvider: values['db-provider'] as string | undefined,
          userDomain: values['user-domain'] as string | undefined,
          appDomain: values.domain as string | undefined,
          nestjsDevtools: values['nestjs-devtools']
            ? true
            : values['no-nestjs-devtools']
              ? false
              : undefined,
          nestjsObserve: values['nestjs-observe']
            ? true
            : values['no-nestjs-observe']
              ? false
              : undefined,
          nestjsMau: values['nestjs-mau']
            ? true
            : values['no-nestjs-mau']
              ? false
              : undefined,
          dedupeBuilds: values['dedupe-builds']
            ? true
            : values['no-dedupe-builds']
              ? false
              : undefined,
          backoffice: values.backoffice
            ? true
            : values['no-backoffice']
              ? false
              : undefined,
          isolateProductionSecrets: values['isolate-production-secrets']
            ? true
            : values['no-isolate-production-secrets']
              ? false
              : undefined,
          scaffoldOnly: Boolean(values['scaffold-only']),
          dryRun: Boolean(values['dry-run']),
          openBrowser: !values['no-browser'] && !jsonMode,
          yes: yesMode,
          timeoutMs:
            values['timeout-ms'] !== undefined
              ? Number(values['timeout-ms'])
              : undefined,
          env,
          exec: io?.exec,
          prompter: activePrompter,
          fetchFn: io?.fetchImpl,
          log: jsonMode ? () => {} : (line) => stdout(line)
        })

        if (jsonMode) {
          stdout(JSON.stringify(result, null, 2))
          return 0
        }

        for (const w of result.warnings) {
          stderr(`Warning: ${stripControlChars(w)}`)
        }

        const r = result.thirdPartyReadiness
        stdout(`Eggy Vercel Non-Self-Hosted Integration (${result.mode})`)
        stdout(`  Project        : ${stripControlChars(result.projectName)}${result.teamId ? ` (Org/Team: ${stripControlChars(result.teamId)})` : ''}`)
        stdout(`  Live HTTPS URL : ${stripControlChars(result.domains.deploymentUrl)}${result.domains.customDomainConfigured ? ' (Custom Domain Attached)' : ' (Vercel SSL)'}`)
        stdout(`  Database       : ${r.databaseProvider}${r.supabaseVerified ? ' (Supabase API verified)' : r.neonVerified ? ' (Neon API v2 verified)' : ''}`)
        stdout(
          `  NestJS Suite   : Devtools=${r.nestjsDevtoolsEnabled ? 'on' : 'off'}, Observe=${r.nestjsObserveEnabled ? 'on' : 'off'}, Mau=${r.nestjsMauEnabled ? 'on' : 'off'}`
        )
        if (r.syncedVercelEnvKeys.length > 0) {
          stdout(`  Vercel Env Sync: ${r.syncedVercelEnvKeys.length} variable(s) (${stripControlChars(r.syncedVercelEnvKeys.join(', '))})`)
        }
        if (r.syncedGitHubSecrets.length > 0) {
          stdout(`  GitHub Secrets : ${stripControlChars(r.syncedGitHubSecrets.join(', '))}`)
        }
        if (result.writtenFiles.length > 0) {
          stdout(`  Files Written  : ${stripControlChars(result.writtenFiles.join(', '))}`)
        }
        if (result.browserOpened && result.browserOpenedUrl) {
          stdout(`  Browser Tab    : Opened ${stripControlChars(result.browserOpenedUrl)}`)
        }
        if (result.mode !== 'dry-run') {
          stdout('')
          stdout('  Next Steps     :')
          if (result.mode === 'scaffold-only') {
            stdout(
              '    1. Create a Vercel Access Token at https://vercel.com/account/tokens and run `VERCEL_TOKEN=<token> eggy vercel` to link cloud envs & GitHub Secrets.'
            )
            stdout(
              "    2. Commit & merge Vercel files via 'eggy task chore \"configure vercel deployment\"' -> 'eggy push'."
            )
          } else {
            stdout(
              "    1. Commit & merge Vercel workflow files via 'eggy task chore \"configure vercel deployment\"' -> 'eggy push'."
            )
            stdout(
              `    2. Ship your release via 'eggy release' -> 'eggy production' to trigger automatic Production deployment on '${stripControlChars(result.mainBranch)}'.`
            )
          }
        }
        return 0
      } finally {
        ;(ownedPrompter as Prompter | null)?.close()
      }
    }

    if (argv[0] === 'watch') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) { stdout(getTopicHelp('watch')); return 0 }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest, allowPositionals: true, strict: true,
          options: { pr: { type: 'string' }, repo: { type: 'string' }, reviewer: { type: 'string' }, 'interval-sec': { type: 'string' }, 'timeout-sec': { type: 'string' }, 'auto-trigger': { type: 'boolean' }, yes: { type: 'boolean', short: 'y' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      const prNum = Number((parsed.values.pr as string | undefined) ?? parsed.positionals[0] ?? '')
      if (!Number.isInteger(prNum) || prNum <= 0) {
        throw new CliError("Missing or invalid PR number. Usage: eggy watch <pr-number> [--reviewer <csv>] [--auto-trigger] [--json]")
      }
      const result = await runWatchPrReviewWorkflow({
        cwd: io?.cwd, repo: parsed.values.repo as string | undefined, prNumber: prNum,
        reviewers: parsed.values.reviewer as string | undefined,
        intervalSec: parsed.values['interval-sec'] ? Number(parsed.values['interval-sec']) : undefined,
        timeoutSec: parsed.values['timeout-sec'] ? Number(parsed.values['timeout-sec']) : undefined,
        autoTrigger: Boolean(parsed.values['auto-trigger']), env, exec: io?.exec, fetchImpl: io?.fetchImpl, readGhCliToken: io?.readGhCliToken
      })
      const ciFailed = (result.failedCi?.length ?? 0) > 0
      stdout(parsed.values.json ? JSON.stringify(result, null, 2) : `PR #${result.pr} (${stripControlChars(result.repository)} @ ${result.headSha.slice(0, 7)}) -> ${result.status}${ciFailed ? ` [CI FAILED: ${stripControlChars(result.failedCi!.join(', '))}]` : ''}${result.circuitBreakerTriggered ? ' [2-ROUND CIRCUIT BREAKER]' : ''} (${result.elapsedSec}s)`)
      return result.status === 'CHANGES_REQUESTED' || result.status === 'TIMEOUT' || ciFailed ? 1 : 0
    }

    if (argv[0] === 'init') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('init'))
        return 0
      }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: false,
          strict: true,
          options: {
            repo: { type: 'string' },
            'main-branch': { type: 'string' },
            'dev-branch': { type: 'string' },
            'account-type': { type: 'string' },
            eggy: { type: 'string' },
            reviewer: { type: 'string' },
            'reviewer-plan': { type: 'string' },
            'reviewer-drafts': { type: 'boolean' },
            'no-reviewer-drafts': { type: 'boolean' },
            'coderabbit-cli': { type: 'boolean' },
            'no-coderabbit-cli': { type: 'boolean' },
            overwrite: { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      const accountType = parsed.values['account-type']
        ? validateAccountTypeFlag(String(parsed.values['account-type']))
        : undefined
      const rawRevPlan = parsed.values['reviewer-plan']
        ? String(parsed.values['reviewer-plan']).trim().toLowerCase()
        : undefined
      if (rawRevPlan !== undefined && rawRevPlan !== 'free' && rawRevPlan !== 'pro') {
        throw new CliError("Invalid --reviewer-plan value. Expected 'free' or 'pro'.")
      }
      const result = await runInitWorkflow({
        cwd: io?.cwd,
        repo: parsed.values.repo as string | undefined,
        mainBranch: parsed.values['main-branch'] as string | undefined,
        devBranch: parsed.values['dev-branch'] as string | undefined,
        accountType,
        eggyApp: parsed.values.eggy as string | undefined,
        reviewer: parsed.values.reviewer as string | undefined,
        reviewerPlan: rawRevPlan as ReviewerPlan | undefined,
        reviewerDrafts: parsed.values['no-reviewer-drafts']
          ? false
          : parsed.values['reviewer-drafts']
            ? true
            : undefined,
        coderabbitCli: parsed.values['no-coderabbit-cli']
          ? false
          : parsed.values['coderabbit-cli']
            ? true
            : undefined,
        overwrite: Boolean(parsed.values.overwrite),
        dryRun: Boolean(parsed.values['dry-run']),
        timeoutMs: parsed.values['timeout-ms'] as string | undefined,
        env,
        exec: io?.exec,
        readGhCliToken: io?.readGhCliToken,
        log: parsed.values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
      })
      if (parsed.values.json) {
        stdout(JSON.stringify(result, null, 2))
        return 0
      }
      for (const w of result.warnings) stderr(`Warning: ${stripControlChars(w)}`)
      if (result.dryRun) {
        stdout(
          `🔍 Init Dry-Run — ${stripControlChars(result.repository)} (${result.ecosystem})`
        )
        stdout(`  Branch Flow  : ${stripControlChars(result.devBranch)} -> ${stripControlChars(result.mainBranch)}`)
        stdout(
          `  Files Planned: ${result.writtenFiles.length > 0 ? stripControlChars(result.writtenFiles.join(', ')) : 'none (existing files preserved; pass --overwrite to replace)'}`
        )
        return 0
      }
      stdout(
        `✅ Initialized Eggy governance on '${stripControlChars(result.repository)}' (${result.ecosystem}, ${result.writtenFiles.length} file(s) written)!`
      )
      if (result.writtenFiles.length > 0) {
        stdout(`  Files Written: ${stripControlChars(result.writtenFiles.join(', '))}`)
        stdout(
          '  Next Step    : Run `eggy task chore "adopt eggy governance"` -> `eggy push` to merge governance files into `' +
            stripControlChars(result.devBranch) +
            '`.'
        )
      }
      return 0
    }

    if (argv[0] === 'status') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('status'))
        return 0
      }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: false,
          strict: true,
          options: {
            repo: { type: 'string' },
            'dev-branch': { type: 'string' },
            offline: { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      const result = await runStatusWorkflow({
        cwd: io?.cwd,
        repo: parsed.values.repo as string | undefined,
        devBranch: parsed.values['dev-branch'] as string | undefined,
        offline: Boolean(parsed.values.offline),
        timeoutMs: parsed.values['timeout-ms'] as string | undefined,
        env,
        exec: io?.exec,
        readGhCliToken: io?.readGhCliToken
      })
      if (parsed.values.json) {
        stdout(JSON.stringify(result, null, 2))
        return 0
      }
      stdout(`Repository   : ${stripControlChars(result.repository || 'local-only')} (${result.ecosystem})`)
      stdout(
        `Branch       : ${stripControlChars(result.currentBranch)}${
          result.linkedIssueNumber
            ? ` (linked to Issue #${result.linkedIssueNumber}${result.linkedIssueTitle ? `: ${stripControlChars(result.linkedIssueTitle)}` : ''})`
            : ''
        }${result.baseBranch && result.baseBranch !== result.devBranch ? ` [base: ${stripControlChars(result.baseBranch)}]` : ''}`
      )
      stdout(
        `Working Tree : ${
          result.hasConflicts
            ? 'unresolved Git conflicts'
            : result.inProgressGitOperation
              ? `in-progress ${stripControlChars(result.inProgressGitOperation)}`
              : result.workingTreeClean
                ? 'clean'
                : 'uncommitted changes'
        }`
      )
      stdout(`Sync vs ${stripControlChars(result.devBranch)} : +${result.aheadOfDev} ahead / -${result.behindDev} behind`)
      if (result.stashCount > 0) {
        const parts = [`${result.stashCount} total`]
        if (result.conflictAutoStashCount > 0) {
          parts.push(`${result.conflictAutoStashCount} unapplied Eggy auto-stash`)
        }
        if (result.redundantStashCount > 0) {
          parts.push(`${result.redundantStashCount} redundant (safe to clean)`)
        }
        stdout(`Stashes      : ${parts.join(', ')} — run 'eggy stash list'`)
      }
      stdout(
        `Queue State  : ${
          result.devQueueLocked
            ? `locked by PR #${result.activeDevPrNumber}${result.activeDevPrTitle ? ` (${stripControlChars(result.activeDevPrTitle)})` : ''}`
            : 'unlocked'
        }`
      )
      if (result.parkedDepsPrCount > 0) {
        stdout(
          `Deps Pool    : ${result.parkedDepsPrCount} parked Draft PR(s) — run 'eggy deps' to review & promote`
        )
      }
      stdout(
        `Next Release : ${stripControlChars(result.nextCalculatedTag)} (latest: ${stripControlChars(result.latestTag || 'none')}, bump: ${stripControlChars(result.bumpType)}, ${result.commitsSinceLatestTag} commit(s))`
      )
      stdout(`Next Step    : ${stripControlChars(result.nextRecommendedCommand)}`)
      return 0
    }

    if (argv[0] === 'npm' || argv[0] === 'npmjs') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('npm'))
        return 0
      }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            package: { type: 'string' },
            repo: { type: 'string' },
            file: { type: 'string' },
            environment: { type: 'string' },
            env: { type: 'string' },
            registry: { type: 'string' },
            'staged-only': { type: 'boolean' },
            'no-bootstrap': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const pos0 = (parsed.positionals[0] || 'trust').trim().toLowerCase()
      const subaction = pos0 === 'setup' ? 'trust' : pos0
      if (!['trust', 'status', 'approve'].includes(subaction)) {
        throw new CliError(
          `Unknown 'eggy npm' subcommand '${stripControlChars(parsed.positionals[0] || '')}'. Expected: trust, status, or approve.`
        )
      }

      const envName =
        (parsed.values.environment as string | undefined) ??
        (parsed.values.env as string | undefined)

      if (subaction === 'status') {
        const result = await runNpmStatusWorkflow({
          cwd: io?.cwd,
          packageName: parsed.values.package as string | undefined,
          registry: parsed.values.registry as string | undefined,
          env,
          exec: io?.exec,
          fetchImpl: io?.fetchImpl
        })
        if (parsed.values.json) {
          stdout(JSON.stringify(result, null, 2))
          return 0
        }
        stdout(`📦 npmjs.com OIDC Status — ${stripControlChars(result.packageName)}`)
        stdout(`  Local Version    : ${result.localVersion ?? 'unknown'}`)
        stdout(
          `  Registry Latest  : ${result.packageExistsOnRegistry ? (result.latestPublishedVersion ?? 'published') : 'not published yet (404)'}`
        )
        stdout(
          `  Local npm CLI    : ${result.npmVersion ?? 'missing'}${result.npmTrustSupported ? ' (npm trust supported)' : ' (upgrade to >= 11.15.0)'}`
        )
        stdout(`  npm Account      : ${result.npmUser ? `@${stripControlChars(result.npmUser)}` : 'not logged in (run npm login)'}`)
        stdout(
          `  OIDC Direct Pub  : ${result.directPublishEnabled ? '✅ enabled (100% hands-free forever)' : '⚠ not enabled yet — run: eggy npm trust'}`
        )
        if (result.trustConfigs.length > 0) {
          for (const cfg of result.trustConfigs) {
            stdout(
              `  Trusted Policy   : ${cfg.type} ${cfg.repository ?? '?'} / ${cfg.file ?? '?'}${cfg.environment ? ` [env: ${cfg.environment}]` : ''} (${cfg.permissions.join(', ') || 'none'})`
            )
          }
        }
        if (result.stagedEntries.length > 0) {
          stdout(`  Pending Staged   : ${result.stagedEntries.length} release(s) — run 'eggy npm approve'`)
        }
        return 0
      }

      if (subaction === 'approve') {
        const result = await runNpmApproveWorkflow({
          cwd: io?.cwd,
          packageName: parsed.values.package as string | undefined,
          stageId: parsed.positionals[1],
          registry: parsed.values.registry as string | undefined,
          dryRun: Boolean(parsed.values['dry-run']),
          env,
          exec: io?.exec,
          interactiveExec: io?.interactiveExec,
          log: parsed.values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
        })
        if (parsed.values.json) {
          stdout(JSON.stringify(result, null, 2))
          return 0
        }
        if (result.status === 'none-pending') {
          stdout(`✅ No pending staged npm releases found for ${stripControlChars(result.packageName)}.`)
        } else if (result.status === 'dry-run') {
          stdout(
            `🔍 npm Approve Dry-Run — would approve ${result.approvedStageIds.length} staged release(s): ${result.approvedStageIds.join(', ')}`
          )
        } else {
          stdout(
            `✅ Approved ${result.approvedStageIds.length} staged npm release(s) for ${stripControlChars(result.packageName)}: ${result.approvedStageIds.join(', ')}`
          )
        }
        return 0
      }

      const result = await runNpmTrustWorkflow({
        cwd: io?.cwd,
        packageName: parsed.values.package as string | undefined,
        repo: parsed.values.repo as string | undefined,
        workflowFile: parsed.values.file as string | undefined,
        environment: envName,
        registry: parsed.values.registry as string | undefined,
        stagedOnly: Boolean(parsed.values['staged-only']),
        bootstrap: !parsed.values['no-bootstrap'],
        dryRun: Boolean(parsed.values['dry-run']),
        isInteractiveTty: io?.isInteractiveTty,
        env,
        exec: io?.exec,
        interactiveExec: io?.interactiveExec,
        fetchImpl: io?.fetchImpl,
        log: parsed.values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
      })
      if (parsed.values.json) {
        stdout(JSON.stringify(result, null, 2))
        return 0
      }
      if (result.status === 'dry-run') {
        stdout(
          `🔍 npm OIDC Trust Dry-Run — ${stripControlChars(result.packageName)} <-> ${stripControlChars(result.repository)} (${stripControlChars(result.workflowFile)})`
        )
        if (result.bootstrappedInitialPublish) {
          stdout('  Bootstrap Publish: would run 1-time initial `npm publish --access public` (package is currently 404)')
        }
        if (result.revokedTrustIds.length > 0) {
          stdout(`  Revoke Stale IDs : ${result.revokedTrustIds.join(', ')}`)
        }
        stdout(`  Command          : npm ${result.plannedTrustArgs.join(' ')}`)
        return 0
      }
      if (result.status === 'already-trusted') {
        stdout(
          `✅ ${stripControlChars(result.packageName)} is already configured for tokenless GitHub Actions OIDC publishing (${stripControlChars(result.repository)} / ${stripControlChars(result.workflowFile)}).`
        )
        return 0
      }
      stdout(
        `✅ Linked ${stripControlChars(result.packageName)} <-> ${stripControlChars(result.repository)} (${stripControlChars(result.workflowFile)}) for ${result.allowPublish ? '100% hands-free direct OIDC publishing forever' : 'staged OIDC publishing'}!`
      )
      if (result.bootstrappedInitialPublish) {
        stdout('  Bootstrap        : Published initial baseline tarball so npmjs.com could attach OIDC trust.')
      }
      if (result.revokedTrustIds.length > 0) {
        stdout(`  Upgraded Policy  : Replaced previous trust config (${result.revokedTrustIds.join(', ')}).`)
      }
      stdout(
        '  Next Releases    : Every `eggy production` release will publish automatically with the green Sigstore Provenance badge (zero NPM_TOKEN, zero manual /access clicks).'
      )
      return 0
    }

    if (argv[0] === 'deps' || argv[0] === 'dependabot') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('deps'))
        return 0
      }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            all: { type: 'boolean' },
            pool: { type: 'boolean' },
            'no-wait': { type: 'boolean' },
            'no-local-verify': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            cwd: { type: 'string', short: 'C' },
            repo: { type: 'string' },
            'dev-branch': { type: 'string' },
            'timeout-ms': { type: 'string' },
            'poll-timeout-ms': { type: 'string' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      let subaction: DepsSubaction = 'status'
      const prNumbers: number[] = []
      let explicitAction = false
      for (const pos of parsed.positionals) {
        const clean = pos.trim().toLowerCase()
        if (clean === 'status' || clean === 'list') {
          subaction = 'status'
          explicitAction = true
        } else if (clean === 'init-pool' || clean === 'init') {
          subaction = 'init-pool'
          explicitAction = true
        } else if (clean === 'rebase') {
          subaction = 'rebase'
          explicitAction = true
        } else if (clean === 'pool' || clean === 'merge-pool') {
          subaction = 'pool'
          explicitAction = true
        } else if (clean === 'check' || clean === 'verify') {
          subaction = 'check'
          explicitAction = true
        } else if (clean === 'promote' || clean === 'merge') {
          subaction = 'promote'
          explicitAction = true
        } else if (/^\d+$/.test(clean)) {
          const n = Number.parseInt(clean, 10)
          if (!Number.isSafeInteger(n) || n < 1) {
            throw new CliError(`Invalid PR number '${pos}'.`)
          }
          prNumbers.push(n)
          if (!explicitAction && subaction === 'status') subaction = 'promote'
        } else {
          throw new CliError(
            `Unknown 'eggy ${argv[0]}' argument '${stripControlChars(pos)}'. Expected status, init-pool, rebase, pool, check, promote, or a PR number.`
          )
        }
      }
      if (parsed.values.all && !explicitAction && subaction === 'status') {
        subaction = 'promote'
      }

      const effectiveDepsCwd =
        typeof parsed.values.cwd === 'string' && parsed.values.cwd.trim()
          ? resolve(io?.cwd ?? process.cwd(), parsed.values.cwd.trim())
          : io?.cwd
      const result = await runDepsWorkflow({
        action: subaction,
        prNumbers,
        all: Boolean(parsed.values.all),
        pool: Boolean(parsed.values.pool),
        dryRun: Boolean(parsed.values['dry-run']),
        noWait: Boolean(parsed.values['no-wait']),
        noLocalVerify: Boolean(parsed.values['no-local-verify']),
        cwd: effectiveDepsCwd,
        repo: parsed.values.repo as string | undefined,
        devBranch: parsed.values['dev-branch'] as string | undefined,
        timeoutMs: parsed.values['timeout-ms'] as string | undefined,
        pollTimeoutMs: parsed.values['poll-timeout-ms'] as string | undefined,
        env,
        exec: io?.exec,
        readGhCliToken: io?.readGhCliToken,
        log: parsed.values.json ? () => {} : (line) => stderr(`→ ${line}`)
      })

      if (parsed.values.json) {
        stdout(JSON.stringify(result, null, 2))
        return 0
      }

      stdout(
        `📦 Eggy Deps Pool — ${stripControlChars(result.repository)} (${stripControlChars(result.devBranch)})`
      )
      if (result.poolBranchStatus) {
        const ps = result.poolBranchStatus
        stdout(
          `  Pool Branch  : ${stripControlChars(ps.branch)} (${ps.exists ? `+${ps.aheadOfDev} ahead / -${ps.behindDev} behind ${stripControlChars(result.devBranch)}` : 'not initialized'}${ps.issueNumber ? `, Issue #${ps.issueNumber}` : ''})`
        )
      }
      if (result.prs.length === 0) {
        stdout('  No open trusted dependency bot PRs found.')
      } else {
        for (const pr of result.prs) {
          const flags = [
            pr.draft ? 'draft' : 'ready',
            pr.needsRetarget ? `base:${pr.baseRef} [NEEDS RETARGET -> ${result.devBranch}]` : `base:${pr.baseRef}`,
            `checks:${pr.checkSummary}`
          ].join(', ')
          stdout(`  #${pr.number} ${stripControlChars(pr.title)} (${flags})`)
        }
      }
      if (result.processed.length > 0) {
        stdout('')
        for (const item of result.processed) {
          stdout(
            `  ✓ #${item.number} [${item.action}] ${stripControlChars(item.title)}${item.mergedSha ? ` -> ${item.mergedSha.slice(0, 7)}` : ''}`
          )
        }
      } else if (subaction === 'status') {
        stdout('')
        stdout("  Run 'eggy deps promote <pr>' or 'eggy deps promote --all' to promote & merge.")
      }
      if (Array.isArray(result.warnings) && result.warnings.length > 0) {
        stdout('')
        for (const warning of result.warnings) {
          stdout(`  ⚠ ${stripControlChars(warning)}`)
        }
      }
      return 0
    }

    if (argv[0] === 'sync') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('sync'))
        return 0
      }
      const normalizedSyncArgs: string[] = []
      for (let i = 0; i < rest.length; i += 1) {
        const arg = rest[i]!
        if (arg === '--resolve') {
          const next = rest[i + 1]
          if (next && !next.startsWith('-')) {
            normalizedSyncArgs.push(`--resolve=${next}`)
            i += 1
          } else {
            normalizedSyncArgs.push('--resolve=auto')
          }
          continue
        }
        normalizedSyncArgs.push(arg)
      }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: normalizedSyncArgs,
          allowPositionals: false,
          strict: true,
          options: {
            'dev-branch': { type: 'string' },
            carry: { type: 'boolean' },
            'no-carry': { type: 'boolean' },
            clean: { type: 'boolean' },
            resolve: { type: 'string' },
            'prune-remote': { type: 'boolean' },
            'no-prune-remote': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      if (parsed.values.carry && parsed.values['no-carry']) {
        throw new CliError('Cannot specify both --carry and --no-carry.')
      }
      if (parsed.values['prune-remote'] && parsed.values['no-prune-remote']) {
        throw new CliError('Cannot specify both --prune-remote and --no-prune-remote.')
      }
      let syncResolveOpt: boolean | 'auto' | 'ours' | 'theirs' = false
      if (parsed.values.resolve !== undefined) {
        const rawMode = String(parsed.values.resolve).trim().toLowerCase()
        if (rawMode !== 'auto' && rawMode !== 'ours' && rawMode !== 'theirs') {
          throw new CliError(
            `Invalid --resolve mode '${parsed.values.resolve}'. Expected 'auto', 'ours', or 'theirs'.`
          )
        }
        syncResolveOpt = rawMode
      }
      const result = await runSyncWorkflow({
        cwd: io?.cwd,
        devBranch: parsed.values['dev-branch'] as string | undefined,
        carry: parsed.values['no-carry'] ? false : true,
        clean: Boolean(parsed.values.clean),
        resolve: syncResolveOpt,
        pruneRemote: parsed.values['no-prune-remote'] ? false : true,
        dryRun: Boolean(parsed.values['dry-run']),
        env,
        exec: io?.exec,
        readGhCliToken: io?.readGhCliToken,
        log: parsed.values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
      })
      if (parsed.values.json) {
        stdout(JSON.stringify(result, null, 2))
        return 0
      }
      for (const w of result.warnings) stderr(`Warning: ${stripControlChars(w)}`)
      if (result.dryRun) {
        stdout(
          `🔍 Sync Dry-Run — active='${stripControlChars(result.currentBranch)}', target='${stripControlChars(result.devBranch)}' (${result.stashed ? `will stash${result.stashRestored ? ' & carry' : ''}` : 'clean working tree'})`
        )
        return 0
      }
      const prunedRemoteCount = result.deletedRemoteBranches?.length ?? 0
      const prunedStashCount = result.prunedRedundantStashes ?? 0
      stdout(
        `✅ Synced '${stripControlChars(result.devBranch)}' (${result.devSha.slice(0, 7)}) and pruned ${result.deletedLocalBranches.length} merged local branch(es)${prunedRemoteCount > 0 ? ` + ${prunedRemoteCount} stale remote branch(es)` : ''}${prunedStashCount > 0 ? ` + ${prunedStashCount} redundant stash(es)` : ''}!`
      )
      for (const preserved of result.preservedLocalBranches) {
        stdout(
          `  Preserved    : ${stripControlChars(preserved.branch)} (${stripControlChars(preserved.reason)})`
        )
      }
      if (result.stashed) {
        stdout(
          result.stashRestored
            ? '  Working Tree : Uncommitted changes carried cleanly.'
            : "  Working Tree : Uncommitted changes kept in stash (restore via 'git stash pop')."
        )
      }
      return 0
    }

    if (argv[0] === 'stash' || argv[0] === 'stashes') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('stash'))
        return 0
      }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            stash: { type: 'string' },
            'eggy-only': { type: 'boolean' },
            force: { type: 'boolean', short: 'f' },
            scope: { type: 'string', short: 's' },
            breaking: { type: 'boolean', short: 'b' },
            repo: { type: 'string' },
            'dev-branch': { type: 'string' },
            'dry-run': { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      const pos = parsed.positionals
      const firstPos = (pos[0] ?? 'list').trim().toLowerCase()
      const validActions: readonly StashSubcommand[] = [
        'list',
        'show',
        'clean',
        'apply',
        'pop',
        'drop',
        'branch'
      ]
      if (!validActions.includes(firstPos as StashSubcommand)) {
        throw new CliError(
          `Unknown 'eggy stash' action '${stripControlChars(firstPos)}'. Expected one of: ${validActions.join(', ')}.`
        )
      }
      const action = firstPos as StashSubcommand
      const isTty = io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
      let ownedStashPrompter: Prompter | null = null
      const activeStashPrompter =
        parsed.values.json || !isTty
          ? undefined
          : io?.prompter ??
            (() => {
              ownedStashPrompter = createReadlinePrompter()
              return ownedStashPrompter
            })()
      try {
        const result = await runStashWorkflow({
          cwd: io?.cwd,
          action,
          selector:
            action === 'branch'
              ? (parsed.values.stash as string | undefined)
              : (pos[1] ?? (parsed.values.stash as string | undefined)),
          eggyOnly: Boolean(parsed.values['eggy-only']),
          force: Boolean(parsed.values.force),
          taskType: action === 'branch' ? pos[1] : undefined,
          taskTitle: action === 'branch' ? pos.slice(2).join(' ').trim() || undefined : undefined,
          scope: parsed.values.scope as string | undefined,
          breaking: Boolean(parsed.values.breaking),
          repo: parsed.values.repo as string | undefined,
          devBranch: parsed.values['dev-branch'] as string | undefined,
          dryRun: Boolean(parsed.values['dry-run']),
          prompter: activeStashPrompter,
          isInteractiveTty: isTty,
          env,
          exec: io?.exec,
          readGhCliToken: io?.readGhCliToken,
          log: parsed.values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
        })
        if (parsed.values.json) {
          stdout(JSON.stringify(result, null, 2))
          return 0
        }
        for (const w of result.warnings) stderr(`Warning: ${stripControlChars(w)}`)
        if (action === 'list') {
          if (result.stashes.length === 0) {
            stdout('✅ Local stash list is completely clean (0 stashes).')
            return 0
          }
          stdout(
            `Found ${result.summary.stashCount} stash(es) (${result.summary.conflictAutoStashCount} Eggy conflict/auto, ${result.summary.parkedAutoStashCount} parked --no-carry, ${result.summary.manualStashCount} manual, ${result.summary.redundantStashCount} redundant):`
          )
          for (const s of result.stashes) {
            const tag = s.redundant
              ? `[REDUNDANT in ${stripControlChars(s.redundantIn ?? 'origin/dev')}]`
              : s.originKind === 'eggy-conflict' || s.originKind === 'eggy-auto'
                ? '[EGGY-CONFLICT]'
                : s.originKind === 'eggy-parked'
                  ? '[EGGY-PARKED]'
                  : '[MANUAL]'
            stdout(
              `  ${s.selector}  ${tag}  ${stripControlChars(s.subject)} (${s.changedFiles.length} file(s))`
            )
          }
          return 0
        }
        if (action === 'clean') {
          const count = result.pruned?.length ?? 0
          stdout(
            parsed.values['dry-run']
              ? `🔍 Stash Clean Dry-Run — ${count} redundant stash(es) eligible for safe removal; ${result.summary.stashCount} non-redundant stash(es) protected.`
              : `✅ Pruned ${count} mathematically redundant stash(es); ${result.summary.stashCount} remaining.`
          )
          return 0
        }
        if (action === 'show') {
          if (result.diffOutput?.trim()) {
            stdout(result.diffOutput.trimEnd())
          }
          if (result.untrackedFiles && result.untrackedFiles.length > 0) {
            stdout('')
            stdout(`Untracked files in stash (${result.untrackedFiles.length}):`)
            for (const f of result.untrackedFiles) stdout(`  + ${stripControlChars(f)}`)
          }
          return 0
        }
        if (action === 'apply' || action === 'pop') {
          stdout(
            `✅ ${action === 'pop' ? 'Popped' : 'Applied'} '${result.selected?.selector ?? 'stash@{0}'}' onto '${stripControlChars(result.currentBranch)}'.`
          )
          return 0
        }
        if (action === 'drop') {
          stdout(`✅ Dropped '${result.selected?.selector ?? 'stash@{0}'}' (OID-verified).`)
          return 0
        }
        stdout(
          `✅ Promoted '${result.selected?.selector ?? 'stash@{0}'}' onto governed branch '${stripControlChars(result.currentBranch)}'${result.taskResult ? ` (Issue #${result.taskResult.issue.number})` : ''}!`
        )
        return 0
      } finally {
        ;(ownedStashPrompter as Prompter | null)?.close()
      }
    }

    if (argv[0] === 'rollback') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('rollback'))
        return 0
      }
      for (const arg of rest) {
        if (arg === '--password' || arg.startsWith('--password=')) {
          throw new CliError(
            "Flag '--password' is strictly forbidden for security (exposes server credentials in process tables). Use Ed25519 SSH key authentication ('--coolify-ssh-key <path>' or '--coolify-generate-ssh-key')."
          )
        }
        for (const forbiddenSecretFlag of [
          '--tailscale-auth-key',
          '--coolify-token',
          '--coolify-api-token',
          '--cloudflare-tunnel-token',
          '--cloudflare-api-token',
          '--resend-api-key',
          '--npm-token',
          '--expo-token',
          '--dockerhub-token',
          '--ai-api-key',
          '--gemini-api-key',
          '--openai-api-key',
          '--anthropic-api-key'
        ]) {
          if (arg === forbiddenSecretFlag || arg.startsWith(`${forbiddenSecretFlag}=`)) {
            throw new CliError(
              `Flag '${forbiddenSecretFlag}' is strictly forbidden on the command line (exposes secrets in process tables and shell history). Pass secrets via environment variables (e.g. TAILSCALE_AUTH_KEY, COOLIFY_API_TOKEN, NPM_TOKEN, EXPO_TOKEN, DOCKERHUB_TOKEN) or interactive prompt.`
            )
          }
        }
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            repo: { type: 'string' },
            'revert-commit': { type: 'boolean' },
            'dry-run': { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      if (parsed.positionals.length > 1) {
        throw new CliError(`Unexpected extra argument '${parsed.positionals[1]}' on 'eggy rollback'.`)
      }
      const result = await runRollbackWorkflow({
        cwd: io?.cwd,
        repo: parsed.values.repo as string | undefined,
        targetTag: parsed.positionals[0],
        revertCommit: Boolean(parsed.values['revert-commit']),
        dryRun: Boolean(parsed.values['dry-run']),
        timeoutMs: parsed.values['timeout-ms'] as string | undefined,
        env,
        exec: io?.exec,
        readGhCliToken: io?.readGhCliToken,
        log: parsed.values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
      })
      if (parsed.values.json) {
        stdout(JSON.stringify(result, null, 2))
        return 0
      }
      if (result.dryRun) {
        stdout(
          `🔍 Rollback Dry-Run — ${stripControlChars(result.repository)}: revert '${stripControlChars(result.targetTag)}' (${result.targetCommitSha.slice(0, 7)}) on '${stripControlChars(result.rollbackBranch)}' -> next patch '${stripControlChars(result.nextRollbackTag)}'`
        )
        return 0
      }
      stdout(
        `✅ Prepared signed rollback branch '${stripControlChars(result.rollbackBranch)}' reverting '${stripControlChars(result.targetTag)}' -> next patch '${stripControlChars(result.nextRollbackTag)}' (Issue #${result.issue.number})!`
      )
      const rollbackCfg = loadRepoEggyPushConfig(io?.cwd ?? process.cwd())
      const hotfixStem = rollbackCfg.hotfixBranch || 'hotfix'
      const isHotfixRollbackBase =
        result.baseBranch === 'hotfix' ||
        result.baseBranch === hotfixStem ||
        result.baseBranch.startsWith('hotfix/') ||
        result.baseBranch.startsWith(`${hotfixStem}/`)
      stdout(
        `  Next Steps   : Run 'eggy push' to squash-merge into '${stripControlChars(result.baseBranch)}', then run 'eggy production${isHotfixRollbackBase ? ' --hotfix' : ''}' to ship '${stripControlChars(result.nextRollbackTag)}'.`
      )
      return 0
    }

    if (argv[0] === 'login') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('login'))
        return 0
      }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: false,
          strict: true,
          options: {
            url: { type: 'string' },
            'client-name': { type: 'string' },
            'no-browser': { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      const creds = await runEggyLoginWorkflow({
        platformUrl: parsed.values.url as string | undefined,
        clientName: parsed.values['client-name'] as string | undefined,
        noBrowser: Boolean(parsed.values['no-browser']),
        homeDirectory: io?.homeDirectory,
        env,
        fetchImpl: io?.fetchImpl,
        log: parsed.values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
      })
      if (parsed.values.json) {
        stdout(
          JSON.stringify(
            {
              authenticated: true,
              platformUrl: creds.platformUrl,
              accessTokenMasked: maskEggyAccessToken(creds.accessToken),
              expiresAt: creds.expiresAt,
              plan: creds.plan,
              user: creds.user,
              savedAt: creds.savedAt
            },
            null,
            2
          )
        )
        return 0
      }
      stdout(
        `✅ Authenticated with Eggy SaaS (${stripControlChars(creds.platformUrl)}) as @${stripControlChars(creds.user.username)} [${creds.plan.toUpperCase()} plan]!`
      )
      return 0
    }

    if (argv[0] === 'whoami') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('whoami'))
        return 0
      }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: false,
          strict: true,
          options: {
            offline: { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      const info = await runEggyWhoamiWorkflow({
        homeDirectory: io?.homeDirectory,
        env,
        fetchImpl: io?.fetchImpl,
        verifyOnline: !parsed.values.offline
      })
      if (parsed.values.json) {
        stdout(JSON.stringify(info, null, 2))
        return 0
      }
      if (!info.authenticated || !info.user) {
        if (info.expired) {
          stdout(
            `Eggy SaaS Cloud session expired${info.expiresAt ? ` (${stripControlChars(info.expiresAt)})` : ''}. Run \`eggy login\` to refresh your workstation session.`
          )
        } else {
          stdout('Not logged in to Eggy SaaS Cloud. Run `eggy login` to connect your workstation.')
        }
        return 0
      }
      stdout(
        `Logged in to ${stripControlChars(info.platformUrl || 'https://api.eggy.sh')} as @${stripControlChars(info.user.username)} (${stripControlChars(info.user.email)}) — Plan: ${(info.plan || 'free').toUpperCase()}${typeof info.workspacesCount === 'number' ? ` (${info.workspacesCount} workspace(s))` : ''}${info.expiresAt ? ` [expires ${stripControlChars(info.expiresAt)}]` : ''}`
      )
      return 0
    }

    if (argv[0] === 'logout') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('logout'))
        return 0
      }
      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: rest,
          allowPositionals: false,
          strict: true,
          options: {
            offline: { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      const isJson = Boolean(parsed.values.json)
      const logoutRes = await runEggyLogoutWorkflow({
        env,
        homeDirectory: io?.homeDirectory,
        fetchImpl: io?.fetchImpl,
        offline: Boolean(parsed.values.offline)
      })
      if (isJson) {
        stdout(JSON.stringify(logoutRes, null, 2))
      } else {
        stdout(
          logoutRes.cleared
            ? `✅ Logged out from Eggy SaaS Cloud${logoutRes.revokedOnline ? ' (server session revoked)' : ''}.`
            : 'Already logged out.'
        )
      }
      return 0
    }

    if (argv[0] === 'daemon') {
      const rest = argv.slice(1)
      if (rest.length === 0 || rest.includes('-h') || rest.includes('--help')) {
        stdout(getTopicHelp('daemon'))
        return 0
      }
      let parsedDaemonArgs: ReturnType<typeof parseArgs>
      try {
        parsedDaemonArgs = parseArgs({
          args: rest,
          allowPositionals: true,
          strict: true,
          options: {
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }
      const isJson = Boolean(parsedDaemonArgs.values.json)
      const cleanArgs = parsedDaemonArgs.positionals
      const action = (cleanArgs[0] || 'status').toLowerCase()
      if (
        ['start', 'stop', 'status', 'list', 'workspaces', 'run'].includes(action) &&
        cleanArgs.length > 1
      ) {
        throw new CliError(`Unexpected extra argument '${stripControlChars(cleanArgs[1]!)}' on 'eggy daemon ${action}'.`)
      }
      if (['register', 'unregister'].includes(action) && cleanArgs.length > 2) {
        throw new CliError(`Unexpected extra argument '${stripControlChars(cleanArgs[2]!)}' on 'eggy daemon ${action}'.`)
      }

      if (action === 'run') {
        const handle = await runDaemonForegroundServer({
          homeDirectory: io?.homeDirectory,
          env,
          exec: io?.exec,
          fetchImpl: io?.fetchImpl
        })
        const shutdown = () => {
          void handle.close().then(() => process.exit(0))
        }
        process.once('SIGTERM', shutdown)
        process.once('SIGINT', shutdown)
        await new Promise(() => {})
        return 0
      }

      if (action === 'start') {
        const health = await spawnDetachedLocalDaemon({
          homeDirectory: io?.homeDirectory,
          env,
          fetchImpl: io?.fetchImpl
        })
        if (isJson) stdout(JSON.stringify(health, null, 2))
        else stdout(`✅ Eggy background daemon running (PID ${health.pid}, loopback port ${health.port}, protocol v${health.protocolVersion}).`)
        return 0
      }

      if (action === 'stop') {
        const stopped = await stopLocalDaemon({
          homeDirectory: io?.homeDirectory,
          env,
          fetchImpl: io?.fetchImpl,
          exec: io?.exec
        })
        if (isJson) stdout(JSON.stringify({ stopped }, null, 2))
        else stdout(stopped ? '✅ Eggy background daemon stopped.' : 'Eggy background daemon is not running.')
        return 0
      }

      if (action === 'status') {
        const status = await queryLocalDaemonStatus({
          homeDirectory: io?.homeDirectory,
          env,
          fetchImpl: io?.fetchImpl
        })
        if (isJson) stdout(JSON.stringify(status, null, 2))
        else if (!status.running || !status.health) stdout('Eggy background daemon is stopped. Run `eggy daemon start` to launch.')
        else stdout(`Eggy background daemon running (PID ${status.health.pid}, port ${status.health.port}, ${status.health.workspacesCount} workspace(s), state: ${status.health.trayState}).`)
        return 0
      }

      if (action === 'list' || action === 'workspaces') {
        const paths = readRegisteredWorkspacePaths(env, io?.homeDirectory)
        const workspaces = paths.map((p) => {
          const snap = inspectWorkspaceTelemetry(p, io?.exec, env)
          return (
            snap ?? {
              path: p,
              repository: null,
              currentBranch: 'missing',
              devBranch: 'dev',
              workingTreeClean: true,
              aheadOfDev: 0,
              behindDev: 0,
              lastCheckedAt: new Date().toISOString()
            }
          )
        })
        if (isJson) {
          stdout(JSON.stringify({ count: workspaces.length, workspaces }, null, 2))
          return 0
        }
        if (workspaces.length === 0) {
          stdout('No workspaces registered with Eggy daemon. Run `eggy daemon register .` inside a repository.')
          return 0
        }
        stdout(`Registered Workspaces (${workspaces.length}):`)
        for (const ws of workspaces) {
          stdout(
            `  • ${stripControlChars(ws.path)}${ws.repository ? ` (${stripControlChars(ws.repository)})` : ''} — branch: ${stripControlChars(ws.currentBranch)} (${ws.workingTreeClean ? 'clean' : 'dirty'}, +${ws.aheadOfDev}/-${ws.behindDev} vs ${stripControlChars(ws.devBranch)})`
          )
        }
        return 0
      }

      if (action === 'register') {
        const target = cleanArgs[1] || io?.cwd || process.cwd()
        const path = registerWorkspacePath(target, {
          env,
          homeDirectory: io?.homeDirectory,
          exec: io?.exec
        })
        if (isJson) stdout(JSON.stringify({ ok: true, path }, null, 2))
        else stdout(`✅ Registered workspace '${stripControlChars(path)}' with Eggy background daemon.`)
        return 0
      }

      if (action === 'unregister') {
        const target = cleanArgs[1] || io?.cwd || process.cwd()
        const removed = unregisterWorkspacePath(target, {
          env,
          homeDirectory: io?.homeDirectory
        })
        if (isJson) stdout(JSON.stringify({ ok: removed }, null, 2))
        else stdout(removed ? '✅ Unregistered workspace.' : 'Workspace was not registered.')
        return 0
      }

      throw new CliError(`Unknown daemon action '${stripControlChars(action)}'. Expected start, stop, status, list, register, unregister, or run.`)
    }

    const CLOUD_PARITY_ALIAS_MAP: Readonly<Record<string, string>> = {
      spaces: 'spaces',
      workspaces: 'spaces',
      org: 'org',
      orgs: 'org',
      organization: 'org',
      team: 'team',
      teams: 'team',
      repo: 'repo',
      repos: 'repo',
      repository: 'repo',
      graph: 'graph',
      'git-graph': 'graph',
      integrations: 'integrations',
      integration: 'integrations',
      config: 'config',
      cfg: 'config',
      policy: 'config',
      monitoring: 'monitoring',
      monit: 'monitoring',
      audit: 'audit',
      audits: 'audit',
      logs: 'audit',
      notifications: 'notifications',
      notif: 'notifications',
      chat: 'chat',
      ai: 'chat',
      assistant: 'chat',
      profile: 'profile',
      account: 'profile',
      billing: 'billing',
      plan: 'billing',
      device: 'device',
      devices: 'device'
    }
    const cloudCanonical = CLOUD_PARITY_ALIAS_MAP[String(argv[0] ?? '').trim().toLowerCase()]
    if (cloudCanonical) {
      return await runCloudParityCommand(cloudCanonical, argv.slice(1), {
        stdout,
        stderr,
        env,
        cwd: io?.cwd,
        homeDirectory: io?.homeDirectory,
        exec: io?.exec,
        prompter: io?.prompter,
        isInteractiveTty: io?.isInteractiveTty,
        fetchImpl: io?.fetchImpl
      })
    }

    const candidateTaskConfig = resolveCandidateTaskConfig(io?.cwd)
    const candidateTaskTypes = candidateTaskConfig.allowedTypes

    if (argv[0] === 'task') {
      const rest = argv.slice(1)
      if (rest.includes('-h') || rest.includes('--help')) {
        stdout(TASK_HELP.trimEnd())
        return 0
      }

      // Normalize `--release vX.Y.Z` / `--release release/vX.Y.Z` / `--release=vX.Y.Z` into `--release-branch <val>`
      const candidateReleaseStem = candidateTaskConfig.releaseBranch || 'release'
      const escapedRelStem = candidateReleaseStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const inlineReleaseValRe = new RegExp(
        `^(?:release/v|${escapedRelStem}/v|v?\\d+\\.\\d+\\.\\d+)`
      )
      const normalizedTaskArgs: string[] = []
      for (let i = 0; i < rest.length; i += 1) {
        const arg = rest[i]!
        if (arg.startsWith('--release=')) {
          normalizedTaskArgs.push('--release-branch', arg.slice('--release='.length))
          continue
        }
        if (
          arg === '--release' &&
          i + 1 < rest.length &&
          inlineReleaseValRe.test(rest[i + 1]!)
        ) {
          normalizedTaskArgs.push('--release-branch', rest[i + 1]!)
          i += 1
          continue
        }
        normalizedTaskArgs.push(arg)
      }

      let parsed: ReturnType<typeof parseArgs>
      try {
        parsed = parseArgs({
          args: normalizedTaskArgs,
          allowPositionals: true,
          strict: true,
          options: {
            scope: { type: 'string', short: 's' },
            breaking: { type: 'boolean', short: 'b' },
            hotfix: { type: 'boolean' },
            release: { type: 'boolean' },
            'release-branch': { type: 'string' },
            'cherry-pick': { type: 'string' },
            carry: { type: 'boolean' },
            'no-carry': { type: 'boolean' },
            'pop-stash': { type: 'boolean' },
            offline: { type: 'boolean' },
            desc: { type: 'string', short: 'd' },
            description: { type: 'string' },
            'desc-file': { type: 'string' },
            repo: { type: 'string' },
            'dev-branch': { type: 'string' },
            'dry-run': { type: 'boolean' },
            'timeout-ms': { type: 'string' },
            yes: { type: 'boolean', short: 'y' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' }
          }
        })
      } catch (err) {
        throw new CliError(err instanceof Error ? err.message : String(err))
      }

      const { values, positionals } = parsed
      if (values.desc !== undefined && values.description !== undefined) {
        throw new CliError('Cannot specify both --desc and --description.')
      }
      if ((values.carry || values['pop-stash']) && values['no-carry']) {
        throw new CliError('Cannot specify both --carry and --no-carry.')
      }

      const isTty = io?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)
      const canPrompt = Boolean(!values.yes && (io?.prompter || (isTty && !values.json)))

      if (positionals.length > 2) {
        throw new CliError(
          `Unexpected extra argument '${positionals[2]}'. Wrap multi-word task titles in quotes, e.g. 'eggy task ${positionals[0]} "${positionals.slice(1).join(' ')}"'.`
        )
      }

      let resolvedTaskType = ''
      let resolvedTaskTitle = ''
      let resolvedScope = values.scope as string | undefined
      let resolvedBreaking = Boolean(values.breaking)
      let resolvedHotfix = Boolean(values.hotfix)
      let resolvedReleaseFlag = Boolean(values.release)
      const explicitReleaseBranch = values['release-branch'] as string | undefined
      let resolvedDesc =
        (values.desc as string | undefined) ?? (values.description as string | undefined)
      let parsedFromSingleHeaderArg = false

      let ownedPrompter: Prompter | null = null
      try {
        const getPrompter = (): Prompter => {
          if (io?.prompter) return io.prompter
          if (!ownedPrompter) {
            ownedPrompter = createReadlinePrompter()
          }
          return ownedPrompter
        }

        if (positionals.length === 0) {
          if (!canPrompt) {
            throw new CliError(
              `Missing task type and title. Usage: eggy task <commit-convention> "<task-title>" [--desc "<description>"] (or run 'eggy task' interactively). Allowed types: ${candidateTaskTypes.join(', ')}.`
            )
          }
          const interactiveMenu = buildInteractiveTaskChoices(candidateTaskTypes, {
            devBranch: (values['dev-branch'] as string | undefined) ?? candidateTaskConfig.devBranch,
            hotfixBranch: candidateTaskConfig.hotfixBranch
          })
          const preferredDefault =
            resolvedHotfix && interactiveMenu.choices.includes('fix --hotfix')
              ? 'fix --hotfix'
              : (resolvedReleaseFlag || explicitReleaseBranch !== undefined) &&
                  interactiveMenu.choices.includes('fix --release')
                ? 'fix --release'
                : interactiveMenu.defaultChoice

          const prompter = getPrompter()
          const selectedChoice = await prompter.askChoice({
            label: 'Select task type',
            choices: interactiveMenu.choices,
            defaultValue: preferredDefault,
            descriptions: interactiveMenu.descriptions,
            listStyle: true
          })
          const parsedChoice = parseInteractiveTaskChoice(selectedChoice)
          resolvedTaskType = parsedChoice.taskType
          if (parsedChoice.hotfix) resolvedHotfix = true
          if (parsedChoice.release) resolvedReleaseFlag = true
        } else if (
          positionals.length === 1 &&
          positionals[0]!.includes(':') &&
          parseTaskHeaderShorthand(positionals[0]!, candidateTaskTypes)
        ) {
          const parsedHeader = parseTaskHeaderShorthand(positionals[0]!, candidateTaskTypes)!
          resolvedTaskType = parsedHeader.taskType
          resolvedTaskTitle = parsedHeader.taskTitle
          if (parsedHeader.scope !== undefined) {
            if (
              resolvedScope !== undefined &&
              resolvedScope.trim() &&
              resolvedScope.trim().toLowerCase() !== parsedHeader.scope.toLowerCase()
            ) {
              throw new CliError(
                `Conflicting --scope '${resolvedScope.trim()}' and header scope '(${parsedHeader.scope})' in '${positionals[0]}'.`
              )
            }
            resolvedScope = resolvedScope !== undefined && resolvedScope.trim() ? resolvedScope : parsedHeader.scope
          }
          if (parsedHeader.breaking) {
            resolvedBreaking = true
          }
          parsedFromSingleHeaderArg = true
        } else {
          const parsedFirstArg = parseInteractiveTaskChoice(positionals[0]!)
          resolvedTaskType = parsedFirstArg.taskType
          if (parsedFirstArg.hotfix) resolvedHotfix = true
          if (parsedFirstArg.release) resolvedReleaseFlag = true

          if (!isSupportedTaskType(resolvedTaskType, candidateTaskTypes)) {
            throw new CliError(
              `Invalid task type '${positionals[0]}'. Allowed Conventional Commit task types: ${candidateTaskTypes.join(', ')}.`
            )
          }
        }

        if (positionals.length >= 2) {
          const stripped = stripRedundantTaskTitlePrefix({
            taskType: resolvedTaskType,
            taskTitle: positionals[1]!,
            scope: resolvedScope,
            breaking: resolvedBreaking,
            allowedTypes: candidateTaskTypes
          })
          resolvedTaskTitle = stripped.taskTitle
          resolvedScope = stripped.scope
          resolvedBreaking = stripped.breaking
        }

        if (resolvedHotfix && (resolvedReleaseFlag || explicitReleaseBranch !== undefined)) {
          throw new CliError('Cannot specify both --hotfix and --release on the same task.')
        }
        if (
          (resolvedHotfix || resolvedReleaseFlag || explicitReleaseBranch !== undefined) &&
          resolvedTaskType !== 'fix'
        ) {
          const targetFlag = resolvedHotfix ? 'hotfix' : 'release'
          throw new CliError(
            `Option '--${targetFlag}' is only available for 'eggy task fix' (every branch created from '${targetFlag}' must be a 'fix/...' branch). Run 'eggy task fix "<task-title>" --${targetFlag}' instead.`
          )
        }
        if (
          resolvedBreaking &&
          (resolvedHotfix || resolvedReleaseFlag || explicitReleaseBranch !== undefined)
        ) {
          const targetFlag = resolvedHotfix ? 'hotfix' : 'release'
          throw new CliError(
            `Breaking changes (--breaking) cannot target '${targetFlag}'; every branch created from '${targetFlag}' must be a non-breaking 'fix/...' branch.`
          )
        }

        if (positionals.length >= 2 || parsedFromSingleHeaderArg) {
          // Title already resolved from positional arguments
        } else if (canPrompt) {
          const prompter = getPrompter()
          if (resolvedScope === undefined) {
            const promptedScope = await prompter.askText({
              label: 'Scope',
              placeholder: 'optional, e.g. auth',
              validate: (rawScopeVal) => {
                const cleanScope = rawScopeVal.trim()
                if (!cleanScope) return ''
                validateTaskTitleAndScope({
                  taskType: resolvedTaskType,
                  taskTitle: 'valid sample title',
                  scope: cleanScope,
                  breaking: resolvedBreaking,
                  allowedTypes: candidateTaskTypes
                })
                return cleanScope
              }
            })
            if (promptedScope) {
              resolvedScope = promptedScope
            }
          }
          resolvedTaskTitle = await prompter.askText({
            label: 'Task title',
            required: true,
            validate: (val) => {
              validateTaskTitleAndScope({
                taskType: resolvedTaskType,
                taskTitle: val,
                scope: resolvedScope,
                breaking: resolvedBreaking,
                allowedTypes: candidateTaskTypes
              })
              return val.trim()
            }
          })
          if (resolvedDesc === undefined && values['desc-file'] === undefined) {
            const promptedDesc = await prompter.askText({
              label: 'Task description',
              placeholder: 'optional text or @./notes.md'
            })
            if (promptedDesc) {
              resolvedDesc = promptedDesc
            }
          }
        } else {
          throw new CliError(
            `Missing task title. Usage: eggy task ${resolvedTaskType} "<task-title>" [--scope <scope-name>] [--desc "<description>"]`
          )
        }
      } finally {
        ;(ownedPrompter as Prompter | null)?.close()
      }

      const releaseOption =
        explicitReleaseBranch !== undefined ? String(explicitReleaseBranch) : resolvedReleaseFlag

      let ownedCarryPrompter: Prompter | null = null
      const carryConflictPrompter =
        values.json || !isTty
          ? undefined
          : io?.prompter ??
            (() => {
              ownedCarryPrompter = createReadlinePrompter()
              return ownedCarryPrompter
            })()

      if ((values.carry || values['pop-stash']) && values['no-carry']) {
        throw new CliError('Cannot specify both --carry and --no-carry.')
      }
      let result: Awaited<ReturnType<typeof runTaskWorkflow>>
      try {
        result = await runTaskWorkflow({
          taskType: resolvedTaskType,
          taskTitle: resolvedTaskTitle,
          scope: resolvedScope,
          breaking: resolvedBreaking,
          hotfix: resolvedHotfix,
          release: releaseOption || undefined,
          releaseBranch: explicitReleaseBranch,
          cherryPick: values['cherry-pick'] as string | undefined,
          carryChanges: values['no-carry'] ? false : true,
          offline: Boolean(values.offline),
          dryRun: Boolean(values['dry-run']),
          description: resolvedDesc,
          descriptionFile: values['desc-file'] as string | undefined,
          cwd: io?.cwd,
          repo: values.repo as string | undefined,
          devBranch: values['dev-branch'] as string | undefined,
          timeoutMs: values['timeout-ms'] as string | undefined,
          prompter: carryConflictPrompter,
          isInteractiveTty: isTty && !values.json,
          env,
          exec: io?.exec,
          readGhCliToken: io?.readGhCliToken,
          log: values.json ? () => {} : (msg) => stderr(`→ ${msg}`)
        })
      } finally {
        ;(ownedCarryPrompter as Prompter | null)?.close()
      }

      if (values.json) {
        stdout(JSON.stringify(result, null, 2))
        return 0
      }

      if (result.warnings.length > 0) {
        for (const w of result.warnings) {
          stderr(`Warning: ${stripControlChars(w)}`)
        }
      }

      if (result.dryRun) {
        stdout('')
        stdout(
          `🔍 Task Dry-Run — ${stripControlChars(result.repository)} (${stripControlChars(result.baseBranch)} -> ${stripControlChars(result.branchName)})`
        )
        stdout(`  Issue Title  : ${stripControlChars(result.issueTitle)}`)
        stdout(`  Work Branch  : ${stripControlChars(result.branchName)}`)
        stdout(
          `  Base Target  : ${stripControlChars(result.baseBranch)} (${result.baseSource})`
        )
        if (result.descriptionSourceFile) {
          stdout(`  Desc File    : ${stripControlChars(result.descriptionSourceFile)}`)
        }
        stdout('  Strict Rules :')
        for (const rule of result.mandatoryTaskRules) {
          stdout(`    ${rule.number}. ${stripControlChars(rule.title)}`)
        }
        return 0
      }

      stdout('')
      stdout(
        `✅ Task branch '${stripControlChars(result.branchName)}' ready and checked out (from '${stripControlChars(result.baseBranch)}' @ ${result.devSha.slice(0, 7)})!`
      )
      stdout('')
      stdout(`  Repository   : ${stripControlChars(result.repository)}`)
      stdout(
        `  Base Target  : ${stripControlChars(result.baseBranch)} (${result.baseSource === 'hotfix' ? 'production hotfix' : result.baseSource === 'release' ? 'staging UAT release fix' : 'development integration'})`
      )
      stdout(
        result.offline
          ? `  Issue        : ${stripControlChars(result.issue.title)} (offline — auto-created on first online 'eggy push')`
          : `  Issue        : #${result.issue.number} — ${stripControlChars(result.issue.title)} (${stripControlChars(result.issue.htmlUrl)})`
      )
      stdout(`  Assigned To  : @${stripControlChars(result.assignedTo)}`)
      stdout(
        result.offline
          ? `  Work Branch  : ${stripControlChars(result.branchName)} (local offline branch, eggyBase=${stripControlChars(result.baseBranch)})`
          : `  Work Branch  : ${stripControlChars(result.branchName)} (linked to Issue #${result.issue.number}, tracking origin/${stripControlChars(result.branchName)})`
      )
      if (result.stashed && result.stashMessage) {
        stdout(
          result.stashCarried
            ? `  Auto-Stash   : Carried uncommitted changes onto '${stripControlChars(result.branchName)}' (--carry)`
            : `  Auto-Stash   : ${stripControlChars(result.stashMessage)} (restore anytime with 'git stash pop')`
        )
      }
      stdout(
        `  Pruned Local : ${result.deletedLocalBranches.length > 0 ? stripControlChars(result.deletedLocalBranches.join(', ')) : 'none'}`
      )
      if (result.preservedLocalBranches.length > 0) {
        for (const preserved of result.preservedLocalBranches) {
          stdout(
            `  Preserved    : ${stripControlChars(preserved.branch)} (${stripControlChars(preserved.reason)})`
          )
        }
      }
      stdout('')
      stdout('  Mandatory Rules (Strict Eggy Task DoD):')
      for (const rule of result.mandatoryTaskRules) {
        stdout(`    ${rule.number}. ${stripControlChars(rule.title)} — ${stripControlChars(rule.requirement)}`)
      }
      stdout('')
      stdout(
        `  Next step    : Implement your changes, satisfy all 5 mandatory rules, run 'eggy commit --check', and run 'eggy push' to squash-merge into '${stripControlChars(result.baseBranch)}'.`
      )
      return 0
    }

    if (isSupportedTaskType(argv[0], candidateTaskTypes)) {
      const legacyType = argv[0]!.trim().toLowerCase()
      throw new CliError(
        `Commit-convention tasks now use 'eggy task <type> "<task-title>"'. Run 'eggy task ${legacyType} "<task-title>"' (or run 'eggy task' interactively).`
      )
    }

    const safeUnknownCmd = stripControlChars(argv[0] ?? '').trim().slice(0, 80)
    const suggestedCmd = suggestClosestCliCommand(safeUnknownCmd)
    const suggestionHint = suggestedCmd ? ` Did you mean 'eggy ${suggestedCmd}'?` : ''
    throw new CliError(
      `Unknown command '${safeUnknownCmd}'.${suggestionHint} Run 'eggy --help' (or 'eggy task --help' for commit-convention tasks).`
    )
  } catch (err) {
    const message =
      err instanceof CliError
        ? err.message
        : `Unexpected error: ${err instanceof Error ? err.message : String(err)}`
    stderr(`Error: ${message}`)
    return err instanceof CliError ? err.exitCode : 1
  }
}

function isDirectExecution(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isDirectExecution()) {
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code
  })
}
