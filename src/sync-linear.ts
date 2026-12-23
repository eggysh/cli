/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { ExecRunner } from './git.js'
import type { createGitHubClient } from './github.js'

export const EGGY_REPLAYED_COMMIT_TRAILER = 'Eggy-Replayed-Commit'
export const EGGY_ZERO_DIFF_RESOLVED_TRAILER = 'Eggy-Sync-Resolved-Zero-Diff'

export interface Tier3SyncMeta {
  mainSha: string
  prefixTipSha?: string
  baseDevSha?: string
  conflictCommitSha?: string
  tag?: string
  remainingCommits?: string[]
}

const VALID_HEX_SHA_RE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i

export function isSystemMainToDevSyncBranch(branchName: string, mainBranch = 'main'): boolean {
  const clean = String(branchName ?? '').trim()
  const main = String(mainBranch || 'main').trim() || 'main'
  const exactPrefix = `chore/sync-${main}-`
  return (
    (clean.startsWith(exactPrefix) && clean.length > exactPrefix.length) ||
    (clean.startsWith('chore/sync-') && clean.length > 'chore/sync-'.length)
  )
}

export function encodeTier3SyncMetaComment(meta: Tier3SyncMeta): string {
  const mainSha = String(meta.mainSha ?? '').trim()
  if (!VALID_HEX_SHA_RE.test(mainSha)) return ''
  const clean: Tier3SyncMeta = { mainSha }
  if (meta.prefixTipSha && VALID_HEX_SHA_RE.test(meta.prefixTipSha.trim())) {
    clean.prefixTipSha = meta.prefixTipSha.trim()
  }
  if (meta.baseDevSha && VALID_HEX_SHA_RE.test(meta.baseDevSha.trim())) {
    clean.baseDevSha = meta.baseDevSha.trim()
  }
  if (meta.conflictCommitSha && VALID_HEX_SHA_RE.test(meta.conflictCommitSha.trim())) {
    clean.conflictCommitSha = meta.conflictCommitSha.trim()
  }
  if (meta.tag && typeof meta.tag === 'string') {
    const cleanTag = meta.tag.replace(/[\r\n<>]+|--!?>/g, '').trim().slice(0, 64)
    if (cleanTag) clean.tag = cleanTag
  }
  if (Array.isArray(meta.remainingCommits) && meta.remainingCommits.length > 0) {
    const shas = meta.remainingCommits
      .map((s) => String(s ?? '').trim())
      .filter((s) => VALID_HEX_SHA_RE.test(s))
      .slice(0, 200)
    if (shas.length > 0) clean.remainingCommits = shas
  }
  const serialized = JSON.stringify(clean).replace(/--/g, '\\u002d\\u002d')
  return `<!-- eggy-sync-meta: ${serialized} -->`
}

export function parseTier3SyncMetaComment(rawBody: unknown): Tier3SyncMeta | null {
  const text = String(rawBody ?? '').slice(0, 250_000)
  const match = /<!--\s*eggy-sync-meta:\s*(\{[\s\S]*?\})\s*-->/.exec(text)
  if (!match?.[1]) return null
  try {
    const parsed = JSON.parse(match[1]) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return null
    const mainSha = typeof parsed.mainSha === 'string' ? parsed.mainSha.trim() : ''
    if (!VALID_HEX_SHA_RE.test(mainSha)) return null
    const out: Tier3SyncMeta = { mainSha }
    if (typeof parsed.prefixTipSha === 'string' && VALID_HEX_SHA_RE.test(parsed.prefixTipSha.trim())) {
      out.prefixTipSha = parsed.prefixTipSha.trim()
    }
    if (typeof parsed.baseDevSha === 'string' && VALID_HEX_SHA_RE.test(parsed.baseDevSha.trim())) {
      out.baseDevSha = parsed.baseDevSha.trim()
    }
    if (
      typeof parsed.conflictCommitSha === 'string' &&
      VALID_HEX_SHA_RE.test(parsed.conflictCommitSha.trim())
    ) {
      out.conflictCommitSha = parsed.conflictCommitSha.trim()
    }
    if (typeof parsed.tag === 'string' && parsed.tag.trim()) {
      out.tag = parsed.tag.replace(/[\r\n<>]+/g, '').trim().slice(0, 64)
    }
    if (Array.isArray(parsed.remainingCommits)) {
      const shas = parsed.remainingCommits
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter((s) => VALID_HEX_SHA_RE.test(s))
        .slice(0, 200)
      if (shas.length > 0) out.remainingCommits = shas
    }
    return out
  } catch {
    return null
  }
}

export function sanitizeReplayedCommitBody(rawMessage: unknown): string {
  const clean = String(rawMessage ?? '').slice(0, 250_000).replace(/\r\n/g, '\n').trim()
  if (!clean) return 'chore: replay commit'
  const lines = clean.split('\n')
  const subject = lines[0]!.trim() || 'chore: replay commit'
  if (lines.length === 1) return subject

  const keptBody: string[] = []
  let inIssuesBlock = false
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i]!
    const trimmed = line.trim()
    if (/^issues\s*:\s*(?:#\d+)?\s*$/i.test(trimmed)) {
      inIssuesBlock = true
      continue
    }
    if (inIssuesBlock) {
      if (/^[-*]\s/.test(trimmed)) continue
      if (trimmed === '') {
        inIssuesBlock = false
        continue
      }
      inIssuesBlock = false
    }
    if (/^(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#\d+(?:\s*,\s*#\d+)*\s*$/i.test(trimmed)) {
      continue
    }
    if (/^eggy-replayed-commit\s*:\s*[0-9a-f]{40}(?:[0-9a-f]{24})?\s*$/i.test(trimmed)) {
      continue
    }
    if (/^eggy-sync-resolved-zero-diff\s*:\s*\S+\s*$/i.test(trimmed)) {
      continue
    }
    keptBody.push(line)
  }

  const collapsed = keptBody
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return collapsed ? `${subject}\n\n${collapsed}` : subject
}

