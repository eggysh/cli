/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFileSync, spawn } from 'node:child_process'
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readlinkSync,
  readSync,
  realpathSync,
  statSync
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import { readStoredEggyCloudCredentials } from './login.js'
import {
  validateMergerFeatureConfiguration,
  validateReviewerFeatureConfiguration,
  validateTesterFeatureConfiguration,
  type MergerFeatureConfiguration,
  type ReviewerFeatureConfiguration,
  type TesterFeatureConfiguration
} from '../features-preset.js'
import {
  checkRequiredCommands,
  defaultExecRunner,
  isRepositoryTrustedLocally,
  reinforceLocalBranchLocksAndTrustedHooks,
  validateGitRemoteUrl,
  type ExecRunner
} from '../git.js'
import type { AuthenticatedIdentity } from '../github.js'
import {
  extractVersionedBranchStemInput,
  parseRepoTarget,
  validateBranchNameInput
} from './create.js'
import {
  dropStashVerifiedByOid,
  findStashSelectorByOid,
  pruneRedundantStashes
} from '../branch-hygiene.js'
import {
  EGGY_REPLAYED_COMMIT_TRAILER,
  EGGY_ZERO_DIFF_RESOLVED_TRAILER,
  isSystemMainToDevSyncBranch,
  recordLocalSyncReplayShas,
  sanitizeReplayedCommitBody
} from '../sync-linear.js'

const CONFLICT_MARKER_RE = /^(?:<{7}(?:\s|$)|={7}\s*$|>{7}(?:\s|$))/m
const MAX_STAGED_FILE_BYTES = 50 * 1024 * 1024 // 50 MiB hard guard before git commit
const MAX_EGGY_CONFIG_BYTES = 65_536 // 64 KiB cap on .github/eggy.json
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const FORBIDDEN_SECRET_BASENAME_RE =
  /^(?:\.env[^/]*|[^/]+\.env|\.dev\.vars|master\.key|\.netrc|\.pypirc|\.git-credentials|\.htpasswd|kubeconfig|\.eggy-local-session\.enc|\.eggy-backoffice-staff\.json(?:\.[^/]+)?|\.eggy-platform-telemetry\.json|(?:credentials|auth)\.json|[^/]*(?:service-account|firebase-adminsdk)[^/]*\.json|[^/]*\.(?:pem|key|p8|p12|pfx|keystore|jks|kdbx|ovpn|ppk|tfstate)|[^/]*\.tfstate\.backup|id_(?:rsa|dsa|ed25519|ed25519_sk|ecdsa|ecdsa_sk))$/i
const ALLOWED_ENV_TEMPLATE_BASENAME_RE =
  /^(?:\.env(?:[._-][^/]+)?|[^/]+\.env)\.(?:example|sample|template)$/i

function parseEnvScalarValue(raw: string | undefined): string {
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
  const hashIdx = trimmed.indexOf('#')
  return hashIdx >= 0 ? trimmed.slice(0, hashIdx).trim() : trimmed
}

function normPathSep(filePath: string): string {
  return process.platform === 'win32' ? filePath.replace(/\\/g, '/') : filePath
}

function resolveRealWithTail(targetPath: string): string {
  let cur = resolve(targetPath)
  const tail: string[] = []
  while (!existsSync(cur)) {
    const parent = dirname(cur)
    if (parent === cur) break
    tail.unshift(basename(cur))
    cur = parent
  }
  const realBase = existsSync(cur) ? realpathSync(cur) : cur
  return tail.length > 0 ? join(realBase, ...tail) : realBase
}

function collectConfiguredStaffStoreRelPaths(
  repoRoot: string,
  env: Record<string, string | undefined> = process.env
): string[] {
  const relPaths = new Set<string>()
  let realRoot: string
  try {
    realRoot = resolveRealWithTail(repoRoot)
  } catch (err) {
    const detail = err instanceof Error ? ` (${err.message})` : ''
    throw new CliError(
      `Security check failed: unable to canonicalize repository root '${repoRoot}'${detail}.`
    )
  }
  const decodeOddBackslashEscapedDollars = (rawVal: string): string => {
    let out = ''
    for (let i = 0; i < rawVal.length; i += 1) {
      if (rawVal[i] === '$') {
        let bs = 0
        while (i - 1 - bs >= 0 && rawVal[i - 1 - bs] === '\\') bs += 1
        if (bs % 2 === 1) {
          out = `${out.slice(0, -1)}$`
          continue
        }
      }
      out += rawVal[i]
    }
    return out
  }
  const parseDotEnvStorePathScalar = (rawValue: string, envFilePath: string): string => {
    const trimmed = String(rawValue || '').trim()
    if (!trimmed) return ''
    if (trimmed[0] === '`') {
      throw new CliError(
        `Security check failed: '${envFilePath}' BACKOFFICE_STAFF_STORE_PATH must not use backtick quotes; configure a plain, single-quoted, or double-quoted literal path.`
      )
    }
    if (trimmed[0] === '"') {
      let end = -1
      for (let i = 1; i < trimmed.length; i += 1) {
        if (trimmed[i] === '\\') {
          i += 1
          continue
        }
        if (trimmed[i] === '"') {
          end = i
          break
        }
      }
      if (end > 0) {
        const rest = trimmed.slice(end + 1).trim()
        if (!rest || rest.startsWith('#')) {
          const inner = trimmed.slice(1, end)
          let out = ''
          for (let i = 0; i < inner.length; i += 1) {
            if (inner[i] === '$') {
              throw new CliError(
                `Security check failed: '${envFilePath}' BACKOFFICE_STAFF_STORE_PATH must not contain unescaped '$' variable expansion; configure a literal path or escape '\\$'.`
              )
            }
            if (inner[i] === '\\' && i + 1 < inner.length) {
              const nxt = inner[i + 1]
              if (nxt === '$') {
                out += '$'
                i += 1
                continue
              }
              if (nxt === 'n' || nxt === 'r') {
                throw new CliError(
                  `Security check failed: '${envFilePath}' BACKOFFICE_STAFF_STORE_PATH must not contain newline or carriage-return escape sequences.`
                )
              }
              out += `\\${nxt}`
              i += 1
              continue
            }
            out += inner[i]
          }
          return out.trim()
        }
      }
    }
    const parsed = parseEnvScalarValue(rawValue)
    if (!parsed) return ''
    let out = ''
    for (let i = 0; i < parsed.length; i += 1) {
      if (parsed[i] === '$') {
        let bs = 0
        while (i - 1 - bs >= 0 && parsed[i - 1 - bs] === '\\') bs += 1
        if (bs % 2 === 0) {
          throw new CliError(
            `Security check failed: '${envFilePath}' BACKOFFICE_STAFF_STORE_PATH must not contain unescaped '$' variable expansion; configure a literal path or escape '\\$'.`
          )
        }
        out = `${out.slice(0, -1)}$`
        continue
      }
      out += parsed[i]
    }
    return out
  }
  const addLiteralCandidate = (literalVal: string | undefined, decodeEscapedDollar = true): void => {
    const rawTrimmed = String(literalVal || '').trim()
    if (!rawTrimmed) return
    const trimmed = decodeEscapedDollar
      ? decodeOddBackslashEscapedDollars(rawTrimmed)
      : rawTrimmed
    const absLex = resolve(repoRoot, trimmed)
    let candidates: string[]
    try {
      candidates = [
        join(resolveRealWithTail(dirname(absLex)), basename(absLex)),
        resolveRealWithTail(absLex)
      ]
    } catch (err) {
      const detail = err instanceof Error ? ` (${err.message})` : ''
      throw new CliError(
        `Security check failed: BACKOFFICE_STAFF_STORE_PATH ('${trimmed}') could not be safely resolved${detail}.`
      )
    }
    for (const cand of candidates) {
      const rel = normPathSep(relative(realRoot, cand))
      if (rel === '' || rel === '.') {
        throw new CliError(
          'Security check failed: BACKOFFICE_STAFF_STORE_PATH must not resolve to the repository root.'
        )
      }
      if (rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel)) {
        relPaths.add(rel)
      }
    }
  }
  addLiteralCandidate(env.BACKOFFICE_STAFF_STORE_PATH, false)
  addLiteralCandidate(env.BACKOFFICE_STAFF_STORE_PATH, true)
  for (const envFile of [
    join(repoRoot, '.env'),
    join(repoRoot, '.env.local'),
    join(repoRoot, '.env.development'),
    join(repoRoot, '.env.development.local'),
    join(repoRoot, '.env.production'),
    join(repoRoot, '.env.production.local'),
    join(repoRoot, 'apps', 'backoffice', '.env'),
    join(repoRoot, 'apps', 'backoffice', '.env.local'),
    join(repoRoot, 'apps', 'backoffice', '.env.development'),
    join(repoRoot, 'apps', 'backoffice', '.env.development.local'),
    join(repoRoot, 'apps', 'backoffice', '.env.production'),
    join(repoRoot, 'apps', 'backoffice', '.env.production.local')
  ]) {
    if (!existsSync(envFile)) continue
    let fd = -1
    try {
      const lst = lstatSync(envFile)
      if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 1_048_576) {
        throw new CliError(
          `Security check failed: '${envFile}' must be a regular non-symlink file <= 1 MiB.`
        )
      }
      fd = openSync(
        envFile,
        fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0)
      )
      const fst = fstatSync(fd)
      if (!fst.isFile() || fst.size > 1_048_576) {
        throw new CliError(
          `Security check failed: '${envFile}' must be a regular non-symlink file <= 1 MiB.`
        )
      }
      const buf = Buffer.alloc(fst.size)
      let off = 0
      while (off < fst.size) {
        const n = readSync(fd, buf, off, fst.size - off, off)
        if (n <= 0) break
        off += n
      }
      for (const line of buf.subarray(0, off).toString('utf8').split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        const m = /^(?:export\s+)?BACKOFFICE_STAFF_STORE_PATH\s*=\s*(.*)$/.exec(trimmed)
        if (m && m[1] !== undefined) {
          addLiteralCandidate(parseDotEnvStorePathScalar(m[1], envFile), false)
        }
      }
    } catch (err) {
      if (err instanceof CliError) throw err
      const detail = err instanceof Error ? ` (${err.message})` : ''
      throw new CliError(
        `Security check failed: unable to read '${envFile}' while verifying BACKOFFICE_STAFF_STORE_PATH${detail}.`
      )
    } finally {
      if (fd >= 0) {
        try {
          closeSync(fd)
        } catch {
          // ignore close failure
        }
      }
    }
  }
  return [...relPaths]
}

function isConfiguredStaffStoreOrSidecar(
  filePath: string,
  configuredRelPaths: readonly string[]
): boolean {
  const norm = normPathSep(filePath)
  for (const cfgRel of configuredRelPaths) {
    if (norm === cfgRel) return true
    if (norm.startsWith(`${cfgRel}.`) && !norm.slice(cfgRel.length + 1).includes('/')) {
      return true
    }
  }
  return false
}

function isAllowedEnvTemplatePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/')
  const slashIdx = normalized.lastIndexOf('/')
  const base = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized
  return ALLOWED_ENV_TEMPLATE_BASENAME_RE.test(base)
}

function isForbiddenSecretFilePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/')
  const slashIdx = normalized.lastIndexOf('/')
  const base = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized
  return (
    FORBIDDEN_SECRET_BASENAME_RE.test(base) &&
    !ALLOWED_ENV_TEMPLATE_BASENAME_RE.test(base)
  )
}

function trimEdgeSlashes(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && value.charCodeAt(start) === 47) start += 1
  while (end > start && value.charCodeAt(end - 1) === 47) end -= 1
  return value.slice(start, end)
}

function trimTrailingPunctuation(value: string): string {
  let end = value.length
  while (end > 0) {
    const ch = value.charCodeAt(end - 1)
    if (ch === 46 || ch === 44 || ch === 59 || ch === 58 || ch === 33 || ch === 63) {
      end -= 1
    } else {
      break
    }
  }
  return value.slice(0, end)
}
const FORBIDDEN_NODE_MODULES_RE = /(?:^|\/)node_modules(?:\/|$)/
const FORBIDDEN_DEEPSEC_RE = /(?:^|\/)\.deepsec(?:\/|$)/i
const STAGED_SECRET_CONTENT_RE =
  /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|"private_key"\s*:\s*"-----BEGIN|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|eggy_cli_[A-Za-z0-9_-]{20,}|tskey-(?:auth|client)-[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{8,}\/B[A-Z0-9]{8,}\/[A-Za-z0-9]{16,}|(?:sk|rk)_live_[A-Za-z0-9]{20,}|\bre_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}|sk-(?:proj|svcacct)-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36}\b|\bsbp_[a-f0-9]{40}\b|_authToken\s*=\s*(?!\$\{[A-Za-z0-9_]+\}|\$[A-Za-z0-9_]+|<[^>]+>)\S+|(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss):\/\/[^/\s:@"'`]+:(?!password\b|postgres\b|root\b|secret\b|changeme\b|example\b|<[^>]+>|\$\{[^}]+\})[^/\s@"'`]{8,}@(?!localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b|::1\b|example\.com\b|db\b|redis\b|mongo\b|postgres\b|mysql\b|host\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,})/
const AI_EXTRA_CREDENTIAL_SCRUB_RE =
  /(?:Authorization\s*:\s*Bearer\s+\S+|(?:x-api-key|x-goog-api-key)\s*:\s*\S+|(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss):\/\/[^/\s:@"'`]+:[^/\s@"'`]+@[^\s"'`]+)/gi
const TROJAN_SOURCE_BIDI_RE = /[\u202A-\u202E\u2066-\u2069]/

const SCRUBBED_VERIFIER_ENV_VARS = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'EGGY_TOKEN',
  'NPM_TOKEN',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'COOLIFY_API_TOKEN',
  'COOLIFY_TOKEN',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_API_KEY',
  'TAILSCALE_AUTH_KEY',
  'TAILSCALE_API_KEY',
  'VERCEL_TOKEN',
  'RESEND_API_KEY',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'DATABASE_URL',
  'DIRECT_URL'
] as const

function buildSafeLocalSubprocessEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env, GIT_TERMINAL_PROMPT: '0' }
  for (const key of SCRUBBED_VERIFIER_ENV_VARS) {
    delete out[key]
  }
  return out
}

function chunkArray<T>(items: readonly T[], size = 500): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

export const DEFAULT_PUSH_ALLOWED_TYPES = [
  'feat',
  'fix',
  'security',
  'perf',
  'refactor',
  'docs',
  'build',
  'ci',
  'chore',
  'test',
  'style',
  'revert'
] as const

export const DEFAULT_COMMIT_ALLOWED_TYPES = DEFAULT_PUSH_ALLOWED_TYPES

export const LOCAL_GOVERNANCE_VERIFIERS = [
  'scripts/verify-production-readiness.mjs',
  'scripts/verify-security.mjs',
  'scripts/verify-design-system.mjs',
  'scripts/verify-nextjs-best-practices.mjs',
  'scripts/verify-backend-architecture.mjs',
  'scripts/verify-marketplace-readiness.mjs'
] as const

import { type DependabotPoolMode } from '../enums/index.js'

export type DevQueueLockMode = 'all' | 'ready-only' | 'off'

export const DEFAULT_TRUSTED_BOT_RULES = [
  'dependabot[bot]:dependabot/',
  'renovate[bot]:renovate/',
  'step-security-bot[bot]:stepsecurity/'
] as const

export interface PushRepoConfig {
  mainBranch: string
  devBranch: string
  releaseBranch?: string
  hotfixBranch: string | null
  accountType: 'personal' | 'organization'
  devQueueLock: DevQueueLockMode
  dependabotMode: DependabotPoolMode
  dependabotPoolBranch: string | null
  devAllowedBots: string[]
  allowedTypes: string[]
  requiredChecks: string[]
  expectedRequiredChecks: string[]
  requireTaskTests: boolean
  gitopsMode: 'app' | 'actions'
  reviewer: ReviewerFeatureConfiguration
  tester: TesterFeatureConfiguration
  merger: MergerFeatureConfiguration
}

export function isTrustedBotPrItem(
  item: {
    user?: { login?: unknown; type?: unknown } | null
    head?: { ref?: unknown; repo?: { full_name?: unknown; fork?: unknown } | null } | null
  },
  repository: string,
  allowedBotSpecs: readonly string[] = DEFAULT_TRUSTED_BOT_RULES
): boolean {
  if (item?.user?.type !== 'Bot') return false
  const headRepoFull = typeof item?.head?.repo?.full_name === 'string' ? item.head.repo.full_name : ''
  if (item?.head?.repo?.fork === true) return false
  if (!headRepoFull || headRepoFull.toLowerCase() !== repository.toLowerCase()) return false

  const headRef = typeof item?.head?.ref === 'string' ? item.head.ref.trim() : ''
  if (!headRef) return false
  const login = typeof item?.user?.login === 'string' ? item.user.login.trim().toLowerCase() : ''

  for (const rawRule of allowedBotSpecs) {
    const entry = String(rawRule ?? '').trim()
    if (!entry) continue
    const colonIdx = entry.indexOf(':')
    const actor = colonIdx > 0 ? entry.slice(0, colonIdx).trim().toLowerCase() : null
    const prefix = colonIdx > 0 ? entry.slice(colonIdx + 1).trim() : entry
    if (!prefix) continue
    if (actor && actor !== login) continue
    if (headRef.startsWith(prefix) && headRef.length > prefix.length) {
      return true
    }
  }
  return false
}

export function isParkedDraftTrustedBotPr(
  item: {
    draft?: unknown
    user?: { login?: unknown; type?: unknown } | null
    head?: { ref?: unknown; repo?: { full_name?: unknown; fork?: unknown } | null } | null
  },
  repository: string,
  allowedBotSpecs: readonly string[] = DEFAULT_TRUSTED_BOT_RULES
): boolean {
  return Boolean(item?.draft) && isTrustedBotPrItem(item, repository, allowedBotSpecs)
}

export type CommitRepoConfig = PushRepoConfig

export interface StagedFileChangeEntry {
  status: 'A' | 'M' | 'D' | 'R' | 'C'
  path: string
  previousPath?: string
  additions: number
  deletions: number
}

export interface ParsedConventionalHeader {
  type: string
  scope: string | null
  breaking: boolean
  summary: string
}

export type CommitOutcomeStatus = 'committed' | 'no-changes' | 'dry-run'

export interface CommitWorkflowOptions {
  cwd?: string
  repo?: string
  devBranch?: string
  baseBranch?: string
  hotfix?: boolean
  dryRun?: boolean
  stagedOnly?: boolean
  trackedOnly?: boolean
  targetPaths?: string[]
  skipVerify?: boolean
  runUncommittedChecks?: boolean
  noSync?: boolean
  requireRemoteBaseSync?: boolean
  requireOriginRemote?: boolean
  allowZeroChangesIfAheadOfBase?: boolean
  allowEmpty?: boolean
  concludeActiveMergeIfClean?: boolean
  persistBranchEggyTitle?: boolean
  requireExplicitTaskTitleBranchMatch?: boolean
  enforceBranchPrefixOnExplicitTitle?: boolean
  commandName?: 'eggy commit' | 'eggy push'
  title?: string
  description?: string
  scope?: string
  noScope?: boolean
  breaking?: boolean
  ai?: boolean
  fetchImpl?: typeof fetch
  preResolvedIdentity?: AuthenticatedIdentity
  preResolvedAuth?: { token: string; hostname: string }
  preResolvedTargetBaseBranch?: string
  timeoutMs?: string | number
  yes?: boolean
  isInteractiveTty?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface CommitWorkflowResult {
  status: CommitOutcomeStatus
  repository: string
  repoRoot: string
  repoCfg: PushRepoConfig
  owner: string
  repo: string
  safeOriginUrl: string
  credArgs: string[]
  gitLocalEnv: NodeJS.ProcessEnv
  gitNetEnv: NodeJS.ProcessEnv
  featureBranch: string
  baseBranch: string
  devBranch: string
  baseSyncSource: 'remote' | 'local-fallback' | 'local' | 'skipped'
  baseSynced: boolean
  commitCreated: boolean
  commitSha: string
  commitTitle: string
  commitDescription: string
  canonicalTaskTitle: string
  taskScope: string | null
  effectiveScope: string | null
  scopeOmittedAsUnrelated: boolean
  stagedFiles: StagedFileChangeEntry[]
  aheadOfBase: number
  behindBase: number
  remoteBranchSha: string
  rebasedOntoReplayedBase: boolean
  needsForceWithLease: boolean
  porcelainBeforeCommit: string
  uncommittedChecksPassed: boolean
  warnings: string[]
}

function isCommandAvailableOnPath(cmd: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const pathVal = env.PATH || env.Path || ''
  if (!pathVal) return false
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']
  for (const dir of pathVal.split(process.platform === 'win32' ? ';' : ':')) {
    if (!dir) continue
    for (const ext of exts) {
      try {
        if (existsSync(join(dir, `${cmd}${ext}`))) return true
      } catch {
        // Ignore invalid PATH entry
      }
    }
  }
  return false
}

export function parseRemoteHostname(remoteUrl: string): string | null {
  const clean = remoteUrl.trim()
  const httpsOrSshMatch = clean.match(/^(?:https?|ssh):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\//i)
  if (httpsOrSshMatch?.[1]) {
    return httpsOrSshMatch[1].toLowerCase()
  }
  const scpMatch = clean.match(/^(?:[A-Za-z0-9._-]+@)?([A-Za-z0-9.-]+):[^/\s]+\/[^/\s]+/)
  if (scpMatch?.[1]) {
    return scpMatch[1].toLowerCase()
  }
  return null
}

export function gitCredentialArgs(
  remoteUrl: string,
  expectedHostname?: string,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  if (!/^https?:\/\//i.test(remoteUrl)) {
    return []
  }
  if (expectedHostname) {
    try {
      const host = new URL(remoteUrl).hostname.toLowerCase()
      if (host !== expectedHostname.toLowerCase()) {
        return []
      }
    } catch {
      return []
    }
  }
  if (!isCommandAvailableOnPath('gh', env)) {
    return []
  }
  return ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
}

export function formatGitExecError(err: unknown): string {
  if (err && typeof err === 'object' && 'stderr' in err) {
    const stderr = String((err as { stderr?: unknown }).stderr ?? '').trim()
    if (stderr) {
      return stderr.replace(/[\r\n]+/g, ' ').slice(0, 320)
    }
  }
  if (err && typeof err === 'object' && 'stdout' in err) {
    const stdout = String((err as { stdout?: unknown }).stdout ?? '').trim()
    if (stdout) {
      return stdout.replace(/[\r\n]+/g, ' ').slice(0, 320)
    }
  }
  return err instanceof Error ? err.message : String(err)
}

export function formatDiagnosticExecError(err: unknown, maxChars = 4000): string {
  const parts: string[] = []
  if (err && typeof err === 'object') {
    const stderr = String((err as { stderr?: unknown }).stderr ?? '').trim()
    const stdout = String((err as { stdout?: unknown }).stdout ?? '').trim()
    if (stderr) parts.push(stderr)
    if (stdout && stdout !== stderr) parts.push(stdout)
  }
  const combined =
    parts.length > 0
      ? parts.join('\n')
      : err instanceof Error
        ? err.message
        : String(err)
  return combined
    .replace(AI_EXTRA_CREDENTIAL_SCRUB_RE, '[redacted]')
    .slice(0, maxChars)
    .trim()
}

export function runCommandSyncWithDiagnosticCapture(
  file: string,
  args: string[],
  options: {
    cwd: string
    env?: NodeJS.ProcessEnv
    timeoutMs: number
    maxBuffer?: number
    label?: string
    log?: (line: string) => void
    /** Grace period after SIGTERM before SIGKILL, and again before force-settling (default 5000 ms). */
    killGraceMs?: number
  }
): Promise<string> {
  const startMs = Date.now()
  let timer: ReturnType<typeof setInterval> | null = null
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let settled = false
    let killHandle: ReturnType<typeof setTimeout> | null = null
    let forceSettleHandle: ReturnType<typeof setTimeout> | null = null
    const maxBuf = options.maxBuffer ?? 16 * 1024 * 1024
    const killGraceMs = Math.max(0, options.killGraceMs ?? 5000)
    const isChildAlive = (): boolean => child.exitCode === null && child.signalCode === null
    const clearAllTimers = (): void => {
      clearTimeout(timeoutHandle)
      if (killHandle) clearTimeout(killHandle)
      if (forceSettleHandle) clearTimeout(forceSettleHandle)
      if (timer) clearInterval(timer)
    }
    const timeoutHandle = setTimeout(() => {
      timedOut = true
      if (isChildAlive()) child.kill('SIGTERM')
      // Escalate to SIGKILL when the child ignores SIGTERM within the grace period
      killHandle = setTimeout(() => {
        if (isChildAlive()) child.kill('SIGKILL')
      }, killGraceMs)
      // Bounded settle: descendants may keep stdout/stderr pipes open (so 'close' never fires)
      forceSettleHandle = setTimeout(() => {
        child.stdout?.destroy()
        child.stderr?.destroy()
        finish(child.exitCode, child.signalCode)
      }, killGraceMs * 2)
    }, options.timeoutMs)
    if (options.log && options.label) {
      timer = setInterval(() => {
        const secs = Math.floor((Date.now() - startMs) / 1000)
        options.log!(`Still running ${options.label} (${secs}s elapsed)...`)
      }, 5000)
    }
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < maxBuf) stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < maxBuf) stderr += chunk.toString('utf8')
    })
    child.on('error', (err) => {
      if (settled) return
      settled = true
      clearAllTimers()
      const enriched = err as Error & { stdout?: string; stderr?: string }
      enriched.stdout = stdout
      enriched.stderr = stderr
      rejectPromise(enriched)
    })
    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return
      settled = true
      clearAllTimers()
      if (!timedOut && code === 0) {
        resolvePromise(stdout)
      } else {
        const reason = timedOut
          ? `ETIMEDOUT after ${options.timeoutMs}ms`
          : signal
            ? `killed by ${signal}`
            : `exit code ${code}`
        const err = new Error(`Command failed (${reason}): ${file} ${args.join(' ')}`) as Error & {
          stdout?: string
          stderr?: string
        }
        err.stdout = stdout
        err.stderr = stderr
        rejectPromise(err)
      }
    }
    child.on('close', (code, signal) => {
      finish(code, signal)
    })
  })
}

