/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  pushSignedAnnotatedTagViaSmartHttp,
  type CloudTagSignerConfig
} from './cloud-tag-signer.js'
import { AppHttpError } from './errors.js'
import { isDisallowedNonLoopbackHost } from './oidc-client.js'

export const GITOPS_USER_AGENT = 'eggy-app-gitops/1'
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const BOT_MARKER_LINE_RE = /^<!-- eggy-(?:gitops|app):[a-z0-9-]+(?::[^\s>]+)? -->$/
const MAX_TAG_PAGES = 50
const MAX_COMMENT_PAGES = 10

export class GitopsRuntimeError extends Error {
  constructor(
    message: string,
    public readonly isGovernanceViolation = false
  ) {
    super(message)
    this.name = 'GitopsRuntimeError'
  }
}

const MAX_RESPONSE_BYTES = 10 * 1024 * 1024

async function readBoundedResponseText(res: Response, maxBytes = MAX_RESPONSE_BYTES): Promise<string> {
  if (!res.body) {
    const text = await res.text()
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new GitopsRuntimeError(`GitHub API response exceeded ${maxBytes} bytes limit.`)
    }
    return text
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new GitopsRuntimeError(`GitHub API response exceeded ${maxBytes} bytes limit.`)
        }
        chunks.push(value)
      }
    }
  } finally {
    reader.releaseLock()
  }
  return new TextDecoder().decode(Buffer.concat(chunks, total))
}

function validateEndpointUrl(name: string, rawUrl: string): string {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new AppHttpError(500, `${name} is not a valid URL.`)
  }
  if (url.username || url.password) {
    throw new AppHttpError(500, `${name} must not contain credentials.`)
  }
  if (url.search || url.hash) {
    throw new AppHttpError(500, `${name} must not contain query or fragment parameters.`)
  }
  const isLoopback = LOOPBACK_HOSTS.has(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw new AppHttpError(500, `${name} must use HTTPS.`)
  }
  if (!isLoopback && isDisallowedNonLoopbackHost(url.hostname)) {
    throw new AppHttpError(500, `${name} points to a disallowed private or rebinding host.`)
  }
  return url.toString().replace(/\/+$/, '')
}

export function sanitizeCommentText(value: unknown): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/[\r\n]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/`/g, "'")
    .replace(/@/g, '&#64;')
    .trim()
}

export function formatInlineCode(value: unknown): string {
  const clean = String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/<!--/g, '< !--')
    .replace(/--!?>/g, '-- >')
    .replace(/`/g, "'")
    .trim()
  return `\`${clean}\``
}

export function extractLeadingBotMarkers(body: unknown): string[] {
  if (typeof body !== 'string') return []
  const markers: string[] = []
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!BOT_MARKER_LINE_RE.test(trimmed)) break
    markers.push(trimmed)
  }
  return markers
}

export interface FindCommentWithMarkerOptions {
  authorLogin?: string
  authorLoginMustInclude?: string
  excludeAuthorLogins?: readonly string[]
  bodyMustInclude?: string
}

function normalizeBotLogin(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase().replace(/\[bot\]$/, '') : ''
}

function isTrustedBotComment(
  comment: { user?: { type?: unknown; login?: unknown } | null; body?: unknown } | null,
  marker: string,
  options?: FindCommentWithMarkerOptions
): boolean {
  if (comment?.user?.type !== 'Bot' || typeof comment?.body !== 'string') {
    return false
  }
  const markers = extractLeadingBotMarkers(comment.body)
  const hasMarker = markers.some((m) =>
    marker.endsWith('-->') ? m === marker : m.startsWith(marker)
  )
  if (!hasMarker) return false

  const actualLogin = normalizeBotLogin(comment.user?.login)
  if (!actualLogin) return false
  if (options?.authorLogin?.trim()) {
    const expectedLogin = normalizeBotLogin(options.authorLogin)
    if (!actualLogin || actualLogin !== expectedLogin) return false
  }
  if (options?.authorLoginMustInclude?.trim()) {
    const requiredToken = normalizeBotLogin(options.authorLoginMustInclude)
    if (!actualLogin || !requiredToken || !actualLogin.includes(requiredToken)) return false
  }
  if (options?.excludeAuthorLogins?.length) {
    if (!actualLogin) return false
    const excluded = options.excludeAuthorLogins.some(
      (entry) => normalizeBotLogin(entry) === actualLogin
    )
    if (excluded) return false
  }
  if (options?.bodyMustInclude?.trim()) {
    if (!comment.body.toLowerCase().includes(options.bodyMustInclude.trim().toLowerCase())) {
      return false
    }
  }
  return true
}

