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

    const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    const b32 = coreMod.generateTotpSecretBase32()
    assert.match(b32, /^[A-Z2-7]{32}$/)
    const totpCode = coreMod.generateTotpCode(b32, 1_700_000_000_000)
    assert.equal(coreMod.verifyTotpCode(b32, totpCode, 1_700_000_000_000), true)

    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const spkiB64 = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64')
    const rpId = 'acme.example.com'
    const origin = 'https://acme.example.com'
    const rpHash = createHash('sha256').update(rpId, 'utf8').digest()

    const regCh = coreMod.createSignedPasskeyChallenge(
      { purpose: 'register', userId: 'usr_alice_01', rpId, origin },
      secret
    )
    const regAuthData = Buffer.alloc(37)
    rpHash.copy(regAuthData, 0)
    regAuthData[32] = 0x05
    regAuthData.writeUInt32BE(1, 33)
    const regClientData = Buffer.from(
      JSON.stringify({ type: 'webauthn.create', challenge: regCh.challenge, origin })
    )
    const regVerified = coreMod.verifyPasskeyRegistrationResponse({
      challengeToken: regCh.challengeToken,
      secret,
      expectedUserId: 'usr_alice_01',
      credentialId: 'cred_es256_alice_01',
      clientDataJSON: regClientData.toString('base64url'),
      authenticatorData: regAuthData.toString('base64url'),
      publicKeySpkiBase64: spkiB64,
      algorithm: 'ES256'
    })
    assert.ok(regVerified)
    assert.equal(regVerified.signCount, 1)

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
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})
