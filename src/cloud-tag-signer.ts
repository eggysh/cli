/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  type KeyObject
} from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { AppHttpError } from './errors.js'
import { isDisallowedNonLoopbackHost } from './oidc-client.js'

export const CLOUD_TAG_SIGNER_USER_AGENT = 'eggy-cloud-tag-signer/1'
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const MAX_SMART_HTTP_RESPONSE_BYTES = 4 * 1024 * 1024
const PKCS8_ED25519_DER_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex')
const OPENSSH_MAGIC = Buffer.from('openssh-key-v1\0', 'ascii')
const REPO_NAME_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const COMMIT_SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i
const TAG_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/

function isValidSignerEmail(raw: string): boolean {
  if (!raw || raw.length > 254) return false
  const atIdx = raw.indexOf('@')
  if (atIdx <= 0 || atIdx !== raw.lastIndexOf('@') || atIdx === raw.length - 1) return false
  const local = raw.slice(0, atIdx)
  const domain = raw.slice(atIdx + 1)
  if (/[\s<>]/.test(local) || /[\s<>]/.test(domain)) return false
  const dotIdx = domain.indexOf('.')
  if (dotIdx <= 0 || domain.endsWith('.') || domain.includes('..')) return false
  return true
}

export interface CloudTagSignerConfig {
  privateKey: KeyObject
  publicKey: KeyObject
  rawPublicKey: Buffer
  opensshPublicKey: string
  signerName: string
  signerEmail: string
}

function validateSmartHttpServerUrl(rawUrl: string): string {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new AppHttpError(500, 'GITHUB_SERVER_URL is not a valid URL.')
  }
  if (url.username || url.password) {
    throw new AppHttpError(500, 'GITHUB_SERVER_URL must not contain credentials.')
  }
  if (url.search || url.hash) {
    throw new AppHttpError(500, 'GITHUB_SERVER_URL must not contain query or fragment parameters.')
  }
  const isLoopback = LOOPBACK_HOSTS.has(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw new AppHttpError(500, 'GITHUB_SERVER_URL must use HTTPS.')
  }
  if (!isLoopback && isDisallowedNonLoopbackHost(url.hostname)) {
    throw new AppHttpError(500, 'GITHUB_SERVER_URL points to a disallowed private or rebinding host.')
  }
  return url.toString().replace(/\/+$/, '')
}

function sshWireString(value: Buffer | string): Buffer {
  const buf = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(buf.length, 0)
  return Buffer.concat([len, buf])
}

function readSshWireString(buf: Buffer, offset: number): { value: Buffer; next: number } {
  if (offset + 4 > buf.length) {
    throw new AppHttpError(500, 'Truncated OpenSSH private key structure.')
  }
  const len = buf.readUInt32BE(offset)
  const start = offset + 4
  const end = start + len
  if (end > buf.length) {
    throw new AppHttpError(500, 'Invalid OpenSSH private key field length.')
  }
  return { value: buf.subarray(start, end), next: end }
}

const OPENSSH_PRIV_HEADER = ['-----BEGIN', 'OPENSSH', 'PRIVATE KEY-----'].join(' ')
const OPENSSH_PRIV_FOOTER = ['-----END', 'OPENSSH', 'PRIVATE KEY-----'].join(' ')
const PKCS8_PRIV_HEADER = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ')
const PEM_BEGIN_MARKER = '-----BEGIN '

