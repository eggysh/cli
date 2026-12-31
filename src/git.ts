/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, parse, resolve } from 'node:path'
import { CliError } from './auth.js'
import type { AuthenticatedIdentity } from './github.js'

export type HashAlgorithm = 'sha-1' | 'sha-256'

export type ExecRunner = (
  file: string,
  args: string[],
  options?: {
    cwd?: string
    env?: NodeJS.ProcessEnv
    input?: string
    timeoutMs?: number
    maxBuffer?: number
  }
) => string

function resolveAllowedExecBinary(file: string): string {
  switch (file) {
    case 'git':
      return 'git'
    case 'gh':
      return 'gh'
    case 'coderabbit':
      return 'coderabbit'
    case 'npm':
      return 'npm'
    case 'pnpm':
      return 'pnpm'
    case 'node':
      return 'node'
    case 'bash':
      return 'bash'
    case 'ssh':
      return 'ssh'
    case 'ssh-keygen':
      return 'ssh-keygen'
    case 'ssh-keyscan':
      return 'ssh-keyscan'
    case 'ps':
      return 'ps'
    case 'open':
      return 'open'
    case 'xdg-open':
      return 'xdg-open'
    case 'rundll32':
      return 'rundll32'
    case 'powershell.exe':
      return 'powershell.exe'
    case 'pwsh':
      return 'pwsh'
    default:
      if (file === process.execPath) {
        return process.execPath
      }
      throw new CliError(`Blocked execution of unrecognized binary '${file}'.`)
  }
}

export function defaultExecRunner(
  file: string,
  args: string[],
  options?: {
    cwd?: string
    env?: NodeJS.ProcessEnv
    input?: string
    timeoutMs?: number
    maxBuffer?: number
  }
): string {
  const safeBinary = resolveAllowedExecBinary(file)
  const safeArgs = args.map((arg) => {
    const str = String(arg)
    if (str.includes('\0')) {
      throw new CliError('Blocked command argument containing NUL byte.')
    }
    return str
  })
  const baseExecEnv = options?.env ?? process.env
  const effectiveEnv =
    safeBinary === 'git' && baseExecEnv.EGGY_INTERNAL_GIT_OP === undefined
      ? { ...baseExecEnv, EGGY_INTERNAL_GIT_OP: '1' }
      : baseExecEnv
  return execFileSync(safeBinary, safeArgs, {
    cwd: options?.cwd,
    env: effectiveEnv,
    shell: false,
    encoding: 'utf8',
    maxBuffer: options?.maxBuffer ?? 64 * 1024 * 1024,
    ...(options?.input !== undefined
      ? { input: options.input, stdio: ['pipe', 'pipe', 'pipe'] as const }
      : { stdio: ['ignore', 'pipe', 'pipe'] as const }),
    timeout: options?.timeoutMs ?? 30_000
  })
}

function formatExecFailure(err: unknown): string {
  if (err && typeof err === 'object' && 'stderr' in err) {
    const rawStderr = String((err as { stderr?: unknown }).stderr ?? '').trim()
    if (rawStderr) {
      return rawStderr.replace(/[\r\n]+/g, ' ').slice(0, 300)
    }
  }
  return err instanceof Error ? err.message : String(err)
}

/**
 * Steps 1 & 2: Verify that both `git` and `gh` CLI binaries are installed.
 */
export function checkRequiredCommands(options?: {
  exec?: ExecRunner
  env?: NodeJS.ProcessEnv
}): void {
  const exec = options?.exec ?? defaultExecRunner
  const env = options?.env ?? process.env

  try {
    exec('git', ['--version'], { env })
  } catch {
    throw new CliError(
      "Required command 'git' is not installed or not found in PATH. Install Git from https://git-scm.com/downloads and try again."
    )
  }

  try {
    exec('gh', ['--version'], { env })
  } catch {
    throw new CliError(
      "Required command 'gh' (GitHub CLI) is not installed or not found in PATH. Install it from https://cli.github.com/ and try again."
    )
  }
}

