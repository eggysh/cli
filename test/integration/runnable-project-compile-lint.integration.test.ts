/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign as cryptoSign } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { encodeQrCodeMatrix as canonicalEncodeQrCodeMatrix } from '../../src/qr-svg.js'
import { writeRunnableProjectFiles } from '../../src/scaffolds/runnable-project.js'
import { writeCommonScaffoldingFiles, writeInitialRepositoryFiles } from '../../src/templates.js'

function resolveCliRepoRoot(): string {
  const thisDir = dirname(fileURLToPath(import.meta.url))
  for (const candidate of [
    resolve(thisDir, '../..'),
    resolve(thisDir, '../../..'),
    resolve(thisDir, '../../../..')
  ]) {
    if (existsSync(join(candidate, 'package.json')) && existsSync(join(candidate, 'src'))) {
      return candidate
    }
  }
  throw new Error(`Could not locate @eggysh/cli repository root from '${thisDir}'.`)
}

function collectFilesRecursive(dir: string, prefix = ''): string[] {
  const out: string[] = []
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git') continue
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name
    const full = join(dir, ent.name)
    if (ent.isDirectory()) {
      out.push(...collectFilesRecursive(full, rel))
    } else if (ent.isFile()) {
      out.push(rel)
    }
  }
  return out
}

