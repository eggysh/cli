/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFile, spawn } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join, parse, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CliError } from '../auth.js'
import {
  inspectRepositoryStashes,
  summarizeRepositoryStashes
} from '../branch-hygiene.js'
import { defaultExecRunner, type ExecRunner } from '../git.js'
import {
  readStoredEggyCloudCredentials,
  resolveEggyConfigDir
} from './login.js'
import { runCoolifyWorkflow } from './coolify.js'
import { runHotfixWorkflow } from './hotfix.js'
import { runRollbackWorkflow, runStatusWorkflow, runSyncWorkflow } from './ops.js'
import { loadRepoEggyPushConfig, parseGitHubRepoFromRemoteUrl, runPushWorkflow } from './push.js'
import { runReleaseWorkflow } from './release.js'
import { runStashWorkflow } from './stash.js'
import { runTaskWorkflow } from './task.js'
import { runVercelWorkflow } from './vercel.js'

export const EGGY_DAEMON_PROTOCOL_VERSION = '1.0' as const

const TRUSTED_WEBVIEW_ORIGINS = new Set([
  'tauri://localhost',
  'https://tauri.localhost',
  'http://tauri.localhost'
])

export interface StoredDaemonState {
  pid: number
  port: number
  token: string
  protocolVersion: typeof EGGY_DAEMON_PROTOCOL_VERSION
  startedAt: string
}

export interface RegisteredWorkspaceStatus {
  path: string
  repository: string | null
  currentBranch: string
  devBranch: string
  workingTreeClean: boolean
  aheadOfDev: number
  behindDev: number
  stashCount: number
  eggyAutoStashCount: number
  conflictAutoStashCount: number
  redundantStashCount: number
  lastCheckedAt: string
}

export interface DaemonHealthSnapshot {
  status: 'ok'
  protocolVersion: typeof EGGY_DAEMON_PROTOCOL_VERSION
  pid: number
  port: number
  uptimeSeconds: number
  cloudAuthenticated: boolean
  cloudUsername: string | null
  cloudPlan: 'free' | 'pro' | 'enterprise' | null
  trayState: 'idle' | 'syncing' | 'checks-running' | 'attention-required' | 'offline'
  workspacesCount: number
}

export function resolveDaemonStatePath(
  env: NodeJS.ProcessEnv = process.env,
  homeDirectory?: string
): string {
  return join(resolveEggyConfigDir(env, homeDirectory), 'daemon.json')
}

export function resolveDaemonWorkspacesPath(
  env: NodeJS.ProcessEnv = process.env,
  homeDirectory?: string
): string {
  return join(resolveEggyConfigDir(env, homeDirectory), 'workspaces.json')
}

function buildLocalGitSubprocessEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {
    ...baseEnv,
    GIT_TERMINAL_PROMPT: '0',
    EGGY_INTERNAL_GIT_OP: '1'
  }
  for (const key of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'EGGY_TOKEN',
    'NPM_TOKEN',
    'VERCEL_TOKEN',
    'COOLIFY_API_TOKEN',
    'SUPABASE_ACCESS_TOKEN',
    'NEON_API_KEY',
    'RESEND_API_KEY',
    'CLOUDFLARE_API_TOKEN',
    'DIGITALOCEAN_ACCESS_TOKEN',
    'HCLOUD_TOKEN'
  ]) {
    delete clean[key]
  }
  return clean
}

function isDaemonPathSymlink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink()
  } catch {
    return false
  }
}

function writeSecureJson(filePath: string, data: unknown): void {
  const absFile = resolve(filePath)
  const dir = dirname(absFile)
  const fsRoot = parse(absFile).root
  let probe = absFile
  while (dirname(probe) !== fsRoot && dirname(probe) !== probe) {
    if (isDaemonPathSymlink(probe)) {
      throw new CliError(`Refusing to write daemon state through symbolic link '${probe}'.`)
    }
    probe = dirname(probe)
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (isDaemonPathSymlink(dir)) {
    throw new CliError(`Refusing to write daemon state inside symlinked directory '${dir}'.`)
  }
  try {
    chmodSync(dir, 0o700)
  } catch {
    // Non-POSIX platform no-op
  }
  if (isDaemonPathSymlink(absFile)) {
    throw new CliError(`Refusing to overwrite symlinked daemon file '${filePath}'.`)
  }
  const tmpPath = `${absFile}.eggy-tmp-${process.pid}-${randomBytes(6).toString('hex')}`
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600
  })
  try {
    chmodSync(tmpPath, 0o600)
  } catch {
    // Non-POSIX platform no-op
  }
  renameSync(tmpPath, absFile)
  try {
    chmodSync(absFile, 0o600)
  } catch {
    // Non-POSIX platform no-op
  }
}