export function checkCreateRuntimeTools(options?: {
  exec?: ExecRunner
  env?: NodeJS.ProcessEnv
  requirePnpm?: boolean
  nodeVersion?: string
}): { nodeMajor: number; hasPnpm: boolean; hasNpm: boolean } {
  checkRequiredCommands(options)
  const exec = options?.exec ?? defaultExecRunner
  const env = options?.env ?? process.env
  const rawNodeVer = (options?.nodeVersion ?? process.versions.node ?? '24.0.0').replace(/^v/i, '')
  const nodeMajor = Number(rawNodeVer.split('.')[0] ?? 0)
  if (!Number.isFinite(nodeMajor) || nodeMajor < 24) {
    throw new CliError(
      `Node.js >= 24.0.0 is required by Eggy (detected v${rawNodeVer}). Upgrade Node.js from https://nodejs.org and try again.`
    )
  }

  let hasPnpm = false
  try {
    exec('pnpm', ['--version'], { env })
    hasPnpm = true
  } catch {
    hasPnpm = false
  }

  let hasNpm = false
  try {
    exec('npm', ['--version'], { env })
    hasNpm = true
  } catch {
    hasNpm = false
  }

  if (options?.requirePnpm && !hasPnpm) {
    throw new CliError(
      "Required package manager 'pnpm' is not installed or not found in PATH. Run 'corepack enable' or 'npm install -g pnpm' and try again."
    )
  }

  return { nodeMajor, hasPnpm, hasNpm }
}

const SSH_KEY_CANDIDATES = [
  'id_ed25519_eggy_signing.pub',
  'id_ed25519.pub',
  'id_ecdsa.pub',
  'id_rsa.pub'
] as const

function isSafeSshKeyPair(pubPath: string): boolean {
  try {
    if (!existsSync(pubPath) || lstatSync(pubPath).isSymbolicLink()) return false
    const privPath = pubPath.endsWith('.pub') ? pubPath.slice(0, -4) : ''
    if (!privPath || !existsSync(privPath) || lstatSync(privPath).isSymbolicLink()) return false
    return true
  } catch {
    return false
  }
}

export function findLocalSshPublicKeyCandidate(
  sshDir = join(homedir(), '.ssh')
): { pubPath: string; publicKey: string } | null {
  try {
    if (!existsSync(sshDir) || lstatSync(sshDir).isSymbolicLink()) return null
  } catch {
    return null
  }
  for (const candidate of SSH_KEY_CANDIDATES) {
    const pubPath = join(sshDir, candidate)
    if (!isSafeSshKeyPair(pubPath)) continue
    try {
      const publicKey = readFileSync(pubPath, 'utf8').trim()
      if (/^ssh-(?:ed25519|rsa)|^ecdsa-sha2-/i.test(publicKey)) {
        return { pubPath, publicKey }
      }
    } catch {
      // Ignore unreadable key files
    }
  }
  return null
}

