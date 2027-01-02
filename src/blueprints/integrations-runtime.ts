/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
const GIT_ENV_SEMVER_PART =
  '(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)(?:-(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)(?:\\.(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?'
const GIT_ENV_SEMVER_EXACT_RE = new RegExp(`^v?(${GIT_ENV_SEMVER_PART})$`, 'i')
const GIT_ENV_STAGE_BRANCH_RE = new RegExp(`^(?:release|hotfix)\\/v?(${GIT_ENV_SEMVER_PART})$`, 'i')
const GIT_ENV_RELEASE_SUBJECT_RE = new RegExp(
  `^release:\\s+v(${GIT_ENV_SEMVER_PART})(?:\\s*\\(#\\d+\\))?$`,
  'i'
)

export function resolveSemverFromGitEnvironment(
  envLike: Record<string, string | undefined> = process.env,
  explicitAppVersion?: string | null
): string {
  const candidates = [explicitAppVersion, envLike.APP_VERSION, envLike.NEXT_PUBLIC_APP_VERSION]
  for (const raw of candidates) {
    const cleaned = String(raw ?? '').trim().replace(/^v/i, '')
    if (
      cleaned &&
      cleaned !== '0.0.1' &&
      cleaned !== '0.0.0-development' &&
      GIT_ENV_SEMVER_EXACT_RE.test(cleaned)
    ) {
      return cleaned
    }
  }
  const branchRef = String(
    envLike.VERCEL_GIT_COMMIT_REF ?? envLike.GITHUB_REF_NAME ?? envLike.COOLIFY_BRANCH ?? ''
  ).trim()
  const branchMatch = GIT_ENV_STAGE_BRANCH_RE.exec(branchRef)
  if (branchMatch?.[1]) return branchMatch[1]

  const rawMsg = String(
    envLike.VERCEL_GIT_COMMIT_MESSAGE ?? envLike.NEXT_PUBLIC_VERCEL_GIT_COMMIT_MESSAGE ?? ''
  )
  const subject = rawMsg.split(/\r?\n/, 1)[0]?.trim() || ''
  const subjectMatch = GIT_ENV_RELEASE_SUBJECT_RE.exec(subject)
  if (subjectMatch?.[1]) return subjectMatch[1]

  const baked = String(envLike.EGGY_BUILD_RELEASE_VERSION ?? '').trim().replace(/^v/i, '')
  if (baked && GIT_ENV_SEMVER_EXACT_RE.test(baked)) return baked

  const fallback = String(
    explicitAppVersion ?? envLike.APP_VERSION ?? envLike.NEXT_PUBLIC_APP_VERSION ?? '0.0.1'
  )
    .trim()
    .replace(/^v/i, '')
  return fallback || '0.0.1'
}

