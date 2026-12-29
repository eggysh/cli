/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const BO_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')

test('Backoffice Zero-Trust VPN Gate blocks public IPs in production and allows Tailscale, WireGuard, & secret token', async () => {
  const { evaluateBackofficeVpnAccess } = await import('../lib/vpn-access.ts')

  const denied = evaluateBackofficeVpnAccess(
    {
      url: 'https://backoffice.example.com/',
      headers: { 'x-forwarded-for': '203.0.113.42' },
    },
    { NODE_ENV: 'production', BACKOFFICE_REQUIRE_VPN: '1', TRUST_PROXY: '1' }
  )
  assert.equal(denied.allowed, false)
  assert.equal(denied.reason, 'public_ip_denied')

  const spoofedNoTrustedIngress = evaluateBackofficeVpnAccess(
    {
      url: 'https://backoffice.example.com/',
      headers: { 'x-forwarded-for': '100.88.10.20' },
    },
    { NODE_ENV: 'production', BACKOFFICE_REQUIRE_VPN: '1' }
  )
  assert.equal(spoofedNoTrustedIngress.allowed, false)

  const tailscale = evaluateBackofficeVpnAccess(
    {
      url: 'https://backoffice.example.com/',
      headers: { 'x-forwarded-for': '100.88.10.20' },
    },
    { NODE_ENV: 'production', BACKOFFICE_REQUIRE_VPN: '1', TRUST_PROXY: '1' }
  )
  assert.equal(tailscale.allowed, true)
  assert.equal(tailscale.reason, 'tailscale_cgnat')

  const tunnelHeader = evaluateBackofficeVpnAccess(
    {
      url: 'https://backoffice.example.com/',
      headers: {
        'x-forwarded-for': '203.0.113.42',
        'x-backoffice-vpn-token': 'vpn-secret-0123456789abcdef',
      },
    },
    {
      NODE_ENV: 'production',
      BACKOFFICE_REQUIRE_VPN: '1',
      BACKOFFICE_VPN_HEADER_SECRET: 'vpn-secret-0123456789abcdef',
    }
  )
  assert.equal(tunnelHeader.allowed, true)
  assert.equal(tunnelHeader.reason, 'trusted_vpn_header')
})

