/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Eggy World-Class Zero-Dependency 3rd-Party Integrations Blueprint (Node 24+).
 * Canonical reference copy mirrored by `src/eggy-blueprint.ts` during `eggy create`.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export function scrubSecretsAndPii(raw: unknown, maxChars = 1024): string {
  const redacted = String(raw ?? '')
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_KEY]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk_(?:live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9+/=]{16,}|re_[A-Za-z0-9_]{16,})\b/g, '[REDACTED_SECRET]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:token|code|key|secret|password|signature)=)[^&\s"'<>]+/gi, '$1[REDACTED]')
  return redacted.length > maxChars ? `${redacted.slice(0, maxChars)}…` : redacted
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
  return { traceId, spanId, traceparent: `00-${traceId}-${spanId}-01` }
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
    createHmac('sha256', key).update(`${webhookId}.${webhookTimestamp}.${rawBody}`, 'utf8').digest('base64'),
    'utf8'
  )
  return webhookSignature
    .split(/\s+/)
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
  const cleanKey = params.objectKey.replace(/^\/+/, '')
  if (!accountId || !accessKeyId || !secretKey || !bucket || !cleanKey || cleanKey.includes('..')) {
    throw new Error('Invalid Cloudflare R2 configuration or object key.')
  }
  const enc = (s: string) =>
    encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  const iso = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
  const date = iso.slice(0, 8)
  const host = `${accountId}.r2.cloudflarestorage.com`
  const uri = `/${enc(bucket)}/${cleanKey.split('/').map(enc).join('/')}`
  const scope = `${date}/auto/s3/aws4_request`
  const qs = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${scope}`],
    ['X-Amz-Date', iso],
    ['X-Amz-Expires', String(Math.min(3600, Math.max(60, params.expiresInSeconds ?? 900)))],
    ['X-Amz-SignedHeaders', 'host'],
  ]
    .map(([k, v]) => `${enc(k!)}=${enc(v!)}`)
    .join('&')
  const canonical = [params.method, uri, qs, `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', iso, scope, createHash('sha256').update(canonical).digest('hex')].join('\n')
  const hmac = (k: Buffer | string, d: string) => createHmac('sha256', k).update(d, 'utf8').digest()
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secretKey}`, date), 'auto'), 's3'), 'aws4_request')
  const sig = createHmac('sha256', signingKey).update(toSign, 'utf8').digest('hex')
  return `https://${host}${uri}?${qs}&X-Amz-Signature=${sig}`
}