function findAncestorGitRepo(startPath: string): string | null {
  let current = dirname(startPath)
  const root = parse(current).root
  while (current && current !== root) {
    if (existsSync(join(current, '.git'))) {
      return current
    }
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return null
}

/**
 * Validate the target local directory ("." or new directory) without mutating disk
 * so cancelling interactive prompts never leaves stray empty folders behind.
 */
export function validateLocalDirectoryTarget(
  rawDirInput: string,
  baseCwd = process.cwd(),
  options?: { homeDirectory?: string; allowNestedGit?: boolean }
): { localPath: string; isCurrentDir: boolean } {
  const trimmed = rawDirInput.trim()
  if (!trimmed) {
    throw new CliError('Local directory path must not be empty.')
  }

  const isCurrentDir = trimmed === '.'
  const localPath = isCurrentDir ? resolve(baseCwd) : resolve(baseCwd, trimmed)
  const fsRoot = parse(localPath).root
  const resolvedHome = resolve(options?.homeDirectory ?? homedir())

  if (localPath === fsRoot) {
    throw new CliError(`Refusing to initialize a Git repository at filesystem root '${localPath}'.`)
  }

  if (localPath === resolvedHome) {
    throw new CliError(
      `Refusing to initialize a Git repository directly inside your home directory ('${localPath}'). Choose a project subdirectory instead.`
    )
  }

  if (existsSync(localPath) && lstatSync(localPath).isSymbolicLink()) {
    throw new CliError(
      `Refusing to initialize a Git repository at symbolic link path '${localPath}'.`
    )
  }

  if (existsSync(join(localPath, '.git'))) {
    throw new CliError(
      `Directory '${localPath}' is already a Git repository (.git already exists).`
    )
  }

  if (!options?.allowNestedGit) {
    const ancestorRepo = findAncestorGitRepo(localPath)
    if (ancestorRepo) {
      throw new CliError(
        `Directory '${localPath}' is nested inside an existing Git repository ('${ancestorRepo}'). Choose a directory outside any existing repository.`
      )
    }
  }

  if (!isCurrentDir && existsSync(localPath)) {
    const entries = readdirSync(localPath)
    if (entries.length > 0) {
      throw new CliError(
        `Target directory '${localPath}' already exists and is not empty.`
      )
    }
  }

  return { localPath, isCurrentDir }
}

export function ensureLocalDirectoryExists(localPath: string): void {
  if (!existsSync(localPath)) {
    mkdirSync(localPath, { recursive: true })
  }
}

/**
 * Step 8: Validate and prepare the target local directory ("." or new directory).
 */
export function prepareLocalDirectory(
  rawDirInput: string,
  baseCwd = process.cwd(),
  options?: { homeDirectory?: string; allowNestedGit?: boolean }
): { localPath: string; isCurrentDir: boolean } {
  const target = validateLocalDirectoryTarget(rawDirInput, baseCwd, options)
  ensureLocalDirectoryExists(target.localPath)
  return target
}

export function validateHashAlgorithm(raw: string): HashAlgorithm {
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'sha-1' || normalized === 'sha1') return 'sha-1'
  if (normalized === 'sha-256' || normalized === 'sha256') return 'sha-256'
  throw new CliError(
    `Invalid hash algorithm '${raw}'. Expected 'sha-1' or 'sha-256'.`
  )
}

function readGitConfig(
  exec: ExecRunner,
  cwd: string,
  key: string,
  env?: NodeJS.ProcessEnv
): string {
  try {
    return exec('git', ['config', '--get', key], { cwd, env }).trim()
  } catch {
    return ''
  }
}

function findMatchingLocalSshSigningKey(
  githubSigningKeys: string[],
  sshDir = join(homedir(), '.ssh')
): string | null {
  try {
    if (githubSigningKeys.length === 0 || !existsSync(sshDir) || lstatSync(sshDir).isSymbolicLink()) {
      return null
    }
  } catch {
    return null
  }

  const normalizedRemoteBodies = new Set(
    githubSigningKeys
      .map((k) => k.trim().split(/\s+/).slice(0, 2).join(' '))
      .filter(Boolean)
  )

  for (const candidate of SSH_KEY_CANDIDATES) {
    const pubPath = join(sshDir, candidate)
    if (!isSafeSshKeyPair(pubPath)) continue
    try {
      const content = readFileSync(pubPath, 'utf8').trim()
      const keyBody = content.split(/\s+/).slice(0, 2).join(' ')
      if (normalizedRemoteBodies.has(keyBody)) {
        return pubPath
      }
    } catch {
      // Ignore unreadable key files.
    }
  }

  return null
}

function gitCredentialArgs(remoteUrl: string): string[] {
  if (/^https?:\/\//i.test(remoteUrl)) {
    return ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
  }
  return []
}

/**
 * Step 10: `git init` in local directory with initial branch & hash algorithm.
 */