export interface GitopsRestResponse<T = unknown> {
  status: number
  ok: boolean
  data: T | null
}

export interface GitopsGitHubClient {
  owner: string
  repo: string
  repository: string
  serverUrl: string
  repoWebUrl: string
  rest: <T = unknown>(
    path: string,
    init?: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown }
  ) => Promise<GitopsRestResponse<T>>
  graphql: <T = unknown>(
    query: string,
    variables?: Record<string, unknown>
  ) => Promise<{ status: number; ok: boolean; data: T | null; errors?: unknown[] }>
  listAllTags: () => Promise<Array<{ name: string; sha: string }>>
  findCommentWithMarker: (
    issueNumber: number,
    marker: string,
    options?: FindCommentWithMarkerOptions
  ) => Promise<{ id: number; body: string } | null>
  upsertBotComment: (
    issueNumber: number,
    marker: string,
    markdownBody: string
  ) => Promise<unknown>
  createSignedReleaseTag: (
    tagName: string,
    commitSha: string,
    message?: string
  ) => Promise<{ tagSha: string; verified: boolean }>
  syncFloatingTag: (
    floatingTag: string,
    commitSha: string,
    releaseTag?: string
  ) => Promise<'created' | 'updated'>
  reportValidateCheckRun: (options: {
    headSha: string
    ok: boolean
    title: string
    summary: string
  }) => Promise<boolean>
}