/**
 * Convert a Git work branch name (`<type>/<slug>` -> `<type>: <summary>`,
 * `<type>/<scope>/<slug>` -> `<type>(<scope>): <summary>`, or
 * `<type>-breaking[/<scope>]/<slug>` -> `<type>[(<scope>)]!: <summary>`) into an exact
 * Conventional Commit 1.0.0 subject.
 */
export function deriveCommitTitleFromBranch(branchName: string): string {
  const clean = trimEdgeSlashes(branchName.trim())
  if (!clean) {
    throw new CliError('Cannot derive commit title from an empty branch name.')
  }

  const normalizeBranchTypeSegment = (
    seg: string
  ): { baseType: string; breaking: boolean } => {
    const cleaned = seg
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '')
    if (cleaned.endsWith('-breaking') && cleaned.length > '-breaking'.length) {
      return {
        baseType: cleaned.slice(0, -'-breaking'.length),
        breaking: true
      }
    }
    return { baseType: cleaned, breaking: false }
  }

  const segments = clean.split('/').filter(Boolean)
  if (segments.length === 3) {
    const { baseType, breaking } = normalizeBranchTypeSegment(segments[0]!)
    const rawScope = segments[1]!.trim().toLowerCase()
    const summary = segments[2]!
      .trim()
      .replace(/[/_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (
      /^[a-z][a-z0-9-]{0,31}$/.test(baseType) &&
      /^[a-z0-9][a-z0-9._-]{0,31}$/.test(rawScope) &&
      summary
    ) {
      return `${baseType}(${rawScope})${breaking ? '!' : ''}: ${summary}`
    }
  }

  const slashIdx = clean.indexOf('/')
  if (slashIdx > 0) {
    const { baseType, breaking } = normalizeBranchTypeSegment(clean.slice(0, slashIdx))
    const rawRest = clean.slice(slashIdx + 1).trim()
    const summary = rawRest
      .replace(/[/_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (baseType && summary) {
      return `${baseType}${breaking ? '!' : ''}: ${summary}`
    }
  }

  const fallbackSummary = clean
    .replace(/[/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return `chore: ${fallbackSummary || 'update'}`
}

export function parseConventionalCommitHeader(rawHeader: string): ParsedConventionalHeader | null {
  const clean = String(rawHeader ?? '').trim()
  const m = clean.match(/^([a-z][a-z0-9-]{0,31})(?:\(([a-z0-9][a-z0-9._-]{0,31})\))?(!)?:\s+(\S.*)$/)
  if (!m) return null
  const [, type = '', scope = '', bang = '', summary = ''] = m
  return {
    type,
    scope: scope ? scope : null,
    breaking: bang === '!',
    summary: summary.trim()
  }
}

function toCanonicalSlugSegment(value: string): string {
  const raw = String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
  let start = 0
  let end = raw.length
  while (start < end && raw.charCodeAt(start) === 45) start += 1
  while (end > start && raw.charCodeAt(end - 1) === 45) end -= 1
  const bounded = raw.slice(start, end).slice(0, 56)
  let bEnd = bounded.length
  while (bEnd > 0 && bounded.charCodeAt(bEnd - 1) === 45) bEnd -= 1
  return bounded.slice(0, bEnd)
}

export function deriveExpectedBranchFromCommitTitle(rawTitle: string): string | null {
  const parsed = parseConventionalCommitHeader(rawTitle)
  if (!parsed) return null
  const slug = toCanonicalSlugSegment(parsed.summary)
  if (!slug) return null
  const typePrefix = parsed.breaking ? `${parsed.type}-breaking` : parsed.type
  if (parsed.scope) {
    const scopeSlug = toCanonicalSlugSegment(parsed.scope)
    if (!scopeSlug) return null
    return `${typePrefix}/${scopeSlug}/${slug}`
  }
  return `${typePrefix}/${slug}`
}

export function doesCommitTitleMatchBranchSlug(rawTitle: string, branchName: string): boolean {
  const cleanBranch = String(branchName ?? '').trim()
  if (!cleanBranch) return false
  const expected = deriveExpectedBranchFromCommitTitle(rawTitle)
  if (!expected) return false
  if (cleanBranch === expected) return true
  if (cleanBranch.startsWith(`${expected}-`)) {
    const suffix = cleanBranch.slice(expected.length + 1)
    if (/^\d+$/.test(suffix)) return true
  }
  return false
}

export function formatConventionalCommitHeader(spec: ParsedConventionalHeader): string {
  const scopePart = spec.scope ? `(${spec.scope})` : ''
  const bangPart = spec.breaking ? '!' : ''
  const basePrefix = `${spec.type}${scopePart}${bangPart}: `
  const maxSummaryLen = Math.max(8, 72 - basePrefix.length)
  let cleanSummary = trimTrailingPunctuation(
    spec.summary
      .replace(/[\r\n\x00-\x1f\x7f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  ).trim()
  if (!cleanSummary) cleanSummary = 'update implementation'
  if (cleanSummary.length > maxSummaryLen) {
    const sliced = cleanSummary.slice(0, maxSummaryLen).trim()
    const lastSpace = sliced.lastIndexOf(' ')
    cleanSummary = (lastSpace >= 12 ? sliced.slice(0, lastSpace) : sliced)
      .replace(/[.,;:!?/_-]+$/g, '')
      .trim()
  }
  return `${basePrefix}${cleanSummary}`
}

const GENERIC_PATH_CONTAINERS = new Set([
  'src',
  'lib',
  'app',
  'apps',
  'packages',
  'pkg',
  'internal',
  'cmd',
  'test',
  'tests',
  '__tests__',
  'spec',
  'e2e',
  'scripts',
  'utils',
  'common',
  'shared',
  'types',
  'helpers',
  'components',
  'pages',
  'routes',
  'api',
  'web',
  'server',
  'client',
  'core'
])

const GOVERNANCE_ONLY_ROOTS = new Set([
  'docs',
  'eggy',
  '.github',
  '.githooks',
  'readme.md',
  'agents.md',
  'claude.md',
  'gemini.md',
  'contributing.md',
  'security.md',
  'support.md',
  'code_of_conduct.md',
  'changelog.md'
])

const GOVERNANCE_SCOPES = new Set([
  'docs',
  'doc',
  'eggy',
  'ci',
  'github',
  'gitops',
  'governance',
  'workflow',
  'workflows',
  'hooks',
  'rules',
  'ai',
  'scaffolding'
])

/**
 * Determine whether a task's configured `<scope>` applies to the currently staged file set.
 * - Keeps the task scope whenever staged paths match the scope token(s) or live in generic top-level source/test containers.
 * - Omits the task scope when ALL staged files clearly belong to unrelated domain modules or pure governance/docs files outside the scope.
 */
export function shouldIncludeTaskScopeForStagedFiles(
  taskScope: string | null | undefined,
  stagedPaths: readonly string[]
): boolean {
  const cleanScope = String(taskScope ?? '').trim().toLowerCase()
  if (!cleanScope) return false
  if (stagedPaths.length === 0) return true

  const scopeParts = [
    cleanScope,
    ...cleanScope.split(/[._-]+/).filter((t) => t.length >= 3)
  ]

  for (const rawPath of stagedPaths) {
    const lowerPath = rawPath.replace(/\\/g, '/').toLowerCase()
    const pathTokens = lowerPath.split(/[/. _-]+/).filter(Boolean)
    for (const sp of scopeParts) {
      if (lowerPath.includes(sp) || pathTokens.includes(sp)) {
        return true
      }
    }
  }

  // Check if 100% of staged files are pure governance/documentation artifacts while task scope is a product module
  const allGovernanceOrDocs = stagedPaths.every((rawPath) => {
    const norm = rawPath.replace(/\\/g, '/').toLowerCase()
    const firstSeg = norm.split('/')[0] || norm
    return GOVERNANCE_ONLY_ROOTS.has(firstSeg) || GOVERNANCE_ONLY_ROOTS.has(norm)
  })
  if (allGovernanceOrDocs && !GOVERNANCE_SCOPES.has(cleanScope)) {
    return false
  }

  // Check if every staged file lives inside an explicit domain directory (e.g. `src/billing/invoice.ts`)
  // with zero generic root/1-level ambiguity; if all files have explicit domain folders and none matched `taskScope`, omit scope.
  let filesWithSpecificDomainDir = 0
  let filesInGenericOrRootLocation = 0

  for (const rawPath of stagedPaths) {
    const segments = rawPath.replace(/\\/g, '/').toLowerCase().split('/').filter(Boolean)
    if (segments.length <= 1) {
      filesInGenericOrRootLocation += 1
      continue
    }
    const dirSegments = segments.slice(0, -1)
    const nonGenericDirs = dirSegments.filter((seg) => !GENERIC_PATH_CONTAINERS.has(seg))
    if (nonGenericDirs.length > 0) {
      filesWithSpecificDomainDir += 1
    } else {
      filesInGenericOrRootLocation += 1
    }
  }

  if (filesWithSpecificDomainDir > 0 && filesInGenericOrRootLocation === 0) {
    return false
  }

  return true
}

export function validateScopeToken(rawScope: string): string {
  const clean = rawScope.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9._-]{0,31}$/.test(clean)) {
    throw new CliError(
      `Invalid --scope '${rawScope}'. Expected 1–32 lowercase alphanumeric, '.', '_', or '-' characters.`
    )
  }
  return clean
}

const COMMON_TYPE_ALIASES: Record<string, string> = {
  feature: 'feat',
  features: 'feat',
  bugfix: 'fix',
  bug: 'fix',
  hotfix: 'fix',
  sec: 'security',
  doc: 'docs',
  documentation: 'docs',
  tests: 'test',
  testing: 'test'
}

/**
 * Verify that a work branch follows `<allowedType>/<slug>` (or `<allowedType>/<scope>/<slug>` /
 * `<allowedType>-breaking/...`) BEFORE committing, pushing, or creating a GitHub Issue.
 */
export function validateWorkBranchForPush(
  branchName: string,
  allowedTypes: readonly string[] = DEFAULT_PUSH_ALLOWED_TYPES
): { baseType: string; breaking: boolean } {
  const clean = trimEdgeSlashes(branchName.trim())
  const allowedSet = new Set(allowedTypes.map((t) => t.toLowerCase()))
  const slashIdx = clean.indexOf('/')

  if (slashIdx > 0 && clean.slice(slashIdx + 1).trim().length > 0) {
    const rawPrefix = clean.slice(0, slashIdx).trim().toLowerCase()
    const isBreaking =
      rawPrefix.endsWith('-breaking') && rawPrefix.length > '-breaking'.length
    const baseType = isBreaking ? rawPrefix.slice(0, -'-breaking'.length) : rawPrefix
    if (allowedSet.has(baseType)) {
      return { baseType, breaking: isBreaking }
    }
    const mappedType =
      COMMON_TYPE_ALIASES[baseType] && allowedSet.has(COMMON_TYPE_ALIASES[baseType]!)
        ? COMMON_TYPE_ALIASES[baseType]!
        : allowedSet.has('feat')
          ? 'feat'
          : (allowedTypes[0] ?? 'feat')
    const restSlug =
      clean
        .slice(slashIdx + 1)
        .toLowerCase()
        .replace(/[^a-z0-9/_-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'update'
    const suggested = `${mappedType}${isBreaking ? '-breaking' : ''}/${restSlug}`
    throw new CliError(
      `Branch '${branchName}' uses unsupported type prefix '${rawPrefix}/'. Allowed prefixes: ${allowedTypes.map((t) => `'${t}/*'`).join(', ')}.\nRename your branch locally before pushing:\n  git branch -m ${suggested}`
    )
  }

  const defaultType = allowedSet.has('feat') ? 'feat' : (allowedTypes[0] ?? 'feat')
  const slug =
    clean
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'task'
  throw new CliError(
    `Branch '${branchName}' must follow '<type>/<slug>' governance (${allowedTypes.map((t) => `'${t}/*'`).join(', ')}).\nRename your branch locally before pushing:\n  git branch -m ${defaultType}/${slug}`
  )
}

export const validateWorkBranchForCommit = validateWorkBranchForPush

function lowercaseLeadingSentenceWord(summary: string): string {
  const trimmed = summary.trim()
  if (/^[A-Z][a-z]/.test(trimmed)) {
    return `${trimmed.charAt(0).toLowerCase()}${trimmed.slice(1)}`
  }
  return trimmed
}

/**
 * Normalize human/beginner commit message input (such as `-m "Add user profile."`,
 * `-m "FEAT: Add OAuth2 callback."`, or `-m "feature: add login"`) into strict
 * Eggy Conventional Commits 1.0.0 format while preserving strict validation on explicit types.
 */
export function normalizeExplicitCommitTitleInput(
  rawTitle: string,
  expectedBaseType: string,
  allowedTypes: readonly string[] = DEFAULT_PUSH_ALLOWED_TYPES,
  options?: {
    defaultScope?: string | null
    defaultBreaking?: boolean
    enforceBranchPrefixMatch?: boolean
  }
): string {
  const clean = String(rawTitle ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
  if (!clean || clean.length > 140 || /[\x00-\x1f\x7f]/.test(clean) || TROJAN_SOURCE_BIDI_RE.test(clean)) {
    throw new CliError(
      'Invalid --title: commit/PR title must be 1–72 printable characters without control or BiDi characters.'
    )
  }
  if (STAGED_SECRET_CONTENT_RE.test(clean)) {
    throw new CliError('Invalid --title: potential secret or credential token detected in commit title.')
  }

  const allowedSet = new Set(allowedTypes.map((t) => t.toLowerCase()))
  const headerMatch = clean.match(
    /^([A-Za-z][A-Za-z0-9-]{0,31})(?:\(([A-Za-z0-9][A-Za-z0-9._-]{0,31})\))?(!)?:\s+(\S.*)$/
  )
  if (headerMatch) {
    const rawTypeLower = (headerMatch[1] ?? '').toLowerCase()
    const mappedType =
      !allowedSet.has(rawTypeLower) &&
      COMMON_TYPE_ALIASES[rawTypeLower] &&
      allowedSet.has(COMMON_TYPE_ALIASES[rawTypeLower]!)
        ? COMMON_TYPE_ALIASES[rawTypeLower]!
        : rawTypeLower
    const rawScopeLower = headerMatch[2] ? headerMatch[2].toLowerCase() : null
    const isBang = headerMatch[3] === '!' || Boolean(options?.defaultBreaking)
    const rawSummary = (headerMatch[4] ?? '').replace(/[.,;:!?]+$/g, '').trim()
    const normalizedSummary =
      headerMatch[1] !== rawTypeLower ? lowercaseLeadingSentenceWord(rawSummary) : rawSummary

    if (!allowedSet.has(mappedType)) {
      throw new CliError(
        `Invalid commit type '${rawTypeLower}' in --title. Allowed types: ${allowedTypes.join(', ')}.`
      )
    }
    if (options?.enforceBranchPrefixMatch && mappedType !== expectedBaseType) {
      throw new CliError(
        `--title type '${mappedType}' must match current branch prefix '${expectedBaseType}/' (or rename branch to '${mappedType}/...').`
      )
    }

    const formatted = formatConventionalCommitHeader({
      type: mappedType,
      scope: rawScopeLower,
      breaking: isBang,
      summary: normalizedSummary
    })
    return validateExplicitCommitTitle(formatted, expectedBaseType, allowedTypes, {
      enforceBranchPrefixMatch: options?.enforceBranchPrefixMatch
    })
  }

  // Plain summary without `<type>:` prefix (e.g. beginner typed `eggy commit -m "Tambah fitur login."`)
  const plainSummary = lowercaseLeadingSentenceWord(clean.replace(/[.,;:!?]+$/g, '').trim())
  if (!plainSummary) {
    throw new CliError(
      `Invalid --title '${clean}'. Expected Conventional Commit format '<type>[(<scope>)]: <summary>' (e.g. '${expectedBaseType}: implement checkout flow').`
    )
  }
  const formattedPlain = formatConventionalCommitHeader({
    type: expectedBaseType,
    scope: options?.defaultScope ?? null,
    breaking: Boolean(options?.defaultBreaking),
    summary: plainSummary
  })
  return validateExplicitCommitTitle(formattedPlain, expectedBaseType, allowedTypes, {
    enforceBranchPrefixMatch: options?.enforceBranchPrefixMatch
  })
}

/**
 * Validate an explicit `--title "<type>[(<scope>)][!]: <summary>"` override.
 * - On `eggy push` (or `eggy commit --set-task-title`), `enforceBranchPrefixMatch = true` ensures the PR/Squash title matches `<expectedBaseType>/*`.
 * - On `eggy commit`, `enforceBranchPrefixMatch = false` (default) allows any allowed Conventional Commit type
 *   (e.g. `test: ...`, `fix: ...`, `docs: ...`, `feat: ...`) on a task branch since commits squash on merge.
 */
export function validateExplicitCommitTitle(
  rawTitle: string,
  expectedBaseType: string,
  allowedTypes: readonly string[] = DEFAULT_PUSH_ALLOWED_TYPES,
  options?: { enforceBranchPrefixMatch?: boolean }
): string {
  const clean = rawTitle.trim()
  if (!clean || clean.length > 72 || /[\x00-\x1f\x7f]/.test(clean) || TROJAN_SOURCE_BIDI_RE.test(clean)) {
    throw new CliError(
      'Invalid --title: commit/PR title must be 1–72 printable characters without control or BiDi characters.'
    )
  }
  if (STAGED_SECRET_CONTENT_RE.test(clean)) {
    throw new CliError('Invalid --title: potential secret or credential token detected in commit title.')
  }
  const m = clean.match(/^([a-z][a-z0-9-]{0,31})(?:\(([a-z0-9][a-z0-9._-]{0,31})\))?(!)?:\s+(\S.*)$/)
  if (!m) {
    throw new CliError(
      `Invalid --title '${clean}'. Expected Conventional Commit format '<type>[(<scope>)]: <summary>' (e.g. '${expectedBaseType}: implement checkout flow').`
    )
  }
  const [, commitType = '', , , summary = ''] = m
  if (!allowedTypes.includes(commitType)) {
    throw new CliError(
      `Invalid commit type '${commitType}' in --title. Allowed types: ${allowedTypes.join(', ')}.`
    )
  }
  if (options?.enforceBranchPrefixMatch && commitType !== expectedBaseType) {
    throw new CliError(
      `--title type '${commitType}' must match current branch prefix '${expectedBaseType}/' (or rename branch to '${commitType}/...').`
    )
  }
  if (/[.,;:!?]$/.test(summary.trim())) {
    throw new CliError('Invalid --title: Conventional Commit summary must not end with trailing punctuation.')
  }
  return clean
}

export function validateExplicitPushTitle(
  rawTitle: string,
  expectedBaseType: string,
  allowedTypes: readonly string[] = DEFAULT_PUSH_ALLOWED_TYPES
): string {
  return validateExplicitCommitTitle(rawTitle, expectedBaseType, allowedTypes, {
    enforceBranchPrefixMatch: true
  })
}

export function sanitizeCommitDescriptionInput(rawDescription: string): string {
  const normalized = String(rawDescription ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .trim()
  if (!normalized) return ''
  if (TROJAN_SOURCE_BIDI_RE.test(normalized)) {
    throw new CliError(
      'Invalid commit description: bidirectional Unicode control character (Trojan Source CVE-2021-42574) detected.'
    )
  }
  if (STAGED_SECRET_CONTENT_RE.test(normalized)) {
    throw new CliError(
      'Invalid commit description: potential secret, private key, or auth token detected in description.'
    )
  }
  if (normalized.length > 16_384) {
    return `${normalized.slice(0, 16_380).trimEnd()}...`
  }
  return normalized
}

/**
 * Parse a GitHub `owner/repo` slug from an HTTPS or SSH Git remote URL.
 */
export function parseGitHubRepoFromRemoteUrl(
  remoteUrl: string,
  expectedHostname?: string
): {
  owner: string
  repo: string
} | null {
  const clean = remoteUrl.trim()
  if (expectedHostname) {
    const remoteHost = parseRemoteHostname(clean)
    if (!remoteHost || remoteHost !== expectedHostname.toLowerCase()) {
      return null
    }
  }
  const httpsOrSshMatch = clean.match(
    /^(?:https?|ssh):\/\/(?:[^@/]+@)?[^/:]+(?::\d+)?\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i
  )
  if (httpsOrSshMatch?.[1] && httpsOrSshMatch[2]) {
    try {
      const parsed = parseRepoTarget(`${httpsOrSshMatch[1]}/${httpsOrSshMatch[2]}`)
      if (parsed.owner) return { owner: parsed.owner, repo: parsed.name }
    } catch {
      return null
    }
  }

  const scpMatch = clean.match(
    /^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9.-]+:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/
  )
  if (scpMatch?.[1] && scpMatch[2]) {
    try {
      const parsed = parseRepoTarget(`${scpMatch[1]}/${scpMatch[2]}`)
      if (parsed.owner) return { owner: parsed.owner, repo: parsed.name }
    } catch {
      return null
    }
  }

  return null
}

export function loadRepoEggyPushConfig(
  repoRoot: string,
  explicitDevBranch?: string
): PushRepoConfig {
  let rawObj: Record<string, unknown> = {}
  const cfgPath = join(repoRoot, '.github/eggy.json')
  if (existsSync(cfgPath)) {
    try {
      const cfgStat = lstatSync(cfgPath)
      if (!cfgStat.isSymbolicLink() && cfgStat.isFile() && cfgStat.size <= MAX_EGGY_CONFIG_BYTES) {
        const parsed = JSON.parse(readFileSync(cfgPath, 'utf8'), (key, val) =>
          FORBIDDEN_OBJECT_KEYS.has(key) ? undefined : val
        ) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          rawObj = parsed as Record<string, unknown>
        }
      }
    } catch {
      // Fall back to standard defaults if .github/eggy.json is malformed
    }
  }

  const mainBranch =
    typeof rawObj.mainBranch === 'string' && rawObj.mainBranch.trim()
      ? validateBranchNameInput(rawObj.mainBranch, 'mainBranch')
      : 'main'
  const devBranch = explicitDevBranch
    ? validateBranchNameInput(explicitDevBranch, 'dev-branch')
    : typeof rawObj.devBranch === 'string' && rawObj.devBranch.trim()
      ? validateBranchNameInput(rawObj.devBranch, 'devBranch')
      : 'dev'
  const releaseBranch =
    typeof rawObj.releaseBranch === 'string' && rawObj.releaseBranch.trim()
      ? extractVersionedBranchStemInput(rawObj.releaseBranch, 'releaseBranch') || 'release'
      : 'release'
  const hotfixBranch =
    rawObj.hotfixBranch === null ||
    (typeof rawObj.hotfixBranch === 'string' &&
      rawObj.hotfixBranch.trim().toLowerCase() === 'none')
      ? null
      : typeof rawObj.hotfixBranch === 'string' && rawObj.hotfixBranch.trim()
        ? extractVersionedBranchStemInput(rawObj.hotfixBranch, 'hotfixBranch')
        : 'hotfix'

  const hasExplicitRequiredChecks = Array.isArray(rawObj.requiredChecks)
  const requiredChecks = hasExplicitRequiredChecks
    ? (rawObj.requiredChecks as unknown[])
        .map((item) => String(item ?? '').trim())
        .filter(Boolean)
    : ['test']
  const hasCiWorkflowFile =
    existsSync(join(repoRoot, '.github/workflows/ci.yml')) ||
    existsSync(join(repoRoot, '.github/workflows/ci.yaml'))
  const expectedRequiredChecks =
    hasExplicitRequiredChecks || hasCiWorkflowFile ? requiredChecks : []

  const rawAllowedTypes = Array.isArray(rawObj.allowedTypes)
    ? rawObj.allowedTypes.map((v) => String(v ?? '').trim().toLowerCase()).filter(Boolean)
    : typeof rawObj.allowedTypes === 'string' && rawObj.allowedTypes.trim()
      ? rawObj.allowedTypes
          .split(',')
          .map((v) => v.trim().toLowerCase())
          .filter(Boolean)
      : []
  const validAllowedTypes = rawAllowedTypes.filter(
    (t) => /^[a-z][a-z0-9-]{0,31}$/.test(t) && t !== 'release'
  )
  const allowedTypes =
    validAllowedTypes.length > 0
      ? [...new Set(validAllowedTypes)]
      : [...DEFAULT_PUSH_ALLOWED_TYPES]

  const botReviewerRaw =
    typeof rawObj.botReviewer === 'string' ? rawObj.botReviewer.trim().toLowerCase() : undefined
  const reviewer = validateReviewerFeatureConfiguration(
    rawObj.reviewer && typeof rawObj.reviewer === 'object'
      ? (rawObj.reviewer as Partial<ReviewerFeatureConfiguration>)
      : botReviewerRaw !== undefined
        ? { provider: !botReviewerRaw || botReviewerRaw === 'none' ? 'none' : 'coderabbit' }
        : undefined
  )
  const tester = validateTesterFeatureConfiguration(
    rawObj.tester && typeof rawObj.tester === 'object'
      ? (rawObj.tester as Partial<TesterFeatureConfiguration>)
      : undefined
  )
  const merger = validateMergerFeatureConfiguration(
    rawObj.merger && typeof rawObj.merger === 'object'
      ? (rawObj.merger as Partial<MergerFeatureConfiguration>)
      : undefined
  )

  const accountType: 'personal' | 'organization' =
    rawObj.accountType === 'organization' ? 'organization' : 'personal'
  const devQueueLock: DevQueueLockMode =
    rawObj.devQueueLock === 'all' ||
    rawObj.devQueueLock === 'ready-only' ||
    rawObj.devQueueLock === 'off'
      ? rawObj.devQueueLock
      : accountType === 'organization'
        ? 'ready-only'
        : 'all'

  const gitopsMode: 'app' | 'actions' =
    rawObj.gitopsMode === 'actions' || rawObj.gitopsMode === 'unified-action'
      ? 'actions'
      : 'app'
  const dependabotMode: DependabotPoolMode =
    rawObj.dependabotMode === 'auto-merge'
      ? 'auto-merge'
      : rawObj.dependabotMode === 'branch-pool'
        ? 'branch-pool'
        : 'draft-pool'
  const dependabotPoolBranch: string | null =
    dependabotMode === 'branch-pool'
      ? typeof rawObj.dependabotPoolBranch === 'string' && rawObj.dependabotPoolBranch.trim()
        ? validateBranchNameInput(rawObj.dependabotPoolBranch, 'dependabotPoolBranch')
        : 'chore/dependabot'
      : null
  const devAllowedBots = Array.isArray(rawObj.devAllowedBots)
    ? rawObj.devAllowedBots.map((v) => String(v ?? '').trim()).filter(Boolean)
    : typeof rawObj.devAllowedBots === 'string' && rawObj.devAllowedBots.trim()
      ? rawObj.devAllowedBots
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      : [...DEFAULT_TRUSTED_BOT_RULES]

  return {
    mainBranch,
    devBranch,
    releaseBranch,
    hotfixBranch,
    accountType,
    devQueueLock,
    dependabotMode,
    dependabotPoolBranch,
    devAllowedBots: devAllowedBots.length > 0 ? devAllowedBots : [...DEFAULT_TRUSTED_BOT_RULES],
    allowedTypes,
    requiredChecks,
    expectedRequiredChecks,
    requireTaskTests: rawObj.requireTaskTests === true,
    gitopsMode,
    reviewer,
    tester,
    merger
  }
}

function parsePorcelainNullEntries(raw: string): Array<{
  xy: string
  path: string
  previousPath?: string
}> {
  const out: Array<{ xy: string; path: string; previousPath?: string }> = []
  if (!raw) return out
  const tokens = raw.split('\0')
  let idx = 0
  while (idx < tokens.length) {
    const rec = tokens[idx] ?? ''
    idx += 1
    if (rec.length < 4) continue
    const xy = rec.slice(0, 2)
    const filePath = rec.slice(3)
    if (!filePath) continue
    if (xy[0] === 'R' || xy[0] === 'C' || xy[1] === 'R' || xy[1] === 'C') {
      const origPath = tokens[idx] ?? ''
      idx += 1
      out.push({ xy, path: filePath, ...(origPath ? { previousPath: origPath } : {}) })
    } else {
      out.push({ xy, path: filePath })
    }
  }
  return out
}

function readStoredEggyUserHint(
  env: NodeJS.ProcessEnv = process.env
): { login: string; name: string; email: string } | null {
  try {
    const stored = readStoredEggyCloudCredentials(env)
    if (!stored?.user) return null
    const userObj = stored.user
    const login = String(userObj.githubLogin ?? userObj.username ?? '').trim()
    const name = String(userObj.name ?? login).trim()
    const email = String(userObj.email ?? '').trim()
    if (!login && !name && !email) return null
    return { login, name, email }
  } catch {
    return null
  }
}

export function detectLocalConflicts(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  ignoreIndexUnmergedIfMarkersClean?: boolean
}): string[] {
  const { repoRoot, exec, env, ignoreIndexUnmergedIfMarkersClean } = options
  const conflicted = new Set<string>()

  const isMarkerCleanRegularTextFile = (absFile: string): boolean => {
    if (!existsSync(absFile)) return false
    try {
      const lst = lstatSync(absFile)
      if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 10 * 1024 * 1024) {
        return false
      }
      const probeLen = Math.min(lst.size, 8192)
      if (probeLen > 0) {
        const probeBuf = Buffer.allocUnsafe(probeLen)
        const fd = openSync(absFile, 'r')
        try {
          const bytesRead = readSync(fd, probeBuf, 0, probeLen, 0)
          if (probeBuf.subarray(0, bytesRead).includes(0)) {
            return false
          }
        } finally {
          closeSync(fd)
        }
      }
      const content = readFileSync(absFile, 'utf8')
      if (content.includes('\0')) return false
      return !CONFLICT_MARKER_RE.test(content)
    } catch {
      return false
    }
  }

  const unmergedIndexPaths = new Set<string>()
  try {
    const unmergedOut = exec('git', ['diff', '-z', '--name-only', '--diff-filter=U'], {
      cwd: repoRoot,
      env
    })
    for (const file of unmergedOut.split('\0')) {
      if (file) unmergedIndexPaths.add(file)
    }
  } catch {
    // Ignore if repository has no HEAD commit yet
  }

  const porcelainXyByPath = new Map<string, string>()
  try {
    const statusOut = exec('git', ['status', '--porcelain', '-z', '--untracked-files=all'], {
      cwd: repoRoot,
      env
    })
    for (const item of parsePorcelainNullEntries(statusOut)) {
      const { xy, path: relFile } = item
      porcelainXyByPath.set(relFile, xy)
      const isUnmergedEntry =
        unmergedIndexPaths.has(relFile) || xy.includes('U') || xy === 'AA' || xy === 'DD'
      if (isUnmergedEntry) {
        if (!ignoreIndexUnmergedIfMarkersClean) {
          conflicted.add(relFile)
          continue
        }
        // Only exempt unmerged index entries that are regular readable UTF-8 text files cleanly resolved
        // without conflict markers; binary, symlink, oversized, missing, or delete/modify conflicts MUST be staged explicitly!
        const isDeleteConflict = xy === 'DD' || xy === 'UD' || xy === 'DU'
        if (isDeleteConflict || !isMarkerCleanRegularTextFile(join(repoRoot, relFile))) {
          conflicted.add(relFile)
        }
        continue
      }
      const absFile = join(repoRoot, relFile)
      if (existsSync(absFile)) {
        try {
          const lst = lstatSync(absFile)
          if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 10 * 1024 * 1024) {
            continue
          }
          // Fast 8 KiB probe to skip binary files without allocating 10 MiB UTF-8 strings
          const probeLen = Math.min(lst.size, 8192)
          if (probeLen > 0) {
            const probeBuf = Buffer.allocUnsafe(probeLen)
            const fd = openSync(absFile, 'r')
            try {
              const bytesRead = readSync(fd, probeBuf, 0, probeLen, 0)
              if (probeBuf.subarray(0, bytesRead).includes(0)) {
                continue
              }
            } finally {
              closeSync(fd)
            }
          }
          const content = readFileSync(absFile, 'utf8')
          if (!content.includes('\0') && CONFLICT_MARKER_RE.test(content)) {
            conflicted.add(relFile)
          }
        } catch {
          // Ignore binary / unreadable paths
        }
      }
    }
  } catch {
    // Ignore
  }

  for (const relFile of unmergedIndexPaths) {
    if (porcelainXyByPath.has(relFile)) continue
    if (!ignoreIndexUnmergedIfMarkersClean || !isMarkerCleanRegularTextFile(join(repoRoot, relFile))) {
      conflicted.add(relFile)
    }
  }

  return [...conflicted].sort()
}

export function detectInProgressGitOperation(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
}): string | null {
  const { repoRoot, exec, env } = options
  const markers: Array<{ gitPath: string; label: string }> = [
    { gitPath: 'MERGE_HEAD', label: 'merge' },
    { gitPath: 'REBASE_HEAD', label: 'rebase' },
    { gitPath: 'rebase-merge', label: 'rebase' },
    { gitPath: 'rebase-apply', label: 'rebase' },
    { gitPath: 'CHERRY_PICK_HEAD', label: 'cherry-pick' },
    { gitPath: 'REVERT_HEAD', label: 'revert' }
  ]

  for (const marker of markers) {
    try {
      const resolvedGitPath = resolve(
        repoRoot,
        exec('git', ['rev-parse', '--git-path', marker.gitPath], {
          cwd: repoRoot,
          env
        }).trim()
      )
      if (existsSync(resolvedGitPath)) {
        return marker.label
      }
    } catch {
      const fallbackPath = join(repoRoot, '.git', marker.gitPath)
      if (existsSync(fallbackPath)) {
        return marker.label
      }
    }
  }

  return null
}

export function assertNoLocalConflictsOrInProgressGitOp(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  devBranch: string
  stageLabel: string
  commandName?: 'eggy commit' | 'eggy push'
  allowCleanMergeHead?: boolean
  allowCleanCherryPickHead?: boolean
  localChangesAlreadyCommitted?: boolean
}): void {
  const commandName = options.commandName ?? 'eggy push'
  const activeOp = detectInProgressGitOperation(options)
  const allowCleanMerge = Boolean(options.allowCleanMergeHead && activeOp === 'merge')
  const allowCleanCherryPick = Boolean(
    options.allowCleanCherryPickHead && activeOp === 'cherry-pick'
  )
  const conflicts = detectLocalConflicts({
    ...options,
    ignoreIndexUnmergedIfMarkersClean: allowCleanMerge || allowCleanCherryPick
  })
  const safeCommitNote = options.localChangesAlreadyCommitted
    ? [
        `Note: Your local changes were already safely committed prior to ${options.stageLabel} — zero local work was lost.`
      ]
    : []
  if (conflicts.length > 0) {
    throw new CliError(
      [
        `Unresolved Git merge conflicts detected (${options.stageLabel}): ${conflicts.join(', ')}.`,
        ...safeCommitNote,
        'Automatic conflict resolution in CLI is disabled for safety. Resolve manually or ask your AI coding agent (see AGENTS.md):',
        `  1. Resolve all '<<<<<<< / ======= / >>>>>>>' markers in [${conflicts.join(', ')}] while preserving both 'origin/${options.devBranch}' changes and your branch intent.`,
        "  2. Stage the resolved files and conclude any active merge/rebase (e.g. 'eggy commit' or 'git add -A && git commit --no-edit').",
        `  3. Run '${commandName}' again.`
      ].join('\n')
    )
  }

  if (activeOp && !allowCleanMerge && !allowCleanCherryPick) {
    const resumeTip =
      activeOp === 'merge'
        ? `Conclude it first (e.g. 'eggy commit' or 'git add -A && git commit --no-edit'), then run '${commandName}' again.`
        : `Conclude it first (e.g. 'git add <resolved-files> && git ${activeOp} --continue', or abort via 'git ${activeOp} --abort'), then run '${commandName}' again.`
    throw new CliError(
      [
        `In-progress Git ${activeOp} operation detected (${options.stageLabel}).`,
        ...safeCommitNote,
        resumeTip
      ].join('\n')
    )
  }
}

function parseDeclaredGitmodulesPaths(repoRoot: string): Set<string> {
  const declared = new Set<string>()
  const gitmodulesPath = join(repoRoot, '.gitmodules')
  if (!existsSync(gitmodulesPath)) return declared
  try {
    const lst = lstatSync(gitmodulesPath)
    if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 1024 * 1024) return declared
    const txt = readFileSync(gitmodulesPath, 'utf8')
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^\s*path\s*=\s*(.+?)\s*$/)
      if (m?.[1]) {
        declared.add(m[1].replace(/^["']|["']$/g, '').replace(/\\/g, '/').replace(/\/+$/g, ''))
      }
    }
  } catch {
    // Ignore unreadable .gitmodules
  }
  return declared
}

export function assertSafeStagedFilesBeforeCommit(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  preStagedFiles?: ReadonlySet<string>
  scopedPaths?: readonly string[]
  commandName?: 'eggy commit' | 'eggy push'
}): void {
  const { repoRoot, exec, env, preStagedFiles, scopedPaths } = options
  const commandName = options.commandName ?? 'eggy push'
  const diffNameArgs = [
    'diff',
    '--cached',
    '-z',
    '--name-only',
    '--diff-filter=ACMRT',
    ...(scopedPaths && scopedPaths.length > 0 ? ['--', ...scopedPaths] : [])
  ]
  const stagedRaw = exec('git', diffNameArgs, {
    cwd: repoRoot,
    env
  })
  const stagedPaths: string[] = []
  const violations: string[] = []
  const violatingRelPathSet = new Set<string>()

  const recordViolation = (relPath: string, reason: string): void => {
    violatingRelPathSet.add(relPath)
    violations.push(`${relPath} (${reason})`)
  }
  const configuredStaffStorePaths = collectConfiguredStaffStoreRelPaths(repoRoot, env)

  for (const relPath of stagedRaw.split('\0')) {
    if (!relPath) continue
    stagedPaths.push(relPath)
    const normalizedPath = relPath.replace(/\\/g, '/')
    const trimmedNormalizedPath = normalizedPath.trim()

    if (
      FORBIDDEN_NODE_MODULES_RE.test(normalizedPath) ||
      FORBIDDEN_NODE_MODULES_RE.test(trimmedNormalizedPath)
    ) {
      recordViolation(
        relPath,
        "unignored node_modules artifact — add 'node_modules/' to .gitignore"
      )
      continue
    }

    if (
      FORBIDDEN_DEEPSEC_RE.test(normalizedPath) ||
      FORBIDDEN_DEEPSEC_RE.test(trimmedNormalizedPath)
    ) {
      recordViolation(
        relPath,
        "unignored .deepsec audit artifact — add '.deepsec/' to .gitignore (may contain vulnerability findings & AI Gateway credentials)"
      )
      continue
    }

    const isForbiddenSecretPath =
      isForbiddenSecretFilePath(normalizedPath) ||
      isForbiddenSecretFilePath(trimmedNormalizedPath) ||
      isConfiguredStaffStoreOrSidecar(normalizedPath, configuredStaffStorePaths) ||
      isConfiguredStaffStoreOrSidecar(trimmedNormalizedPath, configuredStaffStorePaths)
    if (isForbiddenSecretPath) {
      recordViolation(relPath, 'sensitive credential/private-key file')
      continue
    }

    const absPath = join(repoRoot, relPath)
    try {
      const lst = lstatSync(absPath)
      if (lst.isSymbolicLink()) {
        const linkTarget = readlinkSync(absPath).replace(/\\/g, '/')
        const trimmedTarget = linkTarget.trim()
        if (
          isForbiddenSecretFilePath(linkTarget) ||
          isForbiddenSecretFilePath(trimmedTarget) ||
          FORBIDDEN_DEEPSEC_RE.test(linkTarget) ||
          FORBIDDEN_DEEPSEC_RE.test(trimmedTarget)
        ) {
          recordViolation(
            relPath,
            `symlink targeting sensitive credential/private-key or .deepsec path '${linkTarget}'`
          )
          continue
        }
        const rootReal = realpathSync(repoRoot)
        if (isAbsolute(linkTarget) || trimmedTarget.startsWith('/')) {
          recordViolation(relPath, 'symlink escapes repository root boundary via absolute target')
          continue
        }
        const lexicalTarget = resolve(dirname(absPath), linkTarget)
        const lexicalRel = relative(rootReal, lexicalTarget)
        if (lexicalRel.startsWith('..') || isAbsolute(lexicalRel)) {
          recordViolation(relPath, 'symlink escapes repository root boundary')
          continue
        }
        if (isConfiguredStaffStoreOrSidecar(lexicalRel.replace(/\\/g, '/'), configuredStaffStorePaths)) {
          recordViolation(relPath, 'symlink targeting configured BACKOFFICE_STAFF_STORE_PATH')
          continue
        }
        if (existsSync(absPath)) {
          const targetReal = realpathSync(absPath)
          const normalizedReal = targetReal.replace(/\\/g, '/')
          const relToRoot = relative(rootReal, targetReal)
          if (relToRoot.startsWith('..') || isAbsolute(relToRoot)) {
            recordViolation(relPath, 'symlink escapes repository root boundary')
            continue
          }
          if (
            isForbiddenSecretFilePath(normalizedReal) ||
            isConfiguredStaffStoreOrSidecar(relToRoot.replace(/\\/g, '/'), configuredStaffStorePaths)
          ) {
            recordViolation(relPath, 'symlink resolving to sensitive credential/private-key file')
            continue
          }
        }
      } else if (lst.isFile() && lst.size > MAX_STAGED_FILE_BYTES) {
        const sizeMb = (lst.size / (1024 * 1024)).toFixed(1)
        recordViolation(relPath, `${sizeMb} MiB exceeds 50 MiB safe Git file limit`)
      }
    } catch {
      // Ignore stat race on transient files
    }
  }

  // Guard against accidental nested `.git` directories staged as orphan `160000` gitlinks without `.gitmodules`
  if (stagedPaths.length > 0) {
    try {
      const stagedSet = new Set(stagedPaths)
      const lsStageRaw = exec(
        'git',
        [
          'ls-files',
          '--stage',
          '-z',
          ...(scopedPaths && scopedPaths.length > 0 ? ['--', ...scopedPaths] : [])
        ],
        { cwd: repoRoot, env }
      )
      let declaredSubmodules: Set<string> | null = null
      for (const rec of lsStageRaw.split('\0')) {
        if (!rec.startsWith('160000 ')) continue
        const tabIdx = rec.indexOf('\t')
        if (tabIdx < 0) continue
        const gitlinkPath = rec.slice(tabIdx + 1)
        if (!gitlinkPath || !stagedSet.has(gitlinkPath)) continue
        if (!declaredSubmodules) {
          declaredSubmodules = parseDeclaredGitmodulesPaths(repoRoot)
        }
        const normGitlink = gitlinkPath.replace(/\\/g, '/').replace(/\/+$/g, '')
        if (!declaredSubmodules.has(normGitlink)) {
          recordViolation(
            gitlinkPath,
            `nested '.git' directory / uninitialized submodule gitlink without .gitmodules — remove '${gitlinkPath}/.git' or register via 'git submodule add' so your files are not committed as an empty folder`
          )
        }
      }
    } catch {
      // Ignore if ls-files --stage is unavailable on synthetic runner
    }
  }

  // Content-level secret & Trojan Source BiDi Unicode scan (fail-closed even on >64 MiB diffs or when `.githooks` is disabled!)
  if (stagedPaths.length > 0) {
    const flaggedSecretInFile = new Set<string>()
    const flaggedBidiInFile = new Set<string>()

    const inspectAddedLine = (filePath: string, lineContent: string): void => {
      if (!flaggedSecretInFile.has(filePath) && STAGED_SECRET_CONTENT_RE.test(lineContent)) {
        flaggedSecretInFile.add(filePath)
        recordViolation(
          filePath,
          'potential hardcoded secret, private key, or auth token detected in staged diff'
        )
      }
      if (!flaggedBidiInFile.has(filePath) && TROJAN_SOURCE_BIDI_RE.test(lineContent)) {
        flaggedBidiInFile.add(filePath)
        recordViolation(
          filePath,
          'bidirectional Unicode control character / Trojan Source CVE-2021-42574 detected'
        )
      }
    }

    const scanUnifiedDiffOutput = (diffRaw: string, defaultFile: string): void => {
      let currentDiffFile = defaultFile
      let inHunk = false
      for (const line of diffRaw.split(/\r?\n/)) {
        if (line.startsWith('diff --git ')) {
          inHunk = false
          continue
        }
        if (!inHunk) {
          if (line.startsWith('+++ b/')) {
            currentDiffFile = line.slice('+++ b/'.length) || defaultFile
            continue
          }
          if (line.startsWith('@@ ')) {
            inHunk = true
          }
          continue
        }
        if (line.startsWith('\\')) continue
        if (!line.startsWith('+')) continue
        inspectAddedLine(currentDiffFile, line.slice(1))
      }
    }

    try {
      const diffRaw = exec(
        'git',
        [
          '-c',
          'core.quotePath=false',
          'diff',
          '--cached',
          '--no-ext-diff',
          '--no-color',
          '-U0',
          '--diff-filter=ACMRT',
          ...(scopedPaths && scopedPaths.length > 0 ? ['--', ...scopedPaths] : [])
        ],
        {
          cwd: repoRoot,
          env
        }
      )
      scanUnifiedDiffOutput(diffRaw, 'staged changes')
    } catch {
      // Fail-closed per-file fallback when combined unified diff exceeds maxBuffer or contains binary stream errors
      for (const relPath of stagedPaths) {
        if (violatingRelPathSet.has(relPath)) continue
        try {
          const singleDiff = exec(
            'git',
            [
              '-c',
              'core.quotePath=false',
              'diff',
              '--cached',
              '--no-ext-diff',
              '--no-color',
              '-U0',
              '--',
              relPath
            ],
            { cwd: repoRoot, env }
          )
          scanUnifiedDiffOutput(singleDiff, relPath)
        } catch {
          // Scan the exact staged index blob with explicit bounds; the working copy may differ
          // from the index and can never establish that the staged content is safe.
          const indexSpec = `:0:${relPath}`
          try {
            const sizeRaw = exec('git', ['cat-file', '-s', indexSpec], { cwd: repoRoot, env }).trim()
            const blobSize = Number(sizeRaw)
            if (!/^\d{1,16}$/.test(sizeRaw) || !Number.isSafeInteger(blobSize)) {
              throw new Error('invalid staged blob size')
            }
            if (blobSize > MAX_STAGED_FILE_BYTES) {
              recordViolation(
                relPath,
                `staged blob of ${(blobSize / (1024 * 1024)).toFixed(1)} MiB exceeds the 50 MiB scan limit and cannot be verified (fail-closed)`
              )
              continue
            }
            const blob = exec('git', ['cat-file', 'blob', indexSpec], {
              cwd: repoRoot,
              env,
              maxBuffer: blobSize + 64 * 1024
            })
            if (!blob.includes('\0')) {
              for (const line of blob.split(/\r?\n/)) {
                inspectAddedLine(relPath, line)
              }
            }
          } catch {
            recordViolation(relPath, 'unable to scan staged file content safely (fail-closed)')
          }
        }
      }
    }
  }

  if (violations.length > 0) {
    let hasHeadCommit = true
    try {
      exec('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: repoRoot, env })
    } catch {
      hasHeadCommit = false
    }
    try {
      const pathsToUnstage =
        preStagedFiles && preStagedFiles.size > 0
          ? stagedPaths.filter((p) => !preStagedFiles.has(p) || violatingRelPathSet.has(p))
          : stagedPaths
      if (!hasHeadCommit) {
        for (const batch of chunkArray(pathsToUnstage, 500)) {
          exec('git', ['rm', '--cached', '-r', '--', ...batch], { cwd: repoRoot, env })
        }
      } else if (preStagedFiles && preStagedFiles.size > 0) {
        for (const batch of chunkArray(pathsToUnstage, 500)) {
          exec('git', ['reset', '--', ...batch], { cwd: repoRoot, env })
        }
      } else {
        exec('git', ['reset'], { cwd: repoRoot, env })
      }
    } catch {
      // Best-effort unstage
    }
    throw new CliError(
      [
        'Refusing to commit unsafe or oversized files (including secret/BiDi violations; unsafe staged entries have been unstaged):',
        ...violations.map((v) => `  - ${v}`),
        `Remove secrets or add unintended paths to '.gitignore', then run '${commandName}' again.`
      ].join('\n')
    )
  }
}

export function collectStagedDiffEntries(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  scopedPaths?: readonly string[]
}): StagedFileChangeEntry[] {
  const { repoRoot, exec, env, scopedPaths } = options
  const pathTail = scopedPaths && scopedPaths.length > 0 ? ['--', ...scopedPaths] : []
  const statusByPath = new Map<
    string,
    { status: 'A' | 'M' | 'D' | 'R' | 'C'; previousPath?: string }
  >()
  try {
    const nameStatusRaw = exec('git', ['diff', '--cached', '-z', '--name-status', ...pathTail], {
      cwd: repoRoot,
      env
    })
    const tokens = nameStatusRaw.split('\0')
    let idx = 0
    while (idx < tokens.length) {
      const rawCode = (tokens[idx] ?? '').trim()
      idx += 1
      if (!rawCode) continue
      const code = (rawCode.charAt(0).toUpperCase() || 'M') as 'A' | 'M' | 'D' | 'R' | 'C'
      const normalizedStatus: 'A' | 'M' | 'D' | 'R' | 'C' =
        code === 'A' || code === 'M' || code === 'D' || code === 'R' || code === 'C' ? code : 'M'
      if (normalizedStatus === 'R' || normalizedStatus === 'C') {
        const origPath = tokens[idx] ?? ''
        const newPath = tokens[idx + 1] ?? ''
        idx += 2
        if (newPath) {
          statusByPath.set(newPath, {
            status: normalizedStatus,
            ...(origPath ? { previousPath: origPath } : {})
          })
        }
      } else {
        const filePath = tokens[idx] ?? ''
        idx += 1
        if (filePath) {
          statusByPath.set(filePath, { status: normalizedStatus })
        }
      }
    }
  } catch {
    // Fallback to empty map
  }

  const numstatByPath = new Map<string, { additions: number; deletions: number }>()
  try {
    const numstatRaw = exec('git', ['diff', '--cached', '-z', '--numstat', ...pathTail], {
      cwd: repoRoot,
      env
    })
    const tokens = numstatRaw.split('\0')
    let idx = 0
    while (idx < tokens.length) {
      const rec = tokens[idx] ?? ''
      idx += 1
      if (!rec) continue
      const parts = rec.split('\t')
      if (parts.length < 3) continue
      const additions = Number.parseInt(parts[0] ?? '0', 10) || 0
      const deletions = Number.parseInt(parts[1] ?? '0', 10) || 0
      const inlinePath = parts.slice(2).join('\t')
      if (inlinePath) {
        numstatByPath.set(inlinePath, { additions, deletions })
      } else {
        // Rename/copy with `-z --numstat`: `<add>\t<del>\t\0<origPath>\0<newPath>\0`
        const newPath = tokens[idx + 1] ?? ''
        idx += 2
        if (newPath) {
          numstatByPath.set(newPath, { additions, deletions })
        }
      }
    }
  } catch {
    // Fallback to zero counts
  }

  const allPaths = new Set<string>([...statusByPath.keys(), ...numstatByPath.keys()])
  const entries: StagedFileChangeEntry[] = []
  for (const p of [...allPaths].sort()) {
    const st = statusByPath.get(p) ?? { status: 'M' as const }
    const ns = numstatByPath.get(p) ?? { additions: 0, deletions: 0 }
    entries.push({
      status: st.status,
      path: p,
      ...(st.previousPath ? { previousPath: st.previousPath } : {}),
      additions: ns.additions,
      deletions: ns.deletions
    })
  }
  return entries
}

function summarizeTopAreas(paths: readonly string[]): string {
  const areas: string[] = []
  for (const rawPath of paths) {
    const clean = rawPath.replace(/\\/g, '/')
    const dir = dirname(clean)
    const area =
      dir === '.'
        ? basename(clean)
        : dir.split('/').slice(0, 2).join('/')
    if (area && !areas.includes(area)) {
      areas.push(area)
    }
    if (areas.length >= 4) break
  }
  if (areas.length === 0) return 'workspace'
  return areas.join(', ')
}

export function buildCommitDescriptionFromStagedEntries(options: {
  entries: readonly StagedFileChangeEntry[]
  breaking?: boolean
  summaryText?: string
}): string {
  const { entries, breaking, summaryText } = options
  if (entries.length === 0) {
    const baseLine = summaryText
      ? `Record governed commit checkpoint for ${summaryText}.`
      : 'Record governed commit checkpoint on active work branch.'
    return breaking ? `BREAKING CHANGE: ${summaryText || 'breaking update'}\n\n${baseLine}` : baseLine
  }

  let totalAdditions = 0
  let totalDeletions = 0
  let addedCount = 0
  let modifiedCount = 0
  let deletedCount = 0
  let renamedCount = 0

  for (const e of entries) {
    totalAdditions += e.additions
    totalDeletions += e.deletions
    if (e.status === 'A' || e.status === 'C') addedCount += 1
    else if (e.status === 'D') deletedCount += 1
    else if (e.status === 'R') renamedCount += 1
    else modifiedCount += 1
  }

  const actionBreakdown: string[] = []
  if (addedCount > 0) actionBreakdown.push(`${addedCount} added`)
  if (modifiedCount > 0) actionBreakdown.push(`${modifiedCount} updated`)
  if (renamedCount > 0) actionBreakdown.push(`${renamedCount} renamed`)
  if (deletedCount > 0) actionBreakdown.push(`${deletedCount} removed`)

  const areasLabel = summarizeTopAreas(entries.map((e) => e.path))
  const fileWord = entries.length === 1 ? 'file' : 'files'
  const headerLine = `Update ${areasLabel} across ${entries.length} ${fileWord} (${actionBreakdown.join(', ')}; +${totalAdditions}/-${totalDeletions} lines):`

  const maxBullets = 12
  const bullets = entries.slice(0, maxBullets).map((entry) => {
    const verb =
      entry.status === 'A'
        ? 'Added'
        : entry.status === 'D'
          ? 'Removed'
          : entry.status === 'R'
            ? 'Renamed'
            : entry.status === 'C'
              ? 'Copied'
              : 'Updated'
    const targetLabel =
      entry.status === 'R' && entry.previousPath
        ? `${entry.previousPath} -> ${entry.path}`
        : entry.path
    return `- ${verb} ${targetLabel} (+${entry.additions}/-${entry.deletions})`
  })

  if (entries.length > maxBullets) {
    bullets.push(`- ... and ${entries.length - maxBullets} additional changed ${entries.length - maxBullets === 1 ? 'file' : 'files'}`)
  }

  const bodyBlock = [headerLine, ...bullets].join('\n')
  if (breaking) {
    return `BREAKING CHANGE: ${summaryText || 'introduce breaking contract update'}\n\n${bodyBlock}`
  }
  return bodyBlock
}

export function scrubDiffForAiPrompt(rawDiff: string, maxChars = 10_000): string {
  const globalSecretRe = new RegExp(STAGED_SECRET_CONTENT_RE.source, 'g')
  const globalBidiRe = new RegExp(TROJAN_SOURCE_BIDI_RE.source, 'g')
  const scrubbed = rawDiff
    .replace(globalSecretRe, '[REDACTED_SECRET]')
    .replace(AI_EXTRA_CREDENTIAL_SCRUB_RE, '[REDACTED_CREDENTIAL]')
    .replace(globalBidiRe, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
  return scrubbed.length > maxChars ? `${scrubbed.slice(0, maxChars)}\n...[truncated]` : scrubbed
}

function sanitizeAiModelOverride(rawModel: string | undefined, fallback: string): string {
  const clean = String(rawModel ?? '').trim()
  if (!clean) return fallback
  return /^[A-Za-z0-9._:-]{2,80}$/.test(clean) ? clean : fallback
}

async function tryGenerateAiCommitTitleAndDescription(options: {
  branchType: string
  effectiveScope: string | null
  breaking: boolean
  fallbackSummary: string
  entries: readonly StagedFileChangeEntry[]
  diffSnippet: string
  allowedTypes: readonly string[]
  env: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
}): Promise<{
  result: { title: string; description: string } | null
  failureReason: string
}> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch
  if (typeof fetchFn !== 'function') {
    return { result: null, failureReason: 'fetch API unavailable in runtime' }
  }

  const geminiKey = (options.env.GEMINI_API_KEY || options.env.GOOGLE_API_KEY || '').trim()
  const openaiKey = (options.env.OPENAI_API_KEY || '').trim()
  const anthropicKey = (options.env.ANTHROPIC_API_KEY || '').trim()
  if (!geminiKey && !openaiKey && !anthropicKey) {
    return {
      result: null,
      failureReason: 'no GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY configured'
    }
  }

  const scopeHint = options.effectiveScope
    ? `Include scope '(${options.effectiveScope})' only if the changes directly relate to '${options.effectiveScope}'; otherwise omit scope.`
    : 'Omit Conventional Commit scope (use `<type>: <summary>` without parentheses).'

  const systemInstruction = [
    'You generate strict Eggy Conventional Commits 1.0.0 messages in JSON format: {"summary":"...","description":"..."}.',
    `Commit type is '${options.branchType}'${options.breaking ? ' (breaking change)' : ''}.`,
    scopeHint,
    'Rules: summary MUST be lowercase concise imperative English (3-50 chars, no type prefix, no trailing period). description MUST be 1-4 concise lines summarizing what changed and why. Never include markdown code fences around JSON.'
  ].join(' ')

  const userPayload = [
    `Branch task summary: ${options.fallbackSummary}`,
    `Changed files (${options.entries.length}):`,
    ...options.entries.slice(0, 20).map((e) => `- [${e.status}] ${e.path} (+${e.additions}/-${e.deletions})`),
    '',
    'Staged diff excerpt:',
    scrubDiffForAiPrompt(options.diffSnippet)
  ].join('\n')

  type AiProviderId = 'gemini' | 'anthropic' | 'openai'
  const availableProviders: AiProviderId[] = []
  const preferredProvider = (options.env.EGGY_AI_PROVIDER || '').trim().toLowerCase()
  const orderedCandidates: Array<{ id: AiProviderId; key: string }> = [
    { id: 'gemini', key: geminiKey },
    { id: 'anthropic', key: anthropicKey },
    { id: 'openai', key: openaiKey }
  ]
  if (preferredProvider === 'gemini' || preferredProvider === 'anthropic' || preferredProvider === 'openai') {
    orderedCandidates.sort((a, b) => (a.id === preferredProvider ? -1 : b.id === preferredProvider ? 1 : 0))
  }
  for (const item of orderedCandidates) {
    if (item.key) availableProviders.push(item.id)
  }

  const modelOverride = options.env.EGGY_AI_MODEL
  const providerErrors: string[] = []

  const parseAiJsonCandidate = (
    rawText: string
  ): { title: string; description: string } | null => {
    const trimmed = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()
    if (!trimmed) return null
    const parsed = JSON.parse(trimmed) as { summary?: unknown; description?: unknown }
    const rawSummary = typeof parsed.summary === 'string' ? parsed.summary.trim() : ''
    const rawDesc = typeof parsed.description === 'string' ? parsed.description.trim() : ''
    if (!rawSummary) return null
    const strippedSummary = rawSummary.replace(
      /^[a-z][a-z0-9-]*(?:\([a-z0-9._-]+\))?!?:\s+/i,
      ''
    )
    const candidateHeader = formatConventionalCommitHeader({
      type: options.branchType,
      scope: options.effectiveScope,
      breaking: options.breaking,
      summary: strippedSummary
    })
    const validatedTitle = validateExplicitCommitTitle(
      candidateHeader,
      options.branchType,
      options.allowedTypes
    )
    const validatedDesc = rawDesc
      ? sanitizeCommitDescriptionInput(rawDesc)
      : buildCommitDescriptionFromStagedEntries({
          entries: options.entries,
          breaking: options.breaking,
          summaryText: strippedSummary
        })
    return { title: validatedTitle, description: validatedDesc }
  }

  for (const provider of availableProviders) {
    try {
      let rawJsonText = ''
      if (provider === 'gemini') {
        const model = sanitizeAiModelOverride(modelOverride, 'gemini-2.5-flash')
        const res = await fetchFn(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(12_000),
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': geminiKey
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [{ role: 'user', parts: [{ text: userPayload }] }],
              generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
            })
          }
        )
        if (!res.ok) {
          providerErrors.push(`gemini HTTP ${res.status}`)
          continue
        }
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        }
        rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
      } else if (provider === 'anthropic') {
        const model = sanitizeAiModelOverride(modelOverride, 'claude-3-5-haiku-latest')
        const res = await fetchFn('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': anthropicKey,
            'anthropic-version': '2023-06-01'
          },
          body: JSON.stringify({
            model,
            max_tokens: 400,
            system: systemInstruction,
            messages: [{ role: 'user', content: userPayload }]
          })
        })
        if (!res.ok) {
          providerErrors.push(`anthropic HTTP ${res.status}`)
          continue
        }
        const data = (await res.json()) as { content?: Array<{ text?: string }> }
        rawJsonText = data.content?.[0]?.text ?? ''
      } else {
        const model = sanitizeAiModelOverride(modelOverride, 'gpt-4o-mini')
        const res = await fetchFn('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openaiKey}`
          },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: userPayload }
            ]
          })
        })
        if (!res.ok) {
          providerErrors.push(`openai HTTP ${res.status}`)
          continue
        }
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>
        }
        rawJsonText = data.choices?.[0]?.message?.content ?? ''
      }

      const parsedResult = parseAiJsonCandidate(rawJsonText)
      if (parsedResult) {
        return { result: parsedResult, failureReason: '' }
      }
      providerErrors.push(`${provider} returned empty or invalid JSON summary`)
    } catch (err) {
      const reason =
        err instanceof Error && err.name === 'TimeoutError'
          ? `${provider} request timed out`
          : `${provider} network error`
      providerErrors.push(reason)
    }
  }

  return {
    result: null,
    failureReason: providerErrors.join('; ') || 'AI provider unavailable'
  }
}