function parseOpensshEd25519PrivateKey(armored: string): KeyObject {
  const b64 = armored
    .split(OPENSSH_PRIV_HEADER)
    .join('')
    .split(OPENSSH_PRIV_FOOTER)
    .join('')
    .replace(/\s+/g, '')
  const raw = Buffer.from(b64, 'base64')
  if (raw.length < OPENSSH_MAGIC.length || !raw.subarray(0, OPENSSH_MAGIC.length).equals(OPENSSH_MAGIC)) {
    throw new AppHttpError(500, 'Invalid OpenSSH Ed25519 private key header.')
  }
  let pos = OPENSSH_MAGIC.length
  const cipher = readSshWireString(raw, pos)
  pos = cipher.next
  const kdf = readSshWireString(raw, pos)
  pos = kdf.next
  const kdfOptions = readSshWireString(raw, pos)
  pos = kdfOptions.next
  if (cipher.value.toString('ascii') !== 'none' || kdf.value.toString('ascii') !== 'none') {
    throw new AppHttpError(
      500,
      'Encrypted OpenSSH private keys are not supported in serverless runtime; use an unencrypted Ed25519 key stored in encrypted cloud secrets.'
    )
  }
  if (pos + 4 > raw.length) {
    throw new AppHttpError(500, 'Malformed OpenSSH key count.')
  }
  const numKeys = raw.readUInt32BE(pos)
  pos += 4
  if (numKeys !== 1) {
    throw new AppHttpError(500, 'OpenSSH private key must contain exactly 1 Ed25519 key.')
  }
  const pubBlob = readSshWireString(raw, pos)
  pos = pubBlob.next
  const privSection = readSshWireString(raw, pos).value
  if (privSection.length < 8) {
    throw new AppHttpError(500, 'Truncated OpenSSH private key section.')
  }
  const check1 = privSection.readUInt32BE(0)
  const check2 = privSection.readUInt32BE(4)
  if (check1 !== check2) {
    throw new AppHttpError(500, 'OpenSSH private key checksum mismatch.')
  }
  let pPos = 8
  const keyType = readSshWireString(privSection, pPos)
  pPos = keyType.next
  if (keyType.value.toString('ascii') !== 'ssh-ed25519') {
    throw new AppHttpError(500, `Unsupported OpenSSH key type '${keyType.value.toString('ascii')}'; expected 'ssh-ed25519'.`)
  }
  const pubKeyField = readSshWireString(privSection, pPos)
  pPos = pubKeyField.next
  const privKeyField = readSshWireString(privSection, pPos)
  if (privKeyField.value.length !== 64) {
    throw new AppHttpError(500, 'Invalid OpenSSH Ed25519 private key length.')
  }
  const seed = privKeyField.value.subarray(0, 32)
  const pkcs8Der = Buffer.concat([PKCS8_ED25519_DER_PREFIX, seed])
  return createPrivateKey({ key: pkcs8Der, format: 'der', type: 'pkcs8' })
}

export function parseEd25519SigningPrivateKey(
  rawInput: string,
  comment = 'eggyshbot'
): {
  privateKey: KeyObject
  publicKey: KeyObject
  rawPublicKey: Buffer
  opensshPublicKey: string
} {
  let normalized = String(rawInput ?? '').trim()
  if (!normalized) {
    throw new AppHttpError(500, 'EGGY_TAG_SIGNING_PRIVATE_KEY is empty.')
  }
  normalized = normalized.replace(/\\n/g, '\n')
  if (!normalized.includes(PEM_BEGIN_MARKER)) {
    try {
      const decoded = Buffer.from(normalized.replace(/\s+/g, ''), 'base64').toString('utf8').trim()
      if (decoded.includes(PEM_BEGIN_MARKER)) {
        normalized = decoded
      }
    } catch {
      // Keep original string for fail-closed error below
    }
  }

  let privateKey: KeyObject
  try {
    if (normalized.includes(OPENSSH_PRIV_HEADER)) {
      privateKey = parseOpensshEd25519PrivateKey(normalized)
    } else if (normalized.includes(PKCS8_PRIV_HEADER)) {
      privateKey = createPrivateKey({ key: normalized, format: 'pem', type: 'pkcs8' })
    } else {
      throw new AppHttpError(
        500,
        'EGGY_TAG_SIGNING_PRIVATE_KEY must be an Ed25519 PKCS#8 PEM or OpenSSH private key.'
      )
    }
  } catch (err) {
    if (err instanceof AppHttpError) throw err
    throw new AppHttpError(500, 'Failed to parse EGGY_TAG_SIGNING_PRIVATE_KEY as Ed25519.')
  }

  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new AppHttpError(
      500,
      `EGGY_TAG_SIGNING_PRIVATE_KEY must be an Ed25519 key (got '${privateKey.asymmetricKeyType ?? 'unknown'}').`
    )
  }

  const publicKey = createPublicKey(privateKey)
  const jwk = publicKey.export({ format: 'jwk' }) as { x?: string }
  if (!jwk.x) {
    throw new AppHttpError(500, 'Failed to derive Ed25519 public key.')
  }
  const rawPublicKey = Buffer.from(jwk.x, 'base64url')
  if (rawPublicKey.length !== 32) {
    throw new AppHttpError(500, 'Derived Ed25519 public key has invalid byte length.')
  }
  const pubWire = Buffer.concat([sshWireString('ssh-ed25519'), sshWireString(rawPublicKey)])
  const safeComment = String(comment || 'eggyshbot')
    .replace(/[\r\n\s]+/g, '')
    .trim()
  const opensshPublicKey = safeComment
    ? `ssh-ed25519 ${pubWire.toString('base64')} ${safeComment}`
    : `ssh-ed25519 ${pubWire.toString('base64')}`

  return { privateKey, publicKey, rawPublicKey, opensshPublicKey }
}