export function initLocalGitRepository(options: {
  localPath: string
  mainBranch: string
  hashAlgorithm: HashAlgorithm
  exec?: ExecRunner
  env?: NodeJS.ProcessEnv
}): void {
  const exec = options.exec ?? defaultExecRunner
  const objectFormat = options.hashAlgorithm === 'sha-256' ? 'sha256' : 'sha1'

  try {
    exec(
      'git',
      ['init', `--initial-branch=${options.mainBranch}`, `--object-format=${objectFormat}`],
      { cwd: options.localPath, env: options.env }
    )
  } catch (err) {
    throw new CliError(`Failed to initialize local Git repository: ${formatExecFailure(err)}`)
  }
}

export function validateGitRemoteUrl(rawUrl: string): string {
  const clean = String(rawUrl ?? '').trim()
  if (!clean || clean.startsWith('-') || /[\s\x00-\x1f\x7f]/.test(clean)) {
    throw new CliError(`Invalid Git remote URL: '${rawUrl}'.`)
  }
  if (/^ext::/i.test(clean)) {
    throw new CliError("Unsafe Git remote transport 'ext::' is forbidden.")
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*::/.test(clean)) {
    throw new CliError(`Unsafe Git remote helper transport in '${clean}' is forbidden.`)
  }

  const schemeMatch = clean.match(/^([A-Za-z][A-Za-z0-9+.-]*):\/\//)
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase()
    if (scheme !== 'https' && scheme !== 'http' && scheme !== 'ssh' && scheme !== 'file') {
      throw new CliError(
        `Unsupported or insecure Git remote transport '${scheme}://'. Use 'https://' or SSH ('git@host:owner/repo.git').`
      )
    }

    let parsed: URL
    try {
      parsed = new URL(clean)
    } catch {
      throw new CliError(`Invalid Git remote URL: '${rawUrl}'.`)
    }

    if (scheme === 'https' || scheme === 'http') {
      if (parsed.username || parsed.password) {
        throw new CliError('Git remote URL must not embed plaintext credentials in the URL.')
      }
      if (!parsed.hostname) {
        throw new CliError(`Invalid Git remote URL: '${rawUrl}'.`)
      }
      if (scheme === 'http') {
        const host = parsed.hostname.toLowerCase()
        if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]' && host !== '::1') {
          throw new CliError(
            'Cleartext HTTP Git remote URLs are only permitted for localhost/loopback testing.'
          )
        }
      }
    } else if (scheme === 'ssh' && !parsed.hostname) {
      throw new CliError(`Invalid SSH Git remote URL: '${rawUrl}'.`)
    }

    return clean
  }

  // Allow SCP-style SSH (`[user@]host:path`) or local bare-repository filesystem paths
  const isWindowsDrivePath = /^[A-Za-z]:[\\/]/.test(clean)
  if (clean.includes(':') && !isWindowsDrivePath) {
    const scpMatch = /^([A-Za-z0-9._-]+@)?([A-Za-z0-9.-]+):([A-Za-z0-9._/~-]+)$/.test(clean)
    if (!scpMatch) {
      throw new CliError(`Invalid SCP-style SSH Git remote URL: '${rawUrl}'.`)
    }
  }

  return clean
}

/**
 * Step 11: `git remote add origin <url>`.
 */
export function addOriginRemote(options: {
  localPath: string
  remoteUrl: string
  exec?: ExecRunner
  env?: NodeJS.ProcessEnv
}): void {
  const exec = options.exec ?? defaultExecRunner
  const safeRemoteUrl = validateGitRemoteUrl(options.remoteUrl)
  try {
    exec('git', ['remote', 'add', '--', 'origin', safeRemoteUrl], {
      cwd: options.localPath,
      env: options.env
    })
  } catch (err) {
    throw new CliError(`Failed to add Git remote 'origin': ${formatExecFailure(err)}`)
  }
}

/**
 * Steps 22 & 23: `git fetch --all --prune`, sync `<mainBranch>` tracking ref,
 * auto-checkout `<devBranch>`, then auto-checkout `<featureBranch>`.
 */