function removeFileIfNotSymlink(filePath: string): void {
  try {
    const lst = lstatSync(filePath)
    if (lst.isSymbolicLink()) return
    rmSync(filePath, { force: true })
  } catch {
    // Already absent
  }
}

export function readStoredDaemonState(
  env: NodeJS.ProcessEnv = process.env,
  homeDirectory?: string
): StoredDaemonState | null {
  const statePath = resolveDaemonStatePath(env, homeDirectory)
  if (!existsSync(statePath)) return null
  try {
    if (lstatSync(statePath).isSymbolicLink()) return null
    const parsed = JSON.parse(readFileSync(statePath, 'utf8')) as StoredDaemonState
    if (
      !parsed ||
      typeof parsed.pid !== 'number' ||
      !Number.isSafeInteger(parsed.pid) ||
      parsed.pid <= 1 ||
      typeof parsed.port !== 'number' ||
      !Number.isSafeInteger(parsed.port) ||
      parsed.port < 1 ||
      parsed.port > 65_535 ||
      typeof parsed.token !== 'string' ||
      !parsed.token.startsWith('eggy_daemon_') ||
      parsed.token.length < 24 ||
      parsed.token.length > 256
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function readRegisteredWorkspacePaths(
  env: NodeJS.ProcessEnv = process.env,
  homeDirectory?: string
): string[] {
  const wsPath = resolveDaemonWorkspacesPath(env, homeDirectory)
  if (!existsSync(wsPath)) return []
  try {
    if (lstatSync(wsPath).isSymbolicLink()) return []
    const parsed = JSON.parse(readFileSync(wsPath, 'utf8')) as { paths?: unknown }
    if (!Array.isArray(parsed?.paths)) return []
    return [
      ...new Set(
        parsed.paths.filter(
          (p): p is string => typeof p === 'string' && p.length > 0 && !/[\x00-\x1f\x7f]/.test(p)
        )
      )
    ]
  } catch {
    return []
  }
}

export function registerWorkspacePath(
  targetDir: string,
  options: { env?: NodeJS.ProcessEnv; homeDirectory?: string; exec?: ExecRunner } = {}
): string {
  const env = options.env ?? process.env
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  const exec = options.exec ?? defaultExecRunner
  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], {
        cwd: resolve(targetDir),
        env: localGitEnv
      }).trim()
    )
  } catch {
    throw new CliError(`Directory '${targetDir}' is not inside a Git repository.`)
  }
  const existing = readRegisteredWorkspacePaths(env, options.homeDirectory)
  if (!existing.includes(repoRoot)) {
    existing.push(repoRoot)
    writeSecureJson(resolveDaemonWorkspacesPath(env, options.homeDirectory), {
      paths: existing
    })
  }
  return repoRoot
}

function canonicalizeWorkspacePath(dirPath: string): string {
  const abs = resolve(dirPath)
  try {
    return realpathSync(abs)
  } catch {
    return abs
  }
}

export function unregisterWorkspacePath(
  targetDir: string,
  options: { env?: NodeJS.ProcessEnv; homeDirectory?: string } = {}
): boolean {
  const env = options.env ?? process.env
  const resolved = canonicalizeWorkspacePath(targetDir)
  const existing = readRegisteredWorkspacePaths(env, options.homeDirectory)
  const filtered = existing.filter((p) => canonicalizeWorkspacePath(p) !== resolved)
  if (filtered.length === existing.length) return false
  writeSecureJson(resolveDaemonWorkspacesPath(env, options.homeDirectory), {
    paths: filtered
  })
  return true
}

const execFileAsync = promisify(execFile)