function synthesizeIncrementalCommitSummary(
  entries: readonly StagedFileChangeEntry[],
  taskSummary: string,
  existingSubjects: ReadonlySet<string>,
  headerTemplate: { type: string; scope: string | null; breaking: boolean }
): string {
  const allAdded = entries.every((e) => e.status === 'A' || e.status === 'C')
  const allDeleted = entries.every((e) => e.status === 'D')
  const allRenamed = entries.every((e) => e.status === 'R')
  const verb = allAdded ? 'add' : allDeleted ? 'remove' : allRenamed ? 'rename' : 'update'

  const paths = entries.map((e) => e.path.replace(/\\/g, '/'))
  const allTests = paths.every((p) => /(?:^|\/)(?:test|tests|__tests__|e2e)\/|\.(?:test|spec)\.[a-z0-9]+$/i.test(p))
  const allDocs = paths.every((p) => /(?:^|\/)docs\/|\.md$/i.test(p))

  let target = ''
  if (paths.length === 1) {
    target = basename(paths[0]!)
  } else if (allTests) {
    target = 'tests'
  } else if (allDocs) {
    target = 'docs'
  } else {
    const firstTwo = paths.slice(0, 2).map((p) => basename(p))
    target = paths.length === 2 ? firstTwo.join(' and ') : summarizeTopAreas(paths).split(',')[0]!.trim()
  }

  const cleanTarget = target.replace(/[^A-Za-z0-9._/-]+/g, ' ').trim() || 'files'
  const candidateSummaries = [
    `${verb} ${cleanTarget} for ${taskSummary}`,
    `refine ${cleanTarget} for ${taskSummary}`,
    `${verb} ${cleanTarget} (${entries.length} files)`
  ]

  for (const cand of candidateSummaries) {
    const formatted = formatConventionalCommitHeader({
      ...headerTemplate,
      summary: cand
    })
    if (!existingSubjects.has(formatted)) {
      return formatted
    }
  }

  return formatConventionalCommitHeader({
    ...headerTemplate,
    summary: `${verb} ${cleanTarget} checkpoint ${existingSubjects.size + 1}`
  })
}