export function fetchPruneAndCheckoutFeature(options: {
  localPath: string
  remoteUrl: string
  mainBranch: string
  devBranch: string
  featureBranch: string
  token: string
  hostname?: string
  exec?: ExecRunner
  env?: NodeJS.ProcessEnv
}): void {
  const exec = options.exec ?? defaultExecRunner
  const safeRemoteUrl = validateGitRemoteUrl(options.remoteUrl)
  const baseEnv = options.env ?? process.env
  const gitEnv: NodeJS.ProcessEnv = {
    ...baseEnv,
    GH_TOKEN: options.token,
    GH_HOST: options.hostname || 'github.com',
    GIT_TERMINAL_PROMPT: '0',
    EGGY_INTERNAL_GIT_OP: '1'
  }

  try {
    exec(
      'git',
      [...gitCredentialArgs(safeRemoteUrl), 'fetch', '--all', '--prune'],
      { cwd: options.localPath, env: gitEnv }
    )
    exec(
      'git',
      ['checkout', '-f', '-B', options.mainBranch, '--track', `origin/${options.mainBranch}`],
      { cwd: options.localPath, env: gitEnv }
    )
    exec(
      'git',
      ['checkout', '-B', options.devBranch, '--track', `origin/${options.devBranch}`],
      { cwd: options.localPath, env: gitEnv }
    )
    exec(
      'git',
      ['checkout', '-B', options.featureBranch, '--track', `origin/${options.featureBranch}`],
      { cwd: options.localPath, env: gitEnv }
    )
  } catch (err) {
    throw new CliError(
      `Failed to fetch and checkout '${options.devBranch}' -> '${options.featureBranch}': ${formatExecFailure(err)}`
    )
  }
}

/**
 * Configure local Git author identity, enable `.githooks` pre-commit protection,
 * and enable automatic GPG/SSH commit & tag signing when a signing key is available.
 */