export async function inspectWorkspaceTelemetryAsync(
  repoRoot: string,
  exec: ExecRunner = defaultExecRunner,
  env: NodeJS.ProcessEnv = process.env
): Promise<RegisteredWorkspaceStatus | null> {
  if (exec !== defaultExecRunner) return inspectWorkspaceTelemetry(repoRoot, exec, env)
  if (!existsSync(repoRoot)) return null
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  const runGit = async (args: string[]): Promise<string> =>
    (await execFileAsync('git', args, { cwd: repoRoot, env: localGitEnv, timeout: 5_000, maxBuffer: 4_194_304 })).stdout
  try {
    const cfg = loadRepoEggyPushConfig(repoRoot)
    const [branchOut, dirtyOut, originOut, countsOut, stashRaw] = await Promise.all([
      runGit(['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => 'HEAD'),
      runGit(['status', '--porcelain']),
      runGit(['remote', 'get-url', 'origin']).catch(() => ''),
      runGit(['rev-list', '--left-right', '--count', `origin/${cfg.devBranch}...HEAD`]).catch(() => '0\t0'),
      runGit(['stash', 'list']).catch(() => '')
    ])
    const parsedOrigin = originOut.trim() ? parseGitHubRepoFromRemoteUrl(originOut.trim()) : null
    const counts = countsOut.trim().split(/\s+/)
    const stashLines = stashRaw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    const stashSummary =
      stashLines.length === 0
        ? {
            stashCount: 0,
            eggyAutoStashCount: 0,
            conflictAutoStashCount: 0,
            redundantStashCount: 0
          }
        : summarizeRepositoryStashes(
            inspectRepositoryStashes({
              repoRoot,
              mainBranch: cfg.mainBranch,
              devBranch: cfg.devBranch,
              exec,
              env: localGitEnv
            })
          )
    return {
      path: repoRoot,
      repository: parsedOrigin ? `${parsedOrigin.owner}/${parsedOrigin.repo}` : null,
      currentBranch: branchOut.trim() || 'HEAD',
      devBranch: cfg.devBranch,
      workingTreeClean: dirtyOut.trim().length === 0,
      aheadOfDev: Number.parseInt(counts[1] || '0', 10) || 0,
      behindDev: Number.parseInt(counts[0] || '0', 10) || 0,
      ...stashSummary,
      lastCheckedAt: new Date().toISOString()
    }
  } catch {
    return null
  }
}

export function inspectWorkspaceTelemetry(
  repoRoot: string,
  exec: ExecRunner = defaultExecRunner,
  env: NodeJS.ProcessEnv = process.env
): RegisteredWorkspaceStatus | null {
  if (!existsSync(repoRoot)) return null
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  try {
    const cfg = loadRepoEggyPushConfig(repoRoot)
    let currentBranch = 'HEAD'
    try {
      currentBranch =
        exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
          cwd: repoRoot,
          env: localGitEnv
        }).trim() || 'HEAD'
    } catch {
      currentBranch = 'HEAD'
    }
    const dirty = exec('git', ['status', '--porcelain'], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    let repository: string | null = null
    try {
      const originUrl = exec('git', ['remote', 'get-url', 'origin'], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim()
      const parsed = parseGitHubRepoFromRemoteUrl(originUrl)
      if (parsed) repository = `${parsed.owner}/${parsed.repo}`
    } catch {
      repository = null
    }
    let aheadOfDev = 0
    let behindDev = 0
    try {
      const counts = exec(
        'git',
        ['rev-list', '--left-right', '--count', `origin/${cfg.devBranch}...HEAD`],
        { cwd: repoRoot, env: localGitEnv }
      )
        .trim()
        .split(/\s+/)
      behindDev = Number.parseInt(counts[0] || '0', 10) || 0
      aheadOfDev = Number.parseInt(counts[1] || '0', 10) || 0
    } catch {
      aheadOfDev = 0
      behindDev = 0
    }
    const stashSummary = summarizeRepositoryStashes(
      inspectRepositoryStashes({
        repoRoot,
        mainBranch: cfg.mainBranch,
        devBranch: cfg.devBranch,
        exec,
        env: localGitEnv
      })
    )
    return {
      path: repoRoot,
      repository,
      currentBranch,
      devBranch: cfg.devBranch,
      workingTreeClean: dirty.length === 0,
      aheadOfDev,
      behindDev,
      stashCount: stashSummary.stashCount,
      eggyAutoStashCount: stashSummary.eggyAutoStashCount,
      conflictAutoStashCount: stashSummary.conflictAutoStashCount,
      redundantStashCount: stashSummary.redundantStashCount,
      lastCheckedAt: new Date().toISOString()
    }
  } catch {
    return null
  }
}

export interface RunningDaemonHandle {
  port: number
  token: string
  pid: number
  close: () => Promise<void>
}

/**
 * Starts an in-process or background loopback IPC daemon (`127.0.0.1`) implementing
 * the Eggy Desktop v0.2.0 background protocol (`EGGY_DAEMON_PROTOCOL_VERSION = "1.0"`).
 */
export async function startInProcessDaemonServer(options: {
  port?: number
  refreshIntervalMs?: number
  homeDirectory?: string
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  fetchImpl?: typeof fetch
  replaceExisting?: boolean
} = {}): Promise<RunningDaemonHandle> {
  const env = options.env ?? process.env
  const exec = options.exec ?? defaultExecRunner
  if (!options.replaceExisting) {
    const live = await readLiveDaemonState({
      homeDirectory: options.homeDirectory,
      env,
      fetchImpl: options.fetchImpl
    })
    if (live) {
      throw new CliError(
        `Eggy background daemon is already running (PID ${live.health.pid}, loopback port ${live.health.port}). Stop it with 'eggy daemon stop' first.`
      )
    }
  }
  const token = `eggy_daemon_${randomBytes(32).toString('base64url')}`
  const tokenBuf = Buffer.from(token, 'utf8')
  const startedAtMs = Date.now()
  let cachedWorkspaces: RegisteredWorkspaceStatus[] = []
  let syncing = false
  const workspaceLocks = new Map<string, Promise<void>>()

  const withWorkspaceMutex = async <T>(workspaceKey: string, fn: () => Promise<T>): Promise<T> => {
    const prev = workspaceLocks.get(workspaceKey) ?? Promise.resolve()
    let releaseLock!: () => void
    const gate = new Promise<void>((resolveLock) => {
      releaseLock = resolveLock
    })
    const chained = prev.then(() => gate, () => gate)
    workspaceLocks.set(workspaceKey, chained)
    await prev.catch(() => undefined)
    try {
      return await fn()
    } finally {
      releaseLock()
      if (workspaceLocks.get(workspaceKey) === chained) {
        workspaceLocks.delete(workspaceKey)
      }
    }
  }

  const refreshWorkspaces = async (): Promise<void> => {
    syncing = true
    try {
      const paths = readRegisteredWorkspacePaths(env, options.homeDirectory)
      const snaps = await Promise.all(
        paths.map((p) => inspectWorkspaceTelemetryAsync(p, exec, env))
      )
      cachedWorkspaces = snaps.filter((s): s is RegisteredWorkspaceStatus => s !== null)
    } finally {
      syncing = false
    }
  }

  await refreshWorkspaces()
  const intervalMs = Math.max(5_000, options.refreshIntervalMs ?? 30_000)
  const timer = setInterval(() => {
    void refreshWorkspaces()
  }, intervalMs)
  timer.unref?.()

  let boundPort = 0

  const buildSecurityHeaders = (trustedOrigin: string): Record<string, string> => {
    const base: Record<string, string> = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
    if (trustedOrigin && TRUSTED_WEBVIEW_ORIGINS.has(trustedOrigin)) {
      base['Access-Control-Allow-Origin'] = trustedOrigin
      base['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
      base['Access-Control-Allow-Headers'] = 'Authorization, Content-Type, Accept'
      base['Vary'] = 'Origin'
    }
    return base
  }

  const sendJson = (
    res: ServerResponse,
    status: number,
    body: unknown,
    trustedOrigin = ''
  ) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildSecurityHeaders(trustedOrigin)
    })
    res.end(JSON.stringify(body))
  }

  class DaemonHttpError extends Error {
    readonly httpStatus: number
    constructor(httpStatus: number, message: string) {
      super(message)
      this.httpStatus = httpStatus
    }
  }

  const readBody = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of req) {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += b.length
      if (total > 65_536) throw new DaemonHttpError(413, 'Payload too large (max 64 KiB).')
      chunks.push(b)
    }
    if (total === 0) return {}
    let parsed: unknown
    try {
      parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      throw new DaemonHttpError(400, 'Malformed JSON request body.')
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new DaemonHttpError(400, 'JSON request body must be an object.')
    }
    return parsed as Record<string, unknown>
  }

  const replyHttpError = (res: ServerResponse, err: unknown, originHdr: string) => {
    const status = err instanceof DaemonHttpError ? err.httpStatus : 400
    const safeMessage =
      err instanceof DaemonHttpError || err instanceof CliError
        ? err.message.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 512)
        : 'Daemon request failed.'
    sendJson(res, status, { error: safeMessage }, originHdr)
  }

  const server = createServer(async (req, res) => {
    // 1. Block DNS-rebinding & browser drive-by CSRF
    const hostHdr = String(req.headers.host || '').trim().toLowerCase()
    if (hostHdr !== `127.0.0.1:${boundPort}` && hostHdr !== `localhost:${boundPort}`) {
      sendJson(res, 403, { error: 'Forbidden Host header (DNS rebinding guard).' })
      return
    }
    const originHdr = req.headers.origin ? String(req.headers.origin).trim().toLowerCase() : ''
    if (originHdr && !TRUSTED_WEBVIEW_ORIGINS.has(originHdr)) {
      sendJson(res, 403, { error: 'Untrusted browser Origin rejected.' })
      return
    }

    const method = (req.method || 'GET').toUpperCase()
    if (method === 'OPTIONS') {
      if (!originHdr || !TRUSTED_WEBVIEW_ORIGINS.has(originHdr)) {
        sendJson(res, 403, { error: 'CORS preflight permitted only for Tauri Desktop Origin.' })
        return
      }
      res.writeHead(204, buildSecurityHeaders(originHdr))
      res.end()
      return
    }

    // 2. Constant-time Bearer token authentication
    const authHdr = String(req.headers.authorization || '').trim()
    const prefix = 'Bearer '
    const provided = authHdr.startsWith(prefix) ? authHdr.slice(prefix.length).trim() : ''
    const providedBuf = Buffer.from(provided, 'utf8')
    if (providedBuf.length !== tokenBuf.length || !timingSafeEqual(providedBuf, tokenBuf)) {
      sendJson(res, 401, { error: 'Invalid or missing daemon Bearer token.' }, originHdr)
      return
    }

    const url = (req.url || '/').split('?')[0]

    if (method === 'GET' && (url === '/health' || url === '/v1/health')) {
      const creds = readStoredEggyCloudCredentials(env, options.homeDirectory)
      const attention = cachedWorkspaces.some(
        (w) =>
          w.behindDev > 0 ||
          !w.workingTreeClean ||
          w.conflictAutoStashCount > 0 ||
          w.redundantStashCount > 0
      )
      const payload: DaemonHealthSnapshot = {
        status: 'ok',
        protocolVersion: EGGY_DAEMON_PROTOCOL_VERSION,
        pid: process.pid,
        port: boundPort,
        uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
        cloudAuthenticated: Boolean(creds),
        cloudUsername: creds?.user.username ?? null,
        cloudPlan: creds?.plan ?? null,
        trayState: syncing ? 'syncing' : attention ? 'attention-required' : 'idle',
        workspacesCount: cachedWorkspaces.length
      }
      sendJson(res, 200, payload, originHdr)
      return
    }

    if (method === 'GET' && (url === '/spaces' || url === '/v1/workspaces')) {
      await refreshWorkspaces()
      sendJson(res, 200, { workspaces: cachedWorkspaces }, originHdr)
      return
    }

    if (method === 'POST' && (url === '/spaces/add' || url === '/v1/workspaces/register')) {
      try {
        const body = await readBody(req)
        const dirPath = typeof body.path === 'string' ? body.path.trim() : ''
        if (!dirPath) {
          sendJson(res, 400, { error: 'path is required.' }, originHdr)
          return
        }
        const registered = registerWorkspacePath(dirPath, {
          env,
          homeDirectory: options.homeDirectory,
          exec
        })
        await refreshWorkspaces()
        sendJson(res, 200, { ok: true, path: registered, workspaces: cachedWorkspaces }, originHdr)
      } catch (err) {
        replyHttpError(res, err, originHdr)
      }
      return
    }

    if (method === 'POST' && (url === '/spaces/rm' || url === '/v1/workspaces/unregister')) {
      try {
        const body = await readBody(req)
        const dirPath = typeof body.path === 'string' ? body.path.trim() : ''
        const removed = unregisterWorkspacePath(dirPath, {
          env,
          homeDirectory: options.homeDirectory
        })
        await refreshWorkspaces()
        sendJson(res, 200, { ok: removed, workspaces: cachedWorkspaces }, originHdr)
      } catch (err) {
        replyHttpError(res, err, originHdr)
      }
      return
    }

    if (method === 'POST' && (url === '/exec' || url === '/v1/actions/execute')) {
      try {
        const body = await readBody(req)
        const rawPath = typeof body.workspacePath === 'string' ? body.workspacePath.trim() : ''
        const action = typeof body.action === 'string' ? body.action.trim() : ''
        if (!rawPath || !action) {
          sendJson(res, 400, { error: 'workspacePath and action are required.' }, originHdr)
          return
        }
        const registeredPaths = readRegisteredWorkspacePaths(env, options.homeDirectory).map((p) =>
          canonicalizeWorkspacePath(p)
        )
        const resolvedWorkspace = canonicalizeWorkspacePath(rawPath)
        if (!registeredPaths.includes(resolvedWorkspace)) {
          sendJson(
            res,
            403,
            {
              error: 'Workspace path is not registered with Eggy daemon. Register it first.'
            },
            originHdr
          )
          return
        }

        let data: unknown
        let summary = ''
        const isReadOnlyDaemonAction =
          action === 'status' || action === 'release-preview' || action === 'stash-list'
        const runDaemonAction = async (): Promise<void> => {
        if (action === 'status') {
          const st = await runStatusWorkflow({
            cwd: resolvedWorkspace,
            offline: Boolean(body.offline ?? true),
            env,
            exec
          })
          data = st
          summary = `Branch '${st.currentBranch}' (${st.workingTreeClean ? 'clean' : 'dirty'}), next tag ${st.nextCalculatedTag}`
        } else if (action === 'sync') {
          const sy = await runSyncWorkflow({
            cwd: resolvedWorkspace,
            carry: true,
            env,
            exec
          })
          data = sy
          summary = `Synced '${sy.devBranch}' @ ${sy.devSha.slice(0, 7)} (pruned ${sy.deletedLocalBranches.length} branch(es))`
        } else if (action === 'task') {
          const taskType = typeof body.taskType === 'string' ? body.taskType.trim() : 'feat'
          const taskTitle = typeof body.taskTitle === 'string' ? body.taskTitle.trim() : ''
          if (!taskTitle) {
            sendJson(res, 400, { error: 'taskTitle is required for action=task.' }, originHdr)
            return
          }
          const releaseOption =
            typeof body.release === 'string' && body.release.trim()
              ? body.release.trim()
              : typeof body.release === 'boolean'
                ? body.release
                : undefined
          const releaseBranchOption =
            typeof body.releaseBranch === 'string' && body.releaseBranch.trim()
              ? body.releaseBranch.trim()
              : undefined
          const carryChangesOption =
            typeof body.carryChanges === 'boolean'
              ? body.carryChanges
              : typeof body.carry === 'boolean'
                ? body.carry
                : true
          const tk = await runTaskWorkflow({
            cwd: resolvedWorkspace,
            taskType,
            taskTitle,
            scope: typeof body.scope === 'string' ? body.scope : undefined,
            description: typeof body.description === 'string' ? body.description : undefined,
            allowDescriptionFileRead: false,
            breaking: Boolean(body.breaking),
            hotfix: Boolean(body.hotfix),
            release: releaseOption,
            releaseBranch: releaseBranchOption,
            carryChanges: carryChangesOption,
            env,
            exec
          })
          data = tk
          summary = `Created Issue #${tk.issue.number} & checked out '${tk.branchName}'`
        } else if (action === 'push') {
          const pushMode = typeof body.pushMode === 'string' ? body.pushMode : 'async'
          const pu = await runPushWorkflow({
            cwd: resolvedWorkspace,
            draftOnly: pushMode === 'draft-only',
            readyOnly: pushMode === 'ready-only',
            asyncMode: pushMode === 'async',
            env,
            exec
          })
          data = pu
          summary = `Push outcome: ${pu.status} (PR #${pu.pullRequest.number})`
        } else if (action === 'hotfix') {
          const slug = typeof body.hotfixSlug === 'string' ? body.hotfixSlug.trim() : ''
          if (!slug) {
            sendJson(res, 400, { error: 'hotfixSlug is required for action=hotfix.' }, originHdr)
            return
          }
          const hf = await runHotfixWorkflow({
            cwd: resolvedWorkspace,
            target: slug,
            env,
            exec
          })
          data = hf
          summary = `Prepared hotfix branch '${hf.fixBranch}' from '${hf.hotfixBranch}'`
        } else if (action === 'rollback') {
          const rb = await runRollbackWorkflow({
            cwd: resolvedWorkspace,
            targetTag: typeof body.rollbackTag === 'string' ? body.rollbackTag : undefined,
            env,
            exec
          })
          data = rb
          summary = `Prepared rollback branch '${rb.rollbackBranch}' -> ${rb.nextRollbackTag}`
        } else if (action === 'release-preview') {
          const rel = await runReleaseWorkflow({
            cwd: resolvedWorkspace,
            dryRun: true,
            breaking: Boolean(body.breaking),
            env,
            exec
          })
          data = rel
          summary = `Next release preview: ${rel.versionPlan.nextTag} (${rel.commits.length} commit(s))`
        } else if (action === 'coolify-scaffold') {
          const userDom =
            typeof body.coolifyUserDomain === 'string' && body.coolifyUserDomain.trim()
              ? body.coolifyUserDomain.trim()
              : undefined
          const cf = await runCoolifyWorkflow({
            cwd: resolvedWorkspace,
            scaffoldOnly: true,
            yes: true,
            cloudProvider:
              typeof body.coolifyProvider === 'string' ? body.coolifyProvider : 'google-cloud',
            host:
              typeof body.coolifyHost === 'string' && body.coolifyHost.trim()
                ? body.coolifyHost.trim()
                : undefined,
            userDomain: userDom,
            appDomain:
              typeof body.coolifyAppDomain === 'string' && body.coolifyAppDomain.trim()
                ? body.coolifyAppDomain.trim()
                : undefined,
            env,
            exec
          })
          data = cf
          summary = `Scaffolded Coolify (${cf.cloud.providerName}${cf.domains.coolifyDomain ? ` -> https://${cf.domains.coolifyDomain}` : ''}) — ${cf.writtenFiles.length} file(s)`
        } else if (action === 'vercel-scaffold') {
          const vc = await runVercelWorkflow({
            cwd: resolvedWorkspace,
            scaffoldOnly: true,
            yes: true,
            projectName:
              typeof body.vercelProjectName === 'string' && body.vercelProjectName.trim()
                ? body.vercelProjectName.trim()
                : undefined,
            dbProvider:
              typeof body.vercelDbProvider === 'string' ? body.vercelDbProvider : 'supabase',
            userDomain:
              typeof body.vercelUserDomain === 'string' && body.vercelUserDomain.trim()
                ? body.vercelUserDomain.trim()
                : undefined,
            appDomain:
              typeof body.vercelAppDomain === 'string' && body.vercelAppDomain.trim()
                ? body.vercelAppDomain.trim()
                : undefined,
            nestjsDevtools:
              typeof body.nestjsDevtools === 'boolean' ? body.nestjsDevtools : true,
            nestjsObserve:
              typeof body.nestjsObserve === 'boolean' ? body.nestjsObserve : true,
            nestjsMau: Boolean(body.nestjsMau),
            env,
            exec
          })
          data = vc
          summary = `Scaffolded Vercel (${vc.thirdPartyReadiness.databaseProvider} -> ${vc.domains.deploymentUrl}) — ${vc.writtenFiles.length} file(s)`
        } else if (action === 'stash-list') {
          const st = await runStashWorkflow({
            cwd: resolvedWorkspace,
            action: 'list',
            env,
            exec
          })
          data = st
          summary = `Found ${st.summary.stashCount} stash(es) (${st.summary.conflictAutoStashCount} conflict, ${st.summary.redundantStashCount} redundant)`
        } else if (action === 'stash-clean') {
          const st = await runStashWorkflow({
            cwd: resolvedWorkspace,
            action: 'clean',
            includeManual:
              typeof body.includeManual === 'boolean' ? body.includeManual : true,
            env,
            exec
          })
          data = st
          summary = `Pruned ${st.pruned?.length ?? 0} redundant stash(es); ${st.summary.stashCount} remaining`
        } else if (action === 'stash-apply') {
          const st = await runStashWorkflow({
            cwd: resolvedWorkspace,
            action: 'apply',
            selector: typeof body.stashRef === 'string' ? body.stashRef : undefined,
            env,
            exec
          })
          data = st
          summary = `Applied stash '${st.selected?.selector ?? 'stash@{0}'}'`
        } else if (action === 'stash-drop') {
          const st = await runStashWorkflow({
            cwd: resolvedWorkspace,
            action: 'drop',
            selector: typeof body.stashRef === 'string' ? body.stashRef : undefined,
            force: Boolean(body.force),
            env,
            exec
          })
          data = st
          summary = `Dropped stash '${st.selected?.selector ?? 'stash@{0}'}'`
        } else {
          throw new DaemonHttpError(400, `Unsupported daemon action '${action}'.`)
        }
        }

        if (isReadOnlyDaemonAction) {
          await runDaemonAction()
        } else {
          await withWorkspaceMutex(resolvedWorkspace, runDaemonAction)
        }

        await refreshWorkspaces()
        sendJson(
          res,
          200,
          {
            ok: true,
            action,
            workspacePath: resolvedWorkspace,
            summary,
            data,
            workspaces: cachedWorkspaces
          },
          originHdr
        )
      } catch (err) {
        replyHttpError(res, err, originHdr)
      }
      return
    }

    if (method === 'POST' && (url === '/stop' || url === '/v1/shutdown')) {
      sendJson(res, 200, { ok: true }, originHdr)
      setImmediate(() => {
        void closeDaemon()
      })
      return
    }

    sendJson(res, 404, { error: 'Not Found' }, originHdr)
  })

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(options.port ?? 0, '127.0.0.1', () => resolveListen())
  })

  boundPort = (server.address() as AddressInfo).port
  const statePath = resolveDaemonStatePath(env, options.homeDirectory)
  const state: StoredDaemonState = {
    pid: process.pid,
    port: boundPort,
    token,
    protocolVersion: EGGY_DAEMON_PROTOCOL_VERSION,
    startedAt: new Date(startedAtMs).toISOString()
  }
  writeSecureJson(statePath, state)

  let closed = false
  const closeDaemon = async (): Promise<void> => {
    if (closed) return
    closed = true
    clearInterval(timer)
    try {
      const current = readStoredDaemonState(env, options.homeDirectory)
      if (current?.pid === process.pid) {
        removeFileIfNotSymlink(statePath)
      }
    } catch {
      // Ignore cleanup errors
    }
    await new Promise<void>((r) => server.close(() => r()))
  }

  return {
    port: boundPort,
    token,
    pid: process.pid,
    close: closeDaemon
  }
}