export function deriveOpensshEd25519PublicKey(
  rawPrivateKey: string,
  comment = 'eggyshbot'
): string {
  return parseEd25519SigningPrivateKey(rawPrivateKey, comment).opensshPublicKey
}

export function resolveCloudTagSignerConfig(
  env: Record<string, string | undefined> = process.env
): CloudTagSignerConfig | null {
  const rawKey = (env.EGGY_TAG_SIGNING_PRIVATE_KEY ?? '').trim()
  const rawEmail = (env.EGGY_TAG_SIGNER_EMAIL ?? '').trim()
  const rawName = (env.EGGY_TAG_SIGNER_NAME ?? 'Eggy Bot').trim() || 'Eggy Bot'

  if (!rawKey && !rawEmail) {
    return null
  }
  if (!rawKey || !rawEmail) {
    throw new AppHttpError(
      500,
      'Both EGGY_TAG_SIGNING_PRIVATE_KEY and EGGY_TAG_SIGNER_EMAIL must be configured together.'
    )
  }
  const cleanName = rawName.replace(/[\r\n<>]+/g, ' ').trim()
  const cleanEmail = rawEmail.replace(/[\r\n\s<>]+/g, '').trim()
  if (!cleanName || !isValidSignerEmail(cleanEmail)) {
    throw new AppHttpError(500, 'Invalid EGGY_TAG_SIGNER_NAME or EGGY_TAG_SIGNER_EMAIL.')
  }

  const parsed = parseEd25519SigningPrivateKey(rawKey, cleanEmail)
  return {
    ...parsed,
    signerName: cleanName,
    signerEmail: cleanEmail
  }
}

export function buildGitPackSingleTagObject(signedTagContent: Buffer): Buffer {
  const header = Buffer.alloc(12)
  header.write('PACK', 0, 4, 'ascii')
  header.writeUInt32BE(2, 4)
  header.writeUInt32BE(1, 8)

  const OBJ_TAG = 4
  let size = signedTagContent.length
  const sizeBytes: number[] = []
  let first = (OBJ_TAG << 4) | (size & 0x0f)
  size >>>= 4
  if (size > 0) first |= 0x80
  sizeBytes.push(first)
  while (size > 0) {
    let next = size & 0x7f
    size >>>= 7
    if (size > 0) next |= 0x80
    sizeBytes.push(next)
  }
  const objHeader = Buffer.from(sizeBytes)
  const compressed = deflateSync(signedTagContent)
  const body = Buffer.concat([header, objHeader, compressed])
  const packSha1 = createHash('sha1').update(body).digest()
  return Buffer.concat([body, packSha1])
}