export function configureLocalGitSecurity(options: {
  localPath: string
  identity: AuthenticatedIdentity
  devBranch?: string
  hotfixBranch?: string | null
  githubSshSigningKeys?: string[]
  sshDir?: string
  exec?: ExecRunner
  env?: NodeJS.ProcessEnv
}): { signingConfigured: boolean } {
  const exec = options.exec ?? defaultExecRunner
  const { localPath, identity, env } = options
  const devBranch = options.devBranch?.trim() || 'dev'
  const hotfixBranch =
    options.hotfixBranch === undefined ? 'hotfix' : (options.hotfixBranch?.trim() ?? '')

  const existingName = readGitConfig(exec, localPath, 'user.name', env)
  if (!existingName) {
    exec('git', ['config', 'user.name', identity.name || identity.login], {
      cwd: localPath,
      env
    })
  }

  const existingEmail = readGitConfig(exec, localPath, 'user.email', env)
  if (!existingEmail && identity.email) {
    exec('git', ['config', 'user.email', identity.email], { cwd: localPath, env })
  }

  // Activate repository-tracked `.githooks/*` guards, mark trusted locally, & lock local `<devBranch>` / `<hotfixBranch>` against local merges
  exec('git', ['config', 'core.hooksPath', '.githooks'], { cwd: localPath, env })
  exec('git', ['config', 'eggy.hooksTrusted', 'true'], { cwd: localPath, env })
  // Ensure local `.env` / `.env.local` are always excluded in `.git/info/exclude` (worktree-safe via `git rev-parse --git-path info/exclude`)
  try {
    let excludeFile = join(localPath, '.git', 'info', 'exclude')
    try {
      const gitPathOut = exec('git', ['rev-parse', '--git-path', 'info/exclude'], {
        cwd: localPath,
        env
      }).trim()
      if (gitPathOut) {
        excludeFile = resolve(localPath, gitPathOut)
      }
    } catch {
      excludeFile = join(localPath, '.git', 'info', 'exclude')
    }
    const excludeDir = dirname(excludeFile)
    if (existsSync(excludeDir) && !lstatSync(excludeDir).isSymbolicLink()) {
      if (!existsSync(excludeFile) || !lstatSync(excludeFile).isSymbolicLink()) {
        const existingExclude = existsSync(excludeFile) ? readFileSync(excludeFile, 'utf8') : ''
        const needed = ['.env', '.env.local', '.eggy-local-session.enc'].filter(
          (entry) => !existingExclude.split(/\r?\n/).some((line) => line.trim() === entry)
        )
        if (needed.length > 0) {
          const prefix = existingExclude && !existingExclude.endsWith('\n') ? '\n' : ''
          writeFileSync(excludeFile, `${existingExclude}${prefix}${needed.join('\n')}\n`, 'utf8')
        }
      }
    }
  } catch {
    // Non-fatal if `.git/info` is read-only
  }
  for (const lockedBranch of [
    devBranch,
    ...(hotfixBranch &&
    hotfixBranch.toLowerCase() !== 'none' &&
    !hotfixBranch.includes('*') &&
    hotfixBranch !== devBranch
      ? [hotfixBranch]
      : [])
  ]) {
    exec('git', ['config', `branch.${lockedBranch}.mergeOptions`, '--no-ff'], {
      cwd: localPath,
      env
    })
    exec('git', ['config', `branch.${lockedBranch}.rebase`, 'true'], { cwd: localPath, env })
  }

  let signingKey = readGitConfig(exec, localPath, 'user.signingkey', env)
  if (!signingKey) {
    const matchedPub = findMatchingLocalSshSigningKey(
      options.githubSshSigningKeys ?? [],
      options.sshDir
    )
    if (matchedPub) {
      exec('git', ['config', 'gpg.format', 'ssh'], { cwd: localPath, env })
      exec('git', ['config', 'user.signingkey', matchedPub], { cwd: localPath, env })
      signingKey = matchedPub
    }
  }

  if (signingKey) {
    exec('git', ['config', 'commit.gpgsign', 'true'], { cwd: localPath, env })
    exec('git', ['config', 'tag.gpgSign', 'true'], { cwd: localPath, env })
    return { signingConfigured: true }
  }

  return { signingConfigured: false }
}

export function listRepositoryBranches(options: {
  localPath: string
  exec?: ExecRunner
  env?: NodeJS.ProcessEnv
}): { localBranches: string[]; remoteBranches: string[]; currentBranch: string } {
  const exec = options.exec ?? defaultExecRunner
  const localRaw = exec(
    'git',
    ['for-each-ref', '--format=%(HEAD)|%(refname:short)', 'refs/heads'],
    { cwd: options.localPath, env: options.env }
  )
  const remoteRaw = exec(
    'git',
    ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'],
    { cwd: options.localPath, env: options.env }
  )

  let currentBranch = ''
  const localBranches: string[] = []
  for (const line of localRaw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let headMark = ''
    let rawBranchName = ''
    if (trimmed.includes('|')) {
      const [mark = '', name = ''] = trimmed.split('|')
      headMark = mark.trim()
      rawBranchName = name
    } else {
      headMark = trimmed.startsWith('*') ? '*' : trimmed.startsWith('+') ? '+' : ''
      rawBranchName = trimmed
    }
    const branchName = rawBranchName.replace(/^[*+]\s*/, '').trim()
    if (!branchName) continue
    if (headMark === '*') {
      currentBranch = branchName
      localBranches.push(`* ${branchName}`)
    } else {
      localBranches.push(`  ${branchName}`)
    }
  }
  if (!currentBranch) {
    try {
      const sym = exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
        cwd: options.localPath,
        env: options.env
      })
        .replace(/^[*+]\s*/, '')
        .trim()
      if (sym) {
        currentBranch = sym
      }
    } catch {
      // Detached HEAD or mock runner without symbolic-ref
    }
  }

  const remoteBranches = remoteRaw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((name) => Boolean(name) && name !== 'origin' && name !== 'origin/HEAD')

  return { localBranches, remoteBranches, currentBranch }
}