export async function resolveAutoCommitTitleAndDescription(options: {
  currentBranch: string
  branchBaseType: string
  branchBreaking: boolean
  configuredEggyTitle: string
  configuredEggyScope: string
  explicitTitle?: string
  explicitDescription?: string
  explicitScope?: string
  noScope?: boolean
  explicitBreaking?: boolean
  forgivePlainExplicitTitle?: boolean
  existingBranchCommitSubjects?: readonly string[]
  ai?: boolean
  entries: readonly StagedFileChangeEntry[]
  diffSnippet?: string
  allowedTypes: readonly string[]
  enforceBranchPrefixOnExplicitTitle?: boolean
  requireExplicitTaskTitleBranchMatch?: boolean
  preserveCanonicalTaskScope?: boolean
  env?: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
  warnings?: string[]
}): Promise<{
  commitTitle: string
  commitDescription: string
  canonicalTaskTitle: string
  taskScope: string | null
  effectiveScope: string | null
  scopeOmittedAsUnrelated: boolean
}> {
  const branchDerivedTitle = deriveCommitTitleFromBranch(options.currentBranch)
  const canonicalTaskTitle =
    options.configuredEggyTitle &&
    doesCommitTitleMatchBranchSlug(options.configuredEggyTitle, options.currentBranch)
      ? options.configuredEggyTitle
      : branchDerivedTitle
  const parsedCanonical = parseConventionalCommitHeader(canonicalTaskTitle) ?? {
    type: options.branchBaseType,
    scope: null,
    breaking: options.branchBreaking,
    summary: options.currentBranch.split('/').slice(1).join(' ').replace(/[_-]+/g, ' ').trim() || 'update'
  }

  const taskScope =
    (options.configuredEggyScope ? validateScopeToken(options.configuredEggyScope) : null) ??
    parsedCanonical.scope

  const isBreaking =
    Boolean(options.explicitBreaking) || options.branchBreaking || parsedCanonical.breaking

  let defaultContextualScope: string | null = null
  let scopeOmittedAsUnrelated = false
  if (options.noScope) {
    defaultContextualScope = null
  } else if (options.explicitScope !== undefined && options.explicitScope.trim()) {
    defaultContextualScope = validateScopeToken(options.explicitScope)
  } else if (taskScope) {
    if (options.preserveCanonicalTaskScope) {
      defaultContextualScope = taskScope
    } else {
      const related = shouldIncludeTaskScopeForStagedFiles(
        taskScope,
        options.entries.map((e) => e.path)
      )
      defaultContextualScope = related ? taskScope : null
      scopeOmittedAsUnrelated = !related
    }
  }

  if (options.explicitTitle !== undefined) {
    let validatedTitle = options.forgivePlainExplicitTitle
      ? normalizeExplicitCommitTitleInput(
          options.explicitTitle,
          options.branchBaseType,
          options.allowedTypes,
          {
            defaultScope: defaultContextualScope,
            defaultBreaking: isBreaking,
            enforceBranchPrefixMatch: options.enforceBranchPrefixOnExplicitTitle
          }
        )
      : validateExplicitCommitTitle(
          options.explicitTitle,
          options.branchBaseType,
          options.allowedTypes,
          { enforceBranchPrefixMatch: options.enforceBranchPrefixOnExplicitTitle }
        )
    const parsedExplicit = parseConventionalCommitHeader(validatedTitle)
    let effectiveScope = parsedExplicit?.scope ?? null
    if (parsedExplicit && (options.noScope || options.explicitScope !== undefined || options.explicitBreaking)) {
      effectiveScope = options.noScope
        ? null
        : options.explicitScope !== undefined
          ? validateScopeToken(options.explicitScope)
          : parsedExplicit.scope
      validatedTitle = formatConventionalCommitHeader({
        type: parsedExplicit.type,
        scope: effectiveScope,
        breaking: Boolean(options.explicitBreaking) || parsedExplicit.breaking,
        summary: parsedExplicit.summary
      })
    }
    const explicitMatchesBranch = doesCommitTitleMatchBranchSlug(
      validatedTitle,
      options.currentBranch
    )
    if (options.requireExplicitTaskTitleBranchMatch && !explicitMatchesBranch) {
      throw new CliError(
        `Task title '${validatedTitle}' must match branch '${options.currentBranch}' 1:1 (expected title matching '${branchDerivedTitle}'). Individual commits may use any valid title without '--set-task-title'.`
      )
    }
    const commitDescription =
      options.explicitDescription !== undefined
        ? sanitizeCommitDescriptionInput(options.explicitDescription)
        : buildCommitDescriptionFromStagedEntries({
            entries: options.entries,
            breaking: parsedExplicit?.breaking || isBreaking,
            summaryText: parsedExplicit?.summary || parsedCanonical.summary
          })
    return {
      commitTitle: validatedTitle,
      commitDescription,
      canonicalTaskTitle:
        options.enforceBranchPrefixOnExplicitTitle && explicitMatchesBranch
          ? validatedTitle
          : canonicalTaskTitle,
      taskScope,
      effectiveScope,
      scopeOmittedAsUnrelated: false
    }
  }

  const effectiveScope = defaultContextualScope

  if (options.ai) {
    const aiOutcome = await tryGenerateAiCommitTitleAndDescription({
      branchType: parsedCanonical.type,
      effectiveScope,
      breaking: isBreaking,
      fallbackSummary: parsedCanonical.summary,
      entries: options.entries,
      diffSnippet: options.diffSnippet ?? '',
      allowedTypes: options.allowedTypes,
      env: options.env ?? process.env,
      fetchImpl: options.fetchImpl
    })
    if (aiOutcome.result) {
      return {
        commitTitle: aiOutcome.result.title,
        commitDescription:
          options.explicitDescription !== undefined
            ? sanitizeCommitDescriptionInput(options.explicitDescription)
            : aiOutcome.result.description,
        canonicalTaskTitle,
        taskScope,
        effectiveScope,
        scopeOmittedAsUnrelated
      }
    }
    options.warnings?.push(
      `AI commit message generation unavailable (${aiOutcome.failureReason}); fell back to deterministic branch-convention message and diff description.`
    )
  }

  const baseCommitTitle = formatConventionalCommitHeader({
    type: parsedCanonical.type,
    scope: effectiveScope,
    breaking: isBreaking,
    summary: parsedCanonical.summary
  })

  const existingSubjectSet = new Set(
    (options.existingBranchCommitSubjects ?? []).map((s) => s.trim()).filter(Boolean)
  )
  const commitTitle =
    !options.preserveCanonicalTaskScope &&
    options.entries.length > 0 &&
    existingSubjectSet.has(baseCommitTitle)
      ? synthesizeIncrementalCommitSummary(
          options.entries,
          parsedCanonical.summary,
          existingSubjectSet,
          {
            type: parsedCanonical.type,
            scope: effectiveScope,
            breaking: isBreaking
          }
        )
      : baseCommitTitle

  const commitDescription =
    options.explicitDescription !== undefined
      ? sanitizeCommitDescriptionInput(options.explicitDescription)
      : buildCommitDescriptionFromStagedEntries({
          entries: options.entries,
          breaking: isBreaking,
          summaryText: parsedCanonical.summary
        })

  return {
    commitTitle,
    commitDescription,
    canonicalTaskTitle,
    taskScope,
    effectiveScope,
    scopeOmittedAsUnrelated
  }
}

const STRICT_JSON_EXCLUDE_RE = /(?:^|\/)(?:tsconfig(?:\.[^/]+)?\.json|\.vscode\/[^/]+\.json)$/i

function isPathContainedInRepoRoot(rootReal: string, candidateAbs: string): boolean {
  if (!existsSync(candidateAbs)) return false
  try {
    const resolvedReal = realpathSync(candidateAbs)
    const st = statSync(resolvedReal)
    if (!st.isFile()) return false
    const rel = relative(rootReal, resolvedReal)
    return Boolean(rel && !rel.startsWith('..') && !rel.startsWith(sep))
  } catch {
    return false
  }
}

function resolveSafeNodeToolInvocation(
  rootReal: string,
  searchDirsAbs: readonly string[],
  jsEntryRelSegments: readonly string[],
  posixBinName: string
): { bin: string; prefixArgs: string[] } | null {
  // Prefer cross-platform JS entrypoint via `process.execPath` (works on Windows, macOS, & Linux without invoking a shell!)
  for (const dirAbs of searchDirsAbs) {
    const jsCandidate = join(dirAbs, 'node_modules', ...jsEntryRelSegments)
    if (isPathContainedInRepoRoot(rootReal, jsCandidate)) {
      return { bin: process.execPath, prefixArgs: [jsCandidate] }
    }
  }
  if (process.platform !== 'win32') {
    for (const dirAbs of searchDirsAbs) {
      const binCandidate = join(dirAbs, 'node_modules', '.bin', posixBinName)
      if (isPathContainedInRepoRoot(rootReal, binCandidate)) {
        return { bin: binCandidate, prefixArgs: [] }
      }
    }
  }
  return null
}

function hasEslintConfigInDir(dirAbs: string): boolean {
  if (
    existsSync(join(dirAbs, 'eslint.config.js')) ||
    existsSync(join(dirAbs, 'eslint.config.mjs')) ||
    existsSync(join(dirAbs, 'eslint.config.cjs')) ||
    existsSync(join(dirAbs, 'eslint.config.ts')) ||
    existsSync(join(dirAbs, 'eslint.config.mts')) ||
    existsSync(join(dirAbs, 'eslint.config.cts')) ||
    existsSync(join(dirAbs, '.eslintrc')) ||
    existsSync(join(dirAbs, '.eslintrc.js')) ||
    existsSync(join(dirAbs, '.eslintrc.cjs')) ||
    existsSync(join(dirAbs, '.eslintrc.json')) ||
    existsSync(join(dirAbs, '.eslintrc.yml')) ||
    existsSync(join(dirAbs, '.eslintrc.yaml'))
  ) {
    return true
  }
  const pkgPath = join(dirAbs, 'package.json')
  if (existsSync(pkgPath)) {
    try {
      const lst = lstatSync(pkgPath)
      if (!lst.isSymbolicLink() && lst.isFile() && lst.size <= 1024 * 1024) {
        const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { eslintConfig?: unknown }
        if (parsed.eslintConfig && typeof parsed.eslintConfig === 'object') {
          return true
        }
      }
    } catch {
      // Ignore malformed package.json
    }
  }
  return false
}