test('Emitted runnable fullstack project passes real tsc --noEmit, eslint --max-warnings=0, and cryptographic auth/WebAuthn/Base32 TOTP checks with zero backdoors', async () => {
  const cliRoot = resolveCliRepoRoot()
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-runnable-compile-lint-'))
  try {
    writeInitialRepositoryFiles({
      localPath: sandbox,
      repoName: 'acme-saas',
      description: 'Acme Clean Customer Starter',
      license: 'MIT',
      copyrightHolder: 'Acme Corp'
    })
    writeCommonScaffoldingFiles({
      localPath: sandbox,
      owner: 'acme',
      repoName: 'acme-saas',
      description: 'Acme Clean Customer Starter',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app',
      projectType: 'fullstack'
    })
    writeRunnableProjectFiles({
      localPath: sandbox,
      owner: 'acme',
      repoName: 'acme-saas',
      description: 'Acme Clean Customer Starter',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      preserveExisting: true
    })

    assert.equal(existsSync(join(sandbox, 'eslint.config.mjs')), true)

    // 1. Zero backdoors, zero broken @/lib/auth-server imports, & clean customer UI defaults (A1)
    const allRelFiles = collectFilesRecursive(sandbox)
    for (const rel of allRelFiles) {
      const text = readFileSync(join(sandbox, rel), 'utf8')
      assert.equal(
        text.includes('StarterPass#2026'),
        false,
        `${rel} must never contain hardcoded StarterPass#2026 backdoor`
      )
      assert.equal(
        text.includes('primaryAccountRecord'),
        false,
        `${rel} must never share global primaryAccountRecord across users`
      )
      assert.equal(
        text.includes('@/lib/auth-server'),
        false,
        `${rel} must not import nonexistent @/lib/auth-server`
      )
      assert.equal(
        text.includes('AI Assistant Slot Ready'),
        false,
        `${rel} must not inject AI Assistant placeholder rails on customer dashboards`
      )
    }

    const oauthCallbackSrc = readFileSync(
      join(sandbox, 'apps/web/app/api/auth/callback/[provider]/route.ts'),
      'utf8'
    )
    assert.match(oauthCallbackSrc, /openidconnect\.googleapis\.com\/v1\/userinfo/)
    assert.match(oauthCallbackSrc, /api\.github\.com\/user\/emails/)
    assert.match(oauthCallbackSrc, /graph\.microsoft\.com\/oidc\/userinfo/)
    assert.match(oauthCallbackSrc, /appleid\.apple\.com\/auth\/keys/)

    // 2. Real ESLint v10 verification (`eslint --max-warnings=0 .`) using emitted eslint.config.mjs
    symlinkSync(join(cliRoot, 'node_modules'), join(sandbox, 'node_modules'))
    const eslintBin = join(cliRoot, 'node_modules', 'eslint', 'bin', 'eslint.js')
    execFileSync(process.execPath, [eslintBin, '--max-warnings=0', '.'], {
      cwd: sandbox,
      encoding: 'utf8'
    })

    // 3. Real TypeScript compiler check (`tsc --noEmit`) across packages/core, packages/ui, and apps/web
    writeFileSync(
      join(sandbox, 'framework-stubs.d.ts'),
      `declare module '*.css' {}
declare module 'server-only' {}
declare namespace React {
  export function useState<T = any>(init?: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void]
  export function useEffect(cb: () => void | (() => void), deps?: readonly any[]): void
  export function useCallback<T extends (...args: any[]) => any>(cb: T, deps?: readonly any[]): T
  export function useContext<T = any>(ctx: T): any
  export function createContext<T = any>(defaultVal: T): any
  export function useId(): string
  export function useSyncExternalStore<T = any>(
    sub: (cb: () => void) => () => void,
    getSnap: () => T,
    getServerSnap?: () => T
  ): T
  export function forwardRef<T = any, P = any>(
    render: (props: P, ref: any) => any
  ): (props: P & { ref?: any }) => any
  export function cache<T extends (...args: any[]) => any>(fn: T): T
  export type ReactNode = any
  export type FormEvent<T = any> = any
  export type ChangeEvent<T = any> = any
  export type KeyboardEvent<T = any> = any
  export type MouseEvent<T = any> = any
  export type HTMLAttributes<T = any> = Record<string, any>
  export type ButtonHTMLAttributes<T = any> = Record<string, any>
  export type InputHTMLAttributes<T = any> = Record<string, any>
  export type LabelHTMLAttributes<T = any> = Record<string, any>
  export type TextareaHTMLAttributes<T = any> = Record<string, any>
  export type TableHTMLAttributes<T = any> = Record<string, any>
  export type TdHTMLAttributes<T = any> = Record<string, any>
  export type ThHTMLAttributes<T = any> = Record<string, any>
  export type SVGProps<T = any> = Record<string, any>
  export namespace JSX {
    interface IntrinsicElements {
      [elemName: string]: any
    }
  }
}
declare module 'react' {
  export = React
  export as namespace React
}
declare module 'react/jsx-runtime' {
  export const jsx: any
  export const jsxs: any
  export const Fragment: any
}
declare module 'next' {
  export type Metadata = Record<string, any>
  export type Viewport = Record<string, any>
  export namespace MetadataRoute {
    export type Manifest = Record<string, any>
    export type Robots = Record<string, any>
    export type Sitemap = Array<Record<string, any>>
  }
  export type NextConfig = Record<string, any>
}
declare module 'next/font/google' {
  export const Geist: (opts?: Record<string, any>) => { variable: string; className: string }
  export const Geist_Mono: (opts?: Record<string, any>) => { variable: string; className: string }
  export const Inter: (opts?: Record<string, any>) => { variable: string; className: string }
  export const JetBrains_Mono: (opts?: Record<string, any>) => { variable: string; className: string }
  export const Outfit: (opts?: Record<string, any>) => { variable: string; className: string }
  export const Plus_Jakarta_Sans: (opts?: Record<string, any>) => { variable: string; className: string }
  export const DM_Sans: (opts?: Record<string, any>) => { variable: string; className: string }
}
declare module 'next/link' {
  const Link: any
  export default Link
}
declare module 'next/navigation' {
  export const usePathname: () => string
  export const useRouter: () => { push: (href: string) => void; replace: (href: string) => void; refresh: () => void }
  export const redirect: (url: string) => never
}
declare module 'next/headers' {
  export const cookies: () => Promise<{ get: (name: string) => { value: string } | undefined }>
  export const headers: () => Promise<Headers>
}
declare module 'next/og' {
  export class ImageResponse extends Response {
    constructor(element: any, options?: any)
  }
}
declare module 'next/server' {
  export class NextResponse extends Response {
    static json(body: any, init?: ResponseInit): NextResponse
    static redirect(url: string | URL, init?: number | ResponseInit): NextResponse
    static next(init?: ResponseInit): NextResponse
    cookies: {
      set: (name: string, value: string, options?: Record<string, any>) => void
      delete: (name: string) => void
      get: (name: string) => { value: string } | undefined
    }
  }
  export class NextRequest extends Request {
    nextUrl: URL
  }
}
declare module 'lucide-react' {
  export const AlertTriangle: any
  export const ArrowRight: any
  export const Bell: any
  export const Check: any
  export const CheckCheck: any
  export const CheckCircle2: any
  export const Cookie: any
  export const Copy: any
  export const Download: any
  export const Fingerprint: any
  export const Github: any
  export const Globe: any
  export const KeyRound: any
  export const LayoutDashboard: any
  export const Link2: any
  export const Lock: any
  export const LogOut: any
  export const Mail: any
  export const MessageCircle: any
  export const MessageSquareHeart: any
  export const Moon: any
  export const PanelLeftClose: any
  export const PanelLeftOpen: any
  export const PanelRightClose: any
  export const Phone: any
  export const RefreshCw: any
  export const Send: any
  export const Shield: any
  export const ShieldAlert: any
  export const ShieldCheck: any
  export const Smartphone: any
  export const Sparkles: any
  export const Sun: any
  export const Trash2: any
  export const Upload: any
  export const UserCircle: any
}
`,
      'utf8'
    )
    writeFileSync(
      join(sandbox, 'tsconfig.verify.json'),
      JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2023',
            lib: ['ES2023', 'DOM', 'DOM.Iterable'],
            module: 'ESNext',
            moduleResolution: 'bundler',
            allowImportingTsExtensions: true,
            jsx: 'react-jsx',
            strict: true,
            noImplicitAny: false,
            noEmit: true,
            skipLibCheck: true,
            types: ['node'],
            paths: {
              '@/*': ['./apps/web/*'],
              '@workspace/core': ['./packages/core/src/index.ts'],
              '@workspace/ui/lib/*': ['./packages/ui/src/lib/*.ts'],
              '@workspace/ui/components/*': ['./packages/ui/src/components/*.tsx']
            }
          },
          include: [
            'framework-stubs.d.ts',
            'packages/core/src/**/*.ts',
            'packages/ui/src/**/*.ts',
            'packages/ui/src/**/*.tsx',
            'apps/web/**/*.ts',
            'apps/web/**/*.tsx'
          ]
        },
        null,
        2
      ),
      'utf8'
    )
    const tscEntrypoint = join(cliRoot, 'node_modules', 'typescript', 'bin', 'tsc')
    execFileSync(process.execPath, [tscEntrypoint, '-p', 'tsconfig.verify.json'], {
      cwd: sandbox,
      encoding: 'utf8'
    })

    // 4. Execute emitted unit & UI test suites + real ES256 WebAuthn & RFC 4648 Base32 TOTP behavioral tests
    const childEnv = { ...process.env }
    delete childEnv.NODE_TEST_CONTEXT
    execFileSync(
      process.execPath,
      ['--test', 'packages/core/test/core.test.mjs', 'apps/web/test/ui-surface.test.mjs'],
      { cwd: sandbox, encoding: 'utf8', env: childEnv }
    )

    const coreMod = (await import(
      pathToFileURL(join(sandbox, 'packages/core/src/index.ts')).href
    )) as {
      encodeQrCodeMatrix: (text: string) => { size: number; version: number; modules: boolean[][] }
      encryptJsonEnvelope: (val: unknown, secret: string) => string
      decryptJsonEnvelope: <T>(env: string, secret: string) => T | null
      createSignedPasskeyChallenge: (
        params: {
          purpose: 'register' | 'authenticate'
          userId?: string
          rpId: string
          origin: string
        },
        secret: string
      ) => { challenge: string; challengeToken: string }
      verifyPasskeyRegistrationResponse: (params: Record<string, unknown>) => {
        credentialId: string
        publicKeySpkiBase64: string
        algorithm: 'ES256' | 'Ed25519' | 'RS256'
        signCount: number
      } | null
      verifyPasskeyAuthenticationResponse: (params: Record<string, unknown>) => {
        nextSignCount: number
      } | null
      generateTotpSecretBase32: () => string
      generateTotpCode: (secret: string, ts?: number) => string
      verifyTotpCode: (secret: string, code: string, ts?: number) => boolean
    }

    const sampleOtpUri = 'otpauth://totp/Acme:alice@acme.io?secret=JBSWY3DPEHPK3PXP&issuer=Acme'
    assert.deepEqual(coreMod.encodeQrCodeMatrix(sampleOtpUri), canonicalEncodeQrCodeMatrix(sampleOtpUri))

    const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    const envV2 = coreMod.encryptJsonEnvelope({ ok: 1 }, secret)
    assert.ok(envV2.startsWith('v2.'))
    assert.deepEqual(coreMod.decryptJsonEnvelope(envV2, secret), { ok: 1 })

    const b32 = coreMod.generateTotpSecretBase32()
    assert.match(b32, /^[A-Z2-7]{32}$/)
    const totpCode = coreMod.generateTotpCode(b32, 1_700_000_000_000)
    assert.equal(coreMod.verifyTotpCode(b32, totpCode, 1_700_000_000_000), true)

    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const { publicKey: attackerPubKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const spkiB64 = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64')
    const attackerSpkiB64 = (attackerPubKey.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64')
    const pubJwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string }
    const coseP256 = Buffer.concat([
      Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
      Buffer.from(pubJwk.x, 'base64url'),
      Buffer.from([0x22, 0x58, 0x20]),
      Buffer.from(pubJwk.y, 'base64url')
    ])
    const credIdRaw = Buffer.from('cred_es256_alice_01_attested', 'utf8')
    const attestedCredIdB64Url = credIdRaw.toString('base64url')
    const rpId = 'acme.example.com'
    const origin = 'https://acme.example.com'
    const rpHash = createHash('sha256').update(rpId, 'utf8').digest()

    const regCh = coreMod.createSignedPasskeyChallenge(
      { purpose: 'register', userId: 'usr_alice_01', rpId, origin },
      secret
    )
    const regClientData = Buffer.from(
      JSON.stringify({ type: 'webauthn.create', challenge: regCh.challenge, origin })
    )
    const unattestedAuthData = Buffer.alloc(37)
    rpHash.copy(unattestedAuthData, 0)
    unattestedAuthData[32] = 0x05
    assert.equal(
      coreMod.verifyPasskeyRegistrationResponse({
        challengeToken: regCh.challengeToken,
        secret,
        expectedUserId: 'usr_alice_01',
        credentialId: attestedCredIdB64Url,
        clientDataJSON: regClientData.toString('base64url'),
        authenticatorData: unattestedAuthData.toString('base64url'),
        publicKeySpkiBase64: spkiB64,
        algorithm: 'ES256'
      }),
      null
    )
    const regHeader = Buffer.alloc(55)
    rpHash.copy(regHeader, 0)
    regHeader[32] = 0x45
    regHeader.writeUInt32BE(1, 33)
    regHeader.writeUInt16BE(credIdRaw.length, 53)
    const regAuthData = Buffer.concat([regHeader, credIdRaw, coseP256])
    assert.equal(
      coreMod.verifyPasskeyRegistrationResponse({
        challengeToken: regCh.challengeToken,
        secret,
        expectedUserId: 'usr_alice_01',
        credentialId: attestedCredIdB64Url,
        clientDataJSON: regClientData.toString('base64url'),
        authenticatorData: regAuthData.toString('base64url'),
        publicKeySpkiBase64: attackerSpkiB64,
        algorithm: 'ES256'
      }),
      null
    )
    const regVerified = coreMod.verifyPasskeyRegistrationResponse({
      challengeToken: regCh.challengeToken,
      secret,
      expectedUserId: 'usr_alice_01',
      credentialId: attestedCredIdB64Url,
      clientDataJSON: regClientData.toString('base64url'),
      authenticatorData: regAuthData.toString('base64url'),
      publicKeySpkiBase64: spkiB64,
      algorithm: 'ES256'
    })
    assert.ok(regVerified)
    assert.equal(regVerified.signCount, 1)
    assert.equal(
      coreMod.verifyPasskeyRegistrationResponse({
        challengeToken: regCh.challengeToken,
        secret,
        expectedUserId: 'usr_alice_01',
        credentialId: attestedCredIdB64Url,
        clientDataJSON: regClientData.toString('base64url'),
        authenticatorData: regAuthData.toString('base64url'),
        publicKeySpkiBase64: spkiB64,
        algorithm: 'ES256'
      }),
      null
    )

    const authCh = coreMod.createSignedPasskeyChallenge(
      { purpose: 'authenticate', rpId, origin },
      secret
    )
    const getAuthData = Buffer.alloc(37)
    rpHash.copy(getAuthData, 0)
    getAuthData[32] = 0x05
    getAuthData.writeUInt32BE(2, 33)
    const getClientData = Buffer.from(
      JSON.stringify({ type: 'webauthn.get', challenge: authCh.challenge, origin })
    )
    const signedBytes = Buffer.concat([
      getAuthData,
      createHash('sha256').update(getClientData).digest()
    ])
    const derSig = cryptoSign('sha256', signedBytes, privateKey)

    // Missing or mismatched userHandle MUST fail closed
    assert.equal(
      coreMod.verifyPasskeyAuthenticationResponse({
        challengeToken: authCh.challengeToken,
        secret,
        expectedUserHandle: 'usr_alice_01',
        storedPublicKeySpkiBase64: spkiB64,
        storedAlgorithm: 'ES256',
        storedSignCount: 1,
        clientDataJSON: getClientData.toString('base64url'),
        authenticatorData: getAuthData.toString('base64url'),
        signature: derSig.toString('base64url'),
        userHandle: 'usr_bob_attacker'
      }),
      null
    )
    assert.equal(
      coreMod.verifyPasskeyAuthenticationResponse({
        challengeToken: authCh.challengeToken,
        secret,
        expectedUserHandle: 'usr_alice_01',
        storedPublicKeySpkiBase64: spkiB64,
        storedAlgorithm: 'ES256',
        storedSignCount: 1,
        clientDataJSON: getClientData.toString('base64url'),
        authenticatorData: getAuthData.toString('base64url'),
        signature: derSig.toString('base64url'),
        userHandle: ''
      }),
      null
    )

    const authVerified = coreMod.verifyPasskeyAuthenticationResponse({
      challengeToken: authCh.challengeToken,
      secret,
      expectedUserHandle: 'usr_alice_01',
      storedPublicKeySpkiBase64: spkiB64,
      storedAlgorithm: 'ES256',
      storedSignCount: 1,
      clientDataJSON: getClientData.toString('base64url'),
      authenticatorData: getAuthData.toString('base64url'),
      signature: derSig.toString('base64url'),
      userHandle: 'usr_alice_01'
    })
    assert.deepEqual(authVerified, { nextSignCount: 2 })
    // Synced passkey (signCount=0) replay rejection
    const syncedCh = coreMod.createSignedPasskeyChallenge({ purpose: 'authenticate', rpId, origin }, secret)
    const syncedClientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: syncedCh.challenge, origin }))
    const syncedAuthData = Buffer.alloc(37)
    rpHash.copy(syncedAuthData, 0)
    syncedAuthData[32] = 0x05
    const syncedSig = cryptoSign('sha256', Buffer.concat([syncedAuthData, createHash('sha256').update(syncedClientData).digest()]), privateKey)
    assert.deepEqual(
      coreMod.verifyPasskeyAuthenticationResponse({
        challengeToken: syncedCh.challengeToken,
        secret,
        expectedUserHandle: 'usr_alice_01',
        storedPublicKeySpkiBase64: spkiB64,
        storedAlgorithm: 'ES256',
        storedSignCount: 0,
        clientDataJSON: syncedClientData.toString('base64url'),
        authenticatorData: syncedAuthData.toString('base64url'),
        signature: syncedSig.toString('base64url'),
        userHandle: 'usr_alice_01'
      }),
      { nextSignCount: 0 }
    )
    assert.equal(
      coreMod.verifyPasskeyAuthenticationResponse({
        challengeToken: syncedCh.challengeToken,
        secret,
        expectedUserHandle: 'usr_alice_01',
        storedPublicKeySpkiBase64: spkiB64,
        storedAlgorithm: 'ES256',
        storedSignCount: 0,
        clientDataJSON: syncedClientData.toString('base64url'),
        authenticatorData: syncedAuthData.toString('base64url'),
        signature: syncedSig.toString('base64url'),
        userHandle: 'usr_alice_01'
      }),
      null
    )

    // 5. Behavioral verification of authoritative account state vs thin session envelopes, atomic email claim, sibling session revocation on erasure, OAuth 2FA/unverified-link guards, and password recovery
    const authRouteSrc = readFileSync(
      join(sandbox, 'apps/web/app/api/auth/[action]/route.ts'),
      'utf8'
    )
    assert.match(authRouteSrc, /claimAccountEmailAtomically/)
    assert.match(authRouteSrc, /api\.resend\.com\/emails/)
    assert.match(authRouteSrc, /persistCanonicalAccountOnly\(account, \{ rotateSessions: true \}\)/)
    assert.match(oauthCallbackSrc, /account_unverified_link_blocked/)
    assert.match(oauthCallbackSrc, /issuePendingTwoFactorCookie/)

    // Compile & execute emitted session-server.ts against a live loopback Upstash mock!
    const upstashKv = new Map<string, string>()
    const { createServer } = await import('node:http')
    const upstashSrv = createServer(async (req, res) => {
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
      const cmd = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Array<string | number>
      const op = String(cmd[0] ?? '').toUpperCase()
      if (op === 'SET') {
        const k = String(cmd[1])
        const v = String(cmd[2])
        const hasNx = cmd.some((x) => String(x).toUpperCase() === 'NX')
        if (hasNx && upstashKv.has(k)) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ result: null }))
          return
        }
        upstashKv.set(k, v)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ result: 'OK' }))
        return
      }
      if (op === 'GET') {
        const val = upstashKv.get(String(cmd[1])) ?? null
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ result: val }))
        return
      }
      if (op === 'DEL') {
        let count = 0
        for (const k of cmd.slice(1)) {
          if (upstashKv.delete(String(k))) count += 1
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ result: count }))
        return
      }
      if (op === 'EVAL') {
        const key1 = String(cmd[3] ?? '')
        const key2 = String(cmd[4] ?? '')
        const expectedEpoch = Number(cmd[5] ?? -1)
        const nextEpoch = String(cmd[6] ?? '0')
        const encAcct = String(cmd[7] ?? '')
        const requireExisting = String(cmd[8] ?? '0') === '1'
        const fallbackEpoch = Number(cmd[9] ?? 0)
        const curRaw = upstashKv.get(key2)
        let curEpoch = curRaw !== undefined ? Number(curRaw) : null
        if (requireExisting && curEpoch === null) {
          if (!upstashKv.has(key1)) {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ result: 'ERR_MISSING' }))
            return
          }
          curEpoch = Number.isFinite(fallbackEpoch) ? fallbackEpoch : 0
        }
        if (expectedEpoch >= 0 && curEpoch !== null && curEpoch !== expectedEpoch) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ result: 'ERR_STALE' }))
          return
        }
        upstashKv.set(key1, encAcct)
        upstashKv.set(key2, nextEpoch)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ result: 'OK' }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ result: 1 }))
    })
    await new Promise<void>((r) => upstashSrv.listen(0, '127.0.0.1', () => r()))
    const upPort = (upstashSrv.address() as { port: number }).port

    try {
      const probeDir = join(sandbox, '.session-probe')
      const { mkdirSync: mkDir } = await import('node:fs')
      mkDir(probeDir, { recursive: true })
      const sessSrc = readFileSync(join(sandbox, 'apps/web/lib/session-server.ts'), 'utf8')
        .replace(/import\s+['"]server-only['"];?/g, '')
        .replace("from 'react'", "from './shim-react.mjs'")
        .replace("from 'next/headers'", "from './shim-headers.mjs'")
        .replace("from 'next/server'", "from './shim-server.mjs'")
        .replace("from '@workspace/core'", "from '../packages/core/src/index.ts'")
      writeFileSync(join(probeDir, 'shim-react.mjs'), 'export const cache = (fn) => fn;\n', 'utf8')
      writeFileSync(join(probeDir, 'shim-headers.mjs'), 'export const cookies = async () => ({ get: () => undefined });\n', 'utf8')
      writeFileSync(join(probeDir, 'shim-server.mjs'), 'export class NextResponse extends Response {}\n', 'utf8')
      writeFileSync(join(probeDir, 'session-server.ts'), sessSrc, 'utf8')
      writeFileSync(join(probeDir, 'session-server-worker2.ts'), sessSrc, 'utf8')

      // Patch http://127.0.0.1:<upPort> to work with https:// check via fetch override in isolated child script
      writeFileSync(
        join(probeDir, 'verify-session-invariants.mts'),
        `import assert from 'node:assert/strict'
const origFetch = globalThis.fetch
globalThis.fetch = (input: any, init?: any) => {
  const u = String(input).replace('https://upstash.mock.local', 'http://127.0.0.1:${upPort}')
  return origFetch(u, init)
}
process.env.AUTH_SECRET = ${JSON.stringify(secret)}
process.env.DATABASE_URL = 'postgresql://user:pass@db.acme.example:5432/app'
process.env.UPSTASH_REDIS_REST_URL = 'https://upstash.mock.local'
process.env.UPSTASH_REDIS_REST_TOKEN = 'upstash_mock_tok_1234567890'

const sess = await import('./session-server.ts')

// (a) Concurrent atomic email claim: only 1 of 2 concurrent signups wins
const [c1, c2] = await Promise.all([
  sess.claimAccountEmailAtomically('concurrent@acme.example', 'usr_winner'),
  sess.claimAccountEmailAtomically('concurrent@acme.example', 'usr_loser')
])
assert.equal(Number(c1) + Number(c2), 1, 'Exactly one concurrent email claim must succeed')

// (b) Authoritative security state: older Session A notification save MUST NOT overwrite Session B TOTP/password/passkey
const acctSeed = sess.createIsolatedSessionRecord({ passwordHash: 'hash_v1' })
acctSeed.profile.id = 'usr_winner'
acctSeed.profile.email = 'concurrent@acme.example'
acctSeed.profile.hasPassword = true
acctSeed.passkeyCredentials.push({
  id: 'pk_1',
  credentialId: 'cred_erase_check',
  publicKeySpkiBase64: 'spki',
  algorithm: 'ES256',
  signCount: 1,
  label: 'Key 1',
  createdAt: new Date().toISOString()
})
await sess.persistSessionRecord(acctSeed, { updateSecurity: true })

const sessionA = sess.cloneAccountIntoNewSession(acctSeed)
await sess.persistSessionRecord(sessionA, { sessionOnly: true })
const staleLoadedA = await sess.getSessionRecordById(sessionA.sessionId)
assert.ok(staleLoadedA)
assert.equal(staleLoadedA.profile.totpEnabled, false)

const sessionB = sess.cloneAccountIntoNewSession(acctSeed)
await sess.persistSessionRecord(sessionB, { sessionOnly: true })
const liveB = await sess.getSessionRecordById(sessionB.sessionId)
assert.ok(liveB)
liveB.profile.totpEnabled = true
liveB.passwordHash = 'hash_v2_updated'
await sess.persistSessionRecord(liveB, { updateSecurity: true })

// Older staleLoadedA saves display name without updateSecurity -> MUST NOT overwrite totpEnabled or passwordHash!
staleLoadedA.profile.displayName = 'Updated From Session A'
await sess.persistSessionRecord(staleLoadedA)

const reloaded = await sess.findAccountByIdentifier('concurrent@acme.example')
assert.ok(reloaded)
assert.equal(reloaded.profile.displayName, 'Updated From Session A')
assert.equal(reloaded.profile.totpEnabled, true, 'Stale session save must never overwrite enabled TOTP')
assert.equal(reloaded.passwordHash, 'hash_v2_updated', 'Stale session save must never overwrite updated passwordHash')

// (c) Account erasure revokes sibling Session A & removes credential index!
await sess.deleteSessionRecord(sessionB.sessionId, { eraseAccount: true })
assert.equal(await sess.getSessionRecordById(sessionA.sessionId), null, 'Sibling session A must be revoked after account erasure')
assert.equal(await sess.findAccountByIdentifier('concurrent@acme.example'), null)
assert.equal(await sess.findAccountByPasskeyCredentialId('cred_erase_check'), null)

// (d) Stale sessionEpoch rejection: neither delayed Session A mutation nor overlapping password sign-in can adopt new epoch after password reset
const epochSeed = sess.createIsolatedSessionRecord({ passwordHash: 'pwd_epoch_0' })
epochSeed.profile.id = 'usr_epoch_target'
epochSeed.profile.email = 'epoch@acme.example'
epochSeed.profile.hasPassword = true
await sess.persistSessionRecord(epochSeed, { updateSecurity: true, createAccount: true })

const preResetSession = sess.cloneAccountIntoNewSession(epochSeed)
await sess.persistSessionRecord(preResetSession, { sessionOnly: true })
const inFlightMutationRecord = await sess.getSessionRecordById(preResetSession.sessionId)
assert.ok(inFlightMutationRecord)
const overlappingOldPwdLogin = sess.cloneAccountIntoNewSession(epochSeed)

// Password reset rotates account to epoch 1
const liveForReset = await sess.loadAccountRecordById('usr_epoch_target')
assert.ok(liveForReset)
liveForReset.passwordHash = 'pwd_epoch_1'
await sess.persistCanonicalAccountOnly(liveForReset, { rotateSessions: true })

await assert.rejects(
  () => sess.persistSessionRecord(inFlightMutationRecord),
  (e: any) => e?.name === 'StaleSessionEpochError'
)
await assert.rejects(
  () => sess.persistSessionRecord(overlappingOldPwdLogin, { sessionOnly: true }),
  (e: any) => e?.name === 'StaleSessionEpochError'
)
assert.equal(await sess.getSessionRecordById(preResetSession.sessionId), null)
assert.equal(await sess.getSessionRecordById(overlappingOldPwdLogin.sessionId), null)

// (e) Two-worker cache erasure revalidation: Worker 1 cache MUST NOT resurrect an account erased by Worker 2
const worker2 = await import('./session-server-worker2.ts')
const multiSeed = sess.createIsolatedSessionRecord({ passwordHash: 'pwd_multi' })
multiSeed.profile.id = 'usr_multi_worker'
multiSeed.profile.email = 'multi@acme.example'
multiSeed.profile.hasPassword = true
await sess.persistSessionRecord(multiSeed, { updateSecurity: true, createAccount: true })
const w1Session = sess.cloneAccountIntoNewSession(multiSeed)
await sess.persistSessionRecord(w1Session, { sessionOnly: true })
// Worker 2 erases the account while Worker 1 still holds multiSeed in its in-memory Map
await worker2.deleteSessionRecord(w1Session.sessionId, { eraseAccount: true })
assert.equal(await sess.findAccountByIdentifier('multi@acme.example'), null, 'Worker 1 must revalidate cached candidate against Upstash')
await assert.rejects(
  () => sess.persistSessionRecord(sess.cloneAccountIntoNewSession(multiSeed), { sessionOnly: true }),
  (e: any) => e?.name === 'StaleSessionEpochError'
)

// (f) Failed account creation cleanup deletes partial account/session before releasing email claim
const partialRec = sess.createIsolatedSessionRecord({ passwordHash: 'pwd_partial' })
partialRec.profile.id = 'usr_partial_fail'
partialRec.profile.email = 'partial@acme.example'
assert.equal(await sess.claimAccountEmailAtomically('partial@acme.example', 'usr_partial_fail'), true)
await sess.persistSessionRecord(partialRec, { updateSecurity: true, createAccount: true })
await sess.rollbackFailedNewAccountCreation(partialRec, 'partial@acme.example')
assert.equal(await sess.loadAccountRecordById('usr_partial_fail'), null)
assert.equal(await sess.getSessionRecordById(partialRec.sessionId), null)
assert.equal(await sess.claimAccountEmailAtomically('partial@acme.example', 'usr_retry_winner'), true)

// (g) Legacy base -> head migration & head -> base rollback envelope compatibility
const coreHelpers = await import('../packages/core/src/index.ts')
const legacyBaseRecord = sess.createIsolatedSessionRecord({ passwordHash: 'pwd_legacy_v062' })
legacyBaseRecord.sessionId = 'sess_legacy_v062'
legacyBaseRecord.profile.id = 'usr_legacy_v062'
legacyBaseRecord.profile.email = 'legacy062@acme.example'
// Write legacy base session directly to Upstash without accountId and without eggy:acct:<id>
await origFetch('http://127.0.0.1:${upPort}', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(['SET', 'eggy:sess:sess_legacy_v062', coreHelpers.encryptJsonEnvelope(legacyBaseRecord, process.env.AUTH_SECRET!)])
})
const upgradedLegacy = await sess.getSessionRecordById('sess_legacy_v062')
assert.ok(upgradedLegacy, 'Legacy base Upstash session must remain valid after upgrade to HEAD')
assert.equal(upgradedLegacy.profile.email, 'legacy062@acme.example')
// Also verify HEAD-written thin session envelope retains non-secret profile.notifications for safe rollback to base
const headCheckSession = sess.cloneAccountIntoNewSession(upgradedLegacy)
await sess.persistSessionRecord(headCheckSession, { sessionOnly: true })
const rawHeadEnvResp = await (await origFetch('http://127.0.0.1:${upPort}', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(['GET', 'eggy:sess:' + headCheckSession.sessionId])
})).json() as { result: string }
const decHeadEnv = coreHelpers.decryptJsonEnvelope<any>(rawHeadEnvResp.result, process.env.AUTH_SECRET!)
assert.ok(Array.isArray(decHeadEnv?.profile?.notifications), 'HEAD session envelope must include profile.notifications for base rollback safety')
assert.equal(decHeadEnv?.passwordHash, null, 'HEAD session envelope must not duplicate passwordHash across session keys')

// (h) Pre-upgrade account with sessionEpoch = 1 and missing eggy:acct_epoch key succeeds on profile save
const preUpgradeAcct = { ...sess.createIsolatedSessionRecord({ passwordHash: 'pwd_epoch1' }), sessionEpoch: 1 }
preUpgradeAcct.profile.id = 'usr_pre_upgrade_e1'
preUpgradeAcct.profile.email = 'epoch1@acme.example'
await origFetch('http://127.0.0.1:${upPort}', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(['SET', 'eggy:acct:usr_pre_upgrade_e1', coreHelpers.encryptJsonEnvelope(preUpgradeAcct, process.env.AUTH_SECRET!)])
})
const preUpgradeSess = sess.cloneAccountIntoNewSession(preUpgradeAcct)
preUpgradeSess.profile.displayName = 'Epoch 1 Migrated'
await sess.persistSessionRecord(preUpgradeSess, { updateSecurity: false })
const postEpochKey = await (await origFetch('http://127.0.0.1:${upPort}', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(['GET', 'eggy:acct_epoch:usr_pre_upgrade_e1'])
})).json() as { result: string }
assert.equal(postEpochKey.result, '1')

// (i) M-CRIT-03 & M-CRIT-02(4): Production PostgreSQL-only mode (no Upstash) succeeds end-to-end with zero telemetry disk dump
const { existsSync: fsExists, rmSync: fsRm } = await import('node:fs')
const { join: pathJoin } = await import('node:path')
const telemetryPath = pathJoin(process.cwd(), '.eggy-platform-telemetry.json')
fsRm(telemetryPath, { force: true })
delete process.env.UPSTASH_REDIS_REST_URL
delete process.env.UPSTASH_REDIS_REST_TOKEN
process.env.NODE_ENV = 'production'
process.env.DATABASE_URL = 'postgresql://user:pass@db.acme.example:5432/app'

const pgRows = new Map<string, { v: string; exp: number | null }>()
sess.setPostgresQueryRunnerForTest(async (fn: any) =>
  fn(async (sql: string, params: any[] = []) => {
    const norm = sql.trim().toUpperCase()
    if (norm === 'BEGIN' || norm === 'COMMIT' || norm === 'ROLLBACK' || norm.startsWith('CREATE TABLE')) {
      return { rows: [], rowCount: 0 }
    }
    if (norm.startsWith('SELECT V FROM APP_AUTH_KV WHERE K = $1 AND')) {
      const row = pgRows.get(String(params[0]))
      const nowMs = Number(params[1])
      if (!row || (row.exp !== null && row.exp <= nowMs)) return { rows: [], rowCount: 0 }
      return { rows: [{ v: row.v }], rowCount: 1 }
    }
    if (norm.startsWith('SELECT V FROM APP_AUTH_KV WHERE K = $1 FOR UPDATE')) {
      const row = pgRows.get(String(params[0]))
      return row ? { rows: [{ v: row.v }], rowCount: 1 } : { rows: [], rowCount: 0 }
    }
    if (norm.startsWith('SELECT K FROM APP_AUTH_KV WHERE K = $1 FOR UPDATE')) {
      return pgRows.has(String(params[0])) ? { rows: [{ k: String(params[0]) }], rowCount: 1 } : { rows: [], rowCount: 0 }
    }
    if (norm.includes('WHERE APP_AUTH_KV.EXPIRES_AT_MS IS NOT NULL')) {
      const [k, v, expMs, nowMs] = params
      const cur = pgRows.get(String(k))
      if (cur && (cur.exp === null || cur.exp > Number(nowMs))) return { rows: [], rowCount: 0 }
      pgRows.set(String(k), { v: String(v), exp: expMs === null ? null : Number(expMs) })
      return { rows: [{ k: String(k) }], rowCount: 1 }
    }
    if (norm.includes('RETURNING V')) {
      const [k, expMs, nowMs] = params
      const cur = pgRows.get(String(k))
      const nextVal = !cur || (cur.exp !== null && cur.exp <= Number(nowMs)) ? 1 : Number(cur.v) + 1
      const nextExp = !cur || (cur.exp !== null && cur.exp <= Number(nowMs)) ? Number(expMs) : cur.exp
      pgRows.set(String(k), { v: String(nextVal), exp: nextExp })
      return { rows: [{ v: String(nextVal) }], rowCount: 1 }
    }
    if (norm.startsWith('INSERT INTO APP_AUTH_KV')) {
      const [k, v, expMs = null] = params
      pgRows.set(String(k), { v: String(v), exp: expMs === null ? null : Number(expMs) })
      return { rows: [], rowCount: 1 }
    }
    if (norm.startsWith('DELETE FROM APP_AUTH_KV')) {
      let deleted = 0
      for (const k of (params[0] as string[]) ?? []) {
        if (pgRows.delete(String(k))) deleted += 1
      }
      return { rows: [], rowCount: deleted }
    }
    return { rows: [], rowCount: 0 }
  })
)

assert.equal(await sess.claimAccountEmailAtomically('pgprod@acme.example', 'usr_pg_prod'), true)
assert.equal(await sess.claimAccountEmailAtomically('pgprod@acme.example', 'usr_pg_dup'), false)
const pgRec = sess.createIsolatedSessionRecord({ passwordHash: 'pwd_pg_1' })
pgRec.profile.id = 'usr_pg_prod'
pgRec.profile.email = 'pgprod@acme.example'
pgRec.profile.hasPassword = true
await sess.persistSessionRecord(pgRec, { updateSecurity: true, createAccount: true })
assert.equal(fsExists(telemetryPath), false, 'Production mode must never write .eggy-platform-telemetry.json to disk')
const loadedPgSess = await sess.getSessionRecordById(pgRec.sessionId)
assert.ok(loadedPgSess)
assert.equal(loadedPgSess.profile.email, 'pgprod@acme.example')

const pgChal = coreHelpers.createSignedPasskeyChallenge(
  { purpose: 'authenticate', rpId: 'acme.example.com', origin: 'https://acme.example.com' },
  process.env.AUTH_SECRET!
)
assert.equal(await sess.consumeDurablePasskeyChallengeOnce(pgChal.challengeToken), true)
assert.equal(await sess.consumeDurablePasskeyChallengeOnce(pgChal.challengeToken), false, 'Postgres durable passkey challenge burn must reject replay')
assert.equal(await sess.checkAdaptiveRateLimit('auth', '198.51.100.9', 2, sess.authRateLimiter), true)
assert.equal(await sess.checkAdaptiveRateLimit('auth', '198.51.100.9', 2, sess.authRateLimiter), true)
assert.equal(await sess.checkAdaptiveRateLimit('auth', '198.51.100.9', 2, sess.authRateLimiter), false)

await sess.deleteSessionRecord(pgRec.sessionId, { eraseAccount: true })
assert.equal(await sess.getSessionRecordById(pgRec.sessionId), null)
assert.equal(await sess.findAccountByIdentifier('pgprod@acme.example'), null)
`,
        'utf8'
      )
      const { execFile } = await import('node:child_process')
      const { promisify } = await import('node:util')
      const execFileAsync = promisify(execFile)
      await execFileAsync(
        process.execPath,
        ['--experimental-strip-types', join(probeDir, 'verify-session-invariants.mts')],
        { cwd: sandbox, encoding: 'utf8', env: childEnv }
      )
    } finally {
      await new Promise<void>((r) => upstashSrv.close(() => r()))
    }
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})