function readLocalGitConfig(
  exec: ExecRunner,
  cwd: string,
  key: string,
  env?: NodeJS.ProcessEnv
): string {
  try {
    return exec('git', ['config', '--local', '--get', key], { cwd, env }).trim()
  } catch {
    return readGitConfig(exec, cwd, key, env)
  }
}

export function isRepositoryTrustedLocally(options: {
  repoRoot: string
  repoOwner?: string
  actorLogin?: string
  explicitTrust?: boolean
  exec?: ExecRunner
  env?: NodeJS.ProcessEnv
}): boolean {
  const exec = options.exec ?? defaultExecRunner
  const { repoRoot, env } = options
  const hooksTrustedFlag = readLocalGitConfig(exec, repoRoot, 'eggy.hooksTrusted', env).toLowerCase()
  if (hooksTrustedFlag === 'false') {
    return false
  }
  if (options.explicitTrust) {
    return true
  }
  const currentHooksPath = readLocalGitConfig(exec, repoRoot, 'core.hooksPath', env)
  if (
    hooksTrustedFlag === 'true' ||
    currentHooksPath === '.githooks' ||
    currentHooksPath === './.githooks'
  ) {
    return true
  }
  return false
}

/**
 * Safely reinforce local integration-branch merge locks (`branch.<locked>.mergeOptions = --no-ff`
 * and `rebase = true`) and ONLY auto-enable `core.hooksPath = .githooks` when the repository is
 * trusted (already enabled by user, created via `eggy create`, or owned by the authenticated user).
 * Prevents arbitrary hook script execution when running Eggy commands inside an untrusted third-party clone.
 */
export function reinforceLocalBranchLocksAndTrustedHooks(options: {
  repoRoot: string
  repoOwner: string
  actorLogin: string
  explicitTrust?: boolean
  devBranch: string
  hotfixBranch?: string | null
  exec?: ExecRunner
  env?: NodeJS.ProcessEnv
}): { hooksActivated: boolean; untrustedHooksWarning: string | null } {
  const exec = options.exec ?? defaultExecRunner
  const { repoRoot, env } = options
  let hooksActivated = false
  let untrustedHooksWarning: string | null = null

  try {
    for (const locked of [
      options.devBranch,
      ...(options.hotfixBranch &&
      options.hotfixBranch.toLowerCase() !== 'none' &&
      !options.hotfixBranch.includes('*') &&
      options.hotfixBranch !== options.devBranch
        ? [options.hotfixBranch]
        : [])
    ]) {
      exec('git', ['config', `branch.${locked}.mergeOptions`, '--no-ff'], {
        cwd: repoRoot,
        env
      })
      exec('git', ['config', `branch.${locked}.rebase`, 'true'], {
        cwd: repoRoot,
        env
      })
    }
  } catch {
    // Best-effort local Git config reinforcement
  }

  if (!existsSync(join(repoRoot, '.githooks'))) {
    return { hooksActivated: false, untrustedHooksWarning: null }
  }

  const trusted = isRepositoryTrustedLocally({
    repoRoot,
    repoOwner: options.repoOwner,
    actorLogin: options.actorLogin,
    explicitTrust: options.explicitTrust,
    exec,
    env
  })

  if (trusted) {
    try {
      exec('git', ['config', 'core.hooksPath', '.githooks'], { cwd: repoRoot, env })
      exec('git', ['config', 'eggy.hooksTrusted', 'true'], { cwd: repoRoot, env })
      hooksActivated = true
    } catch {
      hooksActivated = false
    }
  } else {
    untrustedHooksWarning = `Skipped auto-enabling '.githooks' on third-party repository '${options.repoOwner}' (not yet marked trusted locally). Inspect '.githooks/*' and run 'git config core.hooksPath .githooks' if trusted.`
  }

  return { hooksActivated, untrustedHooksWarning }
}