export function isDaemonProcessAlive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 1) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === 'EPERM'
  }
}

export async function readLiveDaemonState(options: {
  homeDirectory?: string
  env?: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
  isPidAlive?: (pid: number) => boolean
} = {}): Promise<{ state: StoredDaemonState; health: DaemonHealthSnapshot } | null> {
  const env = options.env ?? process.env
  const fetchFn = options.fetchImpl ?? globalThis.fetch
  const checkPidAlive = options.isPidAlive ?? isDaemonProcessAlive
  const state = readStoredDaemonState(env, options.homeDirectory)
  if (!state) {
    return null
  }
  const removeStaleMatchingDaemonState = (): void => {
    const current = readStoredDaemonState(env, options.homeDirectory)
    if (current?.pid === state.pid && current?.token === state.token) {
      removeFileIfNotSymlink(resolveDaemonStatePath(env, options.homeDirectory))
    }
  }
  try {
    const res = await fetchFn(`http://127.0.0.1:${state.port}/health`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${state.token}`
      },
      redirect: 'error',
      signal: AbortSignal.timeout(2_500)
    })
    if (!res.ok) {
      if (!checkPidAlive(state.pid) || res.status === 401 || res.status === 404) {
        removeStaleMatchingDaemonState()
      }
      return null
    }
    const health = (await res.json()) as DaemonHealthSnapshot
    if (!health || typeof health !== 'object' || typeof health.port !== 'number') {
      if (!checkPidAlive(state.pid)) {
        removeStaleMatchingDaemonState()
      }
      return null
    }
    return { state, health }
  } catch {
    if (!checkPidAlive(state.pid)) {
      removeStaleMatchingDaemonState()
    }
    return null
  }
}

export async function runDaemonForegroundServer(options: {
  port?: number
  refreshIntervalMs?: number
  homeDirectory?: string
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  fetchImpl?: typeof fetch
} = {}): Promise<RunningDaemonHandle> {
  const live = await readLiveDaemonState({
    homeDirectory: options.homeDirectory,
    env: options.env,
    fetchImpl: options.fetchImpl
  })
  if (live) {
    throw new CliError(
      `Eggy background daemon is already running (PID ${live.health.pid}, loopback port ${live.health.port}). Stop it with 'eggy daemon stop' first.`
    )
  }
  return startInProcessDaemonServer({ ...options, replaceExisting: true })
}

export async function queryLocalDaemonStatus(options: {
  homeDirectory?: string
  env?: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
} = {}): Promise<{ running: boolean; health: DaemonHealthSnapshot | null }> {
  const live = await readLiveDaemonState(options)
  if (!live) {
    return { running: false, health: null }
  }
  return { running: true, health: live.health }
}

export function isLikelyEggyDaemonProcess(
  pid: number,
  exec: ExecRunner = defaultExecRunner,
  env: NodeJS.ProcessEnv = process.env,
  platformOverride: NodeJS.Platform = process.platform
): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) {
    return false
  }
  const safeEnv = buildLocalGitSubprocessEnv(env)
  if (platformOverride === 'darwin' || platformOverride === 'linux') {
    try {
      const cmdline = exec('ps', ['-p', String(pid), '-o', 'args='], {
        env: safeEnv,
        timeoutMs: 2_000
      })
        .trim()
        .toLowerCase()
      if (!cmdline) return false
      return (cmdline.includes('node') || cmdline.includes('eggy')) && cmdline.includes('daemon')
    } catch {
      return false
    }
  }
  if (platformOverride === 'win32') {
    try {
      const cmdline = exec(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `(Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}').CommandLine`
        ],
        { env: safeEnv, timeoutMs: 3_000 }
      )
        .trim()
        .toLowerCase()
      if (!cmdline) return false
      return (cmdline.includes('node') || cmdline.includes('eggy')) && cmdline.includes('daemon')
    } catch {
      return false
    }
  }
  return false
}