export function buildSshSignedAnnotatedTagObject(params: {
  commitSha: string
  tagName: string
  message?: string
  signer: CloudTagSignerConfig
  timestampSec?: number
}): {
  tagObjectSha: string
  tagContent: Buffer
  packBuffer: Buffer
  armoredSignature: string
} {
  const commitSha = String(params.commitSha ?? '').trim().toLowerCase()
  if (!COMMIT_SHA_RE.test(commitSha)) {
    throw new AppHttpError(400, `Invalid commit SHA for signed tag: '${commitSha}'.`)
  }
  const tagName = String(params.tagName ?? '').trim()
  if (
    !TAG_NAME_RE.test(tagName) ||
    tagName.includes('..') ||
    tagName.endsWith('/') ||
    tagName.endsWith('.') ||
    tagName.endsWith('.lock')
  ) {
    throw new AppHttpError(400, `Invalid Git tag name: '${tagName}'.`)
  }
  const signerName = params.signer.signerName.replace(/[\r\n<>]+/g, ' ').trim()
  const signerEmail = params.signer.signerEmail.replace(/[\r\n\s<>]+/g, '').trim()
  if (!signerName || !isValidSignerEmail(signerEmail)) {
    throw new AppHttpError(500, 'Invalid cloud tag signer identity.')
  }
  const ts =
    typeof params.timestampSec === 'number' && Number.isFinite(params.timestampSec)
      ? Math.floor(params.timestampSec)
      : Math.floor(Date.now() / 1000)
  const rawMessage = String(params.message ?? `Release ${tagName}`)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trimEnd()
  const tagMessage = rawMessage || `Release ${tagName}`

  const tagPayload = Buffer.from(
    `object ${commitSha}\n` +
      `type commit\n` +
      `tag ${tagName}\n` +
      `tagger ${signerName} <${signerEmail}> ${ts} +0000\n\n` +
      `${tagMessage}\n`,
    'utf8'
  )

  const pubWire = Buffer.concat([
    sshWireString('ssh-ed25519'),
    sshWireString(params.signer.rawPublicKey)
  ])
  const msgHash = createHash('sha512').update(tagPayload).digest()
  const toSign = Buffer.concat([
    Buffer.from('SSHSIG', 'ascii'),
    sshWireString('git'),
    sshWireString(Buffer.alloc(0)),
    sshWireString('sha512'),
    sshWireString(msgHash)
  ])
  const rawSig = cryptoSign(null, toSign, params.signer.privateKey)
  const sigWire = Buffer.concat([sshWireString('ssh-ed25519'), sshWireString(rawSig)])

  const versionBuf = Buffer.alloc(4)
  versionBuf.writeUInt32BE(1, 0)
  const sshsigBlob = Buffer.concat([
    Buffer.from('SSHSIG', 'ascii'),
    versionBuf,
    sshWireString(pubWire),
    sshWireString('git'),
    sshWireString(Buffer.alloc(0)),
    sshWireString('sha512'),
    sshWireString(sigWire)
  ])
  const wrappedB64 = sshsigBlob
    .toString('base64')
    .replace(/(.{1,70})/g, '$1\n')
    .trim()
  const armoredSignature = `-----BEGIN SSH SIGNATURE-----\n${wrappedB64}\n-----END SSH SIGNATURE-----\n`

  const tagContent = Buffer.concat([tagPayload, Buffer.from(armoredSignature, 'utf8')])
  const gitHeader = Buffer.from(`tag ${tagContent.length}\0`, 'ascii')
  const tagObjectSha = createHash('sha1').update(gitHeader).update(tagContent).digest('hex')
  const packBuffer = buildGitPackSingleTagObject(tagContent)

  return { tagObjectSha, tagContent, packBuffer, armoredSignature }
}

function encodePktLine(payload: string): Buffer {
  const buf = Buffer.from(payload, 'utf8')
  const lenHex = (buf.length + 4).toString(16).padStart(4, '0')
  return Buffer.concat([Buffer.from(lenHex, 'ascii'), buf])
}

function parsePktLines(buf: Buffer): Buffer[] {
  const out: Buffer[] = []
  let pos = 0
  while (pos + 4 <= buf.length) {
    const lenStr = buf.subarray(pos, pos + 4).toString('ascii')
    if (!/^[0-9a-f]{4}$/i.test(lenStr)) break
    const len = parseInt(lenStr, 16)
    pos += 4
    if (len === 0 || len === 1 || len === 2) continue
    if (len < 4 || pos + (len - 4) > buf.length) break
    out.push(buf.subarray(pos, pos + len - 4))
    pos += len - 4
  }
  return out
}

async function readBoundedResponseBuffer(
  res: Response,
  maxBytes = MAX_SMART_HTTP_RESPONSE_BYTES
): Promise<Buffer> {
  if (!res.body) {
    const ab = await res.arrayBuffer()
    if (ab.byteLength > maxBytes) {
      throw new AppHttpError(502, `Git Smart-HTTP response exceeded ${maxBytes} bytes limit.`)
    }
    return Buffer.from(ab)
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
          throw new AppHttpError(502, `Git Smart-HTTP response exceeded ${maxBytes} bytes limit.`)
        }
        chunks.push(value)
      }
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, total)
}

function extractReceivePackStatusLines(responseBuf: Buffer): string[] {
  const outer = parsePktLines(responseBuf)
  const statusLines: string[] = []
  const sideband1: Buffer[] = []

  for (const pkt of outer) {
    if (pkt.length === 0) continue
    const ch = pkt[0]!
    if (ch === 1) {
      sideband1.push(pkt.subarray(1))
    } else if (ch === 2 || ch === 3) {
      const msg = pkt.subarray(1).toString('utf8').trim()
      if (msg && ch === 3) statusLines.push(`ERR ${msg}`)
    } else {
      const line = pkt.toString('utf8').trim()
      if (line) statusLines.push(line)
    }
  }

  if (sideband1.length > 0) {
    const inner = parsePktLines(Buffer.concat(sideband1))
    for (const pkt of inner) {
      const line = pkt.toString('utf8').trim()
      if (line) statusLines.push(line)
    }
  }

  return statusLines
}