const CODE_TASK_BRANCH_TYPES = new Set(['feat', 'fix', 'security', 'perf', 'refactor'])
const AUTOMATED_TEST_PATH_RE =
  /(?:^|\/)(?:tests?|__tests__|e2e)\/|\.(?:test|spec)\.[a-z0-9]+$/i
const DOC_OR_META_ONLY_PATH_RE =
  /\.(?:md|markdown|mdx|txt|rst|adoc|png|jpe?g|gif|webp|ico|svg|pdf)$/i
const CODE_OR_TEST_EXT_SET = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.tsx',
  '.mts',
  '.cts'
])
const DEFAULT_NPM_NO_TEST_SPECIFIED_RE = /no test specified/i

function isAutomatedTestFilePath(relPath: string): boolean {
  return AUTOMATED_TEST_PATH_RE.test(relPath.replace(/\\/g, '/'))
}

function isProductionSourceFilePath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/')
  if (!norm || isAutomatedTestFilePath(norm) || DOC_OR_META_ONLY_PATH_RE.test(norm)) return false
  if (norm.startsWith('.github/') || norm.startsWith('.githooks/') || norm.startsWith('eggy/')) {
    return false
  }
  return CODE_OR_TEST_EXT_SET.has(extname(norm.toLowerCase()))
}

function readSafeWorkspacePackageJson(
  rootReal: string,
  dirAbs: string
): {
  scripts: Record<string, string>
  hasDeps: boolean
  packageManager?: string
} | null {
  const pkgPath = join(dirAbs, 'package.json')
  if (!isPathContainedInRepoRoot(rootReal, pkgPath)) return null
  try {
    const lst = lstatSync(pkgPath)
    if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 1024 * 1024) return null
    const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      scripts?: Record<string, unknown>
      dependencies?: Record<string, unknown>
      devDependencies?: Record<string, unknown>
      packageManager?: unknown
    }
    const scripts: Record<string, string> = {}
    if (parsed.scripts && typeof parsed.scripts === 'object' && !Array.isArray(parsed.scripts)) {
      for (const [k, v] of Object.entries(parsed.scripts)) {
        if (typeof v === 'string' && v.trim()) {
          scripts[k] = v.trim()
        }
      }
    }
    const hasDeps =
      (Boolean(parsed.dependencies) && Object.keys(parsed.dependencies ?? {}).length > 0) ||
      (Boolean(parsed.devDependencies) && Object.keys(parsed.devDependencies ?? {}).length > 0)
    return {
      scripts,
      hasDeps,
      packageManager:
        typeof parsed.packageManager === 'string' ? parsed.packageManager.trim() : undefined
    }
  } catch {
    return null
  }
}

function resolveSafePackageManagerRunner(
  repoRoot: string,
  rootPkgManager?: string,
  env: NodeJS.ProcessEnv = process.env
): { bin: string; buildArgs: (scriptName: string) => string[]; label: string } | null {
  let pm: 'pnpm' | 'yarn' | 'npm' = 'npm'
  if (
    existsSync(join(repoRoot, 'pnpm-lock.yaml')) ||
    existsSync(join(repoRoot, 'pnpm-workspace.yaml')) ||
    rootPkgManager?.startsWith('pnpm@')
  ) {
    pm = 'pnpm'
  } else if (existsSync(join(repoRoot, 'yarn.lock')) || rootPkgManager?.startsWith('yarn@')) {
    pm = 'yarn'
  }

  if (process.platform === 'win32') {
    const npmExecPath = env.npm_execpath?.trim()
    if (npmExecPath && /\.(?:c|m)?js$/i.test(npmExecPath) && existsSync(npmExecPath)) {
      return {
        bin: process.execPath,
        buildArgs: (scriptName) => [npmExecPath, 'run', scriptName],
        label: pm
      }
    }
    const corepackCandidate = join(dirname(process.execPath), 'node_modules', 'corepack', 'dist', `${pm}.js`)
    if (existsSync(corepackCandidate)) {
      return {
        bin: process.execPath,
        buildArgs: (scriptName) => [corepackCandidate, 'run', scriptName],
        label: pm
      }
    }
    const npmCliCandidate = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
    if (existsSync(npmCliCandidate)) {
      return {
        bin: process.execPath,
        buildArgs: (scriptName) => [npmCliCandidate, 'run', scriptName],
        label: 'npm'
      }
    }
    return null
  }

  return {
    bin: pm,
    buildArgs: (scriptName) => ['run', scriptName],
    label: pm
  }
}

function selectWorkspaceTestScripts(scripts: Record<string, string>): string[] {
  const granularOrder = ['test:unit', 'test:integration', 'test:component', 'test:e2e'] as const
  const selected: string[] = []
  const rawMainTest = scripts.test?.trim() ?? ''
  const hasRealMainTest = Boolean(rawMainTest && !DEFAULT_NPM_NO_TEST_SPECIFIED_RE.test(rawMainTest))

  if (scripts['test:unit']) {
    selected.push('test:unit')
  } else if (hasRealMainTest) {
    selected.push('test')
  }

  for (const suiteKey of granularOrder) {
    if (suiteKey === 'test:unit') continue
    if (!scripts[suiteKey]) continue
    if (selected.includes('test') && rawMainTest.includes(suiteKey)) {
      continue
    }
    selected.push(suiteKey)
  }
  return selected
}

/**
 * Fast incremental verification scoped strictly to uncommitted / modified files so post-sync
 * and pre-commit re-checks run in milliseconds while catching syntax, JSON, lint, and targeted test regressions.
 */
const MAX_INDEX_SYNTAX_CHECK_BYTES = 10 * 1024 * 1024

/** Read a stage-0 index blob as UTF-8 text with an explicit size bound (null when absent or oversized). */
function readStagedIndexBlobText(
  repoRoot: string,
  relPath: string,
  env: NodeJS.ProcessEnv,
  exec: ExecRunner,
  maxBytes: number
): string | null {
  const indexSpec = `:0:${relPath}`
  let sizeRaw: string
  try {
    sizeRaw = exec('git', ['cat-file', '-s', indexSpec], { cwd: repoRoot, env }).trim()
  } catch {
    return null
  }
  const blobSize = Number(sizeRaw)
  if (!/^\d{1,16}$/.test(sizeRaw) || !Number.isSafeInteger(blobSize) || blobSize > maxBytes) {
    return null
  }
  return exec('git', ['cat-file', 'blob', indexSpec], {
    cwd: repoRoot,
    env,
    maxBuffer: blobSize + 64 * 1024
  })
}

/**
 * `--staged` commits the index snapshot, so JSON/JavaScript syntax checks must validate the exact
 * staged blobs (never unstaged working-copy repairs). JavaScript is parsed via `node --check` on
 * stdin with an explicit `--input-type` (never executes user code).
 */
export function runStagedIndexSyntaxChecks(options: {
  repoRoot: string
  candidateRelPaths: readonly string[]
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  log?: (line: string) => void
}): void {
  const { repoRoot, candidateRelPaths, exec = defaultExecRunner, log = () => {} } = options
  const gitEnv = options.env ?? process.env
  const isJsExt = (ext: string): boolean => ext === '.js' || ext === '.mjs' || ext === '.cjs'
  const targets = candidateRelPaths.filter((relPath) => {
    if (!relPath) return false
    const normalized = relPath.replace(/\\/g, '/')
    if (FORBIDDEN_NODE_MODULES_RE.test(normalized)) return false
    const ext = extname(normalized.toLowerCase())
    return (ext === '.json' && !STRICT_JSON_EXCLUDE_RE.test(normalized)) || isJsExt(ext)
  })
  if (targets.length === 0) return

  // Only regular (non-symlink, non-gitlink) stage-0 index entries carry checkable file content
  const regularIndexFiles = new Set<string>()
  for (const batch of chunkArray(targets, 500)) {
    const raw = exec('git', ['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', ...batch], {
      cwd: repoRoot,
      env: gitEnv
    })
    for (const rec of raw.split('\0')) {
      const tabIdx = rec.indexOf('\t')
      if (tabIdx < 0) continue
      const [mode, , stage] = rec.slice(0, tabIdx).split(' ')
      if ((mode === '100644' || mode === '100755') && stage === '0') {
        regularIndexFiles.add(rec.slice(tabIdx + 1))
      }
    }
  }

  const packageTypeCache = new Map<string, 'module' | 'commonjs' | null>()
  const resolveStagedPackageType = (relPath: string): 'module' | 'commonjs' | null => {
    let dirRel = dirname(relPath.replace(/\\/g, '/'))
    while (true) {
      const dirKey = dirRel === '' ? '.' : dirRel
      const cached = packageTypeCache.get(dirKey)
      if (cached !== undefined) return cached
      const pkgRel = dirKey === '.' ? 'package.json' : `${dirKey}/package.json`
      let pkgText: string | null = null
      try {
        pkgText = readStagedIndexBlobText(repoRoot, pkgRel, gitEnv, exec, 1024 * 1024)
      } catch {
        pkgText = null
      }
      if (pkgText !== null) {
        let resolved: 'module' | 'commonjs' | null = null
        try {
          const parsed = JSON.parse(pkgText) as { type?: unknown }
          resolved = parsed.type === 'module' ? 'module' : parsed.type === 'commonjs' ? 'commonjs' : null
        } catch {
          resolved = null
        }
        packageTypeCache.set(dirKey, resolved)
        return resolved
      }
      if (dirKey === '.') {
        packageTypeCache.set(dirKey, null)
        return null
      }
      const parent = dirname(dirKey)
      dirRel = parent === dirKey ? '.' : parent
    }
  }

  const safeSubprocessEnv = buildSafeLocalSubprocessEnv(gitEnv)
  const checkJsSource = (source: string, inputType: 'module' | 'commonjs'): void => {
    exec(process.execPath, ['--check', `--input-type=${inputType}`, '-'], {
      cwd: repoRoot,
      env: safeSubprocessEnv,
      input: source,
      timeoutMs: 15_000,
      maxBuffer: 4 * 1024 * 1024
    })
  }

  const jsCount = targets.filter((p) => isJsExt(extname(p.toLowerCase()))).length
  if (jsCount > 5) {
    log(`Checking staged syntax on ${jsCount} JavaScript file(s)...`)
  }

  for (const relPath of targets) {
    if (!regularIndexFiles.has(relPath)) continue
    let content: string | null
    try {
      content = readStagedIndexBlobText(repoRoot, relPath, gitEnv, exec, MAX_INDEX_SYNTAX_CHECK_BYTES)
    } catch (err) {
      throw new CliError(
        `Unable to read staged content of '${relPath}' for syntax checks: ${formatGitExecError(err)}`
      )
    }
    if (content === null) continue
    const ext = extname(relPath.toLowerCase())
    if (ext === '.json') {
      try {
        JSON.parse(content)
      } catch (err) {
        throw new CliError(
          `Staged JSON syntax check failed in '${relPath}': ${err instanceof Error ? err.message : String(err)}`
        )
      }
      continue
    }
    const declaredType =
      ext === '.mjs' ? 'module' : ext === '.cjs' ? 'commonjs' : resolveStagedPackageType(relPath)
    try {
      if (declaredType) {
        checkJsSource(content, declaredType)
      } else {
        // No explicit package type: mirror Node's syntax detection (CommonJS first, then ES module)
        try {
          checkJsSource(content, 'commonjs')
        } catch (cjsErr) {
          try {
            checkJsSource(content, 'module')
          } catch {
            throw cjsErr
          }
        }
      }
    } catch (err) {
      const errText = formatDiagnosticExecError(err)
      throw new CliError(`Staged syntax check failed in '${relPath}':\n${errText}`)
    }
  }
}

/**
 * Pick the `git rebase --onto <upstream> <lowerBound>` exclusive lower bound from oldest-first
 * `git cherry` output. Only the last commit of the LEADING run of patch-equivalent (`-`) commits may
 * serve as the boundary; once a unique (`+`) commit appears, any later `-` commit must not be used,
 * otherwise the preceding unique commits would be dropped. Returns '' when no safe bound exists
 * (plain `git rebase <upstream>` then replays every unique commit and skips equivalents itself).
 */
export function selectCherryRebaseLowerBound(
  cherryEntries: ReadonlyArray<{ sign: '+' | '-'; sha: string }>
): string {
  let bound = ''
  for (const entry of cherryEntries) {
    if (entry.sign !== '-') break
    bound = entry.sha
  }
  return bound
}

export async function runFastUncommittedFileChecks(options: {
  repoRoot: string
  candidateRelPaths: readonly string[]
  runDeepChecks?: boolean
  repoTrusted?: boolean
  /** Syntax-check the staged index snapshot (`--staged`) instead of the working copy. */
  stagedIndex?: boolean
  warnings?: string[]
  env?: NodeJS.ProcessEnv
  log?: (line: string) => void
}): Promise<void> {
  const {
    repoRoot,
    candidateRelPaths,
    runDeepChecks,
    repoTrusted = true,
    stagedIndex = false,
    warnings,
    env,
    log = () => {}
  } = options
  if (candidateRelPaths.length === 0) return

  let rootReal = repoRoot
  try {
    rootReal = realpathSync(repoRoot)
  } catch {
    rootReal = repoRoot
  }

  const safeExistingFiles: string[] = []
  for (const relPath of candidateRelPaths) {
    if (!relPath || FORBIDDEN_NODE_MODULES_RE.test(relPath.replace(/\\/g, '/'))) continue
    const absPath = join(repoRoot, relPath)
    if (!existsSync(absPath)) continue
    try {
      const lst = lstatSync(absPath)
      if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 10 * 1024 * 1024) continue
      const realAbs = realpathSync(absPath)
      const relToRoot = relative(rootReal, realAbs)
      if (!relToRoot || relToRoot.startsWith('..') || isAbsolute(relToRoot)) continue
      safeExistingFiles.push(relPath)
    } catch {
      continue
    }
  }

  if (stagedIndex) {
    runStagedIndexSyntaxChecks({ repoRoot, candidateRelPaths, env, log })
  }

  if (safeExistingFiles.length === 0) return

  const safeSubprocessEnv = buildSafeLocalSubprocessEnv(env ?? process.env)
  const lintTargets: string[] = []
  const directTestFiles = new Set<string>()
  let hasUncommittedTypeScript = false

  const jsSyntaxTargets = stagedIndex
    ? []
    : safeExistingFiles.filter((relPath) => {
        const ext = extname(relPath.toLowerCase())
        return ext === '.js' || ext === '.mjs' || ext === '.cjs'
      })
  if (jsSyntaxTargets.length > 5) {
    log(`Checking syntax on ${jsSyntaxTargets.length} JavaScript file(s)...`)
  }

  for (const relPath of safeExistingFiles) {
    const absPath = join(repoRoot, relPath)
    const lower = relPath.toLowerCase()
    const ext = extname(lower)

    if (ext === '.ts' || ext === '.tsx') {
      hasUncommittedTypeScript = true
    }

    // 1. Fast strict JSON syntax check on changed `.json` files (excluding JSONC tsconfig/.vscode)
    if (!stagedIndex && ext === '.json' && !STRICT_JSON_EXCLUDE_RE.test(relPath.replace(/\\/g, '/'))) {
      try {
        JSON.parse(readFileSync(absPath, 'utf8'))
      } catch (err) {
        throw new CliError(
          `Uncommitted JSON syntax check failed in '${relPath}': ${err instanceof Error ? err.message : String(err)}`
        )
      }
    }

    // 2. Fast Node 24 AST syntax check on changed pure JavaScript files (`.js` / `.mjs` / `.cjs` — never executes user code!)
    if (!stagedIndex && (ext === '.js' || ext === '.mjs' || ext === '.cjs')) {
      try {
        execFileSync(process.execPath, ['--check', absPath], {
          cwd: repoRoot,
          env: safeSubprocessEnv,
          timeout: 15_000,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe']
        })
      } catch (err) {
        const errText = formatDiagnosticExecError(err)
        throw new CliError(`Uncommitted syntax check failed in '${relPath}':\n${errText}`)
      }
    }

    if (runDeepChecks && repoTrusted) {
      if (CODE_OR_TEST_EXT_SET.has(ext)) {
        lintTargets.push(relPath)
      }
      if (/\.(?:test|spec)\.(?:mjs|cjs|js)$/.test(lower)) {
        directTestFiles.add(relPath)
      } else if (ext === '.mjs' || ext === '.js') {
        const stem = basename(relPath, ext)
        const dirRel = dirname(relPath).replace(/\\/g, '/')
        const candidates = [
          `test/${stem}.test.mjs`,
          `test/${stem}.test.js`,
          `test/unit/${stem}.test.mjs`,
          `test/unit/${stem}.test.js`,
          `test/integration/${stem}.test.mjs`,
          `test/integration/${stem}.test.js`,
          `test/component/${stem}.test.mjs`,
          `test/component/${stem}.test.js`,
          ...(dirRel && dirRel !== '.' ? [`${dirRel}/${stem}.test.mjs`, `${dirRel}/${stem}.test.js`] : [])
        ]
        for (const candidateTest of candidates) {
          if (isPathContainedInRepoRoot(rootReal, join(repoRoot, candidateTest))) {
            directTestFiles.add(candidateTest)
          }
        }
      }
    }
  }

  if (runDeepChecks && !repoTrusted) {
    warnings?.push(
      "Skipped deep tool execution (--check: tsc/eslint/unit-tests) on untrusted third-party repository; ran safe AST/JSON syntax checks only. Audit the repository and run 'git config --local eggy.hooksTrusted true' to enable deep checks."
    )
    return
  }

  if (runDeepChecks && repoTrusted) {
    const isMonorepoWorkspace = existsSync(join(repoRoot, 'pnpm-workspace.yaml'))
    const tsconfigDirsToCheck = new Set<string>()

    if (hasUncommittedTypeScript) {
      for (const relPath of safeExistingFiles) {
        const ext = extname(relPath.toLowerCase())
        if (ext !== '.ts' && ext !== '.tsx') continue
        let walkRel = dirname(relPath).replace(/\\/g, '/')
        let foundNearest = false
        while (true) {
          const checkDir = walkRel === '.' || walkRel === '' ? '.' : walkRel
          const candidateTs = checkDir === '.' ? join(repoRoot, 'tsconfig.json') : join(repoRoot, checkDir, 'tsconfig.json')
          if (existsSync(candidateTs)) {
            tsconfigDirsToCheck.add(checkDir)
            foundNearest = true
            break
          }
          if (checkDir === '.') break
          const parent = dirname(checkDir).replace(/\\/g, '/')
          walkRel = parent === checkDir ? '.' : parent
        }
        if (!foundNearest && !isMonorepoWorkspace && existsSync(join(repoRoot, 'tsconfig.json'))) {
          tsconfigDirsToCheck.add('.')
        }
      }
    }

    for (const tsDirRel of tsconfigDirsToCheck) {
      const tsDirAbs = tsDirRel === '.' ? repoRoot : join(repoRoot, tsDirRel)
      const tscTool = resolveSafeNodeToolInvocation(
        rootReal,
        tsDirAbs === repoRoot ? [repoRoot] : [tsDirAbs, repoRoot],
        ['typescript', 'bin', 'tsc'],
        'tsc'
      )
      if (!tscTool) {
        warnings?.push(`Skipped TypeScript typecheck for '${tsDirRel}': 'tsc' not found in local node_modules.`)
        continue
      }
      const label = tsDirRel === '.' ? 'tsconfig.json' : `${tsDirRel}/tsconfig.json`
      log(`Running TypeScript typecheck (tsc --noEmit) on '${label}' for uncommitted changes...`)
      try {
        await runCommandSyncWithDiagnosticCapture(
          tscTool.bin,
          [...tscTool.prefixArgs, '-p', join(tsDirAbs, 'tsconfig.json'), '--noEmit'],
          {
            cwd: tsDirAbs,
            env: safeSubprocessEnv,
            timeoutMs: 120_000,
            maxBuffer: 16 * 1024 * 1024,
            label: `tsc (${label})`,
            log
          }
        )
      } catch (err) {
        throw new CliError(
          `TypeScript typecheck failed in '${label}' for uncommitted changes:\n${formatDiagnosticExecError(err)}`
        )
      }
    }

    const eslintCheckedWorkspaces = new Set<string>()
    if (lintTargets.length > 0) {
      const lintGroups = new Map<string, string[]>()
      const hasRootEslint = hasEslintConfigInDir(repoRoot)
      for (const relPath of lintTargets) {
        let walkRel = dirname(relPath).replace(/\\/g, '/')
        let matchedWs: string | null = null
        while (walkRel && walkRel !== '.') {
          if (hasEslintConfigInDir(join(repoRoot, walkRel))) {
            matchedWs = walkRel
            break
          }
          const parent = dirname(walkRel).replace(/\\/g, '/')
          walkRel = parent === walkRel ? '.' : parent
        }
        if (matchedWs) {
          const subRel = relative(matchedWs, relPath).replace(/\\/g, '/')
          const list = lintGroups.get(matchedWs) ?? []
          list.push(subRel)
          lintGroups.set(matchedWs, list)
          continue
        }
        if (hasRootEslint) {
          const list = lintGroups.get('.') ?? []
          list.push(relPath)
          lintGroups.set('.', list)
        }
      }

      for (const [wsRel, wsFiles] of lintGroups.entries()) {
        const wsAbs = wsRel === '.' ? repoRoot : join(repoRoot, wsRel)
        const eslintTool = resolveSafeNodeToolInvocation(
          rootReal,
          wsAbs === repoRoot ? [repoRoot] : [wsAbs, repoRoot],
          ['eslint', 'bin', 'eslint.js'],
          'eslint'
        )
        if (!eslintTool) {
          warnings?.push(`Skipped ESLint check (${wsRel === '.' ? 'repository' : wsRel}): 'eslint' not found in local node_modules.`)
          continue
        }
        const scopeLabel = wsRel === '.' ? 'repository' : wsRel
        log(
          `Running incremental ESLint check (${scopeLabel}) on ${wsFiles.length} uncommitted file(s)...`
        )
        const safeWsFiles = wsFiles.map((f) => (f.startsWith('-') ? `./${f}` : f))
        try {
          for (const batch of chunkArray(safeWsFiles, 500)) {
            await runCommandSyncWithDiagnosticCapture(
              eslintTool.bin,
              [...eslintTool.prefixArgs, '--no-warn-ignored', '--max-warnings=0', '--', ...batch],
              {
                cwd: wsAbs,
                env: safeSubprocessEnv,
                timeoutMs: 60_000,
                maxBuffer: 16 * 1024 * 1024,
                label: `eslint (${scopeLabel})`,
                log
              }
            )
          }
          eslintCheckedWorkspaces.add(wsRel)
        } catch (err) {
          throw new CliError(
            `Incremental ESLint check failed on uncommitted files (${scopeLabel}):\n${formatDiagnosticExecError(err)}`
          )
        }
      }
    }

    // Security scan on uncommitted files during `--check` (Trojan Source BiDi + sensitive paths)
    if (!stagedIndex) {
      const configuredStaffStorePaths = collectConfiguredStaffStoreRelPaths(repoRoot, env)
      for (const relPath of safeExistingFiles) {
        const normRel = relPath.replace(/\\/g, '/')
        if (
          isForbiddenSecretFilePath(normRel) ||
          isConfiguredStaffStoreOrSidecar(normRel, configuredStaffStorePaths)
        ) {
          throw new CliError(
            `Security check failed: sensitive credential/private-key file '${relPath}' detected in uncommitted changes.`
          )
        }
        if (isAllowedEnvTemplatePath(normRel)) continue
        const absPath = join(repoRoot, relPath)
        try {
          const text = readFileSync(absPath, 'utf8')
          if (text.includes('\0')) continue
          if (TROJAN_SOURCE_BIDI_RE.test(text)) {
            throw new CliError(
              `Security check failed in '${relPath}': bidirectional Unicode control character / Trojan Source CVE-2021-42574 detected.`
            )
          }
        } catch (err) {
          if (err instanceof CliError) throw err
        }
      }
    }

    // Workspace-aware package.json lint fallback, security scripts, and unit/integration/component/E2E test suites
    const workspacesTestedByPackageScripts = new Set<string>()
    const activeCheckRoot = safeSubprocessEnv.EGGY_RUNNING_COMMIT_CHECKS
    const isSameRepoRecursiveCheck =
      activeCheckRoot === '1' || activeCheckRoot === rootReal
    if (!isSameRepoRecursiveCheck && lintTargets.length > 0) {
      const affectedPkgDirs = new Set<string>()
      for (const relPath of lintTargets) {
        let walkRel = dirname(relPath).replace(/\\/g, '/')
        let matchedPkgDir: string | null = null
        while (true) {
          const checkDir = walkRel === '.' || walkRel === '' ? '.' : walkRel
          const candidatePkg =
            checkDir === '.' ? join(repoRoot, 'package.json') : join(repoRoot, checkDir, 'package.json')
          if (existsSync(candidatePkg)) {
            matchedPkgDir = checkDir
            break
          }
          if (checkDir === '.') break
          const parent = dirname(checkDir).replace(/\\/g, '/')
          walkRel = parent === checkDir ? '.' : parent
        }
        if (matchedPkgDir) {
          affectedPkgDirs.add(matchedPkgDir)
        }
      }
      // In a monorepo, avoid running both root '.' and sub-workspaces redundantly when root '.' is already selected
      const targetPkgDirs =
        isMonorepoWorkspace && affectedPkgDirs.has('.')
          ? ['.']
          : [...affectedPkgDirs].sort()

      const rootPkgMeta = readSafeWorkspacePackageJson(rootReal, repoRoot)
      const pmRunner = resolveSafePackageManagerRunner(
        repoRoot,
        rootPkgMeta?.packageManager,
        safeSubprocessEnv
      )
      const childCheckEnv: NodeJS.ProcessEnv = {
        ...safeSubprocessEnv,
        EGGY_RUNNING_COMMIT_CHECKS: rootReal
      }

      for (const wsRel of targetPkgDirs) {
        const wsAbs = wsRel === '.' ? repoRoot : join(repoRoot, wsRel)
        const pkgMeta = readSafeWorkspacePackageJson(rootReal, wsAbs)
        if (!pkgMeta) continue
        const scopeLabel = wsRel === '.' ? 'repository' : wsRel
        const hasNodeModules =
          existsSync(join(wsAbs, 'node_modules')) || existsSync(join(repoRoot, 'node_modules'))

        const runPkgScript = async (scriptName: string, category: string, timeoutMs: number): Promise<boolean> => {
          const scriptCmd = pkgMeta.scripts[scriptName]
          if (!scriptCmd) return false
          const isPureNodeScript = /^node(?:\s|$)/.test(scriptCmd)
          if (pkgMeta.hasDeps && !hasNodeModules && !isPureNodeScript) {
            warnings?.push(
              `Skipped ${category} script '${scriptName}' (${scopeLabel}): dependencies are not installed yet (run 'pnpm install' first).`
            )
            return false
          }
          if (!pmRunner) {
            warnings?.push(
              `Skipped ${category} script '${scriptName}' (${scopeLabel}): no safe Node package manager runner available.`
            )
            return false
          }
          log(`Running ${category} ('${pmRunner.label} run ${scriptName}' in ${scopeLabel})...`)
          try {
            await runCommandSyncWithDiagnosticCapture(
              pmRunner.bin,
              pmRunner.buildArgs(scriptName),
              {
                cwd: wsAbs,
                env: childCheckEnv,
                timeoutMs,
                maxBuffer: 16 * 1024 * 1024,
                label: `${scriptName} (${scopeLabel})`,
                log
              }
            )
            return true
          } catch (err) {
            throw new CliError(
              `${category} ('${scriptName}' in ${scopeLabel}) failed:\n${formatDiagnosticExecError(err)}`
            )
          }
        }

        // Fallback lint script when ESLint wasn't already run directly for this workspace
        if (!eslintCheckedWorkspaces.has(wsRel) && pkgMeta.scripts.lint) {
          await runPkgScript('lint', 'Lint check', 120_000)
        }

        // Configured repository security script (`check:security` / `security:check`)
        for (const secScript of ['check:security', 'security:check'] as const) {
          if (pkgMeta.scripts[secScript]) {
            await runPkgScript(secScript, 'Security check', 120_000)
          }
        }

        // Unit, integration, component, and E2E test suites
        const testScripts = selectWorkspaceTestScripts(pkgMeta.scripts)
        for (const testScript of testScripts) {
          const ran = await runPkgScript(testScript, `Test suite`, 300_000)
          if (ran) {
            workspacesTestedByPackageScripts.add(wsRel)
          }
        }
      }
    }

    for (const testRel of directTestFiles) {
      const normTest = testRel.replace(/\\/g, '/')
      const alreadyCoveredByWsSuite =
        workspacesTestedByPackageScripts.has('.') ||
        [...workspacesTestedByPackageScripts].some(
          (ws) => ws !== '.' && normTest.startsWith(`${ws}/`)
        )
      if (alreadyCoveredByWsSuite) continue
      const absTest = join(repoRoot, testRel)
      if (!isPathContainedInRepoRoot(rootReal, absTest)) continue
      log(`Running targeted unit test '${testRel}' for uncommitted changes...`)
      try {
        await runCommandSyncWithDiagnosticCapture(process.execPath, ['--test', absTest], {
          cwd: repoRoot,
          env: safeSubprocessEnv,
          timeoutMs: 120_000,
          maxBuffer: 16 * 1024 * 1024,
          label: `unit test '${testRel}'`,
          log
        })
      } catch (err) {
        throw new CliError(
          `Targeted unit test '${testRel}' failed for uncommitted changes:\n${formatDiagnosticExecError(err)}`
        )
      }
    }
  }
}