test('Backoffice 2-Tier $0 Serverless Tailscale gate handles first-connect CGNAT/NAT64 and per-OS 4s disconnect revocation', async () => {
  const {
    clearTailscaleControlPlaneCacheForTests,
    evaluateBackofficeVpnAccessAsync,
  } = await import('../lib/vpn-access.ts')
  clearTailscaleControlPlaneCacheForTests()

  const fakeSecret = ['tskey', 'client', 'kDemo123', 'secretValue999'].join('-')
  const baseEnv = {
    NODE_ENV: 'production',
    VERCEL: '1',
    BACKOFFICE_REQUIRE_VPN: '1',
    BACKOFFICE_SUPERADMIN_EMAILS: 'owner@acme.example',
    BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS: '1',
    BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: '1',
    BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET: fakeSecret,
  }

  let macConnected = true
  const mockFetch = async (url) => {
    const u = String(url)
    if (u.includes('/oauth/token')) {
      return new Response(JSON.stringify({ access_token: 'tok_demo', expires_in: 3600 }), { status: 200 })
    }
    return new Response(
      JSON.stringify({
        devices: [
          {
            authorized: true,
            connectedToControl: macConnected,
            user: 'owner@acme.example',
            os: 'macOS',
            clientConnectivity: { endpoints: ['140.213.15.35:41641'] },
          },
          {
            authorized: true,
            connectedToControl: true,
            user: 'owner@acme.example',
            os: 'iOS',
            clientConnectivity: { endpoints: ['[2400:9800:a419:e266::1]:41641'] },
          },
        ],
      }),
      { status: 200 }
    )
  }

  const queriedHosts = []
  const mockResolveTxt = async (host) => {
    queriedHosts.push(host)
    if (host === '45.215.112.origin.asn.cymru.com' || host === '15.213.140.origin.asn.cymru.com') {
      return [['24203 | 112.215.0.0/16 | ID | apnic | 2008-01-01']]
    }
    return []
  }

  // Tier 1 exact IP + OS match
  const exactOk = await evaluateBackofficeVpnAccessAsync(
    {
      url: 'https://backoffice.example.com/login',
      headers: {
        'x-vercel-forwarded-for': '140.213.15.35',
        'sec-ch-ua-platform': '"macOS"',
      },
    },
    baseEnv,
    { fetchImpl: mockFetch, resolveTxtImpl: mockResolveTxt, nowMs: 1_000_000 }
  )
  assert.equal(exactOk.allowed, true)
  assert.equal(exactOk.reason, 'tailscale_control_plane_endpoint')
  assert.equal(queriedHosts.length, 0)

  // Tier 2 CGNAT / NAT64 requires explicit BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN=1 (default path is strict exact-IP only)
  const defaultNoAsn = await evaluateBackofficeVpnAccessAsync(
    {
      url: 'https://backoffice.example.com/login',
      headers: {
        'x-vercel-forwarded-for': '112.215.45.173',
        'sec-ch-ua-platform': '"macOS"',
      },
    },
    { ...baseEnv, BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: '0' },
    { fetchImpl: mockFetch, resolveTxtImpl: mockResolveTxt, nowMs: 1_000_250 }
  )
  assert.equal(defaultNoAsn.allowed, false)

  // Tier 2 CGNAT / NAT64 same-OS BGP ASN + Country match (zero host-IP leakage) when explicitly opted in
  const nat64Ok = await evaluateBackofficeVpnAccessAsync(
    {
      url: 'https://backoffice.example.com/login',
      headers: {
        'x-vercel-forwarded-for': '112.215.45.173',
        'sec-ch-ua-platform': '"macOS"',
      },
    },
    baseEnv,
    { fetchImpl: mockFetch, resolveTxtImpl: mockResolveTxt, nowMs: 1_000_500 }
  )
  assert.equal(nat64Ok.allowed, true)
  assert.equal(nat64Ok.reason, 'tailscale_control_plane_cgnat_asn')
  assert.equal(queriedHosts.some((h) => h.includes('173')), false)

  // First disconnect on macOS revokes within 4s even while iOS stays connected on same ISP/Wi-Fi
  macConnected = false
  const macDisconnected = await evaluateBackofficeVpnAccessAsync(
    {
      url: 'https://backoffice.example.com/login',
      headers: {
        'x-vercel-forwarded-for': '112.215.45.173',
        'sec-ch-ua-platform': '"macOS"',
      },
    },
    baseEnv,
    { fetchImpl: mockFetch, resolveTxtImpl: mockResolveTxt, nowMs: 1_005_000 }
  )
  assert.equal(macDisconnected.allowed, false)
  assert.equal(macDisconnected.reason, 'public_ip_denied')
})

