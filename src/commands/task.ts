import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  checkRequiredCommands,
  defaultExecRunner,
  reinforceLocalBranchLocksAndTrustedHooks,
  validateGitRemoteUrl,
  type ExecRunner
} from '../git.js'
import {
  checkOnlineAndApiAvailability,
  createGitHubClient,
  listOpenRepositoryIssues,
  type AuthenticatedIdentity,
  type CreatedIssue
} from '../github.js'
import {
  extractVersionedBranchStemInput,
  parseRepoTarget,
  validateBranchNameInput
} from './create.js'
import {
  detectInProgressGitOperation,
  detectLocalConflicts,
  parseGitHubRepoFromRemoteUrl
} from './push.js'
import {
  isSameRepoPullRequestHead,
  resolveRemoteHotfixBranchTarget
} from './release.js'

export const DEFAULT_TASK_TYPES = [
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

export type DefaultTaskType = (typeof DEFAULT_TASK_TYPES)[number]

export const RESERVED_CLI_COMMANDS = new Set([
  'create',
  'clone',
  'init',
  'task',
  'commit',
  'push',
  'status',
  'sync',
  'rollback',
  'hotfix',
  'coolify',
  'vercel',
  'spaces',
  'org',
  'team',
  'repo',
  'graph',
  'integrations',
  'config',
  'monitoring',
  'audit',
  'notifications',
  'chat',
  'profile',
  'billing',
  'device',
  'login',
  'logout',
  'whoami',
  'daemon',
  'version',
  'help',
  'man',
  'release',
  'production'
])

const INTERACTIVE_TASK_PRIORITY = [
  'feat',
  'fix',
  'chore',
  'refactor',
  'docs',
  'perf',
  'security',
  'test',
  'ci',
  'build',
  'style',
  'revert'
] as const

const BUILTIN_TASK_CHOICE_DESCRIPTIONS: Record<string, string> = {
  feat: 'New feature (branch feat/* from dev)',
  fix: 'Bug fix (branch fix/* from dev)',
  'fix --hotfix': 'Production hotfix (branch fix/* from hotfix/v*)',
  'fix --release': 'Staging / UAT fix (branch fix/* from release/v*)',
  chore: 'Maintenance, dependencies, or tooling (branch chore/* from dev)',
  refactor: 'Code refactoring without behavior change (branch refactor/* from dev)',
  docs: 'Documentation updates (branch docs/* from dev)',
  perf: 'Performance optimization (branch perf/* from dev)',
  security: 'Security hardening or vulnerability patch (branch security/* from dev)',
  test: 'Add or update automated tests (branch test/* from dev)',
  ci: 'CI/CD workflows and pipelines (branch ci/* from dev)',
  build: 'Build system or packaging changes (branch build/* from dev)',
  style: 'Formatting or lint-only updates (branch style/* from dev)',
  revert: 'Revert a previous change (branch revert/* from dev)'
}

export interface InteractiveTaskChoiceMenu {
  choices: string[]
  descriptions: Record<string, string>
  defaultChoice: string
}

export interface ParsedInteractiveTaskChoice {
  taskType: string
  hotfix: boolean
  release: boolean
}

export const MIN_TASK_TITLE_LENGTH = 3
export const MAX_TASK_TITLE_LENGTH = 56
export const MAX_COMMIT_HEADER_LENGTH = 72
export const MAX_TASK_SCOPE_LENGTH = 32
export const MAX_ISSUE_DESCRIPTION_LENGTH = 65_536
const MAX_DESCRIPTION_FILE_BYTES = 256 * 1024

const VALID_TYPE_TOKEN_RE = /^[a-z][a-z0-9-]{0,31}$/
const VALID_SCOPE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const VALID_TITLE_BODY_RE = /^[A-Za-z0-9/][A-Za-z0-9 ._+/-]*[A-Za-z0-9+]$/
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/
const TRAILING_PUNCTUATION_RE = /[.,;:!?/_-]$/
const FORBIDDEN_SECRET_DESC_PATH_RE =
  /(?:^|[/\\])(?:\.env(?:\.[^/\\]+)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|(?:credentials|auth)\.json|[^/\\]*service-account[^/\\]*\.json|[^/\\]*\.(?:pem|key|p8|p12|pfx|keystore|jks)|id_(?:rsa|ed25519|ecdsa)|\.ssh[/\\]config|\.aws[/\\]credentials|\.kube[/\\]config|\.docker[/\\]config\.json)$/i
const FORBIDDEN_SYSTEM_DESC_PATH_RE = /^\/(?:etc|proc|sys|dev|var\/run|private\/etc)(?:\/|$)/i
const ALLOWED_ENV_TEMPLATE_RE = /(?:^|[/\\])\.env\.(?:example|sample|template|test)$/i
const EXPLICIT_RELATIVE_DESC_FILE_RE = /^(?:\.{1,2}[/\\])\S+\.(?:md|markdown|txt)$/i
const IMPLICIT_DESC_DOC_EXT_RE = /\.(?:md|markdown|txt)$/i
const DESC_SECRET_CONTENT_RE =
  /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|"private_key"\s*:\s*"-----BEGIN|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|eggy_cli_[A-Za-z0-9_-]{20,}|tskey-(?:auth|client)-[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|sk_live_[A-Za-z0-9]{20,}|_authToken\s*=\s*\S+)/
const TROJAN_SOURCE_BIDI_RE = /[\u202A-\u202E\u2066-\u2069]/

export interface RepoEggyTaskConfig {
  mainBranch: string
  devBranch: string
  hotfixBranch: string | null
  allowedTypes: string[]
}

export interface ValidatedTaskSpec {
  taskType: string
  scope: string | null
  breaking: boolean
  taskTitle: string
  slug: string
  issueTitle: string
  branchName: string
}

export interface ResolvedTaskDescription {
  description: string
  sourceFile: string | null
}

export interface TaskWorkflowOptions {
  taskType: string
  taskTitle: string
  scope?: string
  breaking?: boolean
  hotfix?: boolean
  release?: boolean | string
  carryChanges?: boolean
  dryRun?: boolean
  description?: string
  descriptionFile?: string
  allowDescriptionFileRead?: boolean
  cwd?: string
  repo?: string
  devBranch?: string
  timeoutMs?: string | number
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface TaskWorkflowResult {
  dryRun?: boolean
  repository: string
  taskType: string
  scope: string | null
  breaking: boolean
  taskTitle: string
  issueTitle: string
  descriptionSourceFile: string | null
  baseBranch: string
  baseSource: 'dev' | 'hotfix' | 'release'
  devBranch: string
  devSha: string
  branchName: string
  previousBranch: string | null
  stashed: boolean
  stashCarried: boolean
  stashMessage: string | null
  issue: CreatedIssue
  issueReused: boolean
  issueLinkedToBranch: boolean
  assignedTo: string
  deletedLocalBranches: string[]
  preservedLocalBranches: Array<{ branch: string; reason: string }>
  warnings: string[]
  actor: AuthenticatedIdentity
}

function gitCredentialArgs(remoteUrl: string): string[] {
  if (/^https?:\/\//i.test(remoteUrl)) {
    return ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
  }
  return []
}

function encodeRefPath(ref: string): string {
  return ref
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

function formatGitExecError(err: unknown): string {
  if (err && typeof err === 'object' && 'stderr' in err) {
    const stderr = String((err as { stderr?: unknown }).stderr ?? '').trim()
    if (stderr) {
      return stderr.replace(/[\r\n]+/g, ' ').slice(0, 320)
    }
  }
  return err instanceof Error ? err.message : String(err)
}

function parseRepoAllowedTypes(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw.map((v) => String(v ?? '').trim().toLowerCase()).filter(Boolean)
    : typeof raw === 'string' && raw.trim()
      ? raw
          .split(',')
          .map((v) => v.trim().toLowerCase())
          .filter(Boolean)
      : []

  const valid = list.filter((t) => VALID_TYPE_TOKEN_RE.test(t) && !RESERVED_CLI_COMMANDS.has(t))
  return valid.length > 0 ? [...new Set(valid)] : [...DEFAULT_TASK_TYPES]
}

export function loadRepoEggyTaskConfig(
  repoRoot: string,
  explicitDevBranch?: string
): RepoEggyTaskConfig {
  let rawObj: Record<string, unknown> = {}
  const cfgPath = join(repoRoot, '.github/eggy.json')
  if (existsSync(cfgPath)) {
    try {
      const parsed = JSON.parse(readFileSync(cfgPath, 'utf8')) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rawObj = parsed as Record<string, unknown>
      }
    } catch {
      // Fall back to standard defaults when .github/eggy.json is unreadable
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
  const hotfixBranch =
    rawObj.hotfixBranch === null ||
    (typeof rawObj.hotfixBranch === 'string' &&
      rawObj.hotfixBranch.trim().toLowerCase() === 'none')
      ? null
      : typeof rawObj.hotfixBranch === 'string' && rawObj.hotfixBranch.trim()
        ? extractVersionedBranchStemInput(rawObj.hotfixBranch, 'hotfixBranch')
        : 'hotfix'

  return {
    mainBranch,
    devBranch,
    hotfixBranch,
    allowedTypes: parseRepoAllowedTypes(rawObj.allowedTypes)
  }
}

export function resolveCandidateTaskConfig(cwd?: string): RepoEggyTaskConfig {
  const startDir = resolve(cwd ?? process.cwd())
  let dir = startDir
  for (let depth = 0; depth < 8; depth += 1) {
    const cfgPath = join(dir, '.github/eggy.json')
    if (existsSync(cfgPath)) {
      return loadRepoEggyTaskConfig(dir)
    }
    const parent = resolve(dir, '..')
    if (parent === dir) break
    dir = parent
  }
  return {
    mainBranch: 'main',
    devBranch: 'dev',
    hotfixBranch: 'hotfix',
    allowedTypes: [...DEFAULT_TASK_TYPES]
  }
}

export function resolveCandidateAllowedTaskTypes(cwd?: string): string[] {
  return resolveCandidateTaskConfig(cwd).allowedTypes
}

export function buildInteractiveTaskChoices(
  allowedTypes: readonly string[] = DEFAULT_TASK_TYPES,
  options?: {
    hotfixEnabled?: boolean
    devBranch?: string
    hotfixBranch?: string | null
  }
): InteractiveTaskChoiceMenu {
  const effectiveAllowed =
    allowedTypes.length > 0 ? allowedTypes.map((t) => t.trim().toLowerCase()) : [...DEFAULT_TASK_TYPES]
  const allowedSet = new Set(effectiveAllowed)
  const devLabel = options?.devBranch || 'dev'
  const hotfixStemLabel =
    (options?.hotfixBranch || 'hotfix')
      .replace(/\/v\*$/, '')
      .replace(/\/\*$/, '')
      .replace(/\/+$/, '') || 'hotfix'
  const hotfixLabel = `${hotfixStemLabel}/v*`
  const hotfixEnabled = options?.hotfixEnabled ?? options?.hotfixBranch !== null

  const choices: string[] = []
  const seen = new Set<string>()

  const appendType = (typeToken: string): void => {
    if (!allowedSet.has(typeToken) || seen.has(typeToken)) return
    seen.add(typeToken)
    choices.push(typeToken)
    if (typeToken === 'fix') {
      if (hotfixEnabled) {
        choices.push('fix --hotfix')
      }
      choices.push('fix --release')
    }
  }

  for (const prioritized of INTERACTIVE_TASK_PRIORITY) {
    appendType(prioritized)
  }
  for (const custom of effectiveAllowed) {
    appendType(custom)
  }

  const descriptions: Record<string, string> = {}
  for (const choice of choices) {
    if (choice === 'fix --hotfix') {
      descriptions[choice] = `Production hotfix (branch fix/* from ${hotfixLabel})`
    } else if (choice === 'fix --release') {
      descriptions[choice] = 'Staging / UAT fix (branch fix/* from release/v*)'
    } else if (BUILTIN_TASK_CHOICE_DESCRIPTIONS[choice]) {
      descriptions[choice] =
        devLabel === 'dev'
          ? BUILTIN_TASK_CHOICE_DESCRIPTIONS[choice]!
          : BUILTIN_TASK_CHOICE_DESCRIPTIONS[choice]!.replace('from dev)', `from ${devLabel})`)
    } else {
      descriptions[choice] = `Custom task (branch ${choice}/* from ${devLabel})`
    }
  }

  const defaultChoice = choices.includes('feat') ? 'feat' : (choices[0] ?? 'feat')
  return {
    choices,
    descriptions,
    defaultChoice
  }
}

export function parseInteractiveTaskChoice(rawSelection: string): ParsedInteractiveTaskChoice {
  const normalized = String(rawSelection ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
  if (normalized === 'fix --hotfix') {
    return { taskType: 'fix', hotfix: true, release: false }
  }
  if (normalized === 'fix --release') {
    return { taskType: 'fix', hotfix: false, release: true }
  }
  return { taskType: normalized, hotfix: false, release: false }
}

export function isSupportedTaskType(
  rawCommand: string | undefined,
  allowedTypes: readonly string[] = DEFAULT_TASK_TYPES
): boolean {
  if (!rawCommand) return false
  const normalized = rawCommand.trim().toLowerCase()
  if (!VALID_TYPE_TOKEN_RE.test(normalized) || RESERVED_CLI_COMMANDS.has(normalized)) {
    return false
  }
  return allowedTypes.includes(normalized)
}

/**
 * Convert a validated task title into a normalized kebab-case branch slug
 * matching `toBranchSlug` in `@workspace/core` (`gitops.ts`).
 */
export function toTaskBranchSlug(taskTitle: string): string {
  const slug = String(taskTitle ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_TASK_TITLE_LENGTH)
    .replace(/-+$/g, '')
  if (!slug) {
    throw new CliError(
      `Could not derive a valid branch slug from task title '${taskTitle}'. Use alphanumeric words such as 'init auth'.`
    )
  }
  return slug
}

/**
 * Validate Conventional Commit `task-type`, `task-title`, and optional `--scope`,
 * returning `{ taskType, scope, taskTitle, slug, issueTitle, branchName }`.
 */
export function validateTaskTitleAndScope(options: {
  taskType: string
  taskTitle: string
  scope?: string
  breaking?: boolean
  allowedTypes?: readonly string[]
}): ValidatedTaskSpec {
  const allowedTypes =
    options.allowedTypes && options.allowedTypes.length > 0
      ? options.allowedTypes
      : [...DEFAULT_TASK_TYPES]

  const rawType = String(options.taskType ?? '').trim().toLowerCase()
  if (
    !VALID_TYPE_TOKEN_RE.test(rawType) ||
    RESERVED_CLI_COMMANDS.has(rawType) ||
    !allowedTypes.includes(rawType)
  ) {
    throw new CliError(
      `Invalid task type '${options.taskType}'. Allowed Conventional Commit task types: ${allowedTypes.join(', ')}.`
    )
  }

  let normalizedScope: string | null = null
  if (options.scope !== undefined) {
    const rawScope = String(options.scope)
    if (CONTROL_CHARS_RE.test(rawScope)) {
      throw new CliError('--scope must not contain control characters or newlines.')
    }
    const trimmedScope = rawScope.trim()
    if (!trimmedScope) {
      throw new CliError('--scope cannot be empty when specified.')
    }
    if (trimmedScope.length > MAX_TASK_SCOPE_LENGTH) {
      throw new CliError(
        `Invalid --scope '${trimmedScope}': maximum length is ${MAX_TASK_SCOPE_LENGTH} characters (got ${trimmedScope.length}).`
      )
    }
    if (!VALID_SCOPE_RE.test(trimmedScope)) {
      throw new CliError(
        `Invalid --scope '${trimmedScope}': scope must use lowercase letters, digits, and single dashes '-' (e.g. '--scope auth' or '--scope user-auth').`
      )
    }
    normalizedScope = trimmedScope
  }

  const rawTitle = String(options.taskTitle ?? '')
  if (CONTROL_CHARS_RE.test(rawTitle)) {
    throw new CliError(
      'Task title must be a single line without tabs, newlines, or control characters.'
    )
  }

  const trimmedTitle = rawTitle.trim()
  if (!trimmedTitle) {
    throw new CliError(
      `Missing task title. Usage: eggy task ${rawType} "<task-title>" [--scope <scope-name>] [--desc "<description>"]`
    )
  }

  if (/\s{2,}/.test(trimmedTitle)) {
    throw new CliError(
      `Invalid task title '${trimmedTitle}': consecutive spaces are not allowed in a commit title.`
    )
  }

  const duplicatePrefixRe = new RegExp(
    `^(?:${allowedTypes.join('|')}|release)(?:\\([^)]*\\))?!?:`,
    'i'
  )
  if (duplicatePrefixRe.test(trimmedTitle) || trimmedTitle.includes(':')) {
    throw new CliError(
      `Invalid task title '${trimmedTitle}': do not include a '<type>:' prefix or ':' character inside task-title (pass e.g. 'eggy task ${rawType} "init auth"').`
    )
  }

  if (trimmedTitle.length < MIN_TASK_TITLE_LENGTH) {
    throw new CliError(
      `Task title '${trimmedTitle}' is too short (minimum ${MIN_TASK_TITLE_LENGTH} characters).`
    )
  }

  if (trimmedTitle.length > MAX_TASK_TITLE_LENGTH) {
    throw new CliError(
      `Task title exceeds maximum length of ${MAX_TASK_TITLE_LENGTH} characters (got ${trimmedTitle.length}). Keep commit subjects concise.`
    )
  }

  if (!/^[A-Za-z0-9/]/.test(trimmedTitle)) {
    throw new CliError(
      `Task title '${trimmedTitle}' must start with a letter, digit, or path slash ('/').`
    )
  }

  if (TRAILING_PUNCTUATION_RE.test(trimmedTitle)) {
    throw new CliError(
      `Task title '${trimmedTitle}' must not end with a period or trailing punctuation.`
    )
  }

  if (trimmedTitle.includes('..')) {
    throw new CliError(`Task title '${trimmedTitle}' must not contain '..'.`)
  }

  if (!VALID_TITLE_BODY_RE.test(trimmedTitle)) {
    throw new CliError(
      `Task title '${trimmedTitle}' contains disallowed characters. Use letters, digits, single spaces, or technical separators ('.', '/', '-', '_', '+') such as 'Support OAuth2.0 PKCE' or 'upgrade Next.js 15.2'.`
    )
  }

  const isBreaking = Boolean(options.breaking)
  const bangPart = isBreaking ? '!' : ''
  const issueTitle = normalizedScope
    ? `${rawType}(${normalizedScope})${bangPart}: ${trimmedTitle}`
    : `${rawType}${bangPart}: ${trimmedTitle}`

  if (issueTitle.length > MAX_COMMIT_HEADER_LENGTH) {
    throw new CliError(
      `Full commit title '${issueTitle}' exceeds Git's ${MAX_COMMIT_HEADER_LENGTH}-character subject limit (got ${issueTitle.length}). Shorten the title or scope.`
    )
  }

  const slug = toTaskBranchSlug(trimmedTitle)
  const branchTypePrefix = isBreaking ? `${rawType}-breaking` : rawType
  const rawBranchName = normalizedScope
    ? `${branchTypePrefix}/${normalizedScope}/${slug}`
    : `${branchTypePrefix}/${slug}`
  const branchName = validateBranchNameInput(rawBranchName, 'task branch')

  return {
    taskType: rawType,
    scope: normalizedScope,
    breaking: isBreaking,
    taskTitle: trimmedTitle,
    slug,
    issueTitle,
    branchName
  }
}

function assertSafeDescriptionFilePath(filePath: string, displayInput: string): void {
  const normalized = filePath.replace(/\\/g, '/')
  if (FORBIDDEN_SYSTEM_DESC_PATH_RE.test(normalized)) {
    throw new CliError(
      `Refusing to read system file '${displayInput}' into a GitHub Issue description.`
    )
  }
  if (
    FORBIDDEN_SECRET_DESC_PATH_RE.test(normalized) &&
    !ALLOWED_ENV_TEMPLATE_RE.test(normalized)
  ) {
    throw new CliError(
      `Refusing to read sensitive file '${displayInput}' into a GitHub Issue description.`
    )
  }
}

function assertSafeIssueDescriptionContent(content: string, sourceLabel: string): void {
  if (DESC_SECRET_CONTENT_RE.test(content)) {
    throw new CliError(
      `Potential secret, private key, or API token detected in ${sourceLabel}. Never publish credentials into a GitHub Issue description.`
    )
  }
  if (TROJAN_SOURCE_BIDI_RE.test(content)) {
    throw new CliError(
      `Bidirectional Unicode Trojan Source control character (CVE-2021-42574) detected in ${sourceLabel}.`
    )
  }
}

function readExternalDescriptionFile(filePath: string, displayInput: string): ResolvedTaskDescription {
  assertSafeDescriptionFilePath(filePath, displayInput)
  if (!existsSync(filePath)) {
    throw new CliError(`Description file '${displayInput}' was not found.`)
  }
  const lst = lstatSync(filePath)
  const resolvedRealPath = realpathSync(filePath)
  if (lst.isSymbolicLink() || resolvedRealPath !== filePath) {
    assertSafeDescriptionFilePath(resolvedRealPath, displayInput)
  }
  const st = statSync(resolvedRealPath)
  if (!st.isFile()) {
    throw new CliError(`Description path '${displayInput}' is not a regular file.`)
  }
  if (st.size > MAX_DESCRIPTION_FILE_BYTES) {
    throw new CliError(
      `Description file '${displayInput}' exceeds ${Math.floor(MAX_DESCRIPTION_FILE_BYTES / 1024)} KiB limit.`
    )
  }
  const content = readFileSync(resolvedRealPath, 'utf8')
  if (content.includes('\0')) {
    throw new CliError(`Description file '${displayInput}' appears to be a binary file.`)
  }
  if (content.length > MAX_ISSUE_DESCRIPTION_LENGTH) {
    throw new CliError(
      `Description file '${displayInput}' exceeds GitHub's ${MAX_ISSUE_DESCRIPTION_LENGTH}-character Issue body limit (got ${content.length}).`
    )
  }
  assertSafeIssueDescriptionContent(content, `description file '${displayInput}'`)
  return {
    description: content,
    sourceFile: resolvedRealPath
  }
}

/**
 * Resolve `--desc` (or `--desc-file`), supporting inline Markdown text, `@<filepath>`,
 * or a direct path to an existing external file.
 */
export function resolveTaskDescription(options: {
  description?: string
  descriptionFile?: string
  allowDescriptionFileRead?: boolean
  cwd?: string
}): ResolvedTaskDescription {
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const allowFileRead = options.allowDescriptionFileRead ?? true

  if (options.description !== undefined && options.descriptionFile !== undefined) {
    throw new CliError('Cannot specify both --desc and --desc-file.')
  }

  if (options.descriptionFile !== undefined) {
    if (!allowFileRead) {
      throw new CliError('External description file reading is disabled in daemon execution mode.')
    }
    const trimmedFile = String(options.descriptionFile).trim()
    if (!trimmedFile) {
      throw new CliError('--desc-file cannot be empty.')
    }
    return readExternalDescriptionFile(resolve(baseCwd, trimmedFile), trimmedFile)
  }

  if (options.description === undefined) {
    return { description: '', sourceFile: null }
  }

  const rawDesc = String(options.description)
  if (rawDesc.includes('\0')) {
    throw new CliError('--desc must not contain NUL bytes.')
  }

  const trimmed = rawDesc.trim()
  if (trimmed.startsWith('@')) {
    if (!allowFileRead) {
      throw new CliError("External '@<file>' description file reading is disabled in daemon execution mode.")
    }
    const relPath = trimmed.slice(1).trim()
    if (!relPath) {
      throw new CliError("Invalid '--desc @': specify a file path after '@' (e.g. '--desc @./spec.md').")
    }
    return readExternalDescriptionFile(resolve(baseCwd, relPath), trimmed)
  }

  if (
    allowFileRead &&
    trimmed.length > 0 &&
    trimmed.length <= 1024 &&
    !rawDesc.includes('\n') &&
    !rawDesc.includes('\r')
  ) {
    const candidatePath = resolve(baseCwd, trimmed)
    assertSafeDescriptionFilePath(candidatePath, trimmed)
    const looksLikeDocFilePath =
      IMPLICIT_DESC_DOC_EXT_RE.test(trimmed) || trimmed.includes('/') || trimmed.includes('\\')
    if (looksLikeDocFilePath && existsSync(candidatePath)) {
      try {
        const lst = lstatSync(candidatePath)
        if (lst.isSymbolicLink() || lst.isFile()) {
          return readExternalDescriptionFile(candidatePath, trimmed)
        }
      } catch (err) {
        if (err instanceof CliError) throw err
      }
    } else if (EXPLICIT_RELATIVE_DESC_FILE_RE.test(trimmed)) {
      throw new CliError(`Description file '${trimmed}' was not found.`)
    }
  }

  if (rawDesc.length > MAX_ISSUE_DESCRIPTION_LENGTH) {
    throw new CliError(
      `--desc exceeds GitHub's ${MAX_ISSUE_DESCRIPTION_LENGTH}-character Issue body limit (got ${rawDesc.length}).`
    )
  }
  assertSafeIssueDescriptionContent(rawDesc, '--desc')

  return {
    description: rawDesc,
    sourceFile: null
  }
}

export async function runTaskWorkflow(
  options: TaskWorkflowOptions
): Promise<TaskWorkflowResult> {
  const env = options.env ?? process.env
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const warnings: string[] = []

  const gitLocalEnv: NodeJS.ProcessEnv = {
    ...env,
    GIT_TERMINAL_PROMPT: '0'
  }
  delete gitLocalEnv.GH_TOKEN
  delete gitLocalEnv.GITHUB_TOKEN
  delete gitLocalEnv.EGGY_TOKEN
  delete gitLocalEnv.NPM_TOKEN

  checkRequiredCommands({ exec, env: gitLocalEnv })

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env: gitLocalEnv }).trim()
    )
  } catch {
    throw new CliError(
      `Current directory '${baseCwd}' is not inside a Git repository. Run 'eggy task ${options.taskType}' inside a cloned or 'eggy create'-initialized repository.`
    )
  }

  // Step #1: Show resolve-conflict error immediately if local conflicts or an in-progress merge/rebase exist
  log('Checking local workspace for unresolved Git conflicts...')
  const conflicts = detectLocalConflicts({ repoRoot, exec, env: gitLocalEnv })
  if (conflicts.length > 0) {
    throw new CliError(
      `Unresolved Git merge conflicts detected: ${conflicts.join(', ')}.\nResolve all conflicts first (or ask your AI coding agent per AGENTS.md) before creating a new task branch.`
    )
  }
  const activeOp = detectInProgressGitOperation({ repoRoot, exec, env: gitLocalEnv })
  if (activeOp) {
    throw new CliError(
      `In-progress Git ${activeOp} operation detected. Resolve conflicts and conclude (or abort) the ${activeOp} before creating a new task branch.`
    )
  }

  const repoCfg = loadRepoEggyTaskConfig(repoRoot, options.devBranch)
  if (options.hotfix && options.release) {
    throw new CliError('Cannot specify both --hotfix and --release on the same task.')
  }

  const taskSpec = validateTaskTitleAndScope({
    taskType: options.taskType,
    taskTitle: options.taskTitle,
    scope: options.scope,
    breaking: options.breaking,
    allowedTypes: repoCfg.allowedTypes
  })

  if (options.hotfix || options.release) {
    const targetKindLabel = options.hotfix ? 'hotfix' : 'release'
    if (taskSpec.taskType !== 'fix') {
      throw new CliError(
        `Every branch created from '${targetKindLabel}' must be a 'fix/...' branch (got '${taskSpec.taskType}'). Run 'eggy task fix "${taskSpec.taskTitle}" --${targetKindLabel}' instead.`
      )
    }
    if (taskSpec.breaking) {
      throw new CliError(
        `Breaking changes (--breaking) cannot target '${targetKindLabel}'; every branch created from '${targetKindLabel}' must use 'fix/...' without breaking changes.`
      )
    }
  }
  const resolvedDesc = resolveTaskDescription({
    description: options.description,
    descriptionFile: options.descriptionFile,
    allowDescriptionFileRead: options.allowDescriptionFileRead,
    cwd: baseCwd
  })

  let rawOriginUrl = ''
  try {
    rawOriginUrl = exec('git', ['remote', 'get-url', 'origin'], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()
  } catch {
    throw new CliError("Git remote 'origin' is not configured in this repository.")
  }
  const safeOriginUrl = validateGitRemoteUrl(rawOriginUrl)

  const parsedRemoteRepo = options.repo
    ? (() => {
        const t = parseRepoTarget(options.repo)
        if (!t.owner) {
          throw new CliError(`--repo must be in '<owner>/<repo>' format (got '${options.repo}').`)
        }
        return { owner: t.owner, repo: t.name }
      })()
    : parseGitHubRepoFromRemoteUrl(safeOriginUrl)

  if (!parsedRemoteRepo) {
    throw new CliError(
      `Could not infer GitHub '<owner>/<repo>' from remote origin '${safeOriginUrl}'. Pass '--repo <owner>/<repo>'.`
    )
  }

  const { owner, repo } = parsedRemoteRepo
  const fullRepo = `${owner}/${repo}`
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`

  if (options.dryRun) {
    if (options.hotfix && !repoCfg.hotfixBranch) {
      throw new CliError(
        "Hotfix branch is disabled ('hotfixBranch: null' in .github/eggy.json). Configure 'hotfixBranch' before using '--hotfix'."
      )
    }
    const dryBaseSource: 'dev' | 'hotfix' | 'release' = options.hotfix
      ? 'hotfix'
      : options.release
        ? 'release'
        : 'dev'
    const dryBaseBranch = options.hotfix
      ? `${repoCfg.hotfixBranch!}/v*`
      : options.release
        ? typeof options.release === 'string' && options.release.trim()
          ? options.release.trim().startsWith('release/')
            ? options.release.trim()
            : options.release.trim().startsWith('v')
              ? `release/${options.release.trim()}`
              : `release/v${options.release.trim()}`
          : 'release/v*'
        : repoCfg.devBranch
    return {
      dryRun: true,
      repository: fullRepo,
      taskType: taskSpec.taskType,
      scope: taskSpec.scope,
      breaking: taskSpec.breaking,
      taskTitle: taskSpec.taskTitle,
      issueTitle: taskSpec.issueTitle,
      descriptionSourceFile: resolvedDesc.sourceFile,
      baseBranch: dryBaseBranch,
      baseSource: dryBaseSource,
      devBranch: repoCfg.devBranch,
      devSha: '0000000',
      branchName: taskSpec.branchName,
      previousBranch: null,
      stashed: false,
      stashCarried: false,
      stashMessage: null,
      issue: {
        number: 0,
        nodeId: '',
        title: taskSpec.issueTitle,
        htmlUrl: `https://github.com/${fullRepo}/issues`
      },
      issueReused: false,
      issueLinkedToBranch: false,
      assignedTo: 'dry-run',
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      warnings,
      actor: {
        login: 'dry-run',
        id: 0,
        nodeId: '',
        name: 'Dry Run',
        email: '',
        accountType: 'personal',
        scopes: []
      }
    }
  }

  await checkOnlineAndApiAvailability({
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
    statusUrl: env.GITHUB_STATUS_URL,
    timeoutMs: options.timeoutMs
  })

  const auth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
  const client = createGitHubClient({
    token: auth.token,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
    timeoutMs: options.timeoutMs
  })
  const identity = await client.verifyAuthAndIdentity!(auth.hostname)

  // Resolve target base branch: default `<devBranch>`, `--hotfix` -> `<hotfixBranch>`, `--release` -> active `release/v<semver>`
  let baseSource: 'dev' | 'hotfix' | 'release' = 'dev'
  let targetBaseBranch = repoCfg.devBranch

  if (options.hotfix) {
    if (!repoCfg.hotfixBranch) {
      throw new CliError(
        "Hotfix branch is disabled ('hotfixBranch: null' in .github/eggy.json). Configure 'hotfixBranch' before using '--hotfix'."
      )
    }
    baseSource = 'hotfix'
    const mainSha = await client.getBranchSha!(owner, repo, repoCfg.mainBranch)
    const resolvedHotfixTarget = await resolveRemoteHotfixBranchTarget({
      client,
      owner,
      repo,
      mainBranch: repoCfg.mainBranch,
      mainSha,
      hotfixConfigValue: repoCfg.hotfixBranch,
      repoRoot,
      exec,
      localGitEnv: gitLocalEnv
    })
    targetBaseBranch = resolvedHotfixTarget.branchName
    for (const staleRef of resolvedHotfixTarget.staleBranchesToPrune) {
      if (staleRef !== targetBaseBranch) {
        await client
          .request(`${repoPath}/git/refs/heads/${encodeRefPath(staleRef)}`, { method: 'DELETE' })
          .catch(() => undefined)
      }
    }
    const hotfixRefRes = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(targetBaseBranch)}`
    )
    if (hotfixRefRes.status === 404) {
      log(
        `Creating remote '${targetBaseBranch}' branch from '${repoCfg.mainBranch}' (${mainSha.slice(0, 7)})...`
      )
      await client.createRemoteBranch!(owner, repo, targetBaseBranch, mainSha)
    } else if (hotfixRefRes.ok && typeof hotfixRefRes.data?.object?.sha === 'string') {
      const existingHotfixSha = hotfixRefRes.data.object.sha
      if (existingHotfixSha !== mainSha) {
        const cmpMain = await client.request<{ behind_by?: unknown; ahead_by?: unknown }>(
          `${repoPath}/compare/${encodeURIComponent(targetBaseBranch)}...${encodeURIComponent(repoCfg.mainBranch)}`
        )
        const hotfixAheadOfMain = Number(cmpMain.data?.behind_by ?? -1)
        const mainAheadOfHotfix = Number(cmpMain.data?.ahead_by ?? 0)
        if (cmpMain.ok && hotfixAheadOfMain === 0 && mainAheadOfHotfix > 0) {
          log(
            `Fast-forwarding remote '${targetBaseBranch}' to latest '${repoCfg.mainBranch}' (${mainSha.slice(0, 7)})...`
          )
          await client.updateRemoteBranch!(owner, repo, targetBaseBranch, mainSha, false)
        } else if (cmpMain.ok && hotfixAheadOfMain > 0 && mainAheadOfHotfix > 0) {
          warnings.push(
            `Remote '${targetBaseBranch}' has ${hotfixAheadOfMain} unreleased commit(s) while '${repoCfg.mainBranch}' advanced by ${mainAheadOfHotfix} commit(s). Use 'eggy production --hotfix --sync-main' when shipping '${targetBaseBranch}' to Production.`
          )
        }
      }
    } else {
      throw new CliError(
        `Failed to inspect remote '${targetBaseBranch}' branch (${hotfixRefRes.errorMessage}).`
      )
    }
  } else if (options.release) {
    baseSource = 'release'
    const releaseBranchRe = /^release\/v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/
    if (typeof options.release === 'string' && options.release.trim()) {
      const rawRel = options.release.trim()
      const normalizedRelBranch = rawRel.startsWith('release/')
        ? rawRel
        : rawRel.startsWith('v')
          ? `release/${rawRel}`
          : `release/v${rawRel}`
      if (!releaseBranchRe.test(normalizedRelBranch)) {
        throw new CliError(
          `Invalid --release target '${rawRel}'. Expected a SemVer release branch such as 'release/v0.1.0' or 'v0.1.0'.`
        )
      }
      await client.getBranchSha!(owner, repo, normalizedRelBranch)
      targetBaseBranch = normalizedRelBranch
    } else {
      const candidateSet = new Set<string>()
      const openMainPrs = await client.request<
        Array<{
          head?: {
            ref?: unknown
            label?: unknown
            repo?: { full_name?: unknown; fork?: unknown } | null
          } | null
        }>
      >(`${repoPath}/pulls?state=open&base=${encodeURIComponent(repoCfg.mainBranch)}&per_page=100`)
      if (openMainPrs.ok && Array.isArray(openMainPrs.data)) {
        for (const pr of openMainPrs.data) {
          if (!isSameRepoPullRequestHead(pr?.head, fullRepo, owner)) {
            continue
          }
          const headRef = typeof pr?.head?.ref === 'string' ? pr.head.ref.trim() : ''
          if (releaseBranchRe.test(headRef)) {
            candidateSet.add(headRef)
          }
        }
      }
      if (candidateSet.size === 0) {
        const matchingRefs = await client.request<Array<{ ref?: unknown }>>(
          `${repoPath}/git/matching-refs/heads/release/v`
        )
        if (matchingRefs.ok && Array.isArray(matchingRefs.data)) {
          for (const item of matchingRefs.data) {
            const refStr = typeof item?.ref === 'string' ? item.ref.trim() : ''
            const shortName = refStr.startsWith('refs/heads/')
              ? refStr.slice('refs/heads/'.length)
              : ''
            if (releaseBranchRe.test(shortName)) {
              candidateSet.add(shortName)
            }
          }
        }
      }
      const candidates = [...candidateSet]
      if (candidates.length === 0) {
        throw new CliError(
          `No active 'release/v*' branch was found on '${fullRepo}'. Run 'eggy release --stage' first to cut a release branch from '${repoCfg.devBranch}'.`
        )
      }
      if (candidates.length > 1) {
        throw new CliError(
          `Multiple active release branches exist on '${fullRepo}' (${candidates.join(', ')}). Specify which one to target with '--release-branch <release/vX.Y.Z>'.`
        )
      }
      targetBaseBranch = candidates[0]!
    }
  } else {
    await client.getBranchSha!(owner, repo, targetBaseBranch)
  }

  // Pre-verify target `<branchName>` does not already exist on GitHub
  const existingRemoteBranch = await client.request(
    `${repoPath}/git/ref/heads/${encodeRefPath(taskSpec.branchName)}`
  )
  if (existingRemoteBranch.ok) {
    throw new CliError(
      `Remote branch '${taskSpec.branchName}' already exists on '${fullRepo}'. Choose a distinct task title or finish the existing '${taskSpec.branchName}' branch.`
    )
  }
  if (existingRemoteBranch.status !== 404) {
    throw new CliError(
      `Failed to check remote branch '${taskSpec.branchName}' on '${fullRepo}' (${existingRemoteBranch.errorMessage}).`
    )
  }

  if (taskSpec.scope) {
    const branchTypePrefix = taskSpec.breaking ? `${taskSpec.taskType}-breaking` : taskSpec.taskType
    const parentPrefixBranch = `${branchTypePrefix}/${taskSpec.scope}`
    const collidingPrefixBranch = await client.request(
      `${repoPath}/git/ref/heads/${encodeRefPath(parentPrefixBranch)}`
    )
    if (collidingPrefixBranch.ok) {
      throw new CliError(
        `Cannot create scoped branch '${taskSpec.branchName}' while branch '${parentPrefixBranch}' is open on '${fullRepo}' (Git refs cannot share file and directory paths). Merge or delete '${parentPrefixBranch}' first.`
      )
    }
  } else {
    const collidingChildRefs = await client.request<Array<{ ref?: unknown }>>(
      `${repoPath}/git/matching-refs/heads/${encodeRefPath(taskSpec.branchName)}/`
    )
    if (collidingChildRefs.ok && Array.isArray(collidingChildRefs.data)) {
      const childMatch = collidingChildRefs.data.find(
        (it) =>
          typeof it?.ref === 'string' &&
          it.ref.startsWith(`refs/heads/${taskSpec.branchName}/`)
      )
      if (childMatch && typeof childMatch.ref === 'string') {
        const childShort = childMatch.ref.slice('refs/heads/'.length)
        throw new CliError(
          `Cannot create unscoped branch '${taskSpec.branchName}' while scoped branch '${childShort}' is open on '${fullRepo}' (Git refs cannot share file and directory paths). Merge '${childShort}' first or choose a different title/scope.`
        )
      }
    }
  }

  const gitNetEnv: NodeJS.ProcessEnv = {
    ...gitLocalEnv,
    GH_TOKEN: auth.token,
    GH_HOST: auth.hostname || 'github.com',
    GIT_TERMINAL_PROMPT: '0'
  }
  const credArgs = gitCredentialArgs(safeOriginUrl)

  let hasPreExistingLocalTargetBranch = false
  try {
    exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${taskSpec.branchName}`], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
    hasPreExistingLocalTargetBranch = true
  } catch {
    hasPreExistingLocalTargetBranch = false
  }
  if (hasPreExistingLocalTargetBranch) {
    try {
      exec(
        'git',
        [
          ...credArgs,
          'fetch',
          'origin',
          `+refs/heads/${targetBaseBranch}:refs/remotes/origin/${targetBaseBranch}`
        ],
        { cwd: repoRoot, env: gitNetEnv }
      )
    } catch {
      // Best-effort refresh before ancestry guard
    }
    let guardBaseRef = `refs/remotes/origin/${targetBaseBranch}`
    try {
      exec('git', ['show-ref', '--verify', '--quiet', guardBaseRef], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
    } catch {
      guardBaseRef = targetBaseBranch
    }
    let isMergedIntoBase = false
    try {
      exec('git', ['merge-base', '--is-ancestor', taskSpec.branchName, guardBaseRef], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      isMergedIntoBase = true
    } catch {
      isMergedIntoBase = false
    }
    if (!isMergedIntoBase) {
      throw new CliError(
        `Local branch '${taskSpec.branchName}' already exists with unmerged local commits. Rename, push, or delete it before creating a new '${taskSpec.branchName}' task.`
      )
    }
  }

  let previousBranch: string | null = null
  try {
    previousBranch =
      exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim() || null
  } catch {
    previousBranch = null
  }

  // Step #2: Stash local working tree if there are unstaged / uncommitted changes
  let stashed = false
  let stashCarried = false
  let stashMessage: string | null = null
  let checkedOutRecoveryBranch: string | null = null
  let createdIssue: CreatedIssue | null = null
  let issueReused = false

  const dirtyPorcelain = exec('git', ['status', '--porcelain'], {
    cwd: repoRoot,
    env: gitLocalEnv
  }).trim()
  if (dirtyPorcelain.length > 0) {
    stashMessage = `eggy: auto-stash before ${taskSpec.branchName}`
    log(`Stashing uncommitted local changes ('${stashMessage}')...`)
    try {
      exec('git', ['stash', 'push', '--include-untracked', '-m', stashMessage], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      stashed = true
    } catch (err) {
      throw new CliError(`Failed to stash uncommitted local changes: ${formatGitExecError(err)}`)
    }
  }

  // Safely reinforce local integration branch locks & only auto-enable `.githooks` on trusted repositories
  const hooksSetup = reinforceLocalBranchLocksAndTrustedHooks({
    repoRoot,
    repoOwner: owner,
    actorLogin: identity.login,
    devBranch: repoCfg.devBranch,
    hotfixBranch: repoCfg.hotfixBranch,
    exec,
    env: gitLocalEnv
  })
  if (hooksSetup.untrustedHooksWarning) {
    warnings.push(hooksSetup.untrustedHooksWarning)
  }

  const isStandingLocalBase =
    targetBaseBranch === repoCfg.devBranch || targetBaseBranch === repoCfg.mainBranch

  try {
    // Step #3: Ensure local base ref is synced without ever creating ephemeral local `release/v*` or `hotfix/v*` branches
    if (isStandingLocalBase) {
      log(`Checking out '${targetBaseBranch}' locally...`)
      let hasLocalBase = false
      try {
        exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${targetBaseBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        hasLocalBase = true
      } catch {
        hasLocalBase = false
      }

      try {
        if (hasLocalBase) {
          if (previousBranch !== targetBaseBranch) {
            exec('git', ['checkout', targetBaseBranch], { cwd: repoRoot, env: gitLocalEnv })
          }
        } else {
          let hasRemoteBaseRef = false
          try {
            exec(
              'git',
              ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${targetBaseBranch}`],
              { cwd: repoRoot, env: gitLocalEnv }
            )
            hasRemoteBaseRef = true
          } catch {
            hasRemoteBaseRef = false
          }
          if (!hasRemoteBaseRef) {
            exec(
              'git',
              [
                ...credArgs,
                'fetch',
                'origin',
                `+refs/heads/${targetBaseBranch}:refs/remotes/origin/${targetBaseBranch}`
              ],
              { cwd: repoRoot, env: gitNetEnv }
            )
          }
          exec(
            'git',
            ['checkout', '-b', targetBaseBranch, '--track', `origin/${targetBaseBranch}`],
            {
              cwd: repoRoot,
              env: gitLocalEnv
            }
          )
        }
        checkedOutRecoveryBranch = targetBaseBranch
      } catch (err) {
        throw new CliError(
          `Failed to check out '${targetBaseBranch}' locally: ${formatGitExecError(err)}`
        )
      }
    } else {
      log(`Fetching remote base '${targetBaseBranch}' (keeping local branches limited to '${repoCfg.mainBranch}' & '${repoCfg.devBranch}')...`)
      try {
        exec(
          'git',
          [
            ...credArgs,
            'fetch',
            'origin',
            `+refs/heads/${targetBaseBranch}:refs/remotes/origin/${targetBaseBranch}`
          ],
          { cwd: repoRoot, env: gitNetEnv }
        )
        if (previousBranch && previousBranch !== repoCfg.devBranch && previousBranch !== repoCfg.mainBranch) {
          try {
            exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${repoCfg.devBranch}`], {
              cwd: repoRoot,
              env: gitLocalEnv
            })
            exec('git', ['checkout', repoCfg.devBranch], { cwd: repoRoot, env: gitLocalEnv })
            checkedOutRecoveryBranch = repoCfg.devBranch
          } catch {
            // Keep current HEAD until Step #10 checks out the newly created remote task branch
          }
        }
      } catch (err) {
        throw new CliError(
          `Failed to fetch remote base '${targetBaseBranch}': ${formatGitExecError(err)}`
        )
      }
    }

    // Step #4: Reuse orphaned open Issue with identical title (idempotent retry across paginated open issues) or create new GitHub Issue
    const openIssuesRes = await listOpenRepositoryIssues(client, repoPath)

    if (openIssuesRes.ok) {
      const existingOpen = openIssuesRes.items.find(
        (it) =>
          typeof it.number === 'number' &&
          typeof it.title === 'string' &&
          it.title.trim() === taskSpec.issueTitle
      )
      if (existingOpen && typeof existingOpen.number === 'number') {
        createdIssue = {
          number: existingOpen.number,
          nodeId: typeof existingOpen.node_id === 'string' ? existingOpen.node_id : '',
          title:
            typeof existingOpen.title === 'string' ? existingOpen.title.trim() : taskSpec.issueTitle,
          htmlUrl: typeof existingOpen.html_url === 'string' ? existingOpen.html_url : ''
        }
        issueReused = true
        log(`Reusing existing open GitHub Issue #${createdIssue.number} ('${createdIssue.title}')...`)
        if (
          (options.description !== undefined || options.descriptionFile !== undefined) &&
          resolvedDesc.description !== String(existingOpen.body ?? '')
        ) {
          await client.request(`${repoPath}/issues/${createdIssue.number}`, {
            method: 'PATCH',
            body: { body: resolvedDesc.description }
          })
        }
      }
    }

    if (!createdIssue) {
      log(`Creating GitHub Issue '${taskSpec.issueTitle}' on '${fullRepo}'...`)
      createdIssue = await client.createIssue!(
        owner,
        repo,
        taskSpec.issueTitle,
        resolvedDesc.description
      )
    }

    // Step #5: Assign the Issue to the user who created it (`identity.login`)
    log(`Assigning Issue #${createdIssue.number} to '${identity.login}'...`)
    const assignRes = await client.request(`${repoPath}/issues/${createdIssue.number}/assignees`, {
      method: 'POST',
      body: { assignees: [identity.login] }
    })
    if (!assignRes.ok) {
      throw new CliError(
        `Created Issue #${createdIssue.number}, but failed to assign it to '${identity.login}' (${assignRes.errorMessage}).`
      )
    }

    // Step #6: Create new branch on GitHub from `<targetBaseBranch>` strictly linked to the created Issue
    const baseRemoteSha = await client.getBranchSha!(owner, repo, targetBaseBranch)
    log(
      `Creating branch '${taskSpec.branchName}' from '${targetBaseBranch}' (${baseRemoteSha.slice(0, 7)}) and linking to Issue #${createdIssue.number}...`
    )
    await client.createLinkedBranch!({
      owner,
      repo,
      issueNodeId: createdIssue.nodeId || undefined,
      issueNumber: createdIssue.number,
      baseSha: baseRemoteSha,
      branchName: taskSpec.branchName,
      requireIssueLink: true
    })

  // Step #7: Run `git fetch --all --prune` (falling back to `origin` if secondary remotes are unreachable) and `git pull --ff-only`
  log("Fetching and pulling latest refs across remotes ('fetch --all --prune' & 'pull --all --prune')...")
  try {
    exec('git', [...credArgs, 'fetch', '--all', '--prune'], { cwd: repoRoot, env: gitNetEnv })
  } catch {
    try {
      exec('git', [...credArgs, 'fetch', 'origin', '--prune'], { cwd: repoRoot, env: gitNetEnv })
      warnings.push("Secondary Git remote could not be fetched; synced 'origin' cleanly.")
    } catch (originErr) {
      throw new CliError(`Failed to run 'git fetch origin --prune': ${formatGitExecError(originErr)}`)
    }
  }

  // Ensure `origin/<targetBaseBranch>` exists locally even in `--single-branch` clones and is configured as `<targetBaseBranch>` upstream
  try {
    exec('git', ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${targetBaseBranch}`], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
  } catch {
    exec(
      'git',
      [
        ...credArgs,
        'fetch',
        'origin',
        `+refs/heads/${targetBaseBranch}:refs/remotes/origin/${targetBaseBranch}`
      ],
      { cwd: repoRoot, env: gitNetEnv }
    )
  }

  const remoteTrackingBaseSha = exec(
    'git',
    ['rev-parse', `refs/remotes/origin/${targetBaseBranch}`],
    { cwd: repoRoot, env: gitLocalEnv }
  ).trim()

  if (isStandingLocalBase) {
    try {
      exec(
        'git',
        ['branch', `--set-upstream-to=origin/${targetBaseBranch}`, targetBaseBranch],
        { cwd: repoRoot, env: gitLocalEnv }
      )
    } catch {
      // Ignore if upstream is already set identically
    }

    const tryFastResetReplayedBaseBranch = (): boolean => {
      try {
        const localMerges = exec(
          'git',
          ['rev-list', '--merges', `origin/${targetBaseBranch}..${targetBaseBranch}`],
          { cwd: repoRoot, env: gitLocalEnv }
        ).trim()
        if (localMerges.length > 0) return false
        const cherryOut = exec('git', ['cherry', `origin/${targetBaseBranch}`, targetBaseBranch], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        const hasUnpushedLocalCommits = cherryOut
          .split(/\r?\n/)
          .some((line) => line.trim().startsWith('+'))
        if (!hasUnpushedLocalCommits) {
          log(
            `'origin/${targetBaseBranch}' was linearly replayed; fast-resetting local '${targetBaseBranch}' to 'origin/${targetBaseBranch}'...`
          )
          exec('git', ['reset', '--hard', `origin/${targetBaseBranch}`], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
          return true
        }
      } catch {
        return false
      }
      return false
    }

    try {
      exec('git', [...credArgs, 'pull', '--all', '--prune', '--ff-only'], {
        cwd: repoRoot,
        env: gitNetEnv
      })
    } catch {
      try {
        exec('git', [...credArgs, 'pull', 'origin', targetBaseBranch, '--prune', '--ff-only'], {
          cwd: repoRoot,
          env: gitNetEnv
        })
      } catch (err) {
        if (!tryFastResetReplayedBaseBranch()) {
          throw new CliError(
            `Failed to pull latest 'origin/${targetBaseBranch}' into local '${targetBaseBranch}' (--ff-only): ${formatGitExecError(err)}`
          )
        }
      }
    }

    // Step #8: Refresh remote-tracking SHA after the final pull, then verify local `<targetBaseBranch>` is 100% up to date
    const latestRemoteTrackingBaseSha = exec(
      'git',
      ['rev-parse', `refs/remotes/origin/${targetBaseBranch}`],
      { cwd: repoRoot, env: gitLocalEnv }
    ).trim()
    const localBaseSha = exec('git', ['rev-parse', `refs/heads/${targetBaseBranch}`], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()

    if (localBaseSha !== latestRemoteTrackingBaseSha) {
      try {
        exec('git', ['merge', '--ff-only', `origin/${targetBaseBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
      } catch (err) {
        if (!tryFastResetReplayedBaseBranch()) {
          throw new CliError(
            `Local '${targetBaseBranch}' (${localBaseSha.slice(0, 7)}) diverged from 'origin/${targetBaseBranch}' (${latestRemoteTrackingBaseSha.slice(0, 7)}): ${formatGitExecError(err)}`
          )
        }
      }
      const verifiedBaseSha = exec('git', ['rev-parse', `refs/heads/${targetBaseBranch}`], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
      if (verifiedBaseSha !== latestRemoteTrackingBaseSha) {
        throw new CliError(
          `Local '${targetBaseBranch}' is not up to date with 'origin/${targetBaseBranch}'.`
        )
      }
    }
  }

  let hasFetchedCreatedBranch = false
  try {
    exec(
      'git',
      ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${taskSpec.branchName}`],
      { cwd: repoRoot, env: gitLocalEnv }
    )
    hasFetchedCreatedBranch = true
  } catch {
    hasFetchedCreatedBranch = false
  }

  if (!hasFetchedCreatedBranch) {
    try {
      exec(
        'git',
        [
          ...credArgs,
          'fetch',
          'origin',
          `+refs/heads/${taskSpec.branchName}:refs/remotes/origin/${taskSpec.branchName}`
        ],
        { cwd: repoRoot, env: gitNetEnv }
      )
      exec(
        'git',
        ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${taskSpec.branchName}`],
        { cwd: repoRoot, env: gitLocalEnv }
      )
    } catch (err) {
      throw new CliError(
        `Created remote branch '${taskSpec.branchName}' could not be fetched locally: ${formatGitExecError(err)}`
      )
    }
  }

  // Step #9: Delete local ephemeral (`release/v*`, `hotfix/v*`, `chore/dependabot`) and remote-deleted merged branches so local stays clean (`main` & `dev` + active task only)
  log('Pruning stale and ephemeral local branches...')
  const protectedBranches = new Set(
    [
      repoCfg.mainBranch,
      repoCfg.devBranch,
      taskSpec.branchName
    ].filter(Boolean)
  )
  const isEphemeralStagingOrPoolBranch = (name: string): boolean => {
    if (name === 'release' || name.startsWith('release/v') || name === 'chore/dependabot') {
      return true
    }
    if (
      repoCfg.hotfixBranch &&
      (name === repoCfg.hotfixBranch || name.startsWith(`${repoCfg.hotfixBranch}/`))
    ) {
      return true
    }
    return false
  }
  const deletedLocalBranches: string[] = []
  const preservedLocalBranches: Array<{ branch: string; reason: string }> = []

  const localRefsRaw = exec(
    'git',
    [
      'for-each-ref',
      '--format=%(refname:short)|%(objectname)|%(upstream:short)|%(upstream:track)',
      'refs/heads'
    ],
    { cwd: repoRoot, env: gitLocalEnv }
  )
  const remoteRefsSet = new Set(
    exec('git', ['for-each-ref', '--format=%(refname:short)', 'refs/remotes'], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  )
  const currentHeadBranchBeforePrune = (() => {
    try {
      return exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
    } catch {
      return ''
    }
  })()

  for (const rawLine of localRefsRaw.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const [branch = '', , upstreamShort = '', upstreamTrack = ''] = trimmed.split('|')
    if (!branch || protectedBranches.has(branch) || branch === currentHeadBranchBeforePrune) continue

    const isEphemeralLocal = isEphemeralStagingOrPoolBranch(branch)
    const hasRemoteUpstream = upstreamShort.includes('/')
    const upstreamGone =
      hasRemoteUpstream && (upstreamTrack.includes('gone') || !remoteRefsSet.has(upstreamShort))
    if (!upstreamGone && !isEphemeralLocal) continue

    const comparisonBases = [
      ...(remoteRefsSet.has(`origin/${branch}`) ? [`origin/${branch}`] : []),
      ...(remoteRefsSet.has(`origin/${repoCfg.devBranch}`) ? [`origin/${repoCfg.devBranch}`] : []),
      ...(remoteRefsSet.has(`origin/${repoCfg.mainBranch}`) ? [`origin/${repoCfg.mainBranch}`] : [])
    ]

    let safelyApplied = false
    for (const cmpBase of comparisonBases) {
      try {
        exec('git', ['merge-base', '--is-ancestor', branch, cmpBase], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        safelyApplied = true
        break
      } catch {
        try {
          const localMerges = exec('git', ['rev-list', '--merges', `${cmpBase}..${branch}`], {
            cwd: repoRoot,
            env: gitLocalEnv
          }).trim()
          if (localMerges.length === 0) {
            const cherryOut = exec('git', ['cherry', cmpBase, branch], {
              cwd: repoRoot,
              env: gitLocalEnv
            }).trim()
            const hasUnappliedCommit = cherryOut
              .split(/\r?\n/)
              .some((line) => line.trim().startsWith('+ '))
            if (!hasUnappliedCommit) {
              safelyApplied = true
              break
            }
          }
        } catch {
          // Try next comparison base
        }
      }
    }

    if (safelyApplied) {
      try {
        exec('git', ['branch', '-D', '--', branch], { cwd: repoRoot, env: gitLocalEnv })
        deletedLocalBranches.push(branch)
        continue
      } catch (err) {
        const reason = formatGitExecError(err)
        preservedLocalBranches.push({ branch, reason })
        warnings.push(`Could not delete local branch '${branch}': ${reason}`)
        continue
      }
    }

    try {
      exec('git', ['branch', '-d', '--', branch], { cwd: repoRoot, env: gitLocalEnv })
      deletedLocalBranches.push(branch)
    } catch {
      const reason =
        'Remote branch was deleted or ephemeral, but local branch has unmerged commits; preserved to prevent data loss.'
      preservedLocalBranches.push({ branch, reason })
      warnings.push(`Preserved local branch '${branch}': ${reason}`)
    }
  }

  // Step #10: Checkout the newly created branch locally and bind Eggy branch metadata (`eggyTitle`, `eggyIssue`, `eggyBase`)
  log(`Checking out '${taskSpec.branchName}'...`)
  try {
    let hasLocalTargetNow = false
    try {
      exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${taskSpec.branchName}`], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      hasLocalTargetNow = true
    } catch {
      hasLocalTargetNow = false
    }

    if (hasLocalTargetNow) {
      exec(
        'git',
        ['checkout', '-B', taskSpec.branchName, '--track', `origin/${taskSpec.branchName}`],
        { cwd: repoRoot, env: gitLocalEnv }
      )
    } else {
      exec(
        'git',
        ['checkout', '-b', taskSpec.branchName, '--track', `origin/${taskSpec.branchName}`],
        { cwd: repoRoot, env: gitLocalEnv }
      )
    }

    exec('git', ['config', `branch.${taskSpec.branchName}.eggyTitle`, taskSpec.issueTitle], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
    exec(
      'git',
      ['config', `branch.${taskSpec.branchName}.eggyIssue`, String(createdIssue.number)],
      { cwd: repoRoot, env: gitLocalEnv }
    )
    exec('git', ['config', `branch.${taskSpec.branchName}.eggyBase`, targetBaseBranch], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
    if (taskSpec.scope) {
      exec('git', ['config', `branch.${taskSpec.branchName}.eggyScope`, taskSpec.scope], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
    }
  } catch (err) {
    throw new CliError(
      `Failed to check out '${taskSpec.branchName}' locally: ${formatGitExecError(err)}`
    )
  }

    const shouldCarryChanges = options.carryChanges ?? true
    if (stashed && shouldCarryChanges) {
      log(`Restoring stashed working tree changes onto '${taskSpec.branchName}'...`)
      try {
        exec('git', ['stash', 'pop'], { cwd: repoRoot, env: gitLocalEnv })
        stashCarried = true
      } catch (err) {
        warnings.push(
          `Could not auto-apply stashed changes cleanly onto '${taskSpec.branchName}' (${formatGitExecError(err)}). Your changes remain safe in 'git stash list' ('${stashMessage}').`
        )
      }
    }

    return {
      repository: fullRepo,
      taskType: taskSpec.taskType,
      scope: taskSpec.scope,
      breaking: taskSpec.breaking,
      taskTitle: taskSpec.taskTitle,
      issueTitle: taskSpec.issueTitle,
      descriptionSourceFile: resolvedDesc.sourceFile,
      baseBranch: targetBaseBranch,
      baseSource,
      devBranch: repoCfg.devBranch,
      devSha: remoteTrackingBaseSha,
      branchName: taskSpec.branchName,
      previousBranch,
      stashed,
      stashCarried,
      stashMessage,
      issue: createdIssue,
      issueReused,
      issueLinkedToBranch: true,
      assignedTo: identity.login,
      deletedLocalBranches,
      preservedLocalBranches,
      warnings,
      actor: identity
    }
  } catch (err) {
    const recoveryLines: string[] = []
    if (stashed && stashMessage) {
      recoveryLines.push(
        `  - Uncommitted local changes were safely stashed as '${stashMessage}' (restore anytime with 'git stash pop').`
      )
    }
    if (checkedOutRecoveryBranch && previousBranch && previousBranch !== checkedOutRecoveryBranch) {
      recoveryLines.push(
        `  - Local Git HEAD switched from '${previousBranch}' to '${checkedOutRecoveryBranch}'.`
      )
    }
    if (createdIssue) {
      recoveryLines.push(
        `  - GitHub Issue #${createdIssue.number} ('${createdIssue.title}') is open on '${fullRepo}'; re-running this command will reuse it automatically without creating duplicates.`
      )
    }

    const baseMsg = err instanceof Error ? err.message : String(err)
    if (recoveryLines.length > 0) {
      throw new CliError(
        `${baseMsg}\n\nPartial progress & recovery notice:\n${recoveryLines.join('\n')}`
      )
    }
    throw err
  }
}