export async function stopLocalDaemon(options: {
  homeDirectory?: string
  env?: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
  exec?: ExecRunner
} = {}): Promise<boolean> {
  const env = options.env ?? process.env
  const fetchFn = options.fetchImpl ?? globalThis.fetch
  const state = readStoredDaemonState(env, options.homeDirectory)
  if (!state) return false
  try {
    const res = await fetchFn(`http://127.0.0.1:${state.port}/stop`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${state.token}`
      },
      redirect: 'error',
      signal: AbortSignal.timeout(2_500)
    })
    removeFileIfNotSymlink(resolveDaemonStatePath(env, options.homeDirectory))
    return res.ok
  } catch {
    if (isLikelyEggyDaemonProcess(state.pid, options.exec, env)) {
      try {
        process.kill(state.pid, 'SIGTERM')
      } catch {
        // Already exited
      }
    }
    removeFileIfNotSymlink(resolveDaemonStatePath(env, options.homeDirectory))
    return true
  }
}

export async function spawnDetachedLocalDaemon(options: {
  homeDirectory?: string
  env?: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
} = {}): Promise<DaemonHealthSnapshot> {
  const existing = await queryLocalDaemonStatus(options)
  if (existing.running && existing.health) {
    return existing.health
  }

  const env = options.env ?? process.env
  const cliScriptPath = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'cli.js')
  const child = spawn(process.execPath, [cliScriptPath, 'daemon', 'run'], {
    detached: true,
    stdio: 'ignore',
    env: {
      ...env,
      ...(options.homeDirectory ? { HOME: options.homeDirectory } : {})
    }
  })
  child.unref()

  for (let i = 0; i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 150))
    const check = await queryLocalDaemonStatus(options)
    if (check.running && check.health) {
      return check.health
    }
  }
  throw new CliError('Background Eggy daemon failed to report healthy within 3 seconds.')
}