test('Backoffice enforces Passkey-primary + Google + Email/Password default login, inset shell, right sidebar, & Users table scrollability', () => {
  assert.equal(existsSync(join(BO_DIR, '../../scripts/provision-backoffice.mjs')), true)
  const privacySrc = readFileSync(join(BO_DIR, 'app/privacy/page.tsx'), 'utf8')
  assert.ok(privacySrc.includes('anonymized /24 IPv4 and /48 IPv6'))
  for (const rel of [
    'proxy.ts',
    'app/layout.tsx',
    'app/page.tsx',
    'app/login/page.tsx',
    'app/forgot/page.tsx',
    'app/reset/page.tsx',
    'app/vpn-required/page.tsx',
    'app/robots.ts',
    'app/sitemap.ts',
    'app/not-found.tsx',
    'app/error.tsx',
    'app/global-error.tsx',
    'components/backoffice-login-shell.tsx',
    'components/backoffice-console-shell.tsx',
    'components/backoffice-right-sidebar.tsx',
    'components/feedback-action-dialog.tsx',
    'components/site-legal-footer.tsx',
    'app/api/feedback/route.ts',
    'components/views/users-tab.tsx',
    'components/views/staff-tab.tsx',
    'components/views/cookies-tab.tsx',
    'components/views/emails-tab.tsx',
    'components/views/alerts-tab.tsx',
    'components/views/security-tab.tsx',
    'lib/owner-onboarding-handoff.ts',
  ]) {
    assert.equal(existsSync(join(BO_DIR, rel)), true, `Missing ${rel}`)
  }

  const loginSrc = readFileSync(join(BO_DIR, 'components/backoffice-login-shell.tsx'), 'utf8')
  const passkeyIdx = loginSrc.indexOf("Sign in with a Passkey")
  const googleIdx = loginSrc.indexOf("Continue with Google")
  const pwSubmitIdx = loginSrc.indexOf("Continue to Backoffice")
  assert.ok(passkeyIdx > 0 && googleIdx > passkeyIdx && pwSubmitIdx > googleIdx)
  assert.match(loginSrc, /variant="default"[\s\S]{0,350}Sign in with a Passkey/)
  assert.match(loginSrc, /variant="outline"[\s\S]{0,350}Continue with Google/)
  assert.match(loginSrc, /type="submit"[\s\S]{0,160}variant="secondary"[\s\S]{0,240}Continue to Backoffice/)
  assert.ok(loginSrc.includes('Copy Temporary Password'))

  const layoutSrc = readFileSync(join(BO_DIR, 'app/layout.tsx'), 'utf8')
  const insetMatches = layoutSrc.match(/has-data-\[variant=inset\]:bg-sidebar/g) ?? []
  assert.ok(insetMatches.length >= 2)

  const consoleSrc = readFileSync(join(BO_DIR, 'components/backoffice-console-shell.tsx'), 'utf8')
  assert.ok(consoleSrc.includes('resolveMainLandingUrl'))
  assert.ok(consoleSrc.includes('BackofficeRightSidebarBoundary'))
  assert.equal(consoleSrc.includes('<SidebarGroupLabel>Surfaces</SidebarGroupLabel>'), false)

  const usersSrc = readFileSync(join(BO_DIR, 'components/views/users-tab.tsx'), 'utf8')
  assert.ok(usersSrc.includes('w-full min-w-0 max-w-full overflow-hidden rounded-xl border'))
  assert.ok(usersSrc.includes('data-[side=right]:sm:max-w-xl'))

  const sessionSrc = readFileSync(join(BO_DIR, 'lib/backoffice-session-server.ts'), 'utf8')
  assert.ok(sessionSrc.includes("BACKOFFICE_SESSION_COOKIE = 'bo_session'"))
  assert.ok(sessionSrc.includes('BACKOFFICE_TOTP_ISSUER'))
  assert.ok(sessionSrc.includes('mustChangePassword'))

  const securitySrc = readFileSync(join(BO_DIR, 'components/views/security-tab.tsx'), 'utf8')
  const s1 = securitySrc.indexOf('Step 1 · Change Generated Initial Password')
  const s2 = securitySrc.indexOf('Step 2 · 3-Channel Phone OTP')
  const s3 = securitySrc.indexOf('Step 3 · 2FA / MFA Authenticator')
  const s4 = securitySrc.indexOf('Step 4 · Setup Passkey')
  assert.ok(s1 > 0 && s2 > s1 && s3 > s2 && s4 > s3, 'Expected 1->2->3->4 onboarding order')
  assert.ok(securitySrc.includes("variant={active ? 'outline' : 'default'}"), 'Verify via must be primary only when unverified')
  assert.ok(securitySrc.includes("variant={item.done ? 'secondary' : 'outline'}"), 'Completed onboarding badges must be non-primary')

  assert.equal(usersSrc.includes("'FREE'"), false, 'UsersTab must use natural Free casing, not all-caps FREE')
  assert.ok(usersSrc.includes('Cookie Consent'), 'UsersTab detail sheet must expose user Cookie Consent status')

  const footerSrc = readFileSync(join(BO_DIR, 'components/site-legal-footer.tsx'), 'utf8')
  for (const label of ['Terms of Service', 'Privacy Policy', 'Cookie']) {
    assert.ok(footerSrc.includes(label), `SiteLegalFooter missing ${label}`)
  }
  assert.ok(footerSrc.includes('FeedbackActionLink'), 'SiteLegalFooter must include FeedbackActionLink')
  assert.equal(footerSrc.includes('>Studio<'), false, 'User Backoffice footer must not include Studio')

  const typesSrc = readFileSync(join(BO_DIR, 'lib/backoffice-types.ts'), 'utf8')
  assert.ok(typesSrc.includes('users: []'))
  assert.ok(typesSrc.includes('tickets: []'))
  assert.ok(typesSrc.includes('incidents: []'))
  assert.ok(typesSrc.includes('cookies: []'))
})