export async function runLocalGovernanceVerifiers(options: {
  repoRoot: string
  env?: NodeJS.ProcessEnv
  commandName: 'eggy commit' | 'eggy push'
  log?: (line: string) => void
}): Promise<void> {
  const { repoRoot, env, commandName, log = () => {} } = options
  const safeSubprocessEnv = buildSafeLocalSubprocessEnv(env ?? process.env)
  let rootReal = repoRoot
  try {
    rootReal = realpathSync(repoRoot)
  } catch {
    rootReal = repoRoot
  }
  for (const relScript of LOCAL_GOVERNANCE_VERIFIERS) {
    const fullScript = join(repoRoot, relScript)
    if (!existsSync(fullScript)) continue
    try {
      const lst = lstatSync(fullScript)
      if (lst.isSymbolicLink() || !lst.isFile()) continue
      const scriptReal = realpathSync(fullScript)
      const relToRoot = relative(rootReal, scriptReal)
      if (!relToRoot || relToRoot.startsWith('..') || isAbsolute(relToRoot)) continue
    } catch {
      continue
    }
    log(`Running fast local verifier '${relScript}'...`)
    try {
      await runCommandSyncWithDiagnosticCapture(process.execPath, [fullScript], {
        cwd: repoRoot,
        env: safeSubprocessEnv,
        timeoutMs: 60_000,
        label: `verifier '${relScript}'`,
        log
      })
    } catch (err) {
      const stageWord = commandName === 'eggy push' ? 'pre-push' : 'pre-commit'
      throw new CliError(
        `Local ${stageWord} governance check '${relScript}' failed:\n${formatDiagnosticExecError(err)}\nFix the reported violation locally (or pass '--skip-verify') and run '${commandName}' again.`
      )
    }
  }
}

function listUncommittedCandidatePaths(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  scopedPaths?: readonly string[]
  stagedOnly?: boolean
  trackedOnly?: boolean
}): string[] {
  const { repoRoot, exec, env, scopedPaths, stagedOnly, trackedOnly } = options
  const paths = new Set<string>()
  if (stagedOnly) {
    try {
      const stagedRaw = exec(
        'git',
        [
          'diff',
          '--cached',
          '-z',
          '--name-only',
          '--diff-filter=d',
          ...(scopedPaths && scopedPaths.length > 0 ? ['--', ...scopedPaths] : [])
        ],
        { cwd: repoRoot, env }
      )
      for (const p of stagedRaw.split('\0')) {
        if (p) paths.add(p)
      }
    } catch {
      // Ignore
    }
    return [...paths].sort()
  }
  try {
    const statusRaw = exec(
      'git',
      [
        'status',
        '--porcelain',
        '-z',
        trackedOnly ? '--untracked-files=no' : '--untracked-files=all',
        ...(scopedPaths && scopedPaths.length > 0 ? ['--', ...scopedPaths] : [])
      ],
      {
        cwd: repoRoot,
        env
      }
    )
    for (const item of parsePorcelainNullEntries(statusRaw)) {
      if (item.xy.includes('D')) continue
      if (item.path) paths.add(item.path)
    }
  } catch {
    // Ignore
  }
  return [...paths].sort()
}

function validateAndNormalizeRepoTargetPaths(options: {
  repoRoot: string
  baseCwd: string
  rawPaths: readonly string[]
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}): string[] {
  const { repoRoot, baseCwd, rawPaths, exec, env } = options
  let canonicalRoot = repoRoot
  let canonicalCwd = baseCwd
  try {
    canonicalRoot = realpathSync(repoRoot)
  } catch {
    canonicalRoot = repoRoot
  }
  try {
    canonicalCwd = realpathSync(baseCwd)
  } catch {
    canonicalCwd = baseCwd
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of rawPaths) {
    const trimmed = String(raw ?? '').trim()
    if (!trimmed || trimmed.startsWith('-')) {
      throw new CliError(`Invalid file path '${raw}'.`)
    }
    const resolvedAbs = resolve(canonicalCwd, trimmed)
    const relToRoot = relative(canonicalRoot, resolvedAbs).replace(/\\/g, '/')
    if (!relToRoot || relToRoot === '.' || relToRoot.startsWith('..') || relToRoot.startsWith('/')) {
      throw new CliError(
        `File path '${raw}' must be a relative file or subdirectory inside repository '${repoRoot}'.`
      )
    }
    let trackedInGit = false
    if (!existsSync(resolvedAbs)) {
      try {
        const trackedOut = exec('git', ['ls-files', '--', relToRoot], { cwd: repoRoot, env }).trim()
        trackedInGit = trackedOut.length > 0
      } catch {
        trackedInGit = false
      }
    }
    if (!existsSync(resolvedAbs) && !trackedInGit) {
      throw new CliError(
        `File path '${raw}' was not found in repository '${repoRoot}' (if you meant a commit summary, pass '-m "<summary>"' or '--title "<type>: <summary>"').`
      )
    }
    if (!seen.has(relToRoot)) {
      seen.add(relToRoot)
      out.push(relToRoot)
    }
  }
  return out
}

function ensureGitAuthorIdentityBeforeCommit(options: {
  repoRoot: string
  exec: ExecRunner
  env: NodeJS.ProcessEnv
  commandName: string
  preResolvedIdentity?: AuthenticatedIdentity
  storedUserHint?: { login: string; name: string; email: string } | null
}): void {
  const { repoRoot, exec, env, commandName, preResolvedIdentity, storedUserHint } = options
  let currentName = ''
  let currentEmail = ''
  try {
    currentName = exec('git', ['config', '--get', 'user.name'], { cwd: repoRoot, env }).trim()
  } catch {
    currentName = ''
  }
  try {
    currentEmail = exec('git', ['config', '--get', 'user.email'], { cwd: repoRoot, env }).trim()
  } catch {
    currentEmail = ''
  }
  if (currentName && currentEmail) return

  const fallbackName =
    preResolvedIdentity?.name ||
    preResolvedIdentity?.login ||
    storedUserHint?.name ||
    storedUserHint?.login ||
    ''
  const fallbackEmail =
    preResolvedIdentity?.email ||
    (preResolvedIdentity?.id && preResolvedIdentity?.login
      ? `${preResolvedIdentity.id}+${preResolvedIdentity.login}@users.noreply.github.com`
      : '') ||
    storedUserHint?.email ||
    (storedUserHint?.login ? `${storedUserHint.login}@users.noreply.github.com` : '')

  if (!currentName && fallbackName) {
    try {
      exec('git', ['config', 'user.name', fallbackName], { cwd: repoRoot, env })
      currentName = fallbackName
    } catch {
      // Ignore read-only config
    }
  }
  if (!currentEmail && fallbackEmail) {
    try {
      exec('git', ['config', 'user.email', fallbackEmail], { cwd: repoRoot, env })
      currentEmail = fallbackEmail
    } catch {
      // Ignore read-only config
    }
  }

  if (!currentName || !currentEmail) {
    throw new CliError(
      [
        'Git author identity (user.name / user.email) is not configured yet on this machine.',
        `Configure your Git author identity once, then run '${commandName}' again:`,
        '  git config --global user.name "Your Name"',
        '  git config --global user.email "you@example.com"'
      ].join('\n')
    )
  }
}