export function extractReplayedCommitTrailers(rawMessage: unknown): string[] {
  const text = String(rawMessage ?? '').slice(0, 250_000)
  const out: string[] = []
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^eggy-replayed-commit\s*:\s*([0-9a-f]{40}(?:[0-9a-f]{24})?)\s*$/i)
    if (m?.[1]) {
      const sha = m[1].toLowerCase()
      if (!seen.has(sha)) {
        seen.add(sha)
        out.push(sha)
      }
    }
  }
  return out
}

export function hasZeroDiffResolvedTrailer(rawMessage: unknown): boolean {
  const text = String(rawMessage ?? '').slice(0, 250_000)
  return text
    .split(/\r?\n/)
    .some((line) => /^eggy-sync-resolved-zero-diff\s*:\s*true\s*$/i.test(line.trim()))
}

function resolveLocalSyncLedgerPath(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
}): string {
  try {
    const rawPath = options
      .exec('git', ['rev-parse', '--git-path', 'eggy-sync-replayed.json'], {
        cwd: options.repoRoot,
        env: options.env
      })
      .trim()
    if (rawPath) {
      return isAbsolute(rawPath) ? rawPath : join(options.repoRoot, rawPath)
    }
  } catch {
    // Fallback below
  }
  return join(options.repoRoot, '.git', 'eggy-sync-replayed.json')
}

export function readLocalSyncReplayLedger(options: {
  repoRoot: string
  branch: string
  mainSha: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
}): Set<string> {
  const out = new Set<string>()
  const ledgerPath = resolveLocalSyncLedgerPath(options)
  if (!existsSync(ledgerPath)) return out
  try {
    const parsed = JSON.parse(readFileSync(ledgerPath, 'utf8')) as {
      branch?: unknown
      mainSha?: unknown
      completedShas?: unknown
    }
    if (
      parsed &&
      parsed.branch === options.branch &&
      typeof parsed.mainSha === 'string' &&
      parsed.mainSha.toLowerCase() === options.mainSha.toLowerCase() &&
      Array.isArray(parsed.completedShas)
    ) {
      for (const item of parsed.completedShas) {
        if (typeof item === 'string' && VALID_HEX_SHA_RE.test(item.trim())) {
          out.add(item.trim().toLowerCase())
        }
      }
    }
  } catch {
    // Ignore corrupted local ledger
  }
  return out
}

export function recordLocalSyncReplayShas(options: {
  repoRoot: string
  branch: string
  mainSha: string
  shas: ReadonlyArray<string>
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
}): Set<string> {
  const merged = readLocalSyncReplayLedger(options)
  for (const raw of options.shas) {
    const clean = String(raw ?? '').trim().toLowerCase()
    if (VALID_HEX_SHA_RE.test(clean)) merged.add(clean)
  }
  const ledgerPath = resolveLocalSyncLedgerPath(options)
  try {
    writeFileSync(
      ledgerPath,
      `${JSON.stringify(
        {
          branch: options.branch,
          mainSha: options.mainSha.toLowerCase(),
          completedShas: [...merged]
        },
        null,
        2
      )}\n`,
      'utf8'
    )
  } catch {
    // Best-effort local persistence
  }
  return merged
}

function stripHtmlCommentsLinear(raw: unknown): string {
  let current = String(raw ?? '').slice(0, 250_000)
  while (true) {
    const start = current.indexOf('<!--')
    if (start === -1) break
    const endStd = current.indexOf('-->', start + 4)
    const endBang = current.indexOf('--!>', start + 4)
    let endIdx = -1
    let endLen = 0
    if (endStd !== -1 && (endBang === -1 || endStd < endBang)) {
      endIdx = endStd
      endLen = 3
    } else if (endBang !== -1) {
      endIdx = endBang
      endLen = 4
    }
    if (endIdx === -1) {
      current = current.slice(0, start)
      break
    }
    current = current.slice(0, start) + current.slice(endIdx + endLen)
  }
  return current
}