export async function pushSignedAnnotatedTagViaSmartHttp(params: {
  serverUrl?: string
  repository: string
  token: string
  tagName: string
  commitSha: string
  message?: string
  signer: CloudTagSignerConfig
  force?: boolean
  timeoutMs?: number
  timestampSec?: number
}): Promise<{ tagSha: string; created: boolean }> {
  if (!REPO_NAME_RE.test(params.repository)) {
    throw new AppHttpError(400, `Invalid repository name: '${params.repository}'.`)
  }
  if (!params.token) {
    throw new AppHttpError(500, 'Missing GitHub installation token for Smart-HTTP tag push.')
  }
  const serverUrl = validateSmartHttpServerUrl(params.serverUrl || 'https://github.com')
  const timeoutMs = Math.min(60_000, Math.max(1000, Math.floor(params.timeoutMs ?? 20_000)))
  const [owner = '', repo = ''] = params.repository.split('/')
  const repoGitUrl = `${serverUrl}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}.git`
  const basicAuth = `Basic ${Buffer.from(`x-access-token:${params.token}`, 'utf8').toString('base64')}`

  const built = buildSshSignedAnnotatedTagObject({
    commitSha: params.commitSha,
    tagName: params.tagName,
    message: params.message,
    signer: params.signer,
    timestampSec: params.timestampSec
  })

  const targetRef = `refs/tags/${params.tagName}`
  const zeroSha = '0'.repeat(40)

  const refsRes = await fetch(`${repoGitUrl}/info/refs?service=git-receive-pack`, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Authorization: basicAuth,
      'User-Agent': CLOUD_TAG_SIGNER_USER_AGENT
    }
  })
  if (!refsRes.ok) {
    throw new AppHttpError(
      refsRes.status >= 400 && refsRes.status < 500 ? refsRes.status : 502,
      `Failed to discover Git refs for '${params.repository}' (HTTP ${refsRes.status}).`
    )
  }
  const refsBuf = await readBoundedResponseBuffer(refsRes)
  const refPackets = parsePktLines(refsBuf)
  let oldSha = zeroSha
  for (const pkt of refPackets) {
    const line = pkt.toString('utf8').replace(/\0.*$/, '').trim()
    if (!line || line.startsWith('#')) continue
    const spaceIdx = line.indexOf(' ')
    if (spaceIdx < 40) continue
    const sha = line.slice(0, spaceIdx).trim()
    const ref = line.slice(spaceIdx + 1).trim()
    if (ref === targetRef && COMMIT_SHA_RE.test(sha)) {
      oldSha = sha.toLowerCase()
      break
    }
  }

  if (oldSha !== zeroSha && !params.force) {
    throw new AppHttpError(
      422,
      `Tag reference '${targetRef}' already exists on '${params.repository}' (${oldSha}).`
    )
  }

  const cmdLine = `${oldSha} ${built.tagObjectSha} ${targetRef}\0 report-status agent=eggy/1.0\n`
  const reqBody = Buffer.concat([
    encodePktLine(cmdLine),
    Buffer.from('0000', 'ascii'),
    built.packBuffer
  ])

  const pushRes = await fetch(`${repoGitUrl}/git-receive-pack`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Authorization: basicAuth,
      'Content-Type': 'application/x-git-receive-pack-request',
      Accept: 'application/x-git-receive-pack-result',
      'User-Agent': CLOUD_TAG_SIGNER_USER_AGENT
    },
    body: reqBody
  })
  if (!pushRes.ok) {
    throw new AppHttpError(
      pushRes.status >= 400 && pushRes.status < 500 ? pushRes.status : 502,
      `Git Smart-HTTP tag push failed for '${targetRef}' (HTTP ${pushRes.status}).`
    )
  }

  const pushBuf = await readBoundedResponseBuffer(pushRes)
  const statusLines = extractReceivePackStatusLines(pushBuf)
  const unpackLine = statusLines.find((l) => l.startsWith('unpack '))
  if (unpackLine && unpackLine !== 'unpack ok') {
    throw new AppHttpError(502, `Git Smart-HTTP unpack failed for '${targetRef}': ${unpackLine}`)
  }
  const ngLine = statusLines.find((l) => l.startsWith(`ng ${targetRef}`))
  if (ngLine) {
    throw new AppHttpError(422, `GitHub rejected signed tag '${targetRef}': ${ngLine}`)
  }
  const okLine = statusLines.find((l) => l === `ok ${targetRef}`)
  if (!okLine) {
    throw new AppHttpError(
      502,
      `Git Smart-HTTP did not confirm '${targetRef}' (${statusLines.join('; ') || 'empty status'}).`
    )
  }

  return {
    tagSha: built.tagObjectSha,
    created: oldSha === zeroSha
  }
}