export async function runCommitWorkflow(
  options: CommitWorkflowOptions = {}
): Promise<CommitWorkflowResult> {
  const env = options.env ?? process.env
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const commandName = options.commandName ?? 'eggy commit'
  const requireOriginRemote = options.requireOriginRemote ?? commandName === 'eggy push'
  const requireRemoteBaseSync = options.requireRemoteBaseSync ?? commandName === 'eggy push'
  const allowZeroChangesIfAheadOfBase =
    options.allowZeroChangesIfAheadOfBase ?? commandName === 'eggy push'
  const concludeActiveMergeIfClean =
    options.concludeActiveMergeIfClean ?? commandName === 'eggy commit'
  const persistBranchEggyTitle =
    options.persistBranchEggyTitle ?? commandName === 'eggy push'
  const enforceBranchPrefixOnExplicitTitle = Boolean(
    (options.enforceBranchPrefixOnExplicitTitle ?? commandName === 'eggy push') ||
      persistBranchEggyTitle
  )
  const parsedCustomTimeout = Number(options.timeoutMs ?? 0)
  const hasExplicitTimeout = Number.isFinite(parsedCustomTimeout) && parsedCustomTimeout > 0
  const gitNetworkTimeoutMs = hasExplicitTimeout
    ? parsedCustomTimeout
    : requireRemoteBaseSync
      ? 120_000
      : 15_000
  const gitCommitTimeoutMs = Math.max(120_000, gitNetworkTimeoutMs)
  const warnings: string[] = []

  if (options.scope !== undefined && options.noScope) {
    throw new CliError('Cannot combine --scope with --no-scope.')
  }
  const hasExplicitTargetPaths = Boolean(options.targetPaths && options.targetPaths.length > 0)
  if (
    [options.stagedOnly, options.trackedOnly, hasExplicitTargetPaths, options.allowEmpty].filter(
      Boolean
    ).length > 1
  ) {
    throw new CliError(
      'Specify at most one of --staged, --tracked (-u), explicit file paths (--file), or --allow-empty.'
    )
  }

  if (commandName === 'eggy push') {
    checkRequiredCommands({ exec, env })
  } else {
    try {
      exec('git', ['--version'], { env })
    } catch {
      throw new CliError("Required command 'git' was not found in PATH. Install Git first.")
    }
  }

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env }).trim()
    )
  } catch {
    throw new CliError(
      `Current directory '${baseCwd}' is not inside a Git repository. Run '${commandName}' inside a cloned or 'eggy create'-initialized repository.`
    )
  }

  let currentBranch = ''
  try {
    currentBranch = exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
      cwd: repoRoot,
      env
    }).trim()
  } catch {
    throw new CliError(
      `Repository is in detached HEAD state. Check out a work branch (\`<type>/<slug>\`) before running \`${commandName}\`.`
    )
  }

  const repoCfg = loadRepoEggyPushConfig(repoRoot, options.devBranch)
  const releaseStem = repoCfg.releaseBranch || 'release'
  const hotfixStem = repoCfg.hotfixBranch || 'hotfix'
  const protectedBranches = new Set(
    [repoCfg.mainBranch, repoCfg.devBranch, repoCfg.hotfixBranch ?? '', releaseStem].filter(Boolean)
  )
  if (protectedBranches.has(currentBranch)) {
    let hasDirtyEditsOnProtected = false
    try {
      hasDirtyEditsOnProtected =
        exec('git', ['status', '--porcelain'], { cwd: repoRoot, env }).trim().length > 0
    } catch {
      hasDirtyEditsOnProtected = false
    }
    const rescueHint = hasDirtyEditsOnProtected
      ? `\nYour uncommitted local changes are safe — move them onto a governed task branch in one command:\n  eggy task feat "<short-task-title>" --carry`
      : `\nStart a governed task branch first:\n  eggy task feat "<short-task-title>"`
    throw new CliError(
      `Refusing to run '${commandName}' directly on protected branch '${currentBranch}'. Switch to a feature/fix branch ('<type>/<slug>') first.${rescueHint}`
    )
  }
  if (currentBranch.startsWith('release/') || currentBranch.startsWith(`${releaseStem}/`)) {
    throw new CliError(
      `Refusing to run '${commandName}' directly on release branch '${currentBranch}'. Run 'eggy release' / 'eggy production' to ship '${currentBranch}' into '${repoCfg.mainBranch}', run 'eggy task fix "<title>" --release' for a staging bug fix, or run 'eggy task <type> "<summary>" --carry' to create an Issue and branch non-fix work from '${repoCfg.devBranch}'.`
    )
  }
  if (
    currentBranch.startsWith('hotfix/') ||
    (repoCfg.hotfixBranch && currentBranch.startsWith(`${repoCfg.hotfixBranch}/`))
  ) {
    throw new CliError(
      `Refusing to run '${commandName}' directly on hotfix branch '${currentBranch}'. Run 'eggy production --hotfix' to ship '${currentBranch}' into '${repoCfg.mainBranch}', run 'eggy task fix "<title>" --hotfix' for a hotfix bug fix, or run 'eggy task <type> "<summary>" --carry' to create an Issue and branch non-fix work from '${repoCfg.devBranch}'.`
    )
  }

  let configuredBranchBase = ''
  try {
    configuredBranchBase = exec(
      'git',
      ['config', '--get', `branch.${currentBranch}.eggyBase`],
      { cwd: repoRoot, env }
    ).trim()
  } catch {
    configuredBranchBase = ''
  }

  let targetBaseBranch: string
  if (options.preResolvedTargetBaseBranch) {
    targetBaseBranch = options.preResolvedTargetBaseBranch
  } else if (options.hotfix) {
    if (!repoCfg.hotfixBranch) {
      throw new CliError(
        `Hotfix branch is disabled ('hotfixBranch: null' in .github/eggy.json). Configure 'hotfixBranch' before running '${commandName} --hotfix'.`
      )
    }
    if (
      configuredBranchBase &&
      (configuredBranchBase === repoCfg.hotfixBranch ||
        configuredBranchBase.startsWith(`${repoCfg.hotfixBranch}/`))
    ) {
      targetBaseBranch = validateBranchNameInput(configuredBranchBase, 'branch eggyBase')
    } else {
      let localTrackedHotfix = ''
      try {
        const trackedOut = exec(
          'git',
          [
            'for-each-ref',
            '--sort=-version:refname',
            '--format=%(refname:short)',
            `refs/remotes/origin/${repoCfg.hotfixBranch}/v*`
          ],
          { cwd: repoRoot, env }
        ).trim()
        const firstLine = trackedOut.split(/\r?\n/)[0]?.trim() ?? ''
        if (firstLine.startsWith('origin/')) {
          localTrackedHotfix = firstLine.slice('origin/'.length)
        }
      } catch {
        localTrackedHotfix = ''
      }
      targetBaseBranch = localTrackedHotfix || `${repoCfg.hotfixBranch}/v0.1.0`
    }
  } else if (options.baseBranch) {
    targetBaseBranch = validateBranchNameInput(options.baseBranch, 'base-branch')
  } else if (options.devBranch) {
    targetBaseBranch = repoCfg.devBranch
  } else if (configuredBranchBase) {
    targetBaseBranch = validateBranchNameInput(configuredBranchBase, 'branch eggyBase')
  } else {
    targetBaseBranch = repoCfg.devBranch
  }

  if (targetBaseBranch === repoCfg.mainBranch) {
    throw new CliError(
      `Refusing to target production branch '${repoCfg.mainBranch}' with '${commandName}'. Merge your work branch into '${repoCfg.devBranch}'${repoCfg.hotfixBranch ? ` (or '${repoCfg.hotfixBranch}/v*')` : ''} first, then run 'eggy release' / 'eggy production'.`
    )
  }

  const escapedReleaseStem = releaseStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const escapedHotfixStem = hotfixStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const semverBranchSuffixSource =
    'v(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(alpha|beta|rc)\\.(0|[1-9]\\d*))?'
  const validVersionedReleaseTargetRe = new RegExp(
    `^(?:release|${escapedReleaseStem})/${semverBranchSuffixSource}$`
  )
  const validVersionedHotfixTargetRe = new RegExp(
    `^(?:hotfix|${escapedHotfixStem})/${semverBranchSuffixSource}$`
  )
  const isReleaseFamilyTarget =
    targetBaseBranch === 'release' ||
    targetBaseBranch.startsWith('release/') ||
    targetBaseBranch === releaseStem ||
    targetBaseBranch.startsWith(`${releaseStem}/`)
  const isHotfixFamilyTarget =
    targetBaseBranch === 'hotfix' ||
    targetBaseBranch.startsWith('hotfix/') ||
    targetBaseBranch === hotfixStem ||
    targetBaseBranch.startsWith(`${hotfixStem}/`)
  const isHotfixOrReleaseStagingTarget = isReleaseFamilyTarget || isHotfixFamilyTarget

  if (isHotfixFamilyTarget && !repoCfg.hotfixBranch) {
    throw new CliError(
      `Hotfix branch is disabled ('hotfixBranch: null' in .github/eggy.json); cannot target '${targetBaseBranch}'.`
    )
  }
  if (isReleaseFamilyTarget && !validVersionedReleaseTargetRe.test(targetBaseBranch)) {
    throw new CliError(
      `Invalid release staging target branch '${targetBaseBranch}'. Release staging branches must use strict 'v<major>.<minor>.<patch>' SemVer naming (e.g. '${releaseStem}/v0.2.0').`
    )
  }
  if (isHotfixFamilyTarget && !validVersionedHotfixTargetRe.test(targetBaseBranch)) {
    throw new CliError(
      `Invalid hotfix target branch '${targetBaseBranch}'. Hotfix branches must use strict 'v<major>.<minor>.<patch>' SemVer naming (e.g. '${hotfixStem}/v0.2.1').`
    )
  }

  if (isHotfixOrReleaseStagingTarget) {
    const isFixWorkBranch =
      currentBranch.startsWith('fix/') && currentBranch.length > 'fix/'.length
    if (!isFixWorkBranch) {
      const fixCmdHint = isReleaseFamilyTarget
        ? 'eggy task fix "<title>" --release'
        : 'eggy task fix "<title>" --hotfix'
      const nonFixTypeCandidate = (() => {
        const slashIdx = currentBranch.indexOf('/')
        const rawPrefix =
          slashIdx > 0
            ? currentBranch.slice(0, slashIdx).replace(/-breaking$/, '')
            : 'feat'
        return repoCfg.allowedTypes.includes(rawPrefix) ? rawPrefix : 'feat'
      })()
      throw new CliError(
        `Pull Requests targeting '${targetBaseBranch}' must originate from a 'fix/...' branch without breaking changes (got '${currentBranch}'). Run '${fixCmdHint}' for a bug fix, or run 'eggy task ${nonFixTypeCandidate} "<summary>" --carry' to create an Issue and branch from '${repoCfg.devBranch}'.`
      )
    }
    if (options.breaking) {
      throw new CliError(
        `Breaking changes are not allowed on '${currentBranch}' targeting staging branch '${targetBaseBranch}'. Remove '--breaking' (release/hotfix fixes must stay backward compatible), or run 'eggy task fix "<summary>" --breaking --carry' to ship the breaking change through '${repoCfg.devBranch}'.`
      )
    }
  }
  const assertNoBreakingChangeOnStagingTarget = (
    commitTitle: string | undefined,
    commitDescription: string | undefined
  ): void => {
    if (!isHotfixOrReleaseStagingTarget) return
    const parsedHeader = commitTitle ? parseConventionalCommitHeader(commitTitle) : null
    const headerBreaking = Boolean(parsedHeader?.breaking)
    const footerBreaking = commitDescription ? /^BREAKING[ -]CHANGE:/m.test(commitDescription) : false
    if (headerBreaking || footerBreaking) {
      throw new CliError(
        `Breaking changes are not allowed on '${currentBranch}' targeting staging branch '${targetBaseBranch}' (resolved message '${commitTitle ?? ''}' is breaking). Remove the '!' / 'BREAKING CHANGE:' marker, or ship the breaking change through '${repoCfg.devBranch}'.`
      )
    }
    if (commitTitle !== undefined && commitTitle.trim()) {
      if (!parsedHeader || parsedHeader.type !== 'fix') {
        const redirectType =
          parsedHeader?.type && repoCfg.allowedTypes.includes(parsedHeader.type)
            ? parsedHeader.type
            : 'feat'
        const redirectSummary = parsedHeader?.summary || '<summary>'
        throw new CliError(
          `Non-fix commit '${commitTitle}' (type '${parsedHeader?.type ?? 'unknown'}') is not allowed on '${currentBranch}' targeting '${targetBaseBranch}' — '${targetBaseBranch}' strictly accepts non-breaking 'fix' commits only. Run 'eggy task ${redirectType} "${redirectSummary}" --carry' to create an Issue and branch from '${repoCfg.devBranch}'.`
        )
      }
    }
  }

  if (
    repoCfg.dependabotMode === 'branch-pool' &&
    repoCfg.dependabotPoolBranch &&
    currentBranch === repoCfg.dependabotPoolBranch
  ) {
    throw new CliError(
      `'${currentBranch}' is a bot-only dependency pool branch; humans cannot commit directly to it. Run 'eggy deps promote' to merge it into '${repoCfg.devBranch}'.`
    )
  }

  const isSystemSyncBranch = isSystemMainToDevSyncBranch(currentBranch, repoCfg.mainBranch)
  const effectiveEnforceBranchPrefix = isSystemSyncBranch ? false : enforceBranchPrefixOnExplicitTitle
  const branchSpec = isSystemSyncBranch
    ? { baseType: 'chore', breaking: false }
    : validateWorkBranchForPush(currentBranch, repoCfg.allowedTypes)

  let rawOriginUrl = ''
  let hasOriginRemote = false
  try {
    rawOriginUrl = exec('git', ['remote', 'get-url', 'origin'], { cwd: repoRoot, env }).trim()
    hasOriginRemote = Boolean(rawOriginUrl)
  } catch {
    hasOriginRemote = false
  }

  if (!hasOriginRemote && requireOriginRemote) {
    throw new CliError("Git remote 'origin' is not configured in this repository.")
  }

  const safeOriginUrl = hasOriginRemote ? validateGitRemoteUrl(rawOriginUrl) : ''
  const parsedRemoteRepo = options.repo
    ? (() => {
        const t = parseRepoTarget(options.repo)
        if (!t.owner) {
          throw new CliError(`--repo must be in '<owner>/<repo>' format (got '${options.repo}').`)
        }
        return { owner: t.owner, repo: t.name }
      })()
    : safeOriginUrl
      ? parseGitHubRepoFromRemoteUrl(safeOriginUrl)
      : null

  if (!parsedRemoteRepo && requireOriginRemote) {
    throw new CliError(
      `Could not infer GitHub '<owner>/<repo>' from remote origin '${safeOriginUrl}'. Pass '--repo <owner>/<repo>'.`
    )
  }

  const owner = parsedRemoteRepo?.owner ?? ''
  const repo = parsedRemoteRepo?.repo ?? (basename(repoRoot) || 'local-repo')
  const fullRepo = owner ? `${owner}/${repo}` : repo

  const gitLocalEnv: NodeJS.ProcessEnv = buildSafeLocalSubprocessEnv(env)
  if (!process.stdin.isTTY && !gitLocalEnv.GIT_SSH_COMMAND) {
    gitLocalEnv.GIT_SSH_COMMAND = 'ssh -o BatchMode=yes'
  }

  const validatedTargetPaths =
    options.targetPaths && options.targetPaths.length > 0
      ? validateAndNormalizeRepoTargetPaths({
          repoRoot,
          baseCwd,
          rawPaths: options.targetPaths,
          exec,
          env: gitLocalEnv
        })
      : []

  let configuredEggyTitle = ''
  try {
    configuredEggyTitle = exec('git', ['config', '--get', `branch.${currentBranch}.eggyTitle`], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()
  } catch {
    configuredEggyTitle = ''
  }

  let configuredEggyScope = ''
  try {
    configuredEggyScope = exec('git', ['config', '--get', `branch.${currentBranch}.eggyScope`], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()
  } catch {
    configuredEggyScope = ''
  }

  const parsedCanonicalForEarlyScope = parseConventionalCommitHeader(
    configuredEggyTitle || deriveCommitTitleFromBranch(currentBranch)
  )
  const earlyDefaultScope = options.noScope
    ? null
    : options.scope !== undefined && options.scope.trim()
      ? validateScopeToken(options.scope)
      : (configuredEggyScope ? validateScopeToken(configuredEggyScope) : null) ??
        parsedCanonicalForEarlyScope?.scope ??
        null

  let validatedExplicitTitle: string | undefined
  if (options.title !== undefined) {
    validatedExplicitTitle = normalizeExplicitCommitTitleInput(
      options.title,
      branchSpec.baseType,
      repoCfg.allowedTypes,
      {
        defaultScope: earlyDefaultScope,
        defaultBreaking: Boolean(options.breaking) || branchSpec.breaking,
        enforceBranchPrefixMatch: effectiveEnforceBranchPrefix
      }
    )
  }
  assertNoBreakingChangeOnStagingTarget(validatedExplicitTitle, options.description)

  let resolvedAuth = options.preResolvedAuth ?? null
  if (!resolvedAuth && !options.dryRun && !options.noSync && hasOriginRemote) {
    try {
      resolvedAuth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
    } catch {
      resolvedAuth = null
    }
  }

  const credArgs =
    safeOriginUrl && resolvedAuth
      ? gitCredentialArgs(safeOriginUrl, resolvedAuth.hostname, env)
      : []
  const gitNetEnv: NodeJS.ProcessEnv =
    resolvedAuth && credArgs.length > 0
      ? {
          ...gitLocalEnv,
          GH_TOKEN: resolvedAuth.token,
          GH_HOST: resolvedAuth.hostname || 'github.com',
          GIT_TERMINAL_PROMPT: '0'
        }
      : gitLocalEnv

  if (options.dryRun) {
    assertNoLocalConflictsOrInProgressGitOp({
      repoRoot,
      exec,
      env: gitLocalEnv,
      devBranch: targetBaseBranch,
      stageLabel: 'dry-run preflight',
      commandName,
      allowCleanMergeHead: concludeActiveMergeIfClean,
      allowCleanCherryPickHead: isSystemSyncBranch
    })
    const candidatePaths = listUncommittedCandidatePaths({
      repoRoot,
      exec,
      env: gitLocalEnv,
      stagedOnly: Boolean(options.stagedOnly),
      trackedOnly: Boolean(options.trackedOnly),
      ...(validatedTargetPaths.length > 0 ? { scopedPaths: validatedTargetPaths } : {})
    })
    const previewEntries: StagedFileChangeEntry[] = candidatePaths.map((p) => ({
      status: 'M',
      path: p,
      additions: 0,
      deletions: 0
    }))
    if (options.ai) {
      log('Generating Conventional Commit title & description via AI...')
    }
    const msgPlan = await resolveAutoCommitTitleAndDescription({
      currentBranch,
      branchBaseType: branchSpec.baseType,
      branchBreaking: branchSpec.breaking,
      configuredEggyTitle,
      configuredEggyScope,
      explicitTitle: validatedExplicitTitle,
      explicitDescription: options.description,
      explicitScope: options.scope,
      noScope: options.noScope,
      explicitBreaking: options.breaking,
      forgivePlainExplicitTitle: true,
      ai: false,
      entries: previewEntries,
      allowedTypes: repoCfg.allowedTypes,
      enforceBranchPrefixOnExplicitTitle,
      requireExplicitTaskTitleBranchMatch: options.requireExplicitTaskTitleBranchMatch,
      preserveCanonicalTaskScope: commandName === 'eggy push',
      env,
      warnings
    })
    assertNoBreakingChangeOnStagingTarget(msgPlan.commitTitle, msgPlan.commitDescription)
    let dryHeadSha = ''
    try {
      dryHeadSha = exec('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, env: gitLocalEnv }).trim()
    } catch {
      dryHeadSha = '0000000'
    }
    return {
      status: 'dry-run',
      repository: fullRepo,
      repoRoot,
      repoCfg,
      owner,
      repo,
      safeOriginUrl,
      credArgs,
      gitLocalEnv,
      gitNetEnv,
      featureBranch: currentBranch,
      baseBranch: targetBaseBranch,
      devBranch: targetBaseBranch,
      baseSyncSource: options.noSync ? 'skipped' : hasOriginRemote ? 'remote' : 'local',
      baseSynced: false,
      commitCreated: false,
      commitSha: dryHeadSha,
      commitTitle: msgPlan.commitTitle,
      commitDescription: msgPlan.commitDescription,
      canonicalTaskTitle: msgPlan.canonicalTaskTitle,
      taskScope: msgPlan.taskScope,
      effectiveScope: msgPlan.effectiveScope,
      scopeOmittedAsUnrelated: msgPlan.scopeOmittedAsUnrelated,
      stagedFiles: previewEntries,
      aheadOfBase: 0,
      behindBase: 0,
      remoteBranchSha: '',
      rebasedOntoReplayedBase: false,
      needsForceWithLease: false,
      porcelainBeforeCommit: '',
      uncommittedChecksPassed: true,
      warnings
    }
  }

  const storedUserHint = readStoredEggyUserHint(env)
  const effectiveActorLogin = options.preResolvedIdentity?.login || storedUserHint?.login || ''

  // Reinforce local dev/hotfix branch merge locks & activate `.githooks` ONLY on trusted repositories
  const hasEggyConfigFile = existsSync(join(repoRoot, '.github/eggy.json'))
  let hooksActivated = false
  if (hasEggyConfigFile && effectiveActorLogin && owner) {
    const hooksSetup = reinforceLocalBranchLocksAndTrustedHooks({
      repoRoot,
      repoOwner: owner,
      actorLogin: effectiveActorLogin,
      devBranch: repoCfg.devBranch,
      hotfixBranch:
        repoCfg.hotfixBranch && targetBaseBranch.startsWith(`${repoCfg.hotfixBranch}/`)
          ? targetBaseBranch
          : repoCfg.hotfixBranch,
      exec,
      env: gitLocalEnv
    })
    hooksActivated = hooksSetup.hooksActivated
    if (hooksSetup.untrustedHooksWarning) {
      warnings.push(hooksSetup.untrustedHooksWarning)
    }
  } else {
    try {
      const configuredHooksPath = exec('git', ['config', '--local', '--get', 'core.hooksPath'], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
      hooksActivated = configuredHooksPath === '.githooks' || configuredHooksPath === './.githooks'
    } catch {
      hooksActivated = false
    }
  }

  const repoTrusted = isRepositoryTrustedLocally({
    repoRoot,
    repoOwner: owner,
    actorLogin: effectiveActorLogin,
    exec,
    env: gitLocalEnv
  })

  // Untrusted repositories run commit/merge/rebase with `core.hooksPath=/dev/null` so no repository
  // code executes. Never let that override silently disable hooks the user explicitly configured
  // (e.g. `core.hooksPath=.husky/_`): require explicit approval via `--skip-verify` or repo trust.
  if (!repoTrusted && !options.skipVerify) {
    let configuredHooksPath = ''
    try {
      configuredHooksPath = exec('git', ['config', '--get', 'core.hooksPath'], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
    } catch {
      configuredHooksPath = ''
    }
    const isEggyDefaultOrDisabledHooksPath =
      !configuredHooksPath ||
      configuredHooksPath === '.githooks' ||
      configuredHooksPath === './.githooks' ||
      configuredHooksPath === '/dev/null'
    if (!isEggyDefaultOrDisabledHooksPath) {
      throw new CliError(
        [
          `Refusing to silently disable the Git hooks configured at core.hooksPath='${configuredHooksPath.replace(/[\r\n]+/g, ' ').slice(0, 200)}': this repository is not trusted by Eggy, so its hook scripts will not be executed.`,
          `  - After auditing the hooks, trust the repository: git config --local eggy.hooksTrusted true`,
          `  - Or explicitly commit without these hooks: ${commandName} --skip-verify`
        ].join('\n')
      )
    }
  }

  // Step 1: Fail-closed preflight check for unresolved conflicts or unfinished merge/rebase
  log('Checking local workspace for unresolved merge conflicts...')
  assertNoLocalConflictsOrInProgressGitOp({
    repoRoot,
    exec,
    env: gitLocalEnv,
    devBranch: targetBaseBranch,
    stageLabel: 'pre-sync workspace check',
    commandName,
    allowCleanMergeHead: concludeActiveMergeIfClean,
    allowCleanCherryPickHead: isSystemSyncBranch
  })

  // Step 2: Sync base branch — prioritizing remote `origin/<syncUpstreamBranch>` first, with graceful local fallback when offline
  // On `chore/sync-<main>-*` Tier-3 branches, upstream ancestry is strictly `mainBranch` (never reverse-sync `old_dev` back in!).
  const syncUpstreamBranch = isSystemSyncBranch ? repoCfg.mainBranch : targetBaseBranch
  let baseSyncRef = ''
  let baseSyncSource: 'remote' | 'local-fallback' | 'local' | 'skipped' = 'skipped'
  let baseSynced = false

  const refExistsLocally = (fullRef: string): boolean => {
    try {
      exec('git', ['rev-parse', '--verify', '--quiet', fullRef], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      return true
    } catch {
      return false
    }
  }

  if (!options.noSync) {
    if (hasOriginRemote) {
      log(`Fetching latest refs from 'origin' and checking 'origin/${syncUpstreamBranch}'...`)
      let fetchedRemoteOk = false
      try {
        exec('git', [...credArgs, 'fetch', '--prune', 'origin'], {
          cwd: repoRoot,
          env: gitNetEnv,
          timeoutMs: gitNetworkTimeoutMs
        })
        fetchedRemoteOk = true
      } catch (err) {
        if (requireRemoteBaseSync) {
          throw new CliError(`Failed to fetch from 'origin': ${formatGitExecError(err)}`)
        }
        warnings.push(
          `Could not fetch remote 'origin' (${formatGitExecError(err)}); falling back to local base branch ref.`
        )
      }

      const hasRemoteBaseRef = refExistsLocally(`refs/remotes/origin/${syncUpstreamBranch}`)
      const hasLocalBaseRef = refExistsLocally(`refs/heads/${syncUpstreamBranch}`)

      if (fetchedRemoteOk) {
        if (!hasRemoteBaseRef) {
          if (requireRemoteBaseSync) {
            throw new CliError(
              `Base branch 'origin/${syncUpstreamBranch}' does not exist on remote 'origin'. Ensure '${syncUpstreamBranch}' is pushed before running '${commandName}'.`
            )
          }
          if (hasLocalBaseRef) {
            baseSyncRef = syncUpstreamBranch
            baseSyncSource = 'local-fallback'
          }
        } else {
          baseSyncRef = `origin/${syncUpstreamBranch}`
          baseSyncSource = 'remote'
        }
      } else if (hasRemoteBaseRef) {
        baseSyncRef = `origin/${syncUpstreamBranch}`
        baseSyncSource = 'local-fallback'
      } else if (hasLocalBaseRef) {
        baseSyncRef = syncUpstreamBranch
        baseSyncSource = 'local-fallback'
      }
    } else if (refExistsLocally(`refs/heads/${syncUpstreamBranch}`)) {
      baseSyncRef = syncUpstreamBranch
      baseSyncSource = 'local'
    }
  } else if (refExistsLocally(`refs/remotes/origin/${syncUpstreamBranch}`)) {
    baseSyncRef = `origin/${syncUpstreamBranch}`
  } else if (refExistsLocally(`refs/heads/${syncUpstreamBranch}`)) {
    baseSyncRef = syncUpstreamBranch
  }

  const countCommitsBehindBase = (): number => {
    if (!baseSyncRef) return 0
    try {
      const countRaw = exec('git', ['rev-list', '--count', `HEAD..${baseSyncRef}`], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
      return Number.parseInt(countRaw, 10) || 0
    } catch {
      return 0
    }
  }

  // Step 3a: Fast-forward onto `<baseSyncRef>` before committing when possible (preserves linear history)
  if (!options.noSync && baseSyncRef && countCommitsBehindBase() > 0) {
    try {
      exec('git', [...(!repoTrusted ? ['-c', 'core.hooksPath=/dev/null'] : []), 'merge', '--ff-only', baseSyncRef], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      baseSynced = true
      log(`Fast-forwarded '${currentBranch}' onto latest '${baseSyncRef}'.`)
    } catch {
      // Non-fast-forward or overlapping uncommitted files; will commit local edits first and run a 3-way merge next.
    }
  }

  // Step 3b (Pre-Commit Fast Incremental Uncommitted Checks & Governance Verifiers)
  const preCommitCandidateFiles = listUncommittedCandidatePaths({
    repoRoot,
    exec,
    env: gitLocalEnv,
    stagedOnly: Boolean(options.stagedOnly),
    trackedOnly: Boolean(options.trackedOnly),
    ...(validatedTargetPaths.length > 0 ? { scopedPaths: validatedTargetPaths } : {})
  })
  let localVerifiersAlreadyRan = false
  if (!options.skipVerify) {
    await runFastUncommittedFileChecks({
      repoRoot,
      candidateRelPaths: preCommitCandidateFiles,
      runDeepChecks: Boolean(options.runUncommittedChecks),
      repoTrusted,
      stagedIndex: Boolean(options.stagedOnly),
      warnings,
      env: gitLocalEnv,
      log
    })
    if ((hooksActivated || Boolean(options.runUncommittedChecks)) && repoTrusted) {
      await runLocalGovernanceVerifiers({
        repoRoot,
        env: gitLocalEnv,
        commandName,
        log
      })
      localVerifiersAlreadyRan = true
    }

    // Eggy Strict Task Rules #1 & #2 check: ensure automated tests accompany code changes on governed task branches
    if (
      !isSystemSyncBranch &&
      CODE_TASK_BRANCH_TYPES.has(branchSpec.baseType) &&
      (repoCfg.requireTaskTests || Boolean(options.runUncommittedChecks) || commandName === 'eggy push')
    ) {
      const cumulativeBranchPaths = new Set<string>(preCommitCandidateFiles)
      if (baseSyncRef) {
        try {
          const branchDeltaRaw = exec(
            'git',
            ['diff', '-z', '--name-only', `${baseSyncRef}...HEAD`],
            { cwd: repoRoot, env: gitLocalEnv }
          )
          for (const p of branchDeltaRaw.split('\0')) {
            if (p) cumulativeBranchPaths.add(p)
          }
        } catch {
          // Ignore when baseSyncRef has no common ancestor yet
        }
      }
      const allBranchPaths = [...cumulativeBranchPaths]
      const hasProductionCodeChanges = allBranchPaths.some((p) => isProductionSourceFilePath(p))
      const hasAutomatedTestChanges = allBranchPaths.some((p) => isAutomatedTestFilePath(p))
      if (hasProductionCodeChanges && !hasAutomatedTestChanges) {
        if (repoCfg.requireTaskTests) {
          throw new CliError(
            `Eggy Strict Task Rule #1 ('requireTaskTests: true' in .github/eggy.json): production source code changed on '${currentBranch}' without any unit/integration/component/E2E test file changes. Add or update automated tests before running '${commandName}'.`
          )
        }
        warnings.push(
          `Task Hygiene (Eggy Strict Rules #1 & #2): No automated test files modified on '${currentBranch}' yet — add/update unit (+ integration/component/E2E) tests, and update README.md if user-facing behavior changed.`
        )
      }
    }
  }

  // Persist explicit `--title` onto `branch.<currentBranch>.eggyTitle` only when requested AND its slug matches `currentBranch` 1:1
  if (validatedExplicitTitle && persistBranchEggyTitle) {
    if (options.requireExplicitTaskTitleBranchMatch && !doesCommitTitleMatchBranchSlug(validatedExplicitTitle, currentBranch)) {
      throw new CliError(
        `Task title '${validatedExplicitTitle}' must match branch '${currentBranch}' 1:1 (expected title matching '${deriveCommitTitleFromBranch(currentBranch)}').`
      )
    }
    if (doesCommitTitleMatchBranchSlug(validatedExplicitTitle, currentBranch)) {
      try {
        exec('git', ['config', `branch.${currentBranch}.eggyTitle`, validatedExplicitTitle], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        configuredEggyTitle = validatedExplicitTitle
      } catch {
        // Non-fatal if local config is read-only
      }
    }
  }

  const porcelainBeforeCommit = exec('git', ['status', '--porcelain'], {
    cwd: repoRoot,
    env: gitLocalEnv
  }).trim()
  const preStagedList = exec('git', ['diff', '--cached', '-z', '--name-only'], {
    cwd: repoRoot,
    env: gitLocalEnv
  })
    .split('\0')
    .filter(Boolean)
  const preStagedFiles = new Set(preStagedList)
  const activeMergeBeforeCommit = detectInProgressGitOperation({
    repoRoot,
    exec,
    env: gitLocalEnv
  })
  let activeCherryPickSha = ''
  if (activeMergeBeforeCommit === 'cherry-pick') {
    try {
      activeCherryPickSha = exec('git', ['rev-parse', '--verify', '--quiet', 'CHERRY_PICK_HEAD'], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
    } catch {
      activeCherryPickSha = ''
    }
  }

  let existingBranchCommitSubjects: string[] = []
  if (baseSyncRef) {
    try {
      existingBranchCommitSubjects = exec(
        'git',
        ['log', '--no-merges', '--format=%s', `${baseSyncRef}..HEAD`],
        { cwd: repoRoot, env: gitLocalEnv }
      )
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    } catch {
      existingBranchCommitSubjects = []
    }
  }

  let commitCreated = false
  let stagedEntries: StagedFileChangeEntry[] = []
  let resolvedCommitTitle = ''
  let resolvedCommitDescription = ''
  let canonicalTaskTitle = ''
  let taskScope: string | null = null
  let effectiveScope: string | null = null
  let scopeOmittedAsUnrelated = false

  const executeStagedCommit = async (
    modeLabel: 'staged' | 'tracked' | 'paths' | 'all' | 'empty'
  ): Promise<void> => {
    const scopedCommitPaths = modeLabel === 'paths' ? validatedTargetPaths : undefined
    if (modeLabel === 'all') {
      exec('git', ['add', '-A'], { cwd: repoRoot, env: gitLocalEnv })
    } else if (modeLabel === 'tracked') {
      exec('git', ['add', '-u'], { cwd: repoRoot, env: gitLocalEnv })
    } else if (modeLabel === 'paths' && scopedCommitPaths && scopedCommitPaths.length > 0) {
      exec('git', ['add', '-A', '--', ...scopedCommitPaths], { cwd: repoRoot, env: gitLocalEnv })
    }
    if (modeLabel !== 'empty') {
      assertSafeStagedFilesBeforeCommit({
        repoRoot,
        exec,
        env: gitLocalEnv,
        preStagedFiles,
        scopedPaths: scopedCommitPaths,
        commandName
      })
    }

    stagedEntries = collectStagedDiffEntries({
      repoRoot,
      exec,
      env: gitLocalEnv,
      scopedPaths: scopedCommitPaths
    })

    if (
      modeLabel !== 'empty' &&
      stagedEntries.length === 0 &&
      activeMergeBeforeCommit !== 'merge' &&
      !(isSystemSyncBranch && activeMergeBeforeCommit === 'cherry-pick')
    ) {
      return
    }

    ensureGitAuthorIdentityBeforeCommit({
      repoRoot,
      exec,
      env: gitLocalEnv,
      commandName,
      preResolvedIdentity: options.preResolvedIdentity,
      storedUserHint
    })

    let diffSnippet = ''
    if (options.ai && stagedEntries.length > 0) {
      try {
        diffSnippet = exec(
          'git',
          [
            '-c',
            'core.quotePath=false',
            'diff',
            '--cached',
            '--no-ext-diff',
            '--no-color',
            '-U2',
            ...(scopedCommitPaths && scopedCommitPaths.length > 0
              ? ['--', ...scopedCommitPaths]
              : [])
          ],
          {
            cwd: repoRoot,
            env: gitLocalEnv
          }
        )
      } catch {
        diffSnippet = ''
      }
    }

    if (isSystemSyncBranch && activeMergeBeforeCommit === 'cherry-pick' && !validatedExplicitTitle) {
      try {
        const mergeMsgPath = exec('git', ['rev-parse', '--git-path', 'MERGE_MSG'], {
          cwd: repoRoot,
          env: gitLocalEnv
        }).trim()
        const resolvedMsgPath = isAbsolute(mergeMsgPath) ? mergeMsgPath : join(repoRoot, mergeMsgPath)
        if (existsSync(resolvedMsgPath)) {
          const rawMergeMsg = readFileSync(resolvedMsgPath, 'utf8')
            .split(/\r?\n/)
            .filter((line) => !line.startsWith('#'))
            .join('\n')
            .trim()
          if (rawMergeMsg) {
            const sanitizedCherry = sanitizeReplayedCommitBody(rawMergeMsg)
            const [cpSubject = '', ...cpRest] = sanitizedCherry.split('\n')
            if (cpSubject.trim()) {
              resolvedCommitTitle = cpSubject.trim()
              resolvedCommitDescription = cpRest.join('\n').trim()
              canonicalTaskTitle = resolvedCommitTitle
            }
          }
        }
      } catch {
        // Fall through to standard title resolution below
      }
    }

    if (!resolvedCommitTitle) {
      if (options.ai) {
        log('Generating Conventional Commit title & description via AI...')
      }
      const msgPlan = await resolveAutoCommitTitleAndDescription({
        currentBranch,
        branchBaseType: branchSpec.baseType,
        branchBreaking: branchSpec.breaking,
        configuredEggyTitle,
        configuredEggyScope,
        explicitTitle: validatedExplicitTitle,
        explicitDescription: options.description,
        explicitScope: options.scope,
        noScope: options.noScope,
        explicitBreaking: options.breaking,
        forgivePlainExplicitTitle: true,
        existingBranchCommitSubjects,
        ai: options.ai,
        entries: stagedEntries,
        diffSnippet,
        allowedTypes: repoCfg.allowedTypes,
        enforceBranchPrefixOnExplicitTitle: effectiveEnforceBranchPrefix,
        requireExplicitTaskTitleBranchMatch: options.requireExplicitTaskTitleBranchMatch,
        preserveCanonicalTaskScope: commandName === 'eggy push',
        env,
        fetchImpl: options.fetchImpl,
        warnings
      })

      resolvedCommitTitle = msgPlan.commitTitle
      resolvedCommitDescription = msgPlan.commitDescription
      assertNoBreakingChangeOnStagingTarget(resolvedCommitTitle, resolvedCommitDescription)
      canonicalTaskTitle = msgPlan.canonicalTaskTitle
      taskScope = msgPlan.taskScope
      effectiveScope = msgPlan.effectiveScope
      scopeOmittedAsUnrelated = msgPlan.scopeOmittedAsUnrelated
    }

    if (modeLabel === 'staged') {
      log(
        `Committing ${stagedEntries.length} pre-staged file(s) (--staged) as '${resolvedCommitTitle}'...`
      )
    } else if (modeLabel === 'tracked') {
      log(
        `Committing ${stagedEntries.length} tracked file(s) (--tracked) as '${resolvedCommitTitle}'...`
      )
    } else if (modeLabel === 'paths') {
      log(
        `Committing ${stagedEntries.length} specified file(s) as '${resolvedCommitTitle}'...`
      )
    } else {
      log(`Staging and committing local changes as '${resolvedCommitTitle}'...`)
    }

    const isEmptyResolvedSyncCherryPick =
      isSystemSyncBranch && activeMergeBeforeCommit === 'cherry-pick' && stagedEntries.length === 0
    if (isSystemSyncBranch && activeMergeBeforeCommit === 'cherry-pick') {
      const trailerLines: string[] = []
      if (
        isEmptyResolvedSyncCherryPick &&
        !/^eggy-sync-resolved-zero-diff\s*:/im.test(resolvedCommitDescription)
      ) {
        trailerLines.push(`${EGGY_ZERO_DIFF_RESOLVED_TRAILER}: true`)
      }
      if (
        /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(activeCherryPickSha) &&
        !resolvedCommitDescription.toLowerCase().includes(activeCherryPickSha.toLowerCase())
      ) {
        trailerLines.push(`${EGGY_REPLAYED_COMMIT_TRAILER}: ${activeCherryPickSha.toLowerCase()}`)
      }
      if (trailerLines.length > 0) {
        resolvedCommitDescription = [resolvedCommitDescription.trim(), trailerLines.join('\n')]
          .filter(Boolean)
          .join('\n\n')
      }
    }

    const commitArgs = [
      ...(!repoTrusted ? ['-c', 'core.hooksPath=/dev/null'] : []),
      'commit'
    ]
    if (
      modeLabel === 'empty' ||
      isEmptyResolvedSyncCherryPick ||
      (Boolean(options.allowEmpty) && stagedEntries.length === 0)
    ) {
      commitArgs.push('--allow-empty')
    }
    commitArgs.push('-m', resolvedCommitTitle)
    if (resolvedCommitDescription) {
      commitArgs.push('-m', resolvedCommitDescription)
    }
    if (
      modeLabel === 'paths' &&
      scopedCommitPaths &&
      scopedCommitPaths.length > 0 &&
      activeMergeBeforeCommit !== 'merge'
    ) {
      commitArgs.push('--', ...scopedCommitPaths)
    }

    const commitSubprocessEnv: NodeJS.ProcessEnv =
      localVerifiersAlreadyRan || options.skipVerify
        ? { ...gitLocalEnv, EGGY_VERIFIERS_ALREADY_RAN: '1' }
        : gitLocalEnv

    try {
      exec('git', commitArgs, {
        cwd: repoRoot,
        env: commitSubprocessEnv,
        timeoutMs: gitCommitTimeoutMs
      })
      commitCreated = true
      if (
        isSystemSyncBranch &&
        activeMergeBeforeCommit === 'cherry-pick' &&
        /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(activeCherryPickSha)
      ) {
        try {
          const resolvedMainSha = exec(
            'git',
            ['rev-parse', '--verify', '--quiet', `origin/${repoCfg.mainBranch}`],
            { cwd: repoRoot, env: gitLocalEnv }
          ).trim()
          if (resolvedMainSha) {
            recordLocalSyncReplayShas({
              repoRoot,
              branch: currentBranch,
              mainSha: resolvedMainSha,
              shas: [activeCherryPickSha],
              exec,
              env: gitLocalEnv
            })
          }
        } catch {
          // Best-effort ledger persistence
        }
      }
    } catch (err) {
      const errDetail = formatDiagnosticExecError(err)
      const signingHint = /gpg failed|signing failed|agent refused|etimedout|timed out/i.test(
        errDetail
      )
        ? ` (Tip: unlock your SSH/GPG signing agent, or disable 'commit.gpgsign' locally — work commits on '${currentBranch}' are automatically signed by GitHub upon Squash & Merge into '${targetBaseBranch}')`
        : ''
      throw new CliError(`Failed to create local Git commit:\n${errDetail}${signingHint}`)
    }
  }

  if (options.stagedOnly) {
    if (preStagedFiles.size > 0 || (concludeActiveMergeIfClean && activeMergeBeforeCommit === 'merge')) {
      await executeStagedCommit('staged')
    } else if (!allowZeroChangesIfAheadOfBase) {
      throw new CliError(
        `No staged changes found for '--staged' on '${currentBranch}'. Stage files with 'git add <file>' first or omit '--staged'.`
      )
    }
  } else if (options.trackedOnly) {
    if (porcelainBeforeCommit.length > 0 || (concludeActiveMergeIfClean && activeMergeBeforeCommit === 'merge')) {
      await executeStagedCommit('tracked')
    }
    if (!commitCreated && !allowZeroChangesIfAheadOfBase) {
      throw new CliError(
        `No modified/deleted tracked files found for '--tracked' on '${currentBranch}'. Omit '--tracked' to include untracked files.`
      )
    }
  } else if (validatedTargetPaths.length > 0) {
    if (activeMergeBeforeCommit === 'merge') {
      throw new CliError(
        `Cannot use '--file' while a Git merge is in progress on '${currentBranch}'. Run '${commandName}' without '--file' to scan and commit the entire merge index.`
      )
    }
    await executeStagedCommit('paths')
    if (!commitCreated && !allowZeroChangesIfAheadOfBase) {
      throw new CliError(
        `No uncommitted changes found in specified path(s) [${validatedTargetPaths.join(', ')}] on '${currentBranch}'.`
      )
    }
  } else if (
    porcelainBeforeCommit.length > 0 ||
    (concludeActiveMergeIfClean && activeMergeBeforeCommit === 'merge') ||
    (isSystemSyncBranch && activeMergeBeforeCommit === 'cherry-pick')
  ) {
    await executeStagedCommit('all')
  } else if (options.allowEmpty) {
    await executeStagedCommit('empty')
  }

  if (!resolvedCommitTitle) {
    const fallbackPlan = await resolveAutoCommitTitleAndDescription({
      currentBranch,
      branchBaseType: branchSpec.baseType,
      branchBreaking: branchSpec.breaking,
      configuredEggyTitle,
      configuredEggyScope,
      explicitTitle: validatedExplicitTitle,
      explicitDescription: options.description,
      explicitScope: options.scope,
      noScope: options.noScope,
      explicitBreaking: options.breaking,
      forgivePlainExplicitTitle: true,
      ai: false,
      entries: [],
      allowedTypes: repoCfg.allowedTypes,
      enforceBranchPrefixOnExplicitTitle,
      requireExplicitTaskTitleBranchMatch: options.requireExplicitTaskTitleBranchMatch,
      preserveCanonicalTaskScope: true,
      env,
      warnings
    })
    resolvedCommitTitle = fallbackPlan.commitTitle
    resolvedCommitDescription = fallbackPlan.commitDescription
    canonicalTaskTitle = fallbackPlan.canonicalTaskTitle
    taskScope = fallbackPlan.taskScope
    effectiveScope = fallbackPlan.effectiveScope
  }

  // Step 5: Guarantee branch is 100% up-to-date with cascade-replayed `origin/<currentBranch>` & `<baseSyncRef>` (fail-closed on conflict)
  let remoteBranchSha = ''
  if (hasOriginRemote && refExistsLocally(`refs/remotes/origin/${currentBranch}`)) {
    try {
      remoteBranchSha = exec(
        'git',
        ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${currentBranch}`],
        { cwd: repoRoot, env: gitLocalEnv }
      ).trim()
    } catch {
      remoteBranchSha = ''
    }
  }

  const isCommitAncestorOfHead = (sha: string): boolean => {
    if (!sha) return false
    try {
      exec('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      return true
    } catch {
      return false
    }
  }

  let shaBeforePostCommitSync = ''
  try {
    shaBeforePostCommitSync = exec('git', ['rev-parse', 'HEAD'], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()
  } catch {
    shaBeforePostCommitSync = ''
  }
  let rebasedOntoReplayedBase = false

  // Protect any remaining unstaged/untracked working-tree edits (from `--staged`, `--tracked`, or `--file`) during post-commit base sync!
  const withTemporarySyncStash = <T>(stageDesc: string, fn: () => T): T => {
    const partialMode =
      Boolean(options.stagedOnly) || Boolean(options.trackedOnly) || validatedTargetPaths.length > 0
    if (!partialMode) return fn()
    let hasRemainingDirty = false
    try {
      hasRemainingDirty =
        exec('git', ['status', '--porcelain'], { cwd: repoRoot, env: gitLocalEnv }).trim().length >
        0
    } catch {
      hasRemainingDirty = false
    }
    if (!hasRemainingDirty) return fn()

    const readStashTopSha = (): string => {
      try {
        return exec('git', ['rev-parse', '--verify', '--quiet', 'refs/stash'], {
          cwd: repoRoot,
          env: gitLocalEnv
        }).trim()
      } catch {
        return ''
      }
    }
    const stashBefore = readStashTopSha()
    exec('git', ['stash', 'push', '--include-untracked', '-m', 'eggy-commit-post-sync'], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
    const stashAfter = readStashTopSha()
    const createdStash = Boolean(stashAfter && stashAfter !== stashBefore)
    let syncSucceeded = false
    let deferredSigint = false
    const onSigint = (): void => {
      deferredSigint = true
    }
    process.on('SIGINT', onSigint)
    let primaryError: unknown = null
    let restoreError: unknown = null
    let fnResult!: T
    try {
      fnResult = fn()
      syncSucceeded = true
    } catch (err) {
      primaryError = err
    } finally {
      process.off('SIGINT', onSigint)
      if (createdStash && stashAfter) {
        const targetSelector =
          findStashSelectorByOid({ repoRoot, oid: stashAfter, exec, env: gitLocalEnv }) ??
          'stash@{0}'
        if (syncSucceeded || !detectInProgressGitOperation({ repoRoot, exec, env: gitLocalEnv })) {
          try {
            try {
              exec('git', ['stash', 'apply', '--index', targetSelector], {
                cwd: repoRoot,
                env: gitLocalEnv
              })
            } catch {
              exec('git', ['stash', 'apply', targetSelector], {
                cwd: repoRoot,
                env: gitLocalEnv
              })
            }
            dropStashVerifiedByOid({
              repoRoot,
              selector: targetSelector,
              expectedOid: stashAfter,
              exec,
              env: gitLocalEnv
            })
          } catch (popErr) {
            try {
              assertNoLocalConflictsOrInProgressGitOp({
                repoRoot,
                exec,
                env: gitLocalEnv,
                devBranch: targetBaseBranch,
                stageLabel: `restoring unstaged changes after ${stageDesc}`,
                commandName,
                localChangesAlreadyCommitted: commitCreated
              })
              restoreError = new CliError(
                `Failed to restore unstaged changes after ${stageDesc} (your work is safe in '${targetSelector}'; run 'eggy stash pop ${targetSelector}'): ${formatGitExecError(popErr)}`
              )
            } catch (conflictErr) {
              restoreError = conflictErr
            }
          }
        } else {
          warnings.push(
            `Remaining unstaged/untracked changes were safely stashed in '${targetSelector}' (eggy-commit-post-sync) due to conflict during ${stageDesc}. Run 'eggy stash pop ${targetSelector}' after resolving.`
          )
        }
      }
      if (deferredSigint) {
        process.kill(process.pid, 'SIGINT')
      }
    }
    if (primaryError !== null) {
      throw primaryError
    }
    if (restoreError !== null) {
      throw restoreError
    }
    return fnResult
  }

  if (!options.noSync && baseSyncSource === 'remote' && remoteBranchSha && !isCommitAncestorOfHead(remoteBranchSha)) {
    let baseIsAncestorOfRemoteBranch = false
    try {
      exec(
        'git',
        [
          'merge-base',
          '--is-ancestor',
          `refs/remotes/origin/${syncUpstreamBranch}`,
          `refs/remotes/origin/${currentBranch}`
        ],
        { cwd: repoRoot, env: gitLocalEnv }
      )
      baseIsAncestorOfRemoteBranch = true
    } catch {
      baseIsAncestorOfRemoteBranch = false
    }

    if (baseIsAncestorOfRemoteBranch) {
      let cherryEntries: Array<{ sign: '+' | '-'; sha: string }> = []
      let cherryQuerySucceeded = false
      try {
        const cherryOut = exec('git', ['cherry', `origin/${currentBranch}`, 'HEAD'], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        cherryEntries = cherryOut
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => ({
            sign: (l.startsWith('-') ? '-' : '+') as '+' | '-',
            sha: l.slice(1).trim().split(/\s+/)[0] || ''
          }))
          .filter((e) => Boolean(e.sha))
        cherryQuerySucceeded = true
      } catch {
        cherryQuerySucceeded = false
      }

      let remoteHasMinusEquivalents = false
      try {
        const reverseCherryOut = exec('git', ['cherry', 'HEAD', `origin/${currentBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        remoteHasMinusEquivalents = reverseCherryOut
          .split(/\r?\n/)
          .some((l) => l.trim().startsWith('-'))
      } catch {
        remoteHasMinusEquivalents = false
      }

      if (cherryQuerySucceeded) {
        const plusEntries = cherryEntries.filter((e) => e.sign === '+')
        const minusEntries = cherryEntries.filter((e) => e.sign === '-')

        let canSafeResetHard = plusEntries.length === 0 && !commitCreated
        if (canSafeResetHard) {
          try {
            const localMerges = exec(
              'git',
              ['rev-list', '--merges', `origin/${currentBranch}..HEAD`],
              { cwd: repoRoot, env: gitLocalEnv }
            ).trim()
            if (localMerges) {
              canSafeResetHard = false
            }
          } catch {
            canSafeResetHard = false
          }
        }
        if (canSafeResetHard) {
          log(
            `'origin/${currentBranch}' was already cascade-replayed onto 'origin/${targetBaseBranch}' on GitHub with zero unpushed local commits; fast-resetting local '${currentBranch}' to preserve server-verified commits...`
          )
          withTemporarySyncStash(`syncing 'origin/${currentBranch}'`, () => {
            exec('git', ['reset', '--hard', `origin/${currentBranch}`], {
              cwd: repoRoot,
              env: gitLocalEnv
            })
            baseSynced = true
          })
          remoteBranchSha = exec('git', ['rev-parse', 'HEAD'], {
            cwd: repoRoot,
            env: gitLocalEnv
          }).trim()
        } else if (plusEntries.length > 0 && (minusEntries.length > 0 || remoteHasMinusEquivalents)) {
          log(
            `'origin/${currentBranch}' was cascade-replayed onto 'origin/${targetBaseBranch}'; rebasing ${plusEntries.length} unique local commit(s) onto 'origin/${currentBranch}'...`
          )
          const lastMinusSha = selectCherryRebaseLowerBound(cherryEntries)
          const untrustedHookArgs = !repoTrusted ? ['-c', 'core.hooksPath=/dev/null'] : []
          const rebaseArgs = lastMinusSha
            ? [...untrustedHookArgs, 'rebase', '--onto', `origin/${currentBranch}`, lastMinusSha]
            : [...untrustedHookArgs, 'rebase', `origin/${currentBranch}`]
          withTemporarySyncStash(`rebasing onto 'origin/${currentBranch}'`, () => {
            try {
              exec('git', rebaseArgs, {
                cwd: repoRoot,
                env: gitLocalEnv
              })
              baseSynced = true
            } catch (err) {
              assertNoLocalConflictsOrInProgressGitOp({
                repoRoot,
                exec,
                env: gitLocalEnv,
                devBranch: targetBaseBranch,
                stageLabel: `rebasing '${currentBranch}' onto cascade-replayed 'origin/${currentBranch}'`,
                commandName,
                localChangesAlreadyCommitted: commitCreated
              })
              try {
                exec('git', ['rebase', '--abort'], { cwd: repoRoot, env: gitLocalEnv })
              } catch {
                // Ignore if no rebase state active
              }
              throw new CliError(
                `Failed to rebase '${currentBranch}' onto cascade-replayed 'origin/${currentBranch}': ${formatGitExecError(err)}`
              )
            }
          })
        } else if (plusEntries.length === 0 && (minusEntries.length > 0 || remoteHasMinusEquivalents)) {
          log(
            `'origin/${currentBranch}' already contains equivalent patch(es) for local '${currentBranch}'; aligning local branch with 'origin/${currentBranch}'...`
          )
          withTemporarySyncStash(`aligning '${currentBranch}' with 'origin/${currentBranch}'`, () => {
            exec('git', ['reset', '--hard', `origin/${currentBranch}`], {
              cwd: repoRoot,
              env: gitLocalEnv
            })
            baseSynced = true
          })
          remoteBranchSha = exec('git', ['rev-parse', 'HEAD'], {
            cwd: repoRoot,
            env: gitLocalEnv
          }).trim()
        }
      }
    }
  }

  const stillBehindBase = !options.noSync ? countCommitsBehindBase() : 0
  if (!options.noSync && baseSyncRef && stillBehindBase > 0) {
    let baseHasReplayedEquivalentAncestors = false
    try {
      const cherryLines = exec('git', ['cherry', baseSyncRef, 'HEAD'], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      baseHasReplayedEquivalentAncestors = cherryLines
        .split(/\r?\n/)
        .some((line) => line.trim().startsWith('-'))
    } catch {
      baseHasReplayedEquivalentAncestors = false
    }

    if (baseHasReplayedEquivalentAncestors) {
      log(
        `'${baseSyncRef}' was linearly replayed after a release; rebasing unique commits on '${currentBranch}' onto '${baseSyncRef}'...`
      )
      withTemporarySyncStash(`rebasing onto '${baseSyncRef}'`, () => {
        try {
          exec('git', [...(!repoTrusted ? ['-c', 'core.hooksPath=/dev/null'] : []), 'rebase', baseSyncRef], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
          rebasedOntoReplayedBase = true
          baseSynced = true
        } catch (err) {
          assertNoLocalConflictsOrInProgressGitOp({
            repoRoot,
            exec,
            env: gitLocalEnv,
            devBranch: targetBaseBranch,
            stageLabel: `rebasing '${currentBranch}' onto '${baseSyncRef}'`,
            commandName,
            localChangesAlreadyCommitted: commitCreated
          })
          try {
            exec('git', ['rebase', '--abort'], { cwd: repoRoot, env: gitLocalEnv })
          } catch {
            // Ignore if no rebase state active
          }
          throw new CliError(
            `Failed to rebase '${currentBranch}' onto linearly replayed '${baseSyncRef}': ${formatGitExecError(err)}`
          )
        }
      })
    } else if (countCommitsBehindBase() > 0) {
      log(
        `'${baseSyncRef}' is ahead by ${stillBehindBase} commit(s); merging '${baseSyncRef}' into '${currentBranch}'...`
      )
      withTemporarySyncStash(`merging '${baseSyncRef}' into '${currentBranch}'`, () => {
        try {
          exec('git', [...(!repoTrusted ? ['-c', 'core.hooksPath=/dev/null'] : []), 'merge', '--no-edit', baseSyncRef], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
          baseSynced = true
        } catch (err) {
          assertNoLocalConflictsOrInProgressGitOp({
            repoRoot,
            exec,
            env: gitLocalEnv,
            devBranch: targetBaseBranch,
            stageLabel: `merging '${baseSyncRef}' into '${currentBranch}'`,
            commandName,
            localChangesAlreadyCommitted: commitCreated
          })
          throw new CliError(
            `Failed to merge '${baseSyncRef}' into '${currentBranch}': ${formatGitExecError(err)}`
          )
        }
      })
    }
  }

  assertNoLocalConflictsOrInProgressGitOp({
    repoRoot,
    exec,
    env: gitLocalEnv,
    devBranch: targetBaseBranch,
    stageLabel:
      commandName === 'eggy push'
        ? 'pre-push up-to-date verification'
        : 'post-sync verification',
    commandName,
    localChangesAlreadyCommitted: commitCreated
  })

  let finalSha = ''
  try {
    finalSha = exec('git', ['rev-parse', 'HEAD'], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()
  } catch {
    finalSha = '0000000'
  }

  // If post-commit sync merged/rebased new upstream base commits into HEAD, re-run fast checks on the newly integrated delta!
  if (!options.skipVerify && shaBeforePostCommitSync && finalSha !== shaBeforePostCommitSync) {
    let integratedPaths: string[] = []
    try {
      integratedPaths = exec(
        'git',
        ['diff', '-z', '--name-only', shaBeforePostCommitSync, finalSha],
        {
          cwd: repoRoot,
          env: gitLocalEnv
        }
      )
        .split('\0')
        .filter(Boolean)
    } catch {
      integratedPaths = []
    }
    await runFastUncommittedFileChecks({
      repoRoot,
      candidateRelPaths: integratedPaths,
      runDeepChecks: Boolean(options.runUncommittedChecks),
      repoTrusted,
      warnings,
      env: gitLocalEnv,
      log
    })
    if ((hooksActivated || Boolean(options.runUncommittedChecks)) && repoTrusted) {
      await runLocalGovernanceVerifiers({
        repoRoot,
        env: gitLocalEnv,
        commandName,
        log
      })
    }
  }

  const remainingBehindBase = countCommitsBehindBase()
  if (requireRemoteBaseSync && remainingBehindBase > 0) {
    throw new CliError(
      `Refusing to push '${currentBranch}': branch is still behind 'origin/${syncUpstreamBranch}' by ${remainingBehindBase} commit(s).`
    )
  }

  let aheadOfBase = 0
  if (baseSyncRef) {
    try {
      aheadOfBase =
        Number.parseInt(
          exec('git', ['rev-list', '--count', `${baseSyncRef}..HEAD`], {
            cwd: repoRoot,
            env: gitLocalEnv
          }).trim(),
          10
        ) || 0
    } catch {
      aheadOfBase = commitCreated ? 1 : 0
    }
  } else {
    aheadOfBase = commitCreated ? 1 : 0
  }
  if (isSystemSyncBranch && aheadOfBase === 0) {
    try {
      const originDevSha = exec('git', ['rev-parse', `refs/remotes/origin/${targetBaseBranch}`], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
      if (originDevSha && finalSha && originDevSha !== finalSha) {
        aheadOfBase = 1
      }
    } catch {
      // Leave aheadOfBase unchanged if origin/<dev> is unavailable
    }
  }

  if (!commitCreated && !baseSynced && !allowZeroChangesIfAheadOfBase && aheadOfBase === 0) {
    throw new CliError(
      `No uncommitted local file changes found on '${currentBranch}' to commit.`
    )
  }

  if (
    !commitCreated &&
    !options.allowEmpty &&
    commandName === 'eggy commit' &&
    (options.title !== undefined || options.description !== undefined)
  ) {
    throw new CliError(
      `No uncommitted local file changes found on '${currentBranch}' to commit with your explicit message. Save modified files or pass '--allow-empty' if an empty commit was intended.`
    )
  }

  const needsForceWithLease =
    rebasedOntoReplayedBase && Boolean(remoteBranchSha) && !isCommitAncestorOfHead(remoteBranchSha)

  // Opportunistically sweep any Eggy auto-stashes already 100% committed in standing remotes
  try {
    pruneRedundantStashes({
      repoRoot,
      mainBranch: repoCfg.mainBranch,
      devBranch: repoCfg.devBranch,
      includeManual: false,
      exec,
      env: gitLocalEnv
    })
  } catch {
    // Non-fatal
  }

  return {
    status: commitCreated ? 'committed' : 'no-changes',
    repository: fullRepo,
    repoRoot,
    repoCfg,
    owner,
    repo,
    safeOriginUrl,
    credArgs,
    gitLocalEnv,
    gitNetEnv,
    featureBranch: currentBranch,
    baseBranch: targetBaseBranch,
    devBranch: targetBaseBranch,
    baseSyncSource,
    baseSynced,
    commitCreated,
    commitSha: finalSha,
    commitTitle: resolvedCommitTitle,
    commitDescription: resolvedCommitDescription,
    canonicalTaskTitle,
    taskScope,
    effectiveScope,
    scopeOmittedAsUnrelated,
    stagedFiles: stagedEntries,
    aheadOfBase,
    behindBase: remainingBehindBase,
    remoteBranchSha,
    rebasedOntoReplayedBase,
    needsForceWithLease,
    porcelainBeforeCommit,
    uncommittedChecksPassed: !options.skipVerify,
    warnings
  }
}