export function extractIssueNumbersFromPrBody(rawBody: unknown): number[] {
  const text = stripHtmlCommentsLinear(rawBody)
  const fromIssuesBlock = new Set<number>()
  let inIssuesBlock = false
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (/^issues\s*:/i.test(trimmed)) {
      inIssuesBlock = true
      for (const m of trimmed.matchAll(/#(\d+)\b/g)) fromIssuesBlock.add(Number(m[1]))
      continue
    }
    if (inIssuesBlock) {
      if (/^(?:commits?|release\s+notes?|summary|---+|##+\s)/i.test(trimmed)) {
        inIssuesBlock = false
        continue
      }
      if (trimmed === '') {
        if (fromIssuesBlock.size > 0) inIssuesBlock = false
        continue
      }
      if (!/^[-*]\s/.test(trimmed)) {
        inIssuesBlock = false
        continue
      }
      for (const m of trimmed.matchAll(/#(\d+)\b/g)) fromIssuesBlock.add(Number(m[1]))
    }
  }
  if (fromIssuesBlock.size > 0) return [...fromIssuesBlock]
  const fromKeywords = new Set<number>()
  for (const m of text.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)\b/gi)) {
    fromKeywords.add(Number(m[1]))
  }
  return [...fromKeywords]
}

const WEB_UI_COMMIT_TYPE_PRECEDENCE: Record<string, number> = {
  feat: 50,
  security: 40,
  fix: 40,
  perf: 35,
  refactor: 30,
  revert: 25,
  docs: 20,
  build: 15,
  ci: 15,
  test: 15,
  style: 10,
  chore: 5
}

export function selectCanonicalWebUiResolvedCommitMessage(
  commits: ReadonlyArray<{
    sha?: string
    message?: string
    author?: { name?: unknown; email?: unknown } | null
  }>
): { message: string; author?: { name?: unknown; email?: unknown } | null } {
  const candidates = commits.filter((c) => {
    const subj = String(c?.message ?? '').split(/\r?\n/)[0]?.trim() ?? ''
    if (!subj) return false
    if (/^chore:\s*sync\s+/i.test(subj)) return false
    if (/^merge\s+(?:branch|pull request|remote-tracking branch)\b/i.test(subj)) return false
    return true
  })
  if (candidates.length === 0) {
    return { message: 'fix: reconcile branch changes', author: null }
  }
  if (candidates.length === 1) {
    return {
      message: sanitizeReplayedCommitBody(candidates[0]!.message),
      author: candidates[0]!.author ?? null
    }
  }
  let best = candidates[0]!
  let bestScore = -1
  const breakingNotes: string[] = []
  const coAuthors = new Set<string>()
  const otherSubjects: string[] = []

  const extractBreaking = (txt: string): string[] => {
    const out: string[] = []
    for (const line of txt.split(/\r?\n/)) {
      const m = line.trim().match(/^BREAKING[ -]CHANGES?\s*:\s*(.+)$/)
      if (m?.[1]) out.push(m[1].trim())
    }
    return out
  }

  for (const c of candidates) {
    const msg = sanitizeReplayedCommitBody(c.message)
    const firstLine = msg.split('\n')[0]!.trim()
    const m = firstLine.match(/^([a-z][a-z0-9-]*)(?:\([^)]+\))?(!)?:\s*(.+)$/)
    const cType = m?.[1]?.toLowerCase() ?? ''
    const cBreaking = extractBreaking(msg)
    const isBreaking = Boolean(m?.[2]) || cBreaking.length > 0
    const score = (isBreaking ? 1000 : 0) + (WEB_UI_COMMIT_TYPE_PRECEDENCE[cType] ?? 1)
    if (score > bestScore) {
      bestScore = score
      best = c
    }
    for (const n of cBreaking) {
      if (!breakingNotes.includes(n)) breakingNotes.push(n)
    }
    for (const line of msg.split('\n')) {
      if (/^co-authored-by:/i.test(line.trim())) coAuthors.add(line.trim())
    }
    const rawName =
      typeof c.author?.name === 'string' ? c.author.name.replace(/[\r\n<>]+/g, ' ').trim() : ''
    const rawEmail =
      typeof c.author?.email === 'string' ? c.author.email.replace(/[\r\n\s<>]+/g, '').trim() : ''
    if (
      rawName &&
      rawEmail &&
      rawEmail.includes('@') &&
      !/^noreply@github\.com$/i.test(rawEmail) &&
      !/\[bot\]/i.test(rawName)
    ) {
      coAuthors.add(`Co-authored-by: ${rawName} <${rawEmail}>`)
    }
  }

  const bestSanitized = sanitizeReplayedCommitBody(best.message)
  const bestSubject = bestSanitized.split('\n')[0]!.trim()
  for (const c of candidates) {
    if (c === best) continue
    const subj = sanitizeReplayedCommitBody(c.message).split('\n')[0]!.trim()
    if (subj && subj !== bestSubject && !otherSubjects.includes(subj)) otherSubjects.push(subj)
  }

  const sections: string[] = [bestSubject]
  if (otherSubjects.length > 0) {
    sections.push(`commits:\n${otherSubjects.map((s) => `- ${s}`).join('\n')}`)
  }
  if (breakingNotes.length > 0) {
    sections.push(breakingNotes.map((n) => `BREAKING CHANGE: ${n}`).join('\n'))
  }
  if (coAuthors.size > 0) {
    sections.push([...coAuthors].join('\n'))
  }
  return { message: sections.join('\n\n'), author: best.author ?? null }
}

function encodeRefPath(ref: string): string {
  return ref
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/')
}

function randomShortNonce(): string {
  const bytes = new Uint8Array(4)
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function buildReplayedMessageWithCoAuthor(
  rawMessage: unknown,
  author?: { name?: unknown; email?: unknown } | null
): string {
  const cleanMsg = sanitizeReplayedCommitBody(rawMessage)
  const rawName =
    typeof author?.name === 'string' ? author.name.replace(/[\r\n<>]+/g, ' ').trim() : ''
  const rawEmail =
    typeof author?.email === 'string' ? author.email.replace(/[\r\n\s<>]+/g, '').trim() : ''
  if (
    !rawName ||
    !rawEmail ||
    !rawEmail.includes('@') ||
    /^noreply@github\.com$/i.test(rawEmail) ||
    /\[bot\]/i.test(rawName)
  ) {
    return cleanMsg
  }
  if (cleanMsg.toLowerCase().includes(rawEmail.toLowerCase())) return cleanMsg
  return `${cleanMsg}\n\nCo-authored-by: ${rawName} <${rawEmail}>`
}

export interface CliLinearSyncPromotionResult {
  status: 'promoted' | 'delegated-sync-dev' | 'delegated-pending' | 'conflict' | 'blocked' | 'failed'
  devSha?: string
  replayedCount?: number
  reason?: string
}

async function patchTargetBranchWithScopedRulesetWindow(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  targetBranch: string
  nextSha: string
  expectedOldSha?: string
  force: boolean
  mainBranch: string
}): Promise<{
  ok: boolean
  status: number
  err: string
  casConflict?: boolean
  unrestoredRulesetIds: number[]
}> {
  const { client, repoPath, targetBranch, nextSha, expectedOldSha, force, mainBranch } = options
  const expectedClean = typeof expectedOldSha === 'string' ? expectedOldSha.trim() : ''

  let cachedRepoNodeId: string | null = null
  const resolveRepoNodeId = async (): Promise<{ id: string; status: number; err: string }> => {
    if (cachedRepoNodeId) return { id: cachedRepoNodeId, status: 200, err: '' }
    const repoRes = await client.request<{ node_id?: unknown }>(repoPath)
    if (repoRes.ok && typeof repoRes.data?.node_id === 'string' && repoRes.data.node_id.trim()) {
      cachedRepoNodeId = repoRes.data.node_id.trim()
      return { id: cachedRepoNodeId, status: 200, err: '' }
    }
    return {
      id: '',
      status: repoRes.status || 500,
      err: repoRes.errorMessage || `Could not resolve repository GraphQL node_id for '${repoPath}'.`
    }
  }

  const performConditionalRefWrite = async (): Promise<{
    ok: boolean
    status: number
    err: string
    casConflict: boolean
  }> => {
    if (typeof client.graphql === 'function' && expectedClean) {
      const nodeRes = await resolveRepoNodeId()
      if (!nodeRes.id) {
        return { ok: false, status: nodeRes.status, err: nodeRes.err, casConflict: false }
      }
      const gqlRes = await client.graphql<{ updateRefs?: { clientMutationId?: unknown } | null }>(
        `mutation($input: UpdateRefsInput!) {
          updateRefs(input: $input) {
            clientMutationId
          }
        }`,
        {
          input: {
            repositoryId: nodeRes.id,
            refUpdates: [
              {
                name: `refs/heads/${targetBranch}`,
                beforeOid: expectedClean,
                afterOid: nextSha,
                force
              }
            ]
          }
        }
      )
      if (gqlRes.ok) {
        return { ok: true, status: 200, err: '', casConflict: false }
      }
      const errText = gqlRes.errorMessage || 'GraphQL updateRefs failed.'
      const isPolicyErr = /rule|protect|permission|forbidden|not authorized|must have admin|bypass/i.test(
        errText
      )
      const isCasMismatch =
        !isPolicyErr &&
        /beforeoid|before_oid|expected|cannot lock ref|reference.*changed|mismatch|stale|unborn|was at/i.test(
          errText
        )
      return {
        ok: false,
        status: isCasMismatch ? 409 : gqlRes.status === 200 ? 422 : gqlRes.status || 422,
        err: errText,
        casConflict: isCasMismatch
      }
    }

    const patchRes = await client.request(
      `${repoPath}/git/refs/heads/${encodeRefPath(targetBranch)}`,
      {
        method: 'PATCH',
        body: {
          sha: nextSha,
          force,
          ...(expectedClean ? { expected_old_oid: expectedClean } : {})
        }
      }
    )
    if (patchRes.ok) return { ok: true, status: patchRes.status, err: '', casConflict: false }
    const isCasMismatch =
      patchRes.status === 409 ||
      /expected_old_oid|beforeoid|mismatch|stale/i.test(patchRes.errorMessage)
    return {
      ok: false,
      status: patchRes.status,
      err: patchRes.errorMessage,
      casConflict: isCasMismatch
    }
  }

  const direct = await performConditionalRefWrite()
  if (direct.ok) {
    return { ok: true, status: direct.status, err: '', unrestoredRulesetIds: [] }
  }
  if (direct.casConflict) {
    return {
      ok: false,
      status: direct.status,
      err: direct.err,
      casConflict: true,
      unrestoredRulesetIds: []
    }
  }

  const recheck = await client.request<{ object?: { sha?: unknown } }>(
    `${repoPath}/git/ref/heads/${encodeRefPath(targetBranch)}`
  )
  if (recheck.ok && String(recheck.data?.object?.sha ?? '').trim() === nextSha) {
    return { ok: true, status: 200, err: '', unrestoredRulesetIds: [] }
  }

  if (targetBranch === mainBranch) {
    return { ok: false, status: direct.status, err: direct.err, unrestoredRulesetIds: [] }
  }

  const listRs = await client.request<Array<{ id?: unknown; name?: unknown; target?: unknown }>>(
    `${repoPath}/rulesets?per_page=100`
  )
  if (!listRs.ok || !Array.isArray(listRs.data)) {
    return {
      ok: false,
      status: listRs.status || direct.status,
      err: listRs.errorMessage || direct.err,
      unrestoredRulesetIds: []
    }
  }

  const expectedNames = new Set([
    `Eggy ${targetBranch} Protection`,
    `eggy-${targetBranch}-governance`,
    ...(targetBranch === 'chore/dependabot' || /^chore\/.*dependabot/i.test(targetBranch)
      ? ['Eggy dependabot Pool Protection']
      : [])
  ])
  const matchedRs = listRs.data.filter(
    (r) =>
      typeof r?.id === 'number' &&
      r?.target !== 'tag' &&
      typeof r?.name === 'string' &&
      expectedNames.has(r.name) &&
      r.name !== `Eggy ${mainBranch} Protection` &&
      r.name !== `eggy-${mainBranch}-governance`
  )
  if (matchedRs.length === 0) {
    return { ok: false, status: direct.status, err: direct.err, unrestoredRulesetIds: [] }
  }

  const snapshots: Array<{ id: number; payload: Record<string, unknown> }> = []
  const unrestoredRulesetIds: number[] = []
  let deferredSignal: NodeJS.Signals | null = null
  const onSigint = (): void => {
    deferredSignal = 'SIGINT'
  }
  const onSigterm = (): void => {
    deferredSignal = 'SIGTERM'
  }
  if (typeof process !== 'undefined' && typeof process.on === 'function') {
    process.on('SIGINT', onSigint)
    process.on('SIGTERM', onSigterm)
  }

  let writeResult: { ok: boolean; status: number; err: string; casConflict: boolean } = {
    ok: false,
    status: direct.status,
    err: direct.err,
    casConflict: false
  }
  try {
    let disableFailed = false
    for (const item of matchedRs) {
      const rsId = item.id as number
      const fullRs = await client.request<Record<string, unknown>>(`${repoPath}/rulesets/${rsId}`)
      if (fullRs.ok && fullRs.data && fullRs.data.enforcement === 'active') {
        const cleanPayload: Record<string, unknown> = {
          name: fullRs.data.name,
          target: fullRs.data.target ?? 'branch',
          enforcement: 'active',
          bypass_actors: Array.isArray(fullRs.data.bypass_actors)
            ? fullRs.data.bypass_actors
            : [],
          conditions: fullRs.data.conditions,
          rules: fullRs.data.rules
        }
        snapshots.push({ id: rsId, payload: cleanPayload })
        const dis = await client.request(`${repoPath}/rulesets/${rsId}`, {
          method: 'PUT',
          body: { ...cleanPayload, enforcement: 'disabled' }
        })
        if (!dis.ok) {
          writeResult = { ok: false, status: dis.status, err: dis.errorMessage, casConflict: false }
          disableFailed = true
          break
        }
      }
    }
    if (!disableFailed) {
      writeResult = await performConditionalRefWrite()
    }
  } finally {
    for (const snap of snapshots) {
      let restoredOk = false
      for (let t = 0; t < 3; t += 1) {
        const restored = await client
          .request(`${repoPath}/rulesets/${snap.id}`, {
            method: 'PUT',
            body: snap.payload
          })
          .catch(() => ({ ok: false }))
        if (restored.ok) {
          restoredOk = true
          break
        }
      }
      if (!restoredOk) {
        unrestoredRulesetIds.push(snap.id)
      }
    }
    if (typeof process !== 'undefined' && typeof process.off === 'function') {
      process.off('SIGINT', onSigint)
      process.off('SIGTERM', onSigterm)
    }
    if (deferredSignal && typeof process !== 'undefined' && typeof process.kill === 'function') {
      process.kill(process.pid, deferredSignal)
    }
  }

  return {
    ok: writeResult.ok,
    status: writeResult.status,
    err: writeResult.ok ? '' : writeResult.err,
    casConflict: writeResult.casConflict,
    unrestoredRulesetIds
  }
}

/**
 * CLI counterpart of Tier-3 Zero-Sync-Commit Linear Promotion for `eggy push` on `chore/sync-<main>-* -> dev`:
 * - Re-mints 1-parent GitHub `Verified` commits above `mainSha` (or 0 commits on 0-diff; or 1 canonical
 *   commit on Web UI 2-parent merge), replays concurrent `dev` drift `(meta.baseDevSha..liveDevSha]`,
 *   performs head-first purple `Merged` reachability update, and falls back to `/sync-dev` App delegation
 *   if a non-Admin organization developer receives HTTP 403 on `/rulesets`.
 */
export async function promoteSyncBranchLinearlyOntoDevCli(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  mainBranch: string
  devBranch: string
  prNumber: number
  prBody: string
  headRef: string
  headSha: string
  pollIntervalMs?: number
  log?: (line: string) => void
}): Promise<CliLinearSyncPromotionResult> {
  const { client, repoPath, mainBranch, devBranch, prNumber, prBody, headRef, headSha } = options
  const log = options.log ?? (() => {})
  const pollMs = options.pollIntervalMs ?? 250

  const mainRefRes = await client.request<{ object?: { sha?: unknown } }>(
    `${repoPath}/git/ref/heads/${encodeRefPath(mainBranch)}`
  )
  const mainSha =
    mainRefRes.ok && typeof mainRefRes.data?.object?.sha === 'string'
      ? mainRefRes.data.object.sha.trim()
      : ''
  if (!mainSha) {
    return { status: 'failed', reason: `Could not resolve '${mainBranch}' SHA.` }
  }

  const readDevSha = async (): Promise<string> => {
    const res = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(devBranch)}`
    )
    return res.ok && typeof res.data?.object?.sha === 'string' ? res.data.object.sha.trim() : ''
  }
  const initialDevSha = await readDevSha()
  if (!initialDevSha) {
    return { status: 'failed', reason: `Could not resolve '${devBranch}' SHA.` }
  }

  const meta = parseTier3SyncMetaComment(prBody)
  type CmpCommit = {
    sha?: unknown
    parents?: Array<{ sha?: unknown }>
    commit?: {
      message?: unknown
      tree?: { sha?: unknown } | null
      author?: { name?: unknown; email?: unknown } | null
    } | null
  }
  const cmpMainToHead = await client.request<{ behind_by?: unknown; commits?: CmpCommit[] }>(
    `${repoPath}/compare/${encodeURIComponent(mainSha)}...${encodeURIComponent(headSha)}`
  )
  if (!cmpMainToHead.ok) {
    return { status: 'failed', reason: cmpMainToHead.errorMessage }
  }
  if (Number(cmpMainToHead.data?.behind_by ?? -1) !== 0) {
    return {
      status: 'blocked',
      reason: `Sync branch '${headRef}' (${headSha.slice(0, 7)}) does not contain latest '${mainBranch}' (${mainSha.slice(0, 7)}).`
    }
  }

  const readCommitTree = async (sha: string): Promise<string> => {
    const res = await client.request<{
      tree?: { sha?: unknown }
      commit?: { tree?: { sha?: unknown } }
    }>(`${repoPath}/git/commits/${encodeURIComponent(sha)}`)
    if (!res.ok || !res.data) return ''
    if (typeof res.data.tree?.sha === 'string' && res.data.tree.sha.trim()) return res.data.tree.sha.trim()
    if (typeof res.data.commit?.tree?.sha === 'string' && res.data.commit.tree.sha.trim()) {
      return res.data.commit.tree.sha.trim()
    }
    return ''
  }

  const mainTree = await readCommitTree(mainSha)
  const headTree = headSha === mainSha ? mainTree : await readCommitTree(headSha)
  const headCommits = Array.isArray(cmpMainToHead.data?.commits) ? cmpMainToHead.data.commits : []

  // Validate replay completion: reject untouched or partially replayed seeds while preserving valid zero-diff resolutions
  const seedSha =
    (meta?.prefixTipSha && VALID_HEX_SHA_RE.test(meta.prefixTipSha) ? meta.prefixTipSha : '') ||
    mainSha
  const expectedPendingShas: string[] = []
  const seenExpected = new Set<string>()
  for (const rawPending of [
    ...(meta?.conflictCommitSha ? [meta.conflictCommitSha] : []),
    ...(meta?.remainingCommits ?? [])
  ]) {
    const clean = String(rawPending ?? '').trim().toLowerCase()
    if (VALID_HEX_SHA_RE.test(clean) && !seenExpected.has(clean)) {
      seenExpected.add(clean)
      expectedPendingShas.push(clean)
    }
  }
  const hasTwoParentMerge = headCommits.some(
    (c) => Array.isArray(c.parents) && c.parents.length > 1
  )
  const recordedTrailers = new Set<string>()
  let sawZeroDiffResolvedMarker = false
  let commitsAfterSeed = 0
  const seedPresentInCommits =
    seedSha !== mainSha &&
    headCommits.some((c) => typeof c?.sha === 'string' && c.sha.trim() === seedSha)
  let pastSeed = !seedPresentInCommits
  for (const entry of headCommits) {
    const entrySha = typeof entry?.sha === 'string' ? entry.sha.trim() : ''
    if (!pastSeed) {
      if (entrySha === seedSha) pastSeed = true
      continue
    }
    commitsAfterSeed += 1
    for (const tSha of extractReplayedCommitTrailers(entry.commit?.message)) {
      recordedTrailers.add(tSha)
    }
    if (hasZeroDiffResolvedTrailer(entry.commit?.message)) {
      sawZeroDiffResolvedMarker = true
    }
  }

  if (headSha === mainSha || headSha === seedSha) {
    if (meta !== null || initialDevSha !== mainSha) {
      return {
        status: 'blocked',
        reason: `Sync branch '${headRef}' is still at its unresolved seed (${headSha.slice(0, 7)}). Run 'eggy sync --resolve' (or resolve conflicts in GitHub Web UI) before promoting onto '${devBranch}'.`
      }
    }
  }

  if (hasTwoParentMerge && meta?.baseDevSha) {
    const baseCmp = await client.request<{ behind_by?: unknown }>(
      `${repoPath}/compare/${encodeURIComponent(meta.baseDevSha)}...${encodeURIComponent(headSha)}`
    )
    if (!baseCmp.ok || Number(baseCmp.data?.behind_by ?? -1) !== 0) {
      return {
        status: 'blocked',
        reason: `Sync branch '${headRef}' merge resolution does not incorporate '${devBranch}' baseline (${meta.baseDevSha.slice(0, 7)}).`
      }
    }
  }

  const isZeroDiffResolution = Boolean(mainTree && headTree && mainTree === headTree)
  if (!hasTwoParentMerge) {
    if (expectedPendingShas.length > 0) {
      const missingTrailers = expectedPendingShas.filter((s) => !recordedTrailers.has(s))
      if (recordedTrailers.size > 0 || isZeroDiffResolution) {
        if (missingTrailers.length > 0 || (isZeroDiffResolution && !sawZeroDiffResolvedMarker)) {
          const nextShort = (missingTrailers[0] || expectedPendingShas[0] || '').slice(0, 7)
          return {
            status: 'blocked',
            reason: `Sync branch '${headRef}' still has ${missingTrailers.length || expectedPendingShas.length} unresolved '${devBranch}' commit(s)${nextShort ? ` (next: ${nextShort})` : ''}. Run 'eggy sync --resolve' to finish replaying all commits before 'eggy push'.`
          }
        }
      } else if (commitsAfterSeed < expectedPendingShas.length) {
        return {
          status: 'blocked',
          reason: `Sync branch '${headRef}' only replayed ${commitsAfterSeed} of ${expectedPendingShas.length} pending '${devBranch}' commit(s). Run 'eggy sync --resolve' before 'eggy push'.`
        }
      }
    } else if (
      isZeroDiffResolution &&
      !sawZeroDiffResolvedMarker &&
      recordedTrailers.size === 0
    ) {
      return {
        status: 'blocked',
        reason: `Sync branch '${headRef}' has zero diff against '${mainBranch}' without replay completion confirmation. Run 'eggy sync --resolve' first.`
      }
    }
  }

  let verifiedSyncTipSha = mainSha
  let replayedCount = 0

  if (headSha === mainSha || isZeroDiffResolution) {
    verifiedSyncTipSha = mainSha
    replayedCount = 0
  } else {
    if (!hasTwoParentMerge && headCommits.length > 0) {
      let curTip = mainSha
      let curTree = mainTree
      for (const entry of headCommits) {
        const entrySha = typeof entry?.sha === 'string' ? entry.sha.trim() : ''
        if (!entrySha) continue
        const entryTree =
          typeof entry.commit?.tree?.sha === 'string' && entry.commit.tree.sha.trim()
            ? entry.commit.tree.sha.trim()
            : await readCommitTree(entrySha)
        if (!entryTree) {
          return { status: 'failed', reason: `Could not resolve tree SHA for ${entrySha.slice(0, 7)}.` }
        }
        if (curTree && entryTree === curTree) continue
        const msg = buildReplayedMessageWithCoAuthor(entry.commit?.message, entry.commit?.author)
        const minted = await client.request<{ sha?: unknown }>(`${repoPath}/git/commits`, {
          method: 'POST',
          body: { message: msg, tree: entryTree, parents: [curTip] }
        })
        if (!minted.ok || typeof minted.data?.sha !== 'string' || !minted.data.sha.trim()) {
          return { status: 'failed', reason: minted.errorMessage }
        }
        curTip = minted.data.sha.trim()
        curTree = entryTree
        replayedCount += 1
      }
      verifiedSyncTipSha = curTip
    } else {
      if (!headTree) {
        return { status: 'failed', reason: `Could not resolve tree SHA for '${headRef}' HEAD.` }
      }
      const refDev = meta?.baseDevSha || initialDevSha
      const devCmp = await client.request<{ commits?: CmpCommit[] }>(
        `${repoPath}/compare/${encodeURIComponent(mainSha)}...${encodeURIComponent(refDev)}`
      )
      const unreleased =
        devCmp.ok && Array.isArray(devCmp.data?.commits)
          ? devCmp.data.commits.map((c) => ({
              sha: typeof c?.sha === 'string' ? c.sha.trim() : '',
              message: typeof c?.commit?.message === 'string' ? c.commit.message : '',
              author: c?.commit?.author ?? null
            }))
          : []
      const picked = selectCanonicalWebUiResolvedCommitMessage(unreleased)
      const msg = buildReplayedMessageWithCoAuthor(picked.message, picked.author)
      const minted = await client.request<{ sha?: unknown }>(`${repoPath}/git/commits`, {
        method: 'POST',
        body: { message: msg, tree: headTree, parents: [mainSha] }
      })
      if (!minted.ok || typeof minted.data?.sha !== 'string' || !minted.data.sha.trim()) {
        return { status: 'failed', reason: minted.errorMessage }
      }
      verifiedSyncTipSha = minted.data.sha.trim()
      replayedCount = 1
    }
  }

  // Head-first purple `Merged` reachability ref update (safe idempotent update before atomic dev CAS)
  if (replayedCount > 0 && headSha !== verifiedSyncTipSha) {
    await client
      .request(`${repoPath}/git/refs/heads/${encodeRefPath(headRef)}`, {
        method: 'PATCH',
        body: { sha: verifiedSyncTipSha, force: true }
      })
      .catch(() => undefined)
    for (let p = 0; p < 3; p += 1) {
      const prCheck = await client.request<{ head?: { sha?: unknown } }>(`${repoPath}/pulls/${prNumber}`)
      if (prCheck.ok && String(prCheck.data?.head?.sha ?? '').trim() === verifiedSyncTipSha) break
      if (pollMs > 0) await new Promise((r) => setTimeout(r, pollMs))
    }
  }

  // Concurrent `dev` drift replay (parent-anchored delta cherry-pick) + atomic CAS ref replacement loop
  let finalDevSha = verifiedSyncTipSha
  let finalReplayedCount = replayedCount
  let patchRes: {
    ok: boolean
    status: number
    err: string
    casConflict?: boolean
    unrestoredRulesetIds: number[]
  } = { ok: false, status: 500, err: 'Atomic dev ref update did not run.', unrestoredRulesetIds: [] }

  for (let casAttempt = 0; casAttempt < 2; casAttempt += 1) {
    const liveDevSha = await readDevSha()
    if (!liveDevSha) {
      return { status: 'failed', reason: `Could not resolve live '${devBranch}' SHA.` }
    }
    finalDevSha = verifiedSyncTipSha
    finalReplayedCount = replayedCount

    if (meta?.baseDevSha && liveDevSha !== meta.baseDevSha) {
      const driftCmp = await client.request<{ ahead_by?: unknown; commits?: CmpCommit[] }>(
        `${repoPath}/compare/${encodeURIComponent(meta.baseDevSha)}...${encodeURIComponent(liveDevSha)}`
      )
      if (!driftCmp.ok) {
        return { status: 'failed', reason: driftCmp.errorMessage }
      }
      const driftCommits = Array.isArray(driftCmp.data?.commits) ? driftCmp.data.commits : []
      if (Number(driftCmp.data?.ahead_by ?? 0) > 0 && driftCommits.length > 0) {
        const scratchBranch = `__eggy-sync-tmp-${Date.now().toString(36)}-${randomShortNonce()}`
        const createdScratch = await client.request(`${repoPath}/git/refs`, {
          method: 'POST',
          body: { ref: `refs/heads/${scratchBranch}`, sha: verifiedSyncTipSha }
        })
        if (!createdScratch.ok) {
          return { status: 'failed', reason: createdScratch.errorMessage }
        }
        let curTip = verifiedSyncTipSha
        let curTree = await readCommitTree(verifiedSyncTipSha)
        try {
          for (const dEntry of driftCommits) {
            const dSha = typeof dEntry?.sha === 'string' ? dEntry.sha.trim() : ''
            if (!dSha) continue
            const dParentSha =
              typeof dEntry?.parents?.[0]?.sha === 'string' ? dEntry.parents[0].sha.trim() : ''
            // Anchor scratchBranch at an ephemeral commit with tree=curTree and parents=[dParentSha] so
            // `merge-base(scratchBranch, dSha) === dParentSha`, applying ONLY dSha's delta without re-merging
            // older already-resolved conflicting ancestry from `meta.baseDevSha`!
            if (dParentSha && curTree) {
              const anchorRes = await client.request<{ sha?: unknown }>(`${repoPath}/git/commits`, {
                method: 'POST',
                body: {
                  message: 'eggy: ephemeral drift cherry-pick anchor',
                  tree: curTree,
                  parents: [dParentSha]
                }
              })
              const anchorSha =
                anchorRes.ok && typeof anchorRes.data?.sha === 'string'
                  ? anchorRes.data.sha.trim()
                  : ''
              if (!anchorSha) {
                return {
                  status: 'failed',
                  reason: anchorRes.errorMessage || `Could not create cherry-pick anchor for ${dSha.slice(0, 7)}.`
                }
              }
              const movedScratch = await client.request(
                `${repoPath}/git/refs/heads/${encodeRefPath(scratchBranch)}`,
                { method: 'PATCH', body: { sha: anchorSha, force: true } }
              )
              if (!movedScratch.ok) {
                return { status: 'failed', reason: movedScratch.errorMessage }
              }
            } else if (curTip !== verifiedSyncTipSha) {
              const movedScratch = await client.request(
                `${repoPath}/git/refs/heads/${encodeRefPath(scratchBranch)}`,
                { method: 'PATCH', body: { sha: curTip, force: true } }
              )
              if (!movedScratch.ok) {
                return { status: 'failed', reason: movedScratch.errorMessage }
              }
            }

            const mergeStep = await client.request<{
              sha?: unknown
              tree?: { sha?: unknown }
              commit?: { tree?: { sha?: unknown } }
            }>(`${repoPath}/merges`, {
              method: 'POST',
              body: {
                base: scratchBranch,
                head: dSha,
                commit_message: 'eggy: replay concurrent dev drift'
              }
            })
            if (mergeStep.status === 204) continue
            if (mergeStep.status === 409) {
              return {
                status: 'conflict',
                reason: `Concurrent commit ${dSha.slice(0, 7)} on '${devBranch}' conflicts with '${headRef}'.`
              }
            }
            if (!mergeStep.ok) return { status: 'failed', reason: mergeStep.errorMessage }
            let mergedTree =
              typeof mergeStep.data?.commit?.tree?.sha === 'string'
                ? mergeStep.data.commit.tree.sha.trim()
                : typeof mergeStep.data?.tree?.sha === 'string'
                  ? mergeStep.data.tree.sha.trim()
                  : ''
            if (!mergedTree && typeof mergeStep.data?.sha === 'string' && mergeStep.data.sha) {
              mergedTree = await readCommitTree(mergeStep.data.sha.trim())
            }
            if (!mergedTree) {
              return { status: 'failed', reason: 'Could not resolve merged tree SHA during drift replay.' }
            }
            if (curTree && mergedTree === curTree) continue
            const dMsg = buildReplayedMessageWithCoAuthor(dEntry.commit?.message, dEntry.commit?.author)
            const minted = await client.request<{ sha?: unknown }>(`${repoPath}/git/commits`, {
              method: 'POST',
              body: { message: dMsg, tree: mergedTree, parents: [curTip] }
            })
            if (!minted.ok || typeof minted.data?.sha !== 'string' || !minted.data.sha.trim()) {
              return { status: 'failed', reason: minted.errorMessage }
            }
            curTip = minted.data.sha.trim()
            curTree = mergedTree
            finalReplayedCount += 1
          }
        } finally {
          await client
            .request(`${repoPath}/git/refs/heads/${encodeRefPath(scratchBranch)}`, { method: 'DELETE' })
            .catch(() => undefined)
        }
        finalDevSha = curTip
      }
    }

    patchRes = await patchTargetBranchWithScopedRulesetWindow({
      client,
      repoPath,
      targetBranch: devBranch,
      nextSha: finalDevSha,
      expectedOldSha: liveDevSha,
      force: true,
      mainBranch
    })

    if (patchRes.unrestoredRulesetIds.length > 0) {
      return {
        status: 'failed',
        ...(patchRes.ok ? { devSha: finalDevSha } : {}),
        reason: `CRITICAL: '${devBranch}' ref ${patchRes.ok ? `was updated to ${finalDevSha.slice(0, 7)}` : 'update failed'}, AND failed to restore Eggy ruleset ID(s) [${patchRes.unrestoredRulesetIds.join(', ')}] after 3 retries. Run 'eggy sync' immediately or re-enable the ruleset(s) in GitHub Settings -> Rules -> Rulesets.`
      }
    }

    if (patchRes.ok) break
    if (patchRes.casConflict && casAttempt === 0) {
      log(
        `Concurrent update detected on '${devBranch}' during atomic CAS update; retrying drift replay once...`
      )
      continue
    }
    break
  }

  replayedCount = finalReplayedCount

  if (!patchRes.ok) {
    if (patchRes.casConflict) {
      return {
        status: 'failed',
        reason: `Concurrent update detected on '${devBranch}' during atomic CAS update (${patchRes.err}). Re-run 'eggy push' to retry safely.`
      }
    }
    // Non-Admin Organization Member fallback: delegate linear promotion to Eggy GitHub App / OIDC `/sync-dev`
    if (patchRes.status === 403 || patchRes.status === 422) {
      log(
        `Direct ref update on '${devBranch}' requires elevated ruleset permission (HTTP ${patchRes.status}); delegating linear promotion to Eggy App via '/sync-dev' on PR #${prNumber}...`
      )
      const commentRes = await client.request(`${repoPath}/issues/${prNumber}/comments`, {
        method: 'POST',
        body: { body: '/sync-dev' }
      })
      if (commentRes.ok) {
        const maxPolls = pollMs >= 200 ? 12 : 3
        for (let p = 0; p < maxPolls; p += 1) {
          if (pollMs > 0) await new Promise((r) => setTimeout(r, Math.min(pollMs * 4, 2_000)))
          const prCheck = await client.request<{ state?: unknown; merged?: unknown }>(
            `${repoPath}/pulls/${prNumber}`
          )
          if (!prCheck.ok) continue
          if (prCheck.data?.merged === true) {
            const nowDevSha = await readDevSha()
            return {
              status: 'delegated-sync-dev',
              devSha: nowDevSha || finalDevSha,
              replayedCount
            }
          }
          if (prCheck.data?.state === 'closed') {
            const nowDevSha = await readDevSha()
            let mainReachedDev = Boolean(nowDevSha && nowDevSha === mainSha)
            if (!mainReachedDev && nowDevSha) {
              const verifyCmp = await client.request<{ behind_by?: unknown }>(
                `${repoPath}/compare/${encodeURIComponent(mainSha)}...${encodeURIComponent(nowDevSha)}`
              )
              mainReachedDev = verifyCmp.ok && Number(verifyCmp.data?.behind_by ?? -1) === 0
            }
            if (mainReachedDev && nowDevSha) {
              return {
                status: 'delegated-sync-dev',
                devSha: nowDevSha,
                replayedCount
              }
            }
            return {
              status: 'failed',
              reason: `Pull Request #${prNumber} was closed without promoting '${mainBranch}' into '${devBranch}'.`
            }
          }
        }
        return {
          status: 'delegated-pending',
          reason: `Posted '/sync-dev' on Pull Request #${prNumber}; Eggy GitHub App promotion onto '${devBranch}' has not completed yet.`
        }
      }
    }
    return { status: 'failed', reason: patchRes.err }
  }

  // Wait briefly for GitHub reachability auto-merge; close PR explicitly if still open (e.g. 0-diff alignment)
  let prStillOpen = true
  for (let p = 0; p < (replayedCount > 0 ? 3 : 1); p += 1) {
    const prCheck = await client.request<{ state?: unknown; merged?: unknown }>(
      `${repoPath}/pulls/${prNumber}`
    )
    if (prCheck.ok && (prCheck.data?.merged === true || prCheck.data?.state === 'closed')) {
      prStillOpen = false
      break
    }
    if (replayedCount > 0 && pollMs > 0 && p < 2) {
      await new Promise((r) => setTimeout(r, pollMs))
    }
  }
  if (prStillOpen) {
    await client
      .request(`${repoPath}/pulls/${prNumber}`, { method: 'PATCH', body: { state: 'closed' } })
      .catch(() => undefined)
  }

  for (const issueNum of extractIssueNumbersFromPrBody(prBody)) {
    await client
      .request(`${repoPath}/issues/${issueNum}`, {
        method: 'PATCH',
        body: { state: 'closed', state_reason: 'completed' }
      })
      .catch(() => undefined)
  }

  return { status: 'promoted', devSha: finalDevSha, replayedCount }
}