export function buildIntegrationsBlueprintTs(): string {
  return `/**
 * Eggy World-Class Zero-Dependency 3rd-Party Integrations Blueprint (Node 24+).
 *
 * Copy or import individual functions into your backend/server package:
 *  1. Sentry Envelope v7 + Zero-PII scrubber (sendDefaultPii: false) + W3C traceparent
 *  2. Cloudflare Turnstile (Unlimited Free Anti-Bot)
 *  3. Resend Outbound (Idempotency-Key) + Svix Inbound Constant-Time HMAC
 *  4. PostHog Privacy-First Server Analytics ($ip: null, 1M events/mo Free)
 *  5. Polar.sh Standard Webhooks (Merchant of Record) & Stripe HMAC Verifiers
 *  6. Cloudflare R2 (Zero Egress) Pure-Crypto AWS Signature V4 Presigned URL Generator
 *  7. Better Stack Uptime /api/health Probe Handler
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, randomInt, sign as cryptoSign, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'

export function scrubSecretsAndPii(raw: unknown, maxChars = 1024): string {
  const redacted = String(raw ?? '')
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_KEY]')
    .replace(/\\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk_(?:live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9+/=_-]{16,}|re_[A-Za-z0-9_]{16,}|EAA[A-Za-z0-9]{16,})\\b/g, '[REDACTED_SECRET]')
    .replace(/\\/bot\\d{5,20}:[A-Za-z0-9_-]{16,}\\b/g, '/bot[REDACTED]')
    .replace(/\\bBearer\\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\\bBasic\\s+[A-Za-z0-9+/=]{12,}/gi, 'Basic [REDACTED]')
    .replace(/([?&](?:token|access_token|input_token|code|key|userkey|passkey|secret|password|signature)=)[^&\\s"'<>]+/gi, '$1[REDACTED]')
  return redacted.length > maxChars ? \`\${redacted.slice(0, maxChars)}…\` : redacted
}

export function resolveW3CTraceparent(incoming?: string | null): {
  traceId: string
  spanId: string
  traceparent: string
} {
  const match = (incoming || '').trim().match(/^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i)
  const traceId =
    match?.[1] && match[1] !== '0'.repeat(32)
      ? match[1].toLowerCase()
      : randomBytes(16).toString('hex')
  const spanId = randomBytes(8).toString('hex')
  return { traceId, spanId, traceparent: \`00-\${traceId}-\${spanId}-01\` }
}

function trimTrailingChar(value: string, ch: string): string {
  let end = value.length
  while (end > 0 && value[end - 1] === ch) end -= 1
  return value.slice(0, end)
}

export async function captureSentryException(
  err: unknown,
  context: { route?: string; traceparent?: string | null; env?: NodeJS.ProcessEnv } = {}
): Promise<boolean> {
  const env = context.env ?? process.env
  const rawDsn = (env.SENTRY_DSN || '').trim()
  if (!rawDsn) return false
  const parsed = validateSafeOutboundHttpsUrl(rawDsn, { allowCredentials: true })
  if (!parsed) return false
  const publicKey = parsed.username
  const projectId = parsed.pathname.split('/').filter(Boolean).pop()
  if (
    !publicKey ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(publicKey) ||
    !projectId ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(projectId)
  ) {
    return false
  }

  const trace = resolveW3CTraceparent(context.traceparent)
  const eventId = randomBytes(16).toString('hex')
  const now = new Date().toISOString()
  const message = scrubSecretsAndPii(err instanceof Error ? err.message : err)
  const envelope = [
    JSON.stringify({ event_id: eventId, sent_at: now, trace: { trace_id: trace.traceId, public_key: publicKey } }),
    JSON.stringify({ type: 'event', content_type: 'application/json' }),
    JSON.stringify({
      event_id: eventId,
      timestamp: now,
      platform: 'node',
      level: 'error',
      environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV || 'development',
      transaction: context.route || 'server',
      contexts: { trace: { trace_id: trace.traceId, span_id: trace.spanId } },
      exception: { values: [{ type: err instanceof Error ? err.name : 'Error', value: message }] },
    }),
  ].join('\\n') + '\\n'

  const res = await fetch(\`\${parsed.protocol}//\${parsed.host}/api/\${projectId}/envelope/\`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': \`Sentry sentry_version=7, sentry_client=eggy-blueprint/1.0, sentry_key=\${publicKey}\`,
    },
    body: envelope,
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  })
  return res.ok
}

export async function verifyTurnstileChallenge(
  token: string | null | undefined,
  remoteIp?: string,
  expectedAction?: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  const secret = (env.TURNSTILE_SECRET_KEY || '').trim()
  if (!secret) {
    const nodeEnv = (env.NODE_ENV || '').trim().toLowerCase()
    // Standby in local dev/test, strictly fail-closed in production so missing keys never bypass anti-bot protection
    return nodeEnv !== 'production'
  }
  if (!token?.trim()) return false
  const body = new URLSearchParams({ secret, response: token.trim(), ...(remoteIp ? { remoteip: remoteIp } : {}) })
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  })
  if (!res.ok) return false
  const data = (await res.json()) as { success?: boolean; action?: string }
  if (!data.success) return false
  if (expectedAction && data.action !== expectedAction) return false
  return true
}

export async function trackPostHogZeroPiiEvent(
  distinctId: string,
  event: string,
  properties: Record<string, string | number | boolean> = {},
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  const apiKey = (env.POSTHOG_PROJECT_API_KEY || '').trim()
  if (!apiKey) return false
  const parsedHost = validateSafeOutboundHttpsUrl(env.POSTHOG_HOST || 'https://us.i.posthog.com')
  if (!parsedHost) return false
  const host = \`\${parsedHost.origin}\${trimTrailingChar(parsedHost.pathname, '/')}\`
  const hashedActor = createHash('sha256').update(distinctId).digest('hex').slice(0, 32)
  const res = await fetch(\`\${host}/capture/\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      distinct_id: hashedActor,
      event,
      properties: { ...properties, $ip: null, $process_person_profile: false },
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(4_000),
  })
  return res.ok
}

export function verifyStandardWebhookHmac(params: {
  rawBody: string
  webhookId: string | null
  webhookTimestamp: string | null
  webhookSignature: string | null
  secret: string
}): boolean {
  const { rawBody, webhookId, webhookTimestamp, webhookSignature, secret } = params
  if (!webhookId || !webhookTimestamp || !webhookSignature || !secret) return false
  const ts = Number(webhookTimestamp)
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) return false
  const key = secret.startsWith('whsec_')
    ? Buffer.from(secret.slice('whsec_'.length), 'base64')
    : Buffer.from(secret, 'utf8')
  const expected = Buffer.from(
    createHmac('sha256', key).update(\`\${webhookId}.\${webhookTimestamp}.\${rawBody}\`, 'utf8').digest('base64'),
    'utf8'
  )
  return webhookSignature
    .split(/\\s+/)
    .filter((s) => s.startsWith('v1,'))
    .some((s) => {
      const cand = Buffer.from(s.slice(3), 'utf8')
      return cand.length === expected.length && timingSafeEqual(cand, expected)
    })
}

export function presignCloudflareR2Url(params: {
  method: 'GET' | 'PUT'
  objectKey: string
  expiresInSeconds?: number
  env?: NodeJS.ProcessEnv
}): string {
  const env = params.env ?? process.env
  const accountId = (env.R2_ACCOUNT_ID || '').trim()
  const accessKeyId = (env.R2_ACCESS_KEY_ID || '').trim()
  const secretKey = (env.R2_SECRET_ACCESS_KEY || '').trim()
  const bucket = (env.R2_BUCKET_NAME || '').trim()
  const cleanKey = params.objectKey.replace(/^\\/+/, '')
  if (!accountId || !accessKeyId || !secretKey || !bucket || !cleanKey || cleanKey.includes('..')) {
    throw new Error('Invalid Cloudflare R2 configuration or object key.')
  }
  const enc = (s: string) =>
    encodeURIComponent(s).replace(/[!'()*]/g, (c) => \`%\${c.charCodeAt(0).toString(16).toUpperCase()}\`)
  const iso = new Date().toISOString().replace(/[:-]|\\.\\d{3}/g, '')
  const date = iso.slice(0, 8)
  const host = \`\${accountId}.r2.cloudflarestorage.com\`
  const uri = \`/\${enc(bucket)}/\${cleanKey.split('/').map(enc).join('/')}\`
  const scope = \`\${date}/auto/s3/aws4_request\`
  const qs = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', \`\${accessKeyId}/\${scope}\`],
    ['X-Amz-Date', iso],
    ['X-Amz-Expires', String(Math.min(3600, Math.max(60, params.expiresInSeconds ?? 900)))],
    ['X-Amz-SignedHeaders', 'host'],
  ]
    .map(([k, v]) => \`\${enc(k!)}=\${enc(v!)}\`)
    .join('&')
  const canonical = [params.method, uri, qs, \`host:\${host}\\n\`, 'host', 'UNSIGNED-PAYLOAD'].join('\\n')
  const toSign = ['AWS4-HMAC-SHA256', iso, scope, createHash('sha256').update(canonical).digest('hex')].join('\\n')
  const hmac = (k: Buffer | string, d: string) => createHmac('sha256', k).update(d, 'utf8').digest()
  const signingKey = hmac(hmac(hmac(hmac(\`AWS4\${secretKey}\`, date), 'auto'), 's3'), 'aws4_request')
  const sig = createHmac('sha256', signingKey).update(toSign, 'utf8').digest('hex')
  return \`https://\${host}\${uri}?\${qs}&X-Amz-Signature=\${sig}\`
}

const inMemoryRateLimitBuckets = new Map<string, number[]>()
const MAX_IN_MEMORY_RATE_LIMIT_KEYS = 4096

function checkInMemorySlidingWindowFallback(params: {
  key: string
  limit: number
  windowSeconds: number
}): { allowed: boolean; remaining: number } {
  const nowMs = Date.now()
  const cutoffMs = nowMs - Math.max(1, params.windowSeconds) * 1000
  const safeLimit = Math.max(1, params.limit)
  const hashedKey = createHash('sha256')
    .update(String(params.key || 'anon'))
    .digest('hex')
    .slice(0, 32)
  const recent = (inMemoryRateLimitBuckets.get(hashedKey) ?? []).filter(
    (ts) => ts > cutoffMs
  )
  if (recent.length >= safeLimit) {
    inMemoryRateLimitBuckets.set(hashedKey, recent)
    return { allowed: false, remaining: 0 }
  }
  if (
    !inMemoryRateLimitBuckets.has(hashedKey) &&
    inMemoryRateLimitBuckets.size >= MAX_IN_MEMORY_RATE_LIMIT_KEYS
  ) {
    const oldestKey = inMemoryRateLimitBuckets.keys().next().value
    if (oldestKey !== undefined) {
      inMemoryRateLimitBuckets.delete(oldestKey)
    }
  }
  recent.push(nowMs)
  inMemoryRateLimitBuckets.set(hashedKey, recent)
  return {
    allowed: true,
    remaining: Math.max(0, safeLimit - recent.length),
  }
}

export async function checkUpstashSlidingWindowRateLimit(params: {
  key: string
  limit: number
  windowSeconds: number
  env?: NodeJS.ProcessEnv
}): Promise<{ allowed: boolean; remaining: number }> {
  const env = params.env ?? process.env
  const baseUrl = (env.UPSTASH_REDIS_REST_URL || '').trim()
  const token = (env.UPSTASH_REDIS_REST_TOKEN || '').trim()
  const parsedBase = validateSafeOutboundHttpsUrl(baseUrl)
  if (!parsedBase || !token) {
    return checkInMemorySlidingWindowFallback(params)
  }
  const safeBaseUrl = \`\${parsedBase.origin}\${trimTrailingChar(parsedBase.pathname, '/')}\`
  const bucket = Math.floor(Date.now() / 1000 / Math.max(1, params.windowSeconds))
  const redisKey = \`rl:\${params.key}:\${bucket}\`
  try {
    const res = await fetch(\`\${safeBaseUrl}/pipeline\`, {
      method: 'POST',
      headers: {
        Authorization: \`Bearer \${token}\`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['EXPIRE', redisKey, Math.max(1, params.windowSeconds)],
      ]),
      redirect: 'error',
      signal: AbortSignal.timeout(3_500),
    })
    if (!res.ok) return checkInMemorySlidingWindowFallback(params)
    const data = (await res.json()) as Array<{ result?: number }>
    const count = Number(data?.[0]?.result ?? 1)
    return {
      allowed: count <= params.limit,
      remaining: Math.max(0, params.limit - count),
    }
  } catch {
    return checkInMemorySlidingWindowFallback(params)
  }
}

export function resolveServerlessPostgresProvider(env: NodeJS.ProcessEnv = process.env): {
  provider: 'supabase' | 'neon' | 'custom' | 'none'
  pooledConfigured: boolean
  directConfigured: boolean
} {
  const dbUrl = (env.DATABASE_URL || '').trim()
  const directUrl = (env.DIRECT_URL || '').trim()
  if (!dbUrl || dbUrl.includes('[PROJECT-REF]') || dbUrl.includes('[ENDPOINT]')) {
    return { provider: 'none', pooledConfigured: false, directConfigured: false }
  }
  if (dbUrl.includes('neon.tech')) {
    return {
      provider: 'neon',
      pooledConfigured: dbUrl.includes('-pooler.'),
      directConfigured: Boolean(directUrl && !directUrl.includes('[ENDPOINT]')),
    }
  }
  if (dbUrl.includes('supabase.com') || dbUrl.includes('supabase.co')) {
    return {
      provider: 'supabase',
      pooledConfigured: dbUrl.includes(':6543') || dbUrl.includes('pgbouncer=true'),
      directConfigured: Boolean(directUrl && !directUrl.includes('[PROJECT-REF]')),
    }
  }
  return { provider: 'custom', pooledConfigured: true, directConfigured: Boolean(directUrl) }
}

export async function reportNestJsObserveDiagnosticSpan(params: {
  route: string
  method: string
  statusCode: number
  durationMs: number
  traceparent?: string | null
  diModulesCount?: number
  env?: NodeJS.ProcessEnv
}): Promise<boolean> {
  const env = params.env ?? process.env
  if ((env.NESTJS_OBSERVE_ENABLED || '').trim().toLowerCase() !== 'true') {
    return false
  }
  const trace = resolveW3CTraceparent(params.traceparent)
  const otlpEndpoint = (env.OTEL_EXPORTER_OTLP_ENDPOINT || '').trim()
  if (!otlpEndpoint) return true
  const parsedOtlp = validateSafeOutboundHttpsUrl(otlpEndpoint)
  if (!parsedOtlp) return false
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    traceparent: trace.traceparent,
  }
  const apiKey = (env.NESTJS_DEVTOOLS_API_KEY || '').trim()
  if (apiKey) {
    headers['X-NestJS-Devtools-Token'] = apiKey
  }
  const res = await fetch(parsedOtlp.toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source: 'nestjs-observe',
      traceId: trace.traceId,
      spanId: trace.spanId,
      route: scrubSecretsAndPii(params.route, 256),
      method: params.method.toUpperCase(),
      statusCode: params.statusCode,
      durationMs: Math.max(0, Math.round(params.durationMs)),
      diModulesCount: params.diModulesCount ?? null,
      slow: params.durationMs >= Number(env.NESTJS_OBSERVE_SLOW_THRESHOLD_MS || 250),
      recordedAt: new Date().toISOString(),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(4_000),
  })
  return res.ok
}

/**
 * Official Google Gemini Interactions API v1 (GA).
 * SDK alternative: \`@google/genai\` >= 3.5.0 (\`new GoogleGenAI({}).interactions.create({ model: 'gemini-4-hydrogen', input })\`).
 * Never use deprecated \`@google/generative-ai\` or \`gemini-2.x\` / \`gemini-1.5\` models.
 */
export async function createGeminiInteraction(params: {
  input: string
  model?: string
  systemInstruction?: string
  previousInteractionId?: string
  env?: NodeJS.ProcessEnv
}): Promise<{ id: string; outputText: string }> {
  const env = params.env ?? process.env
  const apiKey = (env.GEMINI_API_KEY || '').trim()
  if (!apiKey) throw new Error('Missing GEMINI_API_KEY.')
  const model = (params.model || env.GEMINI_MODEL || 'gemini-4-hydrogen').trim()
  const res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      input: params.input,
      ...(params.systemInstruction ? { system_instruction: params.systemInstruction } : {}),
      ...(params.previousInteractionId
        ? { previous_interaction_id: params.previousInteractionId }
        : {}),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(\`Gemini Interactions API error (HTTP \${res.status}).\`)
  const data = (await res.json()) as {
    id?: string
    output_text?: string
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>
  }
  const textFromSteps = (data.steps ?? [])
    .filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text!)
    .join('')
  return {
    id: data.id || '',
    outputText: data.output_text ?? textFromSteps,
  }
}

export async function createClaudeMessage(params: {
  prompt: string
  model?: string
  maxTokens?: number
  system?: string
  env?: NodeJS.ProcessEnv
}): Promise<string> {
  const env = params.env ?? process.env
  const apiKey = (env.ANTHROPIC_API_KEY || '').trim()
  if (!apiKey) throw new Error('Missing ANTHROPIC_API_KEY.')
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: (params.model || env.ANTHROPIC_MODEL || 'claude-sonnet-4-6').trim(),
      max_tokens: params.maxTokens ?? 1024,
      ...(params.system ? { system: params.system } : {}),
      messages: [{ role: 'user', content: params.prompt }],
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(\`Anthropic Claude API error (HTTP \${res.status}).\`)
  const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> }
  return (data.content ?? [])
    .filter((c) => c.type === 'text' && c.text)
    .map((c) => c.text!)
    .join('')
}

export async function createOpenAiResponse(params: {
  input: string
  model?: string
  instructions?: string
  env?: NodeJS.ProcessEnv
}): Promise<string> {
  const env = params.env ?? process.env
  const apiKey = (env.OPENAI_API_KEY || '').trim()
  if (!apiKey) throw new Error('Missing OPENAI_API_KEY.')
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: \`Bearer \${apiKey}\`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: (params.model || env.OPENAI_MODEL || 'gpt-4.1-mini').trim(),
      input: params.input,
      ...(params.instructions ? { instructions: params.instructions } : {}),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(\`OpenAI Responses API error (HTTP \${res.status}).\`)
  const data = (await res.json()) as {
    output_text?: string
    output?: Array<{ content?: Array<{ text?: string }> }>
  }
  return (
    data.output_text ||
    (data.output ?? [])
      .flatMap((o) => o.content ?? [])
      .map((c) => c.text || '')
      .join('')
  )
}

export function verifySlackRequestSignature(params: {
  rawBody: string
  timestampHeader: string | null
  signatureHeader: string | null
  signingSecret: string
}): boolean {
  const { rawBody, timestampHeader, signatureHeader, signingSecret } = params
  if (!timestampHeader || !signatureHeader || !signingSecret) return false
  const ts = Number(timestampHeader)
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) return false
  const expected = Buffer.from(
    \`v0=\${createHmac('sha256', signingSecret).update(\`v0:\${timestampHeader}:\${rawBody}\`, 'utf8').digest('hex')}\`,
    'utf8'
  )
  const provided = Buffer.from(signatureHeader.trim(), 'utf8')
  return provided.length === expected.length && timingSafeEqual(provided, expected)
}

export async function sendSlackNotification(
  text: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  const parsedWebhook = validateSafeOutboundHttpsUrl(env.SLACK_WEBHOOK_URL || '')
  if (!parsedWebhook) return false
  const res = await fetch(parsedWebhook.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: scrubSecretsAndPii(text, 2000) }),
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  })
  return res.ok
}

export async function sendDiscordNotification(
  content: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  const parsedWebhook = validateSafeOutboundHttpsUrl(env.DISCORD_WEBHOOK_URL || '')
  if (!parsedWebhook) return false
  const res = await fetch(parsedWebhook.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: scrubSecretsAndPii(content, 1900) }),
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  })
  return res.ok
}

export async function createLinearIssue(params: {
  title: string
  description?: string
  teamId: string
  env?: NodeJS.ProcessEnv
}): Promise<string | null> {
  const apiKey = (params.env ?? process.env).LINEAR_API_KEY?.trim() || ''
  if (!apiKey) return null
  const res = await fetch('https://api.linear.app/graphql', {
    method: 'POST',
    headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query:
        'mutation CreateIssue($input: IssueCreateInput!) { issueCreate(input: $input) { issue { id identifier url } } }',
      variables: {
        input: {
          teamId: params.teamId,
          title: params.title,
          description: params.description || '',
        },
      },
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  })
  if (!res.ok) return null
  const json = (await res.json()) as {
    data?: { issueCreate?: { issue?: { url?: string; identifier?: string } } }
  }
  return json.data?.issueCreate?.issue?.url ?? json.data?.issueCreate?.issue?.identifier ?? null
}

export type BlueprintSocialProviderId =
  | 'google'
  | 'apple'
  | 'microsoft'
  | 'meta'
  | 'github'
  | 'gitlab'
  | 'bitbucket'
  | 'linkedin'
  | 'slack'
  | 'discord'
  | 'x'
  | 'amazon'
  | 'figma'
  | 'vercel'

export const OFFICIAL_SOCIAL_OAUTH_CONSOLE_URLS: Record<BlueprintSocialProviderId, string> = {
  google: 'https://console.cloud.google.com/apis/credentials',
  apple: 'https://developer.apple.com/account/resources/identifiers/list/serviceId',
  microsoft: 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
  meta: 'https://developers.facebook.com/apps/',
  github: 'https://github.com/settings/developers',
  gitlab: 'https://gitlab.com/-/user_settings/applications',
  bitbucket: 'https://support.atlassian.com/bitbucket-cloud/docs/use-oauth-on-bitbucket-cloud/',
  linkedin: 'https://www.linkedin.com/developers/apps',
  slack: 'https://api.slack.com/apps',
  discord: 'https://discord.com/developers/applications',
  x: 'https://developer.x.com/en/portal/dashboard',
  amazon: 'https://developer.amazon.com/loginwithamazon/console/site/lwa/overview.html',
  figma: 'https://www.figma.com/developers/apps',
  vercel: 'https://vercel.com/dashboard',
}

export function resolveZeroTouchOAuthCallbackUrl(
  requestOrigin: string,
  providerId: BlueprintSocialProviderId,
  configuredRedirectUri?: string | null
): string {
  const cleanOrigin = requestOrigin.trim().replace(/\\/+$/, '')
  const autoCallback = \`\${cleanOrigin}/auth/\${providerId}/callback\`
  const explicit = (configuredRedirectUri || '').trim()
  if (!explicit) return autoCallback
  const isHttpsProdOrigin =
    cleanOrigin.startsWith('https://') &&
    !cleanOrigin.includes('localhost') &&
    !cleanOrigin.includes('127.0.0.1')
  if (
    isHttpsProdOrigin &&
    /^http:\\/\\/(?:localhost|127\\.0\\.0\\.1)(?::\\d+)?\\//i.test(explicit)
  ) {
    return autoCallback
  }
  return explicit
}

const appleEs256JwtCache = new Map<string, { jwt: string; refreshAfterSec: number }>()

export function synthesizeAppleEs256ClientSecretJwt(params: {
  clientId: string
  teamId: string
  keyId: string
  privateKeyPem: string
}): string {
  const nowSec = Math.floor(Date.now() / 1000)
  const cacheKey = \`\${params.clientId}:\${params.teamId}:\${params.keyId}\`
  const cached = appleEs256JwtCache.get(cacheKey)
  if (cached && nowSec < cached.refreshAfterSec) return cached.jwt
  const priv = createPrivateKey({ key: params.privateKeyPem, format: 'pem' })
  const header = Buffer.from(
    JSON.stringify({ alg: 'ES256', kid: params.keyId, typ: 'JWT' }),
    'utf8'
  ).toString('base64url')
  const payload = Buffer.from(
    JSON.stringify({
      iss: params.teamId,
      iat: nowSec,
      exp: nowSec + 86_400 * 30,
      aud: 'https://appleid.apple.com',
      sub: params.clientId,
    }),
    'utf8'
  ).toString('base64url')
  const signingInput = \`\${header}.\${payload}\`
  const sig = cryptoSign('sha256', Buffer.from(signingInput, 'utf8'), {
    key: priv,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url')
  const jwt = \`\${signingInput}.\${sig}\`
  appleEs256JwtCache.set(cacheKey, { jwt, refreshAfterSec: nowSec + 86_400 * 25 })
  return jwt
}

export function generateOAuthPkceChallengePair(): {
  state: string
  nonce: string
  codeVerifier: string
  codeChallenge: string
} {
  const state = randomBytes(24).toString('base64url')
  const nonce = randomBytes(18).toString('base64url')
  const codeVerifier = randomBytes(32).toString('base64url')
  const codeChallenge = createHash('sha256').update(codeVerifier, 'utf8').digest('base64url')
  return { state, nonce, codeVerifier, codeChallenge }
}

export interface SignedOAuthPkceStatePayload {
  state: string
  nonce: string
  codeVerifier: string
  provider: BlueprintSocialProviderId
  intent: 'login' | 'link'
  linkUserId?: string | null
  next: string
  exp: number
}

export function signOAuthPkceStateCookie(
  payload: SignedOAuthPkceStatePayload,
  authSecret: string
): string {
  if (authSecret.trim().length < 32) {
    throw new Error('AUTH_SECRET must be at least 32 characters.')
  }
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const mac = createHmac('sha256', authSecret).update(\`oauth-state:\${body}\`).digest('base64url')
  return \`\${body}.\${mac}\`
}

export function verifyOAuthPkceStateCookie(params: {
  cookieValue: string
  expectedState: string
  expectedProvider: BlueprintSocialProviderId
  authSecret: string
}): SignedOAuthPkceStatePayload | null {
  if (params.authSecret.trim().length < 32) return null
  const dot = params.cookieValue.indexOf('.')
  if (dot <= 0) return null
  const body = params.cookieValue.slice(0, dot)
  const mac = params.cookieValue.slice(dot + 1)
  const expectedMac = createHmac('sha256', params.authSecret)
    .update(\`oauth-state:\${body}\`)
    .digest('base64url')
  const a = Buffer.from(mac, 'utf8')
  const b = Buffer.from(expectedMac, 'utf8')
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as SignedOAuthPkceStatePayload
    if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp)) return null
    const nowThreshold = parsed.exp > 10_000_000_000 ? Date.now() : Math.floor(Date.now() / 1000)
    if (parsed.exp <= nowThreshold) return null
    if (parsed.provider !== params.expectedProvider) return null
    const sa = Buffer.from(parsed.state || '', 'utf8')
    const sb = Buffer.from(params.expectedState || '', 'utf8')
    if (sa.length === 0 || sa.length !== sb.length || !timingSafeEqual(sa, sb)) return null
    return parsed
  } catch {
    return null
  }
}

export function classifyVerifiedOAuthProviderEmail(
  provider: BlueprintSocialProviderId,
  rawProfile: Record<string, unknown>
): { email: string | null; emailVerified: boolean } {
  const pickEmail = (v: unknown): string | null => {
    const s = typeof v === 'string' ? v.trim().toLowerCase() : ''
    return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(s) ? s : null
  }
  const explicitFalse =
    rawProfile.email_verified === false ||
    rawProfile.email_verified === 'false' ||
    rawProfile.verified === false ||
    rawProfile.verified === 'false'
  const explicitTrue =
    !explicitFalse &&
    (rawProfile.email_verified === true ||
      rawProfile.email_verified === 'true' ||
      rawProfile.verified === true ||
      rawProfile.verified === 'true')
  if (provider === 'bitbucket') {
    return { email: null, emailVerified: false }
  }
  if (provider === 'microsoft') {
    const upn = typeof rawProfile.userPrincipalName === 'string' ? rawProfile.userPrincipalName : ''
    const guestExt = upn.includes('#EXT#')
    const email = pickEmail(rawProfile.email ?? rawProfile.mail ?? (!guestExt ? upn : null))
    const verified =
      !explicitFalse &&
      !guestExt &&
      Boolean(
        email &&
          (rawProfile.email_verified === true ||
            rawProfile.email_verified === 'true' ||
            rawProfile.xms_edov === true ||
            rawProfile.xms_edov === 'true' ||
            rawProfile.xms_edov === 1 ||
            rawProfile.xms_edov === '1')
      )
    return { email, emailVerified: verified }
  }
  if (provider === 'gitlab') {
    const email = pickEmail(rawProfile.email)
    return {
      email,
      emailVerified: Boolean(
        !explicitFalse &&
          email &&
          ((typeof rawProfile.confirmed_at === 'string' && rawProfile.confirmed_at.trim().length > 0) ||
            explicitTrue)
      ),
    }
  }
  if (provider === 'discord') {
    const email = pickEmail(rawProfile.email)
    return {
      email,
      emailVerified: Boolean(
        !explicitFalse && email && (rawProfile.verified === true || rawProfile.verified === 'true')
      ),
    }
  }
  if (provider === 'x') {
    const confirmed = pickEmail(rawProfile.confirmed_email)
    return { email: confirmed, emailVerified: Boolean(!explicitFalse && confirmed) }
  }
  const email = pickEmail(rawProfile.email ?? rawProfile.confirmed_email)
  if (!email) return { email: null, emailVerified: false }
  if (explicitFalse) {
    return { email, emailVerified: false }
  }
  return {
    email,
    emailVerified: explicitTrue,
  }
}

export async function autoProvisionSocialOAuthProviderLive(params: {
  provider: BlueprintSocialProviderId
  clientId: string
  clientSecret?: string
  appleTeamId?: string
  appleKeyId?: string
  applePrivateKeyPem?: string
  microsoftTenantId?: string
  appOrigin?: string
  fetchImpl?: typeof fetch
}): Promise<{
  ok: boolean
  callbackUrl: string
  consoleUrl: string
  resolvedClientSecret?: string
  message: string
}> {
  const fetchFn = params.fetchImpl ?? fetch
  const origin = (params.appOrigin || 'http://localhost:3000').trim().replace(/\\/+$/, '')
  const callbackUrl = resolveZeroTouchOAuthCallbackUrl(origin, params.provider)
  const consoleUrl = OFFICIAL_SOCIAL_OAUTH_CONSOLE_URLS[params.provider]
  const clientId = params.clientId.trim().replace(/^["']|["']$/g, '')
  let clientSecret = (params.clientSecret || '').trim().replace(/^["']|["']$/g, '')
  if (
    params.provider === 'apple' &&
    !clientSecret &&
    params.appleTeamId &&
    params.appleKeyId &&
    params.applePrivateKeyPem
  ) {
    try {
      clientSecret = synthesizeAppleEs256ClientSecretJwt({
        clientId,
        teamId: params.appleTeamId.trim(),
        keyId: params.appleKeyId.trim(),
        privateKeyPem: params.applePrivateKeyPem.trim(),
      })
    } catch {
      return {
        ok: false,
        callbackUrl,
        consoleUrl,
        message: 'Invalid Apple ECDSA P-256 private key (.p8).',
      }
    }
  }
  if (!clientId || !clientSecret) {
    return {
      ok: false,
      callbackUrl,
      consoleUrl,
      message: \`Missing Client ID or Secret — open \${consoleUrl}\`,
    }
  }
  const rawTenant = (params.microsoftTenantId || 'common').trim()
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(rawTenant) || rawTenant === '.' || rawTenant === '..') {
    return {
      ok: false,
      callbackUrl,
      consoleUrl,
      message: 'Invalid Microsoft tenant ID format.',
    }
  }
  const tenant = encodeURIComponent(rawTenant)
  const tokenEndpoints: Record<BlueprintSocialProviderId, [string, 'json' | 'basic' | 'body']> = {
    github: ['https://github.com/login/oauth/access_token', 'json'],
    google: ['https://oauth2.googleapis.com/token', 'body'],
    apple: ['https://appleid.apple.com/auth/token', 'body'],
    microsoft: [\`https://login.microsoftonline.com/\${tenant}/oauth2/v2.0/token\`, 'body'],
    meta: ['https://graph.facebook.com/v22.0/oauth/access_token', 'body'],
    gitlab: ['https://gitlab.com/oauth/token', 'body'],
    bitbucket: ['https://bitbucket.org/site/oauth2/access_token', 'basic'],
    linkedin: ['https://www.linkedin.com/oauth/v2/accessToken', 'body'],
    slack: ['https://slack.com/api/openid.connect.token', 'body'],
    discord: ['https://discord.com/api/oauth2/token', 'body'],
    x: ['https://api.x.com/2/oauth2/token', 'basic'],
    amazon: ['https://api.amazon.com/auth/o2/token', 'body'],
    figma: ['https://api.figma.com/v1/oauth/token', 'basic'],
    vercel: ['https://api.vercel.com/login/oauth/token', 'body'],
  }
  const [tokenUrl, authMode] = tokenEndpoints[params.provider]
  const headers: Record<string, string> = { Accept: 'application/json' }
  let body: string
  if (authMode === 'json') {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code: 'eggy_oauth_credential_probe',
      redirect_uri: callbackUrl,
    })
  } else {
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code: 'eggy_oauth_credential_probe',
      redirect_uri: callbackUrl,
    })
    if (authMode === 'basic') {
      headers.Authorization = \`Basic \${Buffer.from(\`\${clientId}:\${clientSecret}\`, 'utf8').toString('base64')}\`
    } else {
      form.set('client_id', clientId)
      form.set('client_secret', clientSecret)
    }
    body = form.toString()
  }
  const res = await fetchFn(tokenUrl, {
    method: 'POST',
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null)
  if (!res) {
    return {
      ok: false,
      callbackUrl,
      consoleUrl,
      message: \`Unable to reach \${params.provider} OAuth token endpoint to verify credentials. Check network connectivity and retry.\`,
    }
  }
  if (res.status >= 500 || res.status === 403 || res.status === 404 || res.status === 429) {
    return {
      ok: false,
      callbackUrl,
      consoleUrl,
      message: \`Provider token endpoint returned HTTP \${res.status}; unable to verify \${params.provider} OAuth credentials.\`,
    }
  }
  {
    const json = (await res.json().catch(() => ({}))) as {
      error?: string | { message?: string; code?: number }
    }
    const errObj = json.error && typeof json.error === 'object' ? json.error : null
    const err = String(
      typeof json.error === 'string' ? json.error : errObj?.message || ''
    ).toLowerCase()
    const metaErrCode = typeof errObj?.code === 'number' ? errObj.code : 0
    if (
      res.status === 401 ||
      err === 'invalid_client' ||
      err === 'invalid_client_id' ||
      err === 'bad_client_secret' ||
      err === 'incorrect_client_credentials' ||
      err === 'unauthorized_client' ||
      metaErrCode === 1 ||
      metaErrCode === 101 ||
      metaErrCode === 190 ||
      /error validating application|invalid appsecret|client secret/i.test(err)
    ) {
      return {
        ok: false,
        callbackUrl,
        consoleUrl,
        message: \`Provider rejected Client ID or Secret (\${err || \`HTTP \${res.status}\`}). Verify keys at \${consoleUrl}\`,
      }
    }
  }
  return {
    ok: true,
    callbackUrl,
    consoleUrl,
    resolvedClientSecret: clientSecret,
    message: \`Verified live \${params.provider} OAuth credentials (Callback: \${callbackUrl})\`,
  }
}

export function buildDefaultOAuthAuthorizeUrl(params: {
  provider: 'google' | 'apple' | 'microsoft' | 'github'
  clientId: string
  redirectUri: string
  state: string
  codeChallenge: string
  nonce?: string
  microsoftTenantId?: string
}): string {
  const { provider, clientId, redirectUri, state, codeChallenge, nonce } = params
  if (provider === 'google') {
    const qs = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
      ...(nonce ? { nonce } : {}),
    })
    return \`https://accounts.google.com/o/oauth2/v2/auth?\${qs.toString()}\`
  }
  if (provider === 'apple') {
    const qs = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      response_mode: 'form_post',
      scope: 'name email',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      ...(nonce ? { nonce } : {}),
    })
    return \`https://appleid.apple.com/auth/authorize?\${qs.toString()}\`
  }
  if (provider === 'microsoft') {
    const rawTenant = (params.microsoftTenantId || 'common').trim()
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(rawTenant) || rawTenant === '.' || rawTenant === '..') {
      throw new Error('Invalid Microsoft tenant ID format.')
    }
    const tenant = encodeURIComponent(rawTenant)
    const qs = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      response_mode: 'query',
      scope: 'openid profile email User.Read',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      ...(nonce ? { nonce } : {}),
    })
    return \`https://login.microsoftonline.com/\${encodeURIComponent(tenant)}/oauth2/v2.0/authorize?\${qs.toString()}\`
  }
  const qs = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'read:user user:email',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  })
  return \`https://github.com/login/oauth/authorize?\${qs.toString()}\`
}

const TOTP_BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function decodeTotpBase32Secret(base32Secret: string): Buffer {
  const clean = base32Secret.toUpperCase().replace(/[=\\s-]+/g, '')
  if (!clean) throw new Error('Empty Base32 TOTP secret.')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = TOTP_BASE32_ALPHABET.indexOf(ch)
    if (idx < 0) throw new Error('Invalid Base32 character in TOTP secret.')
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((value >>> bits) & 0xff)
    }
  }
  if (out.length === 0) throw new Error('Invalid Base32 TOTP secret.')
  return Buffer.from(out)
}

export function generateTotpCode(
  base32Secret: string,
  options?: { timestampMs?: number } | number
): string {
  const secretBytes = decodeTotpBase32Secret(base32Secret)
  const ts =
    typeof options === 'number'
      ? options
      : (options?.timestampMs ?? Date.now())
  const step = Math.max(0, Math.floor(ts / 30_000))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', secretBytes).update(counter).digest()
  const idx = digest[19]! & 0x0f
  const binary =
    ((digest[idx]! & 0x7f) << 24) |
    ((digest[idx + 1]! & 0xff) << 16) |
    ((digest[idx + 2]! & 0xff) << 8) |
    (digest[idx + 3]! & 0xff)
  return String(binary % 1_000_000).padStart(6, '0')
}

export function verifyRfc6238Totp6DigitCode(params: {
  secretBytes: Buffer
  code: string
  lastUsedStep?: number | null
  nowMs?: number
}): { valid: boolean; matchedStep: number | null } {
  const clean = params.code.normalize('NFKC').replace(/[^\\d]/g, '')
  if (!/^\\d{6}$/.test(clean)) return { valid: false, matchedStep: null }
  const currentStep = Math.floor((params.nowMs ?? Date.now()) / 30_000)
  for (const offset of [0, -1, 1]) {
    const step = currentStep + offset
    if (step < 0) continue
    if (params.lastUsedStep != null && step <= params.lastUsedStep) continue
    const counter = Buffer.alloc(8)
    counter.writeBigUInt64BE(BigInt(step))
    const digest = createHmac('sha1', params.secretBytes).update(counter).digest()
    const idx = digest[19]! & 0x0f
    const binary =
      ((digest[idx]! & 0x7f) << 24) |
      ((digest[idx + 1]! & 0xff) << 16) |
      ((digest[idx + 2]! & 0xff) << 8) |
      (digest[idx + 3]! & 0xff)
    const candidate = String(binary % 1_000_000).padStart(6, '0')
    if (timingSafeEqual(Buffer.from(candidate, 'utf8'), Buffer.from(clean, 'utf8'))) {
      return { valid: true, matchedStep: step }
    }
  }
  return { valid: false, matchedStep: null }
}

export function verifyTotpCode(params: {
  secret: string
  code: string
  timestampMs?: number
  lastUsedStep?: number | null
}): { valid: boolean; matchedStep: number | null } {
  return verifyRfc6238Totp6DigitCode({
    secretBytes: decodeTotpBase32Secret(params.secret),
    code: params.code,
    lastUsedStep: params.lastUsedStep,
    nowMs: params.timestampMs,
  })
}

// ---------------------------------------------------------------------------
// 7B. Zero-Touch 2FA (AES-256-GCM Envelope Rotation + 10 Keyed HMAC-SHA256
//     Recovery Codes) & WebAuthn / FIDO2 Passkeys Auto-Provisioner (Node 24+)
//     - 100% built-in zero-dependency security: zero external API keys needed!
//     - Official 1-click URLs included ONLY for optional external tokens
//       (Cloudflare Turnstile & OAuth developer consoles).
// ---------------------------------------------------------------------------

export const OFFICIAL_AUTH_EXTERNAL_TOKEN_URLS = {
  turnstile: 'https://dash.cloudflare.com/?to=/:account/turnstile',
  githubOAuth: 'https://github.com/settings/developers',
  googleOAuth: 'https://console.cloud.google.com/apis/credentials',
  appleOAuth: 'https://developer.apple.com/account/resources/identifiers/list/serviceId',
  microsoftOAuth:
    'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
} as const

const mfaHkdfKeyCache = new Map<string, Buffer>()

function deriveMfaAes256Key(masterSecret: string): Buffer {
  const cacheId = createHash('sha256').update(masterSecret, 'utf8').digest('hex')
  const hit = mfaHkdfKeyCache.get(cacheId)
  if (hit) return hit
  const derived = Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(masterSecret, 'utf8'),
      Buffer.from('eggy-envelope-v1-salt', 'utf8'),
      Buffer.from('eggy-aes-256-gcm-at-rest-key', 'utf8'),
      32
    )
  )
  if (mfaHkdfKeyCache.size >= 32) mfaHkdfKeyCache.clear()
  mfaHkdfKeyCache.set(cacheId, derived)
  return derived
}

export function encryptMfaEnvelopeAes256Gcm(
  plaintext: string,
  aadContext: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const master = (env.ENCRYPTION_MASTER_KEY || env.AUTH_SECRET || '').trim()
  if (master.length < 32) {
    throw new Error('Run "node scripts/provision-auth-mfa.mjs" to auto-generate ENCRYPTION_MASTER_KEY & AUTH_SECRET.')
  }
  const key = deriveMfaAes256Key(master)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(aadContext, 'utf8'))
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return \`enc:v1:\${iv.toString('base64url')}:\${cipher.getAuthTag().toString('base64url')}:\${ct.toString('base64url')}\`
}

export function decryptMfaEnvelopeAes256Gcm(
  envelope: string,
  aadContext: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const parts = envelope.split(':')
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new Error('Malformed encrypted MFA envelope.')
  }
  const iv = Buffer.from(parts[2]!, 'base64url')
  const tag = Buffer.from(parts[3]!, 'base64url')
  const ct = Buffer.from(parts[4]!, 'base64url')
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid MFA envelope IV/tag.')
  const candidates = [
    env.ENCRYPTION_MASTER_KEY,
    env.ENCRYPTION_MASTER_KEY_PREVIOUS,
    env.AUTH_SECRET,
    env.AUTH_SECRET_PREVIOUS,
  ]
    .map((s) => (s || '').trim())
    .filter((s, idx, arr) => s.length >= 32 && arr.indexOf(s) === idx)
  for (const secret of candidates) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', deriveMfaAes256Key(secret), iv)
      decipher.setAAD(Buffer.from(aadContext, 'utf8'))
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8')
    } catch {
      continue
    }
  }
  throw new Error('Unable to decrypt MFA secret (authentication tag mismatch).')
}

const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

export function generateTenRecoveryCodes(count = 10): string[] {
  const codes: string[] = []
  for (let i = 0; i < count; i += 1) {
    let partA = ''
    let partB = ''
    for (let j = 0; j < 4; j += 1) {
      partA += RECOVERY_ALPHABET[randomInt(0, RECOVERY_ALPHABET.length)]!
      partB += RECOVERY_ALPHABET[randomInt(0, RECOVERY_ALPHABET.length)]!
    }
    codes.push(\`\${partA}-\${partB}\`)
  }
  return codes
}

export function hashRecoveryCodeHmacV2(
  rawCode: string,
  userId: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const clean = rawCode.normalize('NFKC').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  const secret = (env.ENCRYPTION_MASTER_KEY || env.AUTH_SECRET || '').trim()
  if (secret.length < 32) {
    throw new Error('Run "node scripts/provision-auth-mfa.mjs" to configure a >= 32-character ENCRYPTION_MASTER_KEY or AUTH_SECRET.')
  }
  const digest = createHmac('sha256', \`eggy-recovery-v2:\${secret}\`)
    .update(\`\${userId}:\${clean}\`, 'utf8')
    .digest('hex')
  return \`hmac:v2:\${digest}\`
}

export function verifyAndConsumeRecoveryCodeHmacV2(params: {
  rawCode: string
  userId: string
  storedHashes: string[]
  env?: NodeJS.ProcessEnv
}): { valid: boolean; matchedHash: string | null; remainingHashes: string[] } {
  const env = params.env ?? process.env
  const clean = params.rawCode.normalize('NFKC').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (clean.length < 8 || params.storedHashes.length === 0) {
    return { valid: false, matchedHash: null, remainingHashes: params.storedHashes }
  }
  const secrets = [
    env.ENCRYPTION_MASTER_KEY,
    env.ENCRYPTION_MASTER_KEY_PREVIOUS,
    env.AUTH_SECRET,
    env.AUTH_SECRET_PREVIOUS,
  ]
    .map((s) => (s || '').trim())
    .filter((s, idx, arr) => s.length >= 32 && arr.indexOf(s) === idx)
  if (secrets.length === 0) {
    return { valid: false, matchedHash: null, remainingHashes: params.storedHashes }
  }
  const v2Digests = secrets.map((sec) =>
    createHmac('sha256', \`eggy-recovery-v2:\${sec}\`).update(\`\${params.userId}:\${clean}\`, 'utf8').digest()
  )
  let matchedIndex = -1
  for (let i = 0; i < params.storedHashes.length; i += 1) {
    const entry = params.storedHashes[i]!
    if (!entry.startsWith('hmac:v2:')) continue
    const storedBuf = Buffer.from(entry.slice('hmac:v2:'.length), 'hex')
    for (const cand of v2Digests) {
      if (storedBuf.length === cand.length && timingSafeEqual(storedBuf, cand)) {
        matchedIndex = i
      }
    }
  }
  if (matchedIndex < 0) return { valid: false, matchedHash: null, remainingHashes: params.storedHashes }
  return {
    valid: true,
    matchedHash: params.storedHashes[matchedIndex] ?? null,
    remainingHashes: params.storedHashes.filter((_, idx) => idx !== matchedIndex),
  }
}

export function resolveZeroTouchWebAuthnRpAndOrigin(
  requestOrigin: string,
  env: NodeJS.ProcessEnv = process.env
): { rpId: string; expectedOrigin: string; allowedOrigins: string[]; rpName: string } {
  const parsed = new URL(requestOrigin)
  const cleanHost = parsed.hostname.replace(/^\\[|\\]$/g, '').toLowerCase()
  if (isIP(cleanHost) !== 0) {
    throw new Error(
      \`Passkeys require a domain hostname rather than an IP address (\${cleanHost}). Open http://localhost\${parsed.port ? \`:\${parsed.port}\` : ''} instead.\`
    )
  }
  if (parsed.protocol !== 'https:' && cleanHost !== 'localhost' && !cleanHost.endsWith('.localhost')) {
    throw new Error('Passkeys require HTTPS (or http://localhost in local development).')
  }
  const related = buildWellKnownWebAuthnOrigins(env).origins
  const allowedOrigins = Array.from(new Set([parsed.origin, ...related]))
  const configuredRpId = (env.WEBAUTHN_RP_ID || '').trim().toLowerCase().replace(/\\.$/, '')
  const rpId =
    configuredRpId &&
    isIP(configuredRpId) === 0 &&
    (cleanHost === configuredRpId ||
      cleanHost.endsWith(\`.\${configuredRpId}\`) ||
      related.includes(parsed.origin))
      ? configuredRpId
      : cleanHost
  const rpName = (env.WEBAUTHN_RP_NAME || env.TOTP_ISSUER || env.APP_NAME || 'App').trim() || 'App'
  return { rpId, expectedOrigin: parsed.origin, allowedOrigins, rpName }
}

export function buildWellKnownWebAuthnOrigins(
  env: NodeJS.ProcessEnv = process.env
): { origins: string[] } {
  const multiSuffixes = new Set(['co.uk', 'org.uk', 'co.id', 'ac.id', 'or.id', 'com.au', 'co.jp', 'com.sg', 'com.br', 'co.in'])
  const extractLabel = (host: string): string => {
    const parts = host.toLowerCase().replace(/\\.$/, '').split('.').filter(Boolean)
    if (parts.length <= 2) return parts[0] || host
    const lastTwo = \`\${parts[parts.length - 2]}.\${parts[parts.length - 1]}\`
    return multiSuffixes.has(lastTwo) && parts.length >= 3
      ? parts[parts.length - 3]!
      : parts[parts.length - 2]!
  }
  const origins: string[] = []
  const labels = new Set<string>()
  for (const raw of [...(env.WEBAUTHN_RELATED_ORIGINS || '').split(','), env.APP_URL || '', env.NEXT_PUBLIC_APP_URL || '']) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    try {
      const u = new URL(trimmed)
      const h = u.hostname.replace(/^\\[|\\]$/g, '').toLowerCase()
      if (u.protocol !== 'https:' || h === 'localhost' || h.endsWith('.localhost') || isIP(h) !== 0) continue
      if (origins.includes(u.origin)) continue
      const label = extractLabel(h)
      if (!labels.has(label) && labels.size >= 5) continue
      labels.add(label)
      origins.push(u.origin)
      if (origins.length >= 25) break
    } catch {
      continue
    }
  }
  return { origins }
}

export function autoProvisionAuthMfaAndPasskeys(params: {
  existingEnv?: Record<string, string | undefined>
  appName?: string
  customDomain?: string
} = {}): Record<string, string> {
  const ex = params.existingEnv ?? {}
  const authSecret =
    (ex.AUTH_SECRET || '').trim().length >= 32
      ? ex.AUTH_SECRET!.trim()
      : randomBytes(32).toString('base64url')
  const encryptionMasterKey =
    (ex.ENCRYPTION_MASTER_KEY || '').trim().length >= 32
      ? ex.ENCRYPTION_MASTER_KEY!.trim()
      : randomBytes(32).toString('base64url')
  const brand = (ex.TOTP_ISSUER || ex.WEBAUTHN_RP_NAME || params.appName || 'App').trim() || 'App'
  const domain = (params.customDomain || '').trim().toLowerCase().replace(/\\.$/, '')
  const isCustomDomain =
    Boolean(domain) &&
    domain !== 'localhost' &&
    !domain.endsWith('.vercel.app') &&
    isIP(domain) === 0 &&
    /^[a-z0-9.-]+\\.[a-z]{2,}$/i.test(domain)
  const rootRpId = isCustomDomain ? domain.replace(/^(?:www|app)\\./, '') : ''
  return {
    AUTH_SECRET: authSecret,
    ENCRYPTION_MASTER_KEY: encryptionMasterKey,
    TOTP_ISSUER: brand,
    WEBAUTHN_RP_NAME: brand,
    ...(rootRpId
      ? {
          WEBAUTHN_RP_ID: rootRpId,
          WEBAUTHN_RELATED_ORIGINS: Array.from(
            new Set([\`https://\${rootRpId}\`, \`https://www.\${rootRpId}\`, \`https://app.\${rootRpId}\`, \`https://\${domain}\`])
          ).join(','),
        }
      : {}),
  }
}

// ---------------------------------------------------------------------------
// 8. Global + Regional 3-Channel Phone Security Gateway (WhatsApp + Telegram + SMS)
//    & Zero-Manual-ID Automated Provider Provisioner (Node 24+)
//    - Direct Meta WhatsApp Cloud API (1k Free Service Msg — auto-discovers Phone Number ID)
//    - Telegram Bot API (@BotFather Free Forever — auto-detects @username & registers HTTPS setWebhook)
//      + Official Telegram Gateway API (free self-test phone OTP)
//    - Global SMS: Twilio Verify/SMS (auto-creates VA... Verify Service), Telnyx, Vonage, AWS SNS
//    - Regional Indonesia (+62) Optimizer: Zenziva Direct-Bind
//    - Anti-AIT / SMS Pumping Prefix Blocklist, SSRF Guard (incl. IPv4-mapped IPv6), & HMAC-SHA256 OTP
// ---------------------------------------------------------------------------

const AIT_BLOCKED_DIAL_PREFIXES = ['+870', '+881', '+882', '+883', '+888', '+979'] as const
const SMS_FIRST_DIAL_PREFIXES = ['+1', '+81', '+82', '+61', '+64', '+886'] as const

export const OFFICIAL_MESSAGING_TOKEN_URLS = {
  'whatsapp-cloud': 'https://business.facebook.com/settings/system-users',
  'telegram-bot': 'https://t.me/BotFather',
  'telegram-gateway': 'https://gateway.telegram.org/account/api',
  twilio: 'https://console.twilio.com',
  zenziva: 'https://console.zenziva.net',
  telnyx: 'https://portal.telnyx.com/#/app/api-keys',
  vonage: 'https://dashboard.nexmo.com/settings',
  'aws-sms': 'https://console.aws.amazon.com/iam/home#/security_credentials',
} as const

export function validateInternationalPhoneE164(
  raw: unknown,
  dialCode?: string
):
  | { ok: true; e164: string }
  | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Enter your phone number.' }
  let clean = raw
    .normalize('NFKC')
    .replace(/[\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]/g, '')
    .trim()
  if (clean.startsWith('00')) clean = '+' + clean.slice(2)
  const hasPlus = clean.startsWith('+')
  let digits = clean.replace(/[\\s()./-]+/g, '').replace(/^\\+/, '')
  let normalized: string
  if (hasPlus) {
    normalized = \`+\${digits}\`
  } else if (dialCode && /^\\+\\d{1,4}$/.test(dialCode.trim())) {
    const cleanDial = dialCode.trim()
    const dialDigits = cleanDial.slice(1)
    if (digits.startsWith(dialDigits) && digits.length >= dialDigits.length + 7) {
      digits = digits.slice(dialDigits.length)
    }
    if (cleanDial !== '+39' && digits.startsWith('0')) {
      digits = digits.replace(/^0+/, '')
    }
    normalized = \`\${cleanDial}\${digits}\`
  } else {
    normalized = digits
  }
  if (!/^\\+[1-9]\\d{6,14}$/.test(normalized)) {
    return { ok: false, error: 'Enter a valid mobile phone number.' }
  }
  if (AIT_BLOCKED_DIAL_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return { ok: false, error: 'Premium-rate or non-geographic phone prefix blocked by anti-fraud policy.' }
  }
  return { ok: true, e164: normalized }
}

export function maskPhoneE164Compact(phoneE164: string): string {
  const clean = String(phoneE164 ?? '').trim()
  if (!/^\\+[1-9]\\d{6,14}$/.test(clean)) return ''
  const dialMatch = /^(\\+(?:1|7|20|27|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]|\\d{3}))/.exec(clean)
  const dial = dialMatch?.[1] ?? clean.slice(0, 3)
  const last4 = clean.slice(-4)
  return \`\${dial} •••• \${last4}\`
}

export type PhoneChannelId = 'whatsapp' | 'telegram' | 'sms'

export function resolveGeoSmartChannelCascade(params: {
  phoneE164: string
  strategy?: 'geo-smart' | 'whatsapp-first' | 'sms-first'
  preferredChannel?: 'auto' | PhoneChannelId
}): PhoneChannelId[] {
  if (params.preferredChannel === 'whatsapp') return ['whatsapp', 'telegram', 'sms']
  if (params.preferredChannel === 'telegram') return ['telegram', 'whatsapp', 'sms']
  if (params.preferredChannel === 'sms') return ['sms', 'whatsapp', 'telegram']
  const strategy = params.strategy ?? 'geo-smart'
  if (strategy === 'whatsapp-first') return ['whatsapp', 'telegram', 'sms']
  if (strategy === 'sms-first') return ['sms', 'whatsapp', 'telegram']
  return SMS_FIRST_DIAL_PREFIXES.some((p) => params.phoneE164.startsWith(p))
    ? ['sms', 'whatsapp', 'telegram']
    : ['whatsapp', 'telegram', 'sms']
}

function isPrivateIpv4Octets(a: number, b: number, c: number): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  )
}

function parseIpv6Hextets(addr: string): number[] | null {
  let base = addr
  let tail: number[] = []
  if (base.includes('.')) {
    const lastColon = base.lastIndexOf(':')
    if (lastColon < 0) return null
    const v4 = base.slice(lastColon + 1)
    if (isIP(v4) !== 4) return null
    const [a = 0, b = 0, c = 0, d = 0] = v4.split('.').map(Number)
    tail = [(a << 8) | b, (c << 8) | d]
    base = base.slice(0, lastColon)
    if (base.endsWith(':')) base += ':'
  }
  const target = 8 - tail.length
  const halves = base.split('::')
  if (halves.length > 2) return null
  const parsePart = (part: string): number[] | null => {
    if (!part) return []
    const nums: number[] = []
    for (const g of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/i.test(g)) return null
      nums.push(Number.parseInt(g, 16))
    }
    return nums
  }
  const left = parsePart(halves[0] ?? '')
  const right = halves.length === 2 ? parsePart(halves[1] ?? '') : []
  if (!left || !right) return null
  if (halves.length === 1) return left.length === target ? [...left, ...tail] : null
  const missing = target - left.length - right.length
  return missing >= 1 ? [...left, ...new Array<number>(missing).fill(0), ...right, ...tail] : null
}

export function isPrivateOrLoopbackWebhookHost(hostname: string): boolean {
  const raw = hostname.trim().toLowerCase().replace(/^\\[|\\]$/g, '')
  if (!raw || raw.includes('%')) return true
  const lower = trimTrailingChar(raw, '.')
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.home.arpa') ||
    lower.endsWith('.nip.io') ||
    lower.endsWith('.sslip.io') ||
    lower.endsWith('.xip.io') ||
    lower.endsWith('.lvh.me') ||
    lower.endsWith('.localtest.me') ||
    lower.endsWith('.vcap.me') ||
    lower === 'metadata' ||
    lower === 'metadata.google.internal'
  ) {
    return true
  }
  const v = isIP(lower)
  if (v === 4) {
    const [a = 0, b = 0, c = 0] = lower.split('.').map(Number)
    return isPrivateIpv4Octets(a, b, c)
  }
  if (v === 6) {
    const h = parseIpv6Hextets(lower)
    if (!h) return true
    const zero5 = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0
    if (zero5 && h[5] === 0) return true
    if ((zero5 && h[5] === 0xffff) || (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0)) {
      return isPrivateIpv4Octets((h[6]! >> 8) & 0xff, h[6]! & 0xff, (h[7]! >> 8) & 0xff)
    }
    return (
      (h[0]! & 0xfe00) === 0xfc00 ||
      (h[0]! & 0xffc0) === 0xfe80 ||
      (h[0]! & 0xffc0) === 0xfec0 ||
      (h[0]! & 0xff00) === 0xff00 ||
      (h[0] === 0x0064 && h[1] === 0xff9b && ((h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) || h[2] === 0x0001)) ||
      (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) ||
      h[0] === 0x2002 ||
      (h[0] === 0x2001 && (h[1] === 0x0000 || h[1] === 0x0db8))
    )
  }
  try {
    const norm = new URL(\`https://\${lower}\`).hostname.replace(/^\\[|\\]$/g, '')
    if (norm && norm !== lower && isIP(norm) !== 0) {
      return isPrivateOrLoopbackWebhookHost(norm)
    }
  } catch {
    return true
  }
  return false
}

export function validateSafeOutboundHttpsUrl(
  rawUrl: string,
  options: { allowCredentials?: boolean } = {}
): URL | null {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return null
    if (!options.allowCredentials && (parsed.username || parsed.password)) return null
    if (isPrivateOrLoopbackWebhookHost(parsed.hostname)) return null
    return parsed
  } catch {
    return null
  }
}

export function hashPhoneOtpHmac(code: string, scope: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(\`eggy-phone-otp:v1:\${scope}:\${code.trim()}\`)
    .digest('hex')
}

export function verifyPhoneOtpHmac(params: {
  rawCode: string
  expectedHash: string
  scope: string
  secret: string
}): boolean {
  const clean = params.rawCode.normalize('NFKC').replace(/[^\\d]/g, '')
  if (!/^\\d{6}$/.test(clean) || !/^[0-9a-f]{64}$/i.test(params.expectedHash)) return false
  const computed = hashPhoneOtpHmac(clean, params.scope, params.secret)
  return timingSafeEqual(
    Buffer.from(params.expectedHash.toLowerCase(), 'hex'),
    Buffer.from(computed.toLowerCase(), 'hex')
  )
}

export async function autoProvisionPhoneChannelsLive(params: {
  env: Record<string, string | undefined>
  brandName?: string
  fetchImpl?: typeof fetch
}): Promise<{
  discoveredEnv: Record<string, string>
  notes: string[]
}> {
  const fetchFn = params.fetchImpl ?? fetch
  const brand = (params.brandName || params.env.APP_NAME || 'App').trim() || 'App'
  const discoveredEnv: Record<string, string> = {}
  const notes: string[] = []

  // 1. Meta WhatsApp Cloud API: auto-discover WHATSAPP_PHONE_NUMBER_ID & WHATSAPP_PUBLIC_NUMBER
  const waToken = params.env.WHATSAPP_ACCESS_TOKEN?.trim()
  if (waToken) {
    if (!params.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim()) {
      discoveredEnv.WHATSAPP_WEBHOOK_VERIFY_TOKEN = \`eggy_wa_\${randomBytes(24).toString('base64url')}\`
      notes.push('Generated WHATSAPP_WEBHOOK_VERIFY_TOKEN')
    }
    if (!params.env.WHATSAPP_PHONE_NUMBER_ID?.trim()) {
      const dbg = await fetchFn(
        \`https://graph.facebook.com/v22.0/debug_token?input_token=\${encodeURIComponent(waToken)}\`,
        {
          headers: { Authorization: \`Bearer \${waToken}\`, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(8_000),
        }
      ).catch(() => null)
      const wabaIds = new Set<string>()
      if (dbg?.ok) {
        const j = (await dbg.json().catch(() => ({}))) as {
          data?: { granular_scopes?: Array<{ scope?: string; target_ids?: string[] }> }
        }
        for (const gs of j.data?.granular_scopes ?? []) {
          if (gs?.scope && /whatsapp_business/i.test(gs.scope)) {
            for (const id of gs.target_ids ?? []) {
              if (/^\\d+$/.test(id)) wabaIds.add(id)
            }
          }
        }
      }
      for (const wabaId of wabaIds) {
        if (!/^\\d{5,32}$/.test(wabaId)) continue
        const phRes = await fetchFn(
          \`https://graph.facebook.com/v22.0/\${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name\`,
          {
            headers: { Authorization: \`Bearer \${waToken}\`, Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(8_000),
          }
        ).catch(() => null)
        if (phRes?.ok) {
          const phJson = (await phRes.json().catch(() => ({}))) as {
            data?: Array<{ id?: string; display_phone_number?: string }>
          }
          const rows = (phJson.data ?? []).filter((r) => r?.id)
          const nonTest = rows.find((r) => !String(r.display_phone_number ?? '').replace(/\\D+/g, '').startsWith('1555'))
          const chosen = nonTest ?? rows[0]
          if (chosen?.id) {
            discoveredEnv.WHATSAPP_PHONE_NUMBER_ID = chosen.id
            const norm = validateInternationalPhoneE164('+' + String(chosen.display_phone_number ?? '').replace(/\\D+/g, ''))
            if (norm.ok && !params.env.WHATSAPP_PUBLIC_NUMBER?.trim()) {
              discoveredEnv.WHATSAPP_PUBLIC_NUMBER = norm.e164
            }
            notes.push(\`Discovered WHATSAPP_PHONE_NUMBER_ID (\${chosen.id})\`)
            break
          }
        }
      }
    }
  }

  // 2. Twilio Global Verify & SMS: auto-discover or auto-create TWILIO_VERIFY_SERVICE_SID (VA...)
  const twilioSid = params.env.TWILIO_ACCOUNT_SID?.trim()
  const twilioToken = params.env.TWILIO_AUTH_TOKEN?.trim()
  if (twilioSid && twilioToken && !params.env.TWILIO_VERIFY_SERVICE_SID?.trim()) {
    const basic = Buffer.from(\`\${twilioSid}:\${twilioToken}\`, 'utf8').toString('base64')
    const listRes = await fetchFn('https://verify.twilio.com/v2/Services?PageSize=10', {
      headers: { Authorization: \`Basic \${basic}\`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null)
    let vaSid = ''
    if (listRes?.ok) {
      const listJson = (await listRes.json().catch(() => ({}))) as {
        services?: Array<{ sid?: string }>
      }
      vaSid = listJson.services?.find((s) => s?.sid?.startsWith('VA'))?.sid ?? ''
    }
    if (!vaSid) {
      const createRes = await fetchFn('https://verify.twilio.com/v2/Services', {
        method: 'POST',
        headers: {
          Authorization: \`Basic \${basic}\`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({ FriendlyName: \`\${brand} Security\`, CodeLength: '6' }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      }).catch(() => null)
      if (createRes?.ok) {
        const cJson = (await createRes.json().catch(() => ({}))) as { sid?: string }
        if (cJson.sid?.startsWith('VA')) vaSid = cJson.sid
      }
    }
    if (vaSid) {
      discoveredEnv.TWILIO_VERIFY_SERVICE_SID = vaSid
      notes.push(\`Provisioned TWILIO_VERIFY_SERVICE_SID (\${vaSid})\`)
    }
  }

  // 3. Telegram Bot (@BotFather): auto-discover TELEGRAM_BOT_USERNAME & register HTTPS webhook
  const tgBotToken = params.env.TELEGRAM_BOT_TOKEN?.trim()
  if (tgBotToken && /^\\d{5,16}:[A-Za-z0-9_-]{20,128}$/.test(tgBotToken)) {
    const meRes = await fetchFn(\`https://api.telegram.org/bot\${tgBotToken}/getMe\`, {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null)
    if (meRes?.ok) {
      const meJson = (await meRes.json().catch(() => ({}))) as {
        ok?: boolean
        result?: { username?: string }
      }
      if (meJson.ok && meJson.result?.username && !params.env.TELEGRAM_BOT_USERNAME?.trim()) {
        discoveredEnv.TELEGRAM_BOT_USERNAME = meJson.result.username
        notes.push(\`Detected TELEGRAM_BOT_USERNAME (@\${meJson.result.username})\`)
      }
    }
    const existingWhSecret = params.env.TELEGRAM_WEBHOOK_SECRET?.trim() || ''
    const whSecret = existingWhSecret || randomBytes(24).toString('base64url')
    const appUrl = (params.env.APP_URL || params.env.NEXT_PUBLIC_APP_URL || '').trim()
    let isPublicHttps = false
    let publicOrigin = ''
    if (appUrl.startsWith('https://')) {
      try {
        const parsed = new URL(appUrl)
        if (!isPrivateOrLoopbackWebhookHost(parsed.hostname)) {
          isPublicHttps = true
          publicOrigin = parsed.origin
        }
      } catch {
        // Keep localhost getUpdates?offset=-25 zero-tunnel polling mode active
      }
    }
    if (isPublicHttps) {
      const whRes = await fetchFn(\`https://api.telegram.org/bot\${tgBotToken}/setWebhook\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          url: \`\${publicOrigin}/webhooks/telegram\`,
          secret_token: whSecret,
          allowed_updates: ['message'],
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      }).catch(() => null)
      const whJson = whRes ? ((await whRes.json().catch(() => ({}))) as { ok?: boolean }) : {}
      if (whRes?.ok && whJson.ok === true) {
        if (!existingWhSecret) {
          discoveredEnv.TELEGRAM_WEBHOOK_SECRET = whSecret
          notes.push('Generated TELEGRAM_WEBHOOK_SECRET')
        }
        notes.push(\`Registered Telegram HTTPS webhook (\${publicOrigin}/webhooks/telegram)\`)
      }
    } else if (!existingWhSecret) {
      discoveredEnv.TELEGRAM_WEBHOOK_SECRET = whSecret
      notes.push('Generated TELEGRAM_WEBHOOK_SECRET')
    }
  }

  // 4. Custom Signed Webhook: auto-generate whsec_... if blank
  if (params.env.MESSAGING_WEBHOOK_URL?.trim() && !params.env.MESSAGING_WEBHOOK_SECRET?.trim()) {
    discoveredEnv.MESSAGING_WEBHOOK_SECRET = \`whsec_\${randomBytes(24).toString('base64url')}\`
    notes.push('Generated MESSAGING_WEBHOOK_SECRET')
  }

  return { discoveredEnv, notes }
}

// ---------------------------------------------------------------------------
// 9. Realtime & Push Notifications (Ably 6M msg/mo, Pusher 200k msg/day,
//    & Zero-Token W3C Web Push VAPID ES256 — Web + Eggy Desktop v0.2.0 Ready)
// ---------------------------------------------------------------------------

export const OFFICIAL_NOTIFICATION_TOKEN_URLS = {
  ably: 'https://ably.com/accounts/any/apps/any/app_keys',
  pusher: 'https://dashboard.pusher.com/channels',
} as const

export function generateWebPushVapidKeys(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const pubJwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string }
  const privJwk = privateKey.export({ format: 'jwk' }) as { d: string }
  const uncompressed = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(pubJwk.x, 'base64url'),
    Buffer.from(pubJwk.y, 'base64url'),
  ])
  return {
    publicKey: uncompressed.toString('base64url'),
    privateKey: Buffer.from(privJwk.d, 'base64url').toString('base64url'),
  }
}

function deriveNeutralUserChannelDigest(userId: string): string {
  const clean = String(userId ?? '').trim()
  if (!clean) throw new Error('Non-empty userId is required for realtime user channel.')
  return createHash('sha256').update(clean, 'utf8').digest('hex').slice(0, 32)
}

export function createAblyUserSubscribeJwt(params: {
  userId: string
  ablyApiKey: string
  ttlSeconds?: number
}): string {
  const m = /^([A-Za-z0-9_-]{3,32}\\.[A-Za-z0-9_-]{3,32}):([A-Za-z0-9+/=_-]{16,128})$/.exec(
    params.ablyApiKey.trim()
  )
  if (!m?.[1] || !m[2]) throw new Error('Invalid ABLY_API_KEY format.')
  const nowSec = Math.floor(Date.now() / 1000)
  const channel = \`app-user-\${deriveNeutralUserChannelDigest(params.userId)}\`
  const header = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'HS256', kid: m[1] })).toString('base64url')
  const payload = Buffer.from(
    JSON.stringify({
      iat: nowSec,
      exp: nowSec + Math.min(3600, Math.max(60, params.ttlSeconds ?? 3600)),
      'x-ably-capability': JSON.stringify({ [channel]: ['subscribe'] }),
      'x-ably-clientId': params.userId,
    })
  ).toString('base64url')
  const sig = createHmac('sha256', m[2]).update(\`\${header}.\${payload}\`).digest('base64url')
  return \`\${header}.\${payload}.\${sig}\`
}

export function authorizePusherUserChannel(params: {
  socketId: string
  channelName: string
  userId: string
  pusherKey: string
  pusherSecret: string
}): string {
  if (!/^\\d{1,24}\\.\\d{1,24}$/.test(params.socketId.trim())) {
    throw new Error('Invalid Pusher socket_id.')
  }
  const expected = \`private-user-\${deriveNeutralUserChannelDigest(params.userId)}\`
  const a = Buffer.from(params.channelName.trim(), 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('Forbidden private notification channel.')
  }
  const mac = createHmac('sha256', params.pusherSecret)
    .update(\`\${params.socketId.trim()}:\${expected}\`, 'utf8')
    .digest('hex')
  return \`\${params.pusherKey}:\${mac}\`
}

// ---------------------------------------------------------------------------
// 10. Zero-Touch First-Party Cookie Confirmation Preferences (<36-byte Header)
//     - Shared across Landing Page & Dashboard (eggy_cookie_consent)
//     - Optional & non-blocking (never blocks user actions while unconfirmed)
//     - Tamper-safe compact format: v1.p<0|1>.a<0|1>.<unixSeconds>
// ---------------------------------------------------------------------------

export const COOKIE_CONSENT_NAME = 'eggy_cookie_consent'
export const COOKIE_CONSENT_VERSION = 1 as const
export const COOKIE_CONSENT_MAX_AGE_SECONDS = 365 * 24 * 60 * 60

export interface CookieConsentPreferences {
  version: typeof COOKIE_CONSENT_VERSION
  confirmed: true
  essential: true
  preferences: boolean
  analytics: boolean
  updatedAt: string
}

export function isGlobalPrivacyControlEnabled(
  headers?: Headers | Record<string, string | string[] | undefined> | null
): boolean {
  if (!headers) return false
  const read = (name: string): string => {
    if (typeof (headers as Headers).get === 'function') {
      return ((headers as Headers).get(name) ?? '').trim()
    }
    const rec = headers as Record<string, string | string[] | undefined>
    for (const [k, v] of Object.entries(rec)) {
      if (k.toLowerCase() !== name) continue
      return (Array.isArray(v) ? v[0] ?? '' : v ?? '').trim()
    }
    return ''
  }
  return read('sec-gpc') === '1' || read('dnt') === '1'
}

export function createCookieConsentPreferences(input?: {
  preferences?: boolean
  analytics?: boolean
  gpc?: boolean
  headers?: Headers | Record<string, string | string[] | undefined> | null
  now?: Date
}): CookieConsentPreferences {
  const gpcActive = Boolean(input?.gpc) || isGlobalPrivacyControlEnabled(input?.headers)
  return {
    version: COOKIE_CONSENT_VERSION,
    confirmed: true,
    essential: true,
    preferences: input?.preferences ?? false,
    analytics: gpcActive ? false : (input?.analytics ?? false),
    updatedAt: (input?.now ?? new Date()).toISOString(),
  }
}

export function serializeCookieConsentValue(
  consent: CookieConsentPreferences
): string {
  const pFlag = consent.preferences ? '1' : '0'
  const aFlag = consent.analytics ? '1' : '0'
  const parsedMs = Date.parse(consent.updatedAt)
  const unixSec = Number.isFinite(parsedMs)
    ? Math.max(0, Math.floor(parsedMs / 1000))
    : Math.floor(Date.now() / 1000)
  return \`v\${COOKIE_CONSENT_VERSION}.p\${pFlag}.a\${aFlag}.\${unixSec}\`
}

export function parseCookieConsentValue(
  raw: string | null | undefined
): CookieConsentPreferences | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512) return null

  let decoded = trimmed
  if (trimmed.includes('%')) {
    try {
      decoded = decodeURIComponent(trimmed).trim()
    } catch {
      return null
    }
  }

  const compactMatch = /^v1\\.p([01])\\.a([01])\\.(\\d{9,12})$/.exec(decoded)
  if (compactMatch) {
    const unixSec = Number(compactMatch[3])
    if (!Number.isSafeInteger(unixSec) || unixSec <= 0) return null
    return {
      version: COOKIE_CONSENT_VERSION,
      confirmed: true,
      essential: true,
      preferences: compactMatch[1] === '1',
      analytics: compactMatch[2] === '1',
      updatedAt: new Date(unixSec * 1000).toISOString(),
    }
  }

  if (decoded.startsWith('{') && decoded.endsWith('}')) {
    try {
      const parsed = JSON.parse(decoded) as Record<string, unknown>
      if (
        parsed.version !== COOKIE_CONSENT_VERSION ||
        parsed.confirmed !== true ||
        typeof parsed.preferences !== 'boolean' ||
        typeof parsed.analytics !== 'boolean'
      ) {
        return null
      }
      const updatedAtMs =
        typeof parsed.updatedAt === 'string' ? Date.parse(parsed.updatedAt) : NaN
      return {
        version: COOKIE_CONSENT_VERSION,
        confirmed: true,
        essential: true,
        preferences: parsed.preferences,
        analytics: parsed.analytics,
        updatedAt: Number.isFinite(updatedAtMs)
          ? new Date(updatedAtMs).toISOString()
          : new Date(0).toISOString(),
      }
    } catch {
      return null
    }
  }

  return null
}

export function extractCookieConsentFromCookieHeader(
  cookieHeader: string | null | undefined
): CookieConsentPreferences | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null
  const prefix = \`\${COOKIE_CONSENT_NAME}=\`
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) {
      return parseCookieConsentValue(trimmed.slice(prefix.length))
    }
  }
  return null
}

// ============================================================================
// 10. SemVer v1.0.0-Gated Search Engine Indexing & 4-Environment Robots Shield
// ============================================================================

const BLUEPRINT_PRIVATE_SEO_PREFIXES = [
  '/api/',
  '/dashboard',
  '/profile',
  '/backoffice',
  '/admin',
  '/auth/',
  '/forgot',
  '/reset',
] as const

const BLUEPRINT_SEMVER_PART =
  '(?:0|[1-9]\\\\d*)\\\\.(?:0|[1-9]\\\\d*)\\\\.(?:0|[1-9]\\\\d*)(?:-(?:0|[1-9]\\\\d*|\\\\d*[A-Za-z-][0-9A-Za-z-]*)(?:\\\\.(?:0|[1-9]\\\\d*|\\\\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\\\\+[0-9A-Za-z-]+(?:\\\\.[0-9A-Za-z-]+)*)?'
const BLUEPRINT_SEMVER_EXACT_RE = new RegExp('^v?(' + BLUEPRINT_SEMVER_PART + ')$', 'i')
const BLUEPRINT_STAGE_BRANCH_RE = new RegExp('^(?:release|hotfix)\\\\/v?(' + BLUEPRINT_SEMVER_PART + ')$', 'i')
const BLUEPRINT_RELEASE_SUBJECT_RE = new RegExp(
  '^release:\\\\s+v(' + BLUEPRINT_SEMVER_PART + ')(?:\\\\s*\\\\(#\\\\d+\\\\))?$',
  'i'
)

export function resolveSemverFromGitEnvironment(
  envLike: Record<string, string | undefined> = process.env,
  explicitAppVersion?: string | null
): string {
  const candidates = [explicitAppVersion, envLike.APP_VERSION, envLike.NEXT_PUBLIC_APP_VERSION]
  for (const raw of candidates) {
    const cleaned = String(raw ?? '').trim().replace(/^v/i, '')
    if (
      cleaned &&
      cleaned !== '0.0.1' &&
      cleaned !== '0.0.0-development' &&
      BLUEPRINT_SEMVER_EXACT_RE.test(cleaned)
    ) {
      return cleaned
    }
  }
  const branchRef = String(
    envLike.VERCEL_GIT_COMMIT_REF ?? envLike.GITHUB_REF_NAME ?? envLike.COOLIFY_BRANCH ?? ''
  ).trim()
  const branchMatch = BLUEPRINT_STAGE_BRANCH_RE.exec(branchRef)
  if (branchMatch?.[1]) return branchMatch[1]

  const rawMsg = String(
    envLike.VERCEL_GIT_COMMIT_MESSAGE ?? envLike.NEXT_PUBLIC_VERCEL_GIT_COMMIT_MESSAGE ?? ''
  )
  const subject = rawMsg.split(/\\r?\\n/, 1)[0]?.trim() || ''
  const subjectMatch = BLUEPRINT_RELEASE_SUBJECT_RE.exec(subject)
  if (subjectMatch?.[1]) return subjectMatch[1]

  const baked = String(envLike.EGGY_BUILD_RELEASE_VERSION ?? '').trim().replace(/^v/i, '')
  if (baked && BLUEPRINT_SEMVER_EXACT_RE.test(baked)) return baked

  const fallback = String(explicitAppVersion ?? envLike.APP_VERSION ?? envLike.NEXT_PUBLIC_APP_VERSION ?? '0.0.1')
    .trim()
    .replace(/^v/i, '')
  return fallback || '0.0.1'
}

export function resolveSeoIndexingPolicy(input: {
  appVersion?: string | null
  appEnv?: string | null
  appUrl?: string | null
  requestHost?: string | null
  seoAllowIndexingOverride?: string | boolean | null
  pathname?: string | null
} = {}): {
  allowIndexing: boolean
  isStablePublicRelease: boolean
  robotsHeader: string
  canonicalOrigin: string
  canonicalUrl: string
  disallowPaths: string[]
} {
  const rawVer = resolveSemverFromGitEnvironment(process.env, input.appVersion)
  const m = /^(\\d+)\\.(\\d+)\\.(\\d+)(?:-([0-9A-Za-z.-]+))?(?:\\+[0-9A-Za-z.-]+)?$/.exec(rawVer)
  const major = m ? Number(m[1]) : 0
  const hasPrerelease = Boolean(m?.[4])
  const isStablePublicRelease = Boolean(m && major >= 1 && !hasPrerelease)

  let canonicalOrigin = 'http://localhost:3000'
  let canonicalHost = 'localhost'
  const rawUrl = String(input.appUrl ?? process.env.APP_URL ?? '').trim()
  if (rawUrl) {
    try {
      const u = new URL(rawUrl.includes('://') ? rawUrl : \`https://\${rawUrl}\`)
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        canonicalOrigin = u.origin
        canonicalHost = u.hostname.toLowerCase()
      }
    } catch {}
  }

  const rawPath = String(input.pathname ?? '/').trim() || '/'
  const cleanPath = rawPath.startsWith('/') ? rawPath.split(/[?#]/)[0] || '/' : \`/\${rawPath.split(/[?#]/)[0] || ''}\`
  const canonicalUrl = cleanPath === '/' ? canonicalOrigin : \`\${canonicalOrigin}\${cleanPath}\`

  const isPrivate = BLUEPRINT_PRIVATE_SEO_PREFIXES.some((p) =>
    p.endsWith('/') ? cleanPath.startsWith(p) : cleanPath === p || cleanPath.startsWith(\`\${p}/\`)
  )
  if (isPrivate) {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      robotsHeader: 'noindex, nofollow, noarchive',
      canonicalOrigin,
      canonicalUrl,
      disallowPaths: [...BLUEPRINT_PRIVATE_SEO_PREFIXES],
    }
  }

  const ov = String(input.seoAllowIndexingOverride ?? process.env.SEO_ALLOW_INDEXING ?? '').trim().toLowerCase()
  if (ov === 'false' || ov === '0') {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      robotsHeader: 'noindex, nofollow',
      canonicalOrigin,
      canonicalUrl,
      disallowPaths: [...BLUEPRINT_PRIVATE_SEO_PREFIXES],
    }
  }

  const envName = String(input.appEnv ?? process.env.APP_ENV ?? process.env.NEXT_PUBLIC_APP_ENV ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'development')
    .trim()
    .toLowerCase()
  const host = String(input.requestHost ?? '').trim().toLowerCase().replace(/:\\d+$/, '') || canonicalHost
  const isDefaultHostingSubdomain = [
    '.vercel.app',
    '.netlify.app',
    '.pages.dev',
    '.railway.app',
    '.onrender.com',
    '.fly.dev',
  ].some((s) => host.endsWith(s))
  const hostParts = host.split('.').filter(Boolean)
  const multiLabelTlds = new Set([
    'co.uk',
    'org.uk',
    'ac.uk',
    'gov.uk',
    'com.au',
    'net.au',
    'org.au',
    'co.id',
    'or.id',
    'ac.id',
    'web.id',
    'my.id',
    'biz.id',
    'co.jp',
    'ne.jp',
    'or.jp',
    'co.kr',
    'com.sg',
    'com.my',
    'com.br',
    'com.mx',
    'co.in',
    'co.nz',
    'co.za',
  ])
  const rootLabelCount =
    hostParts.length >= 3 && multiLabelTlds.has(hostParts.slice(-2).join('.')) ? 3 : 2
  const hasSubdomain = hostParts.length > rootLabelCount
  const firstLabel = hostParts[0] ?? ''
  const isDedicatedStageSubdomain =
    hasSubdomain &&
    ['dev', 'stg', 'staging', 'hot', 'hotfix', 'preview', 'coolify'].includes(firstLabel)
  const isHyphenatedStageSubdomain =
    hasSubdomain &&
    ['-dev', '-stg', '-staging', '-hot', '-hotfix', '-preview'].some(
      (sfx) => firstLabel.length > sfx.length && firstLabel.endsWith(sfx)
    )
  const isPreviewHostingSubdomain =
    host.endsWith('.vercel.app') &&
    firstLabel.includes('-git-')
  const isNonProdHost =
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.sslip.io') ||
    host.endsWith('.nip.io') ||
    host.endsWith('.ts.net') ||
    isDedicatedStageSubdomain ||
    isHyphenatedStageSubdomain ||
    isPreviewHostingSubdomain ||
    (Boolean(canonicalHost) && host !== canonicalHost)

  if ((envName !== 'production' && envName !== 'prod') || isNonProdHost) {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      robotsHeader: 'noindex, nofollow, noarchive, nosnippet',
      canonicalOrigin,
      canonicalUrl,
      disallowPaths: [...BLUEPRINT_PRIVATE_SEO_PREFIXES],
    }
  }

  if (isDefaultHostingSubdomain && ov !== 'true' && ov !== '1') {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      robotsHeader: 'noindex, nofollow',
      canonicalOrigin,
      canonicalUrl,
      disallowPaths: [...BLUEPRINT_PRIVATE_SEO_PREFIXES],
    }
  }

  if (ov === 'true' || ov === '1' || isStablePublicRelease) {
    return {
      allowIndexing: true,
      isStablePublicRelease,
      robotsHeader: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      canonicalOrigin,
      canonicalUrl,
      disallowPaths: [...BLUEPRINT_PRIVATE_SEO_PREFIXES],
    }
  }

  return {
    allowIndexing: false,
    isStablePublicRelease: false,
    robotsHeader: 'noindex, nofollow',
    canonicalOrigin,
    canonicalUrl,
    disallowPaths: [...BLUEPRINT_PRIVATE_SEO_PREFIXES],
  }
}

export function buildSafeJsonLdString(schemaPayload: Record<string, unknown>): string {
  return JSON.stringify(schemaPayload)
    .replace(/</g, '\\\\u003c')
    .replace(/>/g, '\\\\u003e')
    .replace(/&/g, '\\\\u0026')
    .replace(/\\u2028/g, '\\\\u2028')
    .replace(/\\u2029/g, '\\\\u2029')
}
`
}