export function createGitopsGitHubClient(options: {
  token: string
  repository: string
  apiUrl?: string
  graphqlUrl?: string
  serverUrl?: string
  timeoutMs?: number
  tagSigner?: CloudTagSignerConfig | null
}): GitopsGitHubClient {
  if (!options.token) {
    throw new AppHttpError(500, 'Missing GitHub App installation token.')
  }
  if (!options.repository || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(options.repository)) {
    throw new AppHttpError(400, `Invalid repository name: '${options.repository}'.`)
  }

  const timeoutMs = Math.min(60_000, Math.max(1000, Math.floor(options.timeoutMs ?? 15_000)))
  const baseApi = validateEndpointUrl('GITHUB_API_URL', options.apiUrl || 'https://api.github.com')
  const baseGraphql = validateEndpointUrl(
    'GITHUB_GRAPHQL_URL',
    options.graphqlUrl || `${baseApi}/graphql`
  )
  if (new URL(baseGraphql).hostname.toLowerCase() !== new URL(baseApi).hostname.toLowerCase()) {
    throw new AppHttpError(500, 'GITHUB_GRAPHQL_URL host must match GITHUB_API_URL host.')
  }
  const baseServer = validateEndpointUrl(
    'GITHUB_SERVER_URL',
    options.serverUrl || 'https://github.com'
  )
  const [owner, repo] = options.repository.split('/')

  const MAX_TRANSIENT_RETRIES = 2
  const retryBaseDelayMs = Math.min(200, Math.max(10, Math.floor(timeoutMs / 100)))

  function isRetryableStatus(status: number, method: string): boolean {
    const upper = String(method || 'GET').toUpperCase()
    if (upper === 'POST') return status === 429 || status === 503
    if (status === 429 || status === 502 || status === 503 || status === 504) return true
    return status === 500 && (upper === 'GET' || upper === 'HEAD')
  }

  function computeRetryDelayMs(res: Response | null, attempt: number): number {
    const retryAfter = res?.headers?.get?.('retry-after')
    if (retryAfter) {
      const secs = Number.parseInt(retryAfter, 10)
      if (Number.isFinite(secs) && secs >= 0) {
        return Math.min(2000, Math.max(10, secs * 1000))
      }
    }
    return Math.min(2000, retryBaseDelayMs * 2 ** attempt)
  }

  async function rest<T = unknown>(
    path: string,
    init: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown } = {}
  ): Promise<GitopsRestResponse<T>> {
    const method = init.method ?? 'GET'
    if (!path.startsWith('/') || path.startsWith('//')) {
      throw new GitopsRuntimeError(`Invalid GitHub API path: '${path}'.`)
    }
    let res!: Response
    for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt += 1) {
      try {
        res = await fetch(`${baseApi}${path}`, {
          method,
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            Authorization: `Bearer ${options.token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': GITOPS_USER_AGENT,
            ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {})
          },
          body: init.body !== undefined ? JSON.stringify(init.body) : undefined
        })
      } catch (err) {
        if (attempt < MAX_TRANSIENT_RETRIES && method === 'GET') {
          await new Promise((r) => setTimeout(r, computeRetryDelayMs(null, attempt)))
          continue
        }
        throw new GitopsRuntimeError(
          `GitHub API request failed (${method} ${path}): ${err instanceof Error ? err.message : String(err)}`
        )
      }
      if (attempt < MAX_TRANSIENT_RETRIES && isRetryableStatus(res.status, method)) {
        await res.body?.cancel?.().catch(() => undefined)
        await new Promise((r) => setTimeout(r, computeRetryDelayMs(res, attempt)))
        continue
      }
      break
    }

    const text = await readBoundedResponseText(res)
    let data: T | null
    try {
      data = text ? (JSON.parse(text) as T) : null
    } catch {
      data = null
    }
    return { status: res.status, ok: res.ok, data }
  }

  async function graphql<T = unknown>(
    query: string,
    variables: Record<string, unknown> = {}
  ): Promise<{ status: number; ok: boolean; data: T | null; errors?: unknown[] }> {
    const isMutation = /^\s*mutation\b/i.test(query)
    let res!: Response
    for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt += 1) {
      try {
        res = await fetch(baseGraphql, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            Authorization: `Bearer ${options.token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': GITOPS_USER_AGENT
          },
          body: JSON.stringify({ query, variables })
        })
      } catch (err) {
        if (attempt < MAX_TRANSIENT_RETRIES && !isMutation) {
          await new Promise((r) => setTimeout(r, computeRetryDelayMs(null, attempt)))
          continue
        }
        return {
          status: 0,
          ok: false,
          data: null,
          errors: [{ message: err instanceof Error ? err.message : String(err) }]
        }
      }
      const retryable = isMutation
        ? res.status === 429 || res.status === 503
        : isRetryableStatus(res.status, 'GET')
      if (attempt < MAX_TRANSIENT_RETRIES && retryable) {
        await res.body?.cancel?.().catch(() => undefined)
        await new Promise((r) => setTimeout(r, computeRetryDelayMs(res, attempt)))
        continue
      }
      break
    }
    let text: string
    try {
      text = await readBoundedResponseText(res)
    } catch (err) {
      return {
        status: res.status,
        ok: false,
        data: null,
        errors: [{ message: err instanceof Error ? err.message : String(err) }]
      }
    }
    let json: { data?: T; errors?: unknown[] }
    try {
      json = text ? (JSON.parse(text) as { data?: T; errors?: unknown[] }) : {}
    } catch {
      json = {}
    }
    return {
      status: res.status,
      ok: res.ok && !json.errors?.length,
      data: json.data ?? null,
      errors: json.errors
    }
  }

  async function listAllTags(): Promise<Array<{ name: string; sha: string }>> {
    const tags: Array<{ name: string; sha: string }> = []
    for (let page = 1; page <= MAX_TAG_PAGES; page += 1) {
      const res = await rest<Array<{ name?: unknown; commit?: { sha?: unknown } }>>(
        `/repos/${options.repository}/tags?per_page=100&page=${page}`
      )
      if (!res.ok || !Array.isArray(res.data)) {
        throw new GitopsRuntimeError(`Failed to list repository tags (HTTP ${res.status}).`)
      }
      if (res.data.length === 0) break
      for (const item of res.data) {
        if (typeof item?.name === 'string' && typeof item?.commit?.sha === 'string') {
          tags.push({ name: item.name, sha: item.commit.sha })
        }
      }
      if (res.data.length < 100) break
      if (page === MAX_TAG_PAGES) {
        throw new GitopsRuntimeError(
          `Repository exceeds ${MAX_TAG_PAGES * 100} tags pagination limit; refusing to guess latest SemVer tag.`
        )
      }
    }
    return tags
  }

  async function findCommentWithMarker(
    issueNumber: number,
    marker: string,
    findOptions?: FindCommentWithMarkerOptions
  ): Promise<{ id: number; body: string } | null> {
    let latestMatch: { id: number; body: string } | null = null
    for (let page = 1; page <= MAX_COMMENT_PAGES; page += 1) {
      const pageSuffix = page === 1 ? '' : `&page=${page}`
      const res = await rest<
        Array<{ id?: unknown; body?: unknown; user?: { type?: unknown; login?: unknown } | null }>
      >(`/repos/${options.repository}/issues/${issueNumber}/comments?per_page=100${pageSuffix}`)
      if (!res.ok || !Array.isArray(res.data)) return latestMatch
      for (const c of res.data) {
        if (
          typeof c?.id === 'number' &&
          typeof c?.body === 'string' &&
          isTrustedBotComment(c, marker, findOptions)
        ) {
          latestMatch = { id: c.id, body: c.body }
        }
      }
      if (res.data.length < 100) break
    }
    return latestMatch
  }

  async function upsertBotComment(
    issueNumber: number,
    marker: string,
    markdownBody: string
  ): Promise<unknown> {
    const fullBody = `${marker}\n${markdownBody}`
    const existing = await findCommentWithMarker(issueNumber, marker)
    if (existing) {
      const patchRes = await rest(`/repos/${options.repository}/issues/comments/${existing.id}`, {
        method: 'PATCH',
        body: { body: fullBody }
      })
      if (patchRes.ok) {
        return patchRes.data
      }
      if (patchRes.status !== 403) {
        return null
      }
      // Cross-bot comment ownership (HTTP 403 on PATCH): fall through to POST a fresh bot comment
    }
    const createRes = await rest(`/repos/${options.repository}/issues/${issueNumber}/comments`, {
      method: 'POST',
      body: { body: fullBody }
    })
    return createRes.ok ? createRes.data : null
  }

  async function createSignedReleaseTag(
    tagName: string,
    commitSha: string,
    message = `Release ${tagName}`
  ): Promise<{ tagSha: string; verified: boolean }> {
    if (options.tagSigner) {
      const existingRes = await rest<{ object?: { type?: unknown; sha?: unknown } }>(
        `/repos/${options.repository}/git/ref/tags/${encodeURIComponent(tagName)}`
      )
      if (
        existingRes.status === 200 &&
        existingRes.data?.object?.type === 'tag' &&
        typeof existingRes.data.object.sha === 'string'
      ) {
        const existingTagSha = existingRes.data.object.sha
        const tagObjRes = await rest<{
          object?: { sha?: unknown }
          verification?: { verified?: unknown }
        }>(`/repos/${options.repository}/git/tags/${encodeURIComponent(existingTagSha)}`)
        if (
          tagObjRes.ok &&
          tagObjRes.data?.object?.sha === commitSha &&
          tagObjRes.data?.verification?.verified === true
        ) {
          return { tagSha: existingTagSha, verified: true }
        }
      }

      const pushed = await pushSignedAnnotatedTagViaSmartHttp({
        serverUrl: baseServer,
        repository: options.repository,
        token: options.token,
        tagName,
        commitSha,
        message,
        signer: options.tagSigner,
        force: false,
        timeoutMs
      })
      let verified = false
      const verifyRes = await rest<{ verification?: { verified?: unknown } }>(
        `/repos/${options.repository}/git/tags/${encodeURIComponent(pushed.tagSha)}`
      )
      if (verifyRes.ok && verifyRes.data?.verification && typeof verifyRes.data.verification.verified === 'boolean') {
        verified = verifyRes.data.verification.verified
      }
      return { tagSha: pushed.tagSha, verified }
    }

    const commitRes = await rest<{ commit?: { verification?: { verified?: unknown } } }>(
      `/repos/${options.repository}/commits/${encodeURIComponent(commitSha)}`
    )
    const verified = Boolean(commitRes.ok && commitRes.data?.commit?.verification?.verified)
    const refRes = await rest(`/repos/${options.repository}/git/refs`, {
      method: 'POST',
      body: { ref: `refs/tags/${tagName}`, sha: commitSha }
    })
    if (refRes.status !== 201) {
      throw new GitopsRuntimeError(
        `Failed to create tag reference 'refs/tags/${tagName}' (HTTP ${refRes.status}).`
      )
    }
    return { tagSha: commitSha, verified }
  }

  async function syncFloatingTag(
    floatingTag: string,
    commitSha: string,
    releaseTag = floatingTag
  ): Promise<'created' | 'updated'> {
    if (options.tagSigner) {
      const existingRes = await rest<{ object?: { type?: unknown; sha?: unknown } }>(
        `/repos/${options.repository}/git/ref/tags/${encodeURIComponent(floatingTag)}`
      )
      if (
        existingRes.status === 200 &&
        existingRes.data?.object?.type === 'tag' &&
        typeof existingRes.data.object.sha === 'string'
      ) {
        const tagObjRes = await rest<{
          object?: { sha?: unknown }
          verification?: { verified?: unknown }
        }>(`/repos/${options.repository}/git/tags/${encodeURIComponent(existingRes.data.object.sha)}`)
        if (
          tagObjRes.ok &&
          tagObjRes.data?.object?.sha === commitSha &&
          tagObjRes.data?.verification?.verified === true
        ) {
          return 'updated'
        }
      }
      const pushed = await pushSignedAnnotatedTagViaSmartHttp({
        serverUrl: baseServer,
        repository: options.repository,
        token: options.token,
        tagName: floatingTag,
        commitSha,
        message: `Release ${releaseTag}`,
        signer: options.tagSigner,
        force: true,
        timeoutMs
      })
      return pushed.created ? 'created' : 'updated'
    }

    const existingRes = await rest<{ object?: { type?: unknown; sha?: unknown } }>(
      `/repos/${options.repository}/git/ref/tags/${encodeURIComponent(floatingTag)}`
    )
    if (
      existingRes.status === 200 &&
      existingRes.data?.object?.type === 'tag' &&
      typeof existingRes.data.object.sha === 'string'
    ) {
      const tagObjRes = await rest<{
        object?: { sha?: unknown }
        verification?: { verified?: unknown }
      }>(`/repos/${options.repository}/git/tags/${encodeURIComponent(existingRes.data.object.sha)}`)
      if (
        tagObjRes.ok &&
        tagObjRes.data?.object?.sha === commitSha &&
        tagObjRes.data?.verification?.verified === true
      ) {
        return 'updated'
      }
    }
    if (
      existingRes.status === 200 &&
      existingRes.data?.object?.type === 'commit' &&
      existingRes.data?.object?.sha === commitSha
    ) {
      return 'updated'
    }
    if (existingRes.status === 404) {
      const createRes = await rest(`/repos/${options.repository}/git/refs`, {
        method: 'POST',
        body: { ref: `refs/tags/${floatingTag}`, sha: commitSha }
      })
      if (createRes.status === 201) return 'created'
      if (createRes.status !== 422) {
        throw new GitopsRuntimeError(
          `Failed to create floating tag '${floatingTag}': HTTP ${createRes.status}.`
        )
      }
    }
    const updateRes = await rest(
      `/repos/${options.repository}/git/refs/tags/${encodeURIComponent(floatingTag)}`,
      {
        method: 'PATCH',
        body: { sha: commitSha, force: true }
      }
    )
    if (!updateRes.ok) {
      throw new GitopsRuntimeError(
        `Failed to update floating tag '${floatingTag}': HTTP ${updateRes.status}.`
      )
    }
    return 'updated'
  }

  async function reportValidateCheckRun(checkOpts: {
    headSha: string
    ok: boolean
    title: string
    summary: string
  }): Promise<boolean> {
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(checkOpts.headSha)) return false
    const nowIso = new Date().toISOString()
    const res = await rest(`/repos/${options.repository}/check-runs`, {
      method: 'POST',
      body: {
        name: 'validate',
        head_sha: checkOpts.headSha,
        status: 'completed',
        conclusion: checkOpts.ok ? 'success' : 'failure',
        started_at: nowIso,
        completed_at: nowIso,
        output: {
          title: checkOpts.title.slice(0, 255),
          summary: checkOpts.summary.slice(0, 65_535)
        }
      }
    })
    return res.ok
  }

  return {
    owner: owner!,
    repo: repo!,
    repository: options.repository,
    serverUrl: baseServer,
    repoWebUrl: `${baseServer}/${options.repository}`,
    rest,
    graphql,
    listAllTags,
    findCommentWithMarker,
    upsertBotComment,
    createSignedReleaseTag,
    syncFloatingTag,
    reportValidateCheckRun
  }
}
