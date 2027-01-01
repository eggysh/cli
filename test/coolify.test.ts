/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  buildCloudProvisioningScript,
  buildCoolifyCloudInitYaml,
  buildCoolifyServerBootstrapScript,
  buildCoolifyTurnkeyConfigScript,
  buildSshTunnelCommand,
  buildSslipRootDomain,
  CliError,
  COOLIFY_CLOUD_PROVIDER_CATALOG,
  COOLIFY_CLOUD_PROVIDERS,
  createStaticPrompter,
  deriveRootDomain,
  ensureHardenedSshPrivateKey,
  isEncryptedOrPrivateCoolifyUrl,
  isPlaceholderExampleDomain,
  isSslipOrMagicIpDomain,
  normalizeCoolifyCloudProvider,
  normalizeUserRootDomain,
  openCoolifyUrlInBrowser,
  RESERVED_CLI_COMMANDS,
  resolveDefaultCloudVmSshUser,
  runCli,
  runCoolifyWorkflow,
  shellEscapePosixPath,
  validateCoolifyBranchName,
  validateCoolifyDomain,
  validateCoolifyHostFingerprint,
  validateCoolifyHostInput,
  validateCoolifyPort,
  validateCoolifyRepoSlug,
  validateCoolifySshUser,
  validateCoolifyUrl,
  writeCommonScaffoldingFiles,
  type CoolifyWorkflowResult
} from '../src/index.js'

test('eggy coolify validators block SSH option injection, --password flags, symlink keys, and malformed hosts', async () => {
  assert.ok(RESERVED_CLI_COMMANDS.has('coolify'))

  assert.equal(validateCoolifyHostInput('203.0.113.42'), '203.0.113.42')
  assert.equal(validateCoolifyHostInput('2001:db8::1'), '2001:db8::1')
  assert.equal(validateCoolifyHostInput('[2001:db8::2]'), '2001:db8::2')
  assert.equal(validateCoolifyHostInput('Prod-Node.Tailnet.ts.net'), 'prod-node.tailnet.ts.net')
  assert.equal(validateCoolifySshUser('ubuntu'), 'ubuntu')
  assert.equal(validateCoolifyPort('2222'), 2222)
  assert.equal(validateCoolifyDomain('https://App.Acme.io/'), 'app.acme.io')
  assert.equal(deriveRootDomain('app.startupku.co.id'), 'startupku.co.id')
  assert.equal(deriveRootDomain('api.v1.eggy.my.id'), 'eggy.my.id')
  assert.equal(deriveRootDomain('portal.acme.co.uk'), 'acme.co.uk')
  assert.equal(deriveRootDomain('app.eggy.sh'), 'eggy.sh')
  assert.equal(deriveRootDomain('app.203-0-113-55.sslip.io'), '203-0-113-55.sslip.io')
  assert.equal(normalizeUserRootDomain('https://www.StartupKu.co.id/'), 'startupku.co.id')
  assert.equal(normalizeUserRootDomain('https://coolify.mybrand.id'), 'mybrand.id')
  assert.equal(buildSslipRootDomain('203.0.113.55'), '203-0-113-55.sslip.io')
  assert.equal(buildSslipRootDomain('2001:db8::42'), '2001-db8--42.sslip.io')
  assert.equal(buildSslipRootDomain('100.88.12.34'), null)
  assert.equal(buildSslipRootDomain('192.168.1.50'), null)
  assert.equal(buildSslipRootDomain('10.0.0.5'), null)
  assert.equal(buildSslipRootDomain('172.20.0.1'), null)
  assert.equal(buildSslipRootDomain('127.0.0.1'), null)
  assert.equal(buildSslipRootDomain('::1'), null)
  assert.equal(buildSslipRootDomain('prod.acme.io'), null)
  assert.equal(isPlaceholderExampleDomain('https://coolify.example.com'), true)
  assert.equal(isPlaceholderExampleDomain('https://coolify.203-0-113-55.sslip.io'), false)
  assert.equal(isSslipOrMagicIpDomain('coolify.203-0-113-55.sslip.io'), true)
  assert.equal(
    buildSshTunnelCommand({
      sshKeyPath: '/home/dev/.ssh/id_ed25519',
      port: 2222,
      user: 'root',
      host: '203.0.113.55'
    }),
    "ssh -i '/home/dev/.ssh/id_ed25519' -o IdentitiesOnly=yes -p 2222 -N -L 8000:127.0.0.1:8000 root@203.0.113.55"
  )
  assert.equal(
    shellEscapePosixPath("/tmp/$evil`id`/key's.pub", 'fallback'),
    "'/tmp/$evil`id`/key'\\''s.pub'"
  )
  assert.equal(validateCoolifyBranchName('main'), 'main')
  assert.equal(validateCoolifyRepoSlug('eggysh/my-saas'), 'eggysh/my-saas')
  assert.throws(() => validateCoolifyBranchName('main\n  run: id'), CliError)
  assert.throws(() => validateCoolifyBranchName('-bad'), CliError)
  assert.throws(() => validateCoolifyRepoSlug('evil;id/repo'), CliError)
  assert.equal(
    openCoolifyUrlInBrowser('javascript:alert(1)', () => ''),
    false
  )
  assert.equal(
    openCoolifyUrlInBrowser('https://coolify.example.com', () => ''),
    false
  )
  assert.equal(
    openCoolifyUrlInBrowser('https://coolify.203-0-113-55.sslip.io', () => '', 'darwin'),
    true
  )
  assert.equal(
    validateCoolifyHostFingerprint('SHA256:0123456789abcdefghijklmnopqrstuvwxyzABCDEFG='),
    'SHA256:0123456789abcdefghijklmnopqrstuvwxyzABCDEFG='
  )

  for (const evilHost of [
    '',
    '-oProxyCommand=touch /tmp/pwn',
    '--help',
    'root@203.0.113.10',
    'https://203.0.113.10',
    '203.0.113.10; id',
    '203.0.113.10$(whoami)'
  ]) {
    assert.throws(() => validateCoolifyHostInput(evilHost), CliError)
  }

  for (const evilUser of ['-oProxyCommand=id', 'ROOT', 'user name', '']) {
    assert.throws(() => validateCoolifySshUser(evilUser), CliError)
  }
  assert.throws(() => validateCoolifyPort('70000'), CliError)
  assert.throws(() => validateCoolifyDomain('localhost'), CliError)
  assert.throws(() => validateCoolifyHostFingerprint('MD5:aa:bb:cc'), CliError)

  // Passing --password via CLI MUST fail closed immediately
  const errLines: string[] = []
  const pwCode = await runCli(['coolify', '--host', '203.0.113.10', '--password', 'hunter2'], {
    stdout: () => {},
    stderr: (l) => errLines.push(l)
  })
  assert.equal(pwCode, 1)
  assert.match(errLines.join('\n'), /--password' is strictly forbidden/)

  // SSH key permissions auto-hardening (0644 -> 0600) & symlink rejection
  const sb = mkdtempSync(join(tmpdir(), 'eggy-coolify-keys-'))
  try {
    const keyFile = join(sb, 'id_ed25519_test')
    writeFileSync(keyFile, '-----BEGIN OPENSSH PRIVATE KEY-----\ntest\n-----END OPENSSH PRIVATE KEY-----\n', {
      mode: 0o644
    })
    chmodSync(keyFile, 0o644)
    const hardened = ensureHardenedSshPrivateKey({ sshKeyPath: keyFile })
    assert.equal(hardened.generated, false)
    assert.equal(statSync(keyFile).mode & 0o777, 0o600)

    const symKey = join(sb, 'symlink_key')
    symlinkSync(keyFile, symKey)
    assert.throws(
      () => ensureHardenedSshPrivateKey({ sshKeyPath: symKey }),
      /symlinks and directories are rejected/
    )
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('eggy coolify interactive & flag workflow verifies SSH access, pins fingerprint, streams Zero-Trust Tailscale/Resend/R2 Coolify bootstrap over stdin, syncs gh secrets via stdin, and passes all verifiers', async () => {
  const sb = mkdtempSync(join(tmpdir(), 'eggy-coolify-e2e-'))
  const repoDir = join(sb, 'repo')
  const homeDir = join(sb, 'home')
  const sshDir = join(homeDir, '.ssh')
  try {
    // 1. Scaffold a fullstack repository with backend deployment = coolify and verify all generated verifiers pass!
    writeCommonScaffoldingFiles({
      localPath: repoDir,
      owner: 'eggysh',
      repoName: 'selfhost-saas',
      description: 'Self-hosted SaaS on Coolify v4',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app',
      projectType: 'fullstack',
      backend: {
        deployment: 'coolify'
      }
    })
    assert.equal(existsSync(join(repoDir, 'Dockerfile')), true)
    assert.equal(existsSync(join(repoDir, 'coolify.compose.yaml')), true)
    assert.equal(existsSync(join(repoDir, '.github/workflows/coolify-deploy.yml')), true)
    assert.equal(existsSync(join(repoDir, 'eggy/COOLIFY_SELF_HOSTING.md')), true)

    const backendVerifyOut = execFileSync(
      process.execPath,
      [join(repoDir, 'scripts/verify-backend-architecture.mjs')],
      { cwd: repoDir, encoding: 'utf8' }
    )
    assert.match(backendVerifyOut, /coolify\) verified cleanly/)

    const prodVerifyOut = execFileSync(
      process.execPath,
      [join(repoDir, 'scripts/verify-production-readiness.mjs')],
      { cwd: repoDir, encoding: 'utf8' }
    )
    assert.match(prodVerifyOut, /verified cleanly/)

    // 2. Prepare fake Ed25519 SSH key and mock exec runner recording SSH + gh secret set calls
    const keyGenCalls: string[][] = []
    const sshCalls: Array<{ args: string[]; input?: string }> = []
    const ghSecretCalls: Array<{ args: string[]; input?: string }> = []
    const expectedFp = 'SHA256:0123456789abcdefghijklmnopqrstuvwxyzABCDEFG='

    const mockExec = (
      file: string,
      args: string[],
      opts?: { cwd?: string; input?: string }
    ): string => {
      if (file === 'git' && args[0] === 'remote') {
        return 'https://github.com/eggysh/selfhost-saas.git\n'
      }
      if (file === 'ssh-keygen' && args.includes('ed25519')) {
        keyGenCalls.push(args)
        const fIdx = args.indexOf('-f')
        const targetKey = args[fIdx + 1]!
        writeFileSync(targetKey, 'PRIVATE_KEY_MOCK\n', { mode: 0o600 })
        writeFileSync(`${targetKey}.pub`, 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMock eggy-coolify\n')
        return 'Generated keypair\n'
      }
      if (file === 'ssh-keyscan') {
        return '198.51.100.77 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIServerHostKey\n'
      }
      if (file === 'ssh-keygen' && args[0] === '-lf') {
        return `256 ${expectedFp} 198.51.100.77 (ED25519)\n`
      }
      if (file === 'ssh') {
        sshCalls.push({ args, input: opts?.input })
        const remoteCmd = args.at(-1) || ''
        if (remoteCmd.includes('EGGY_SSH_OK=1')) {
          return [
            'EGGY_SSH_OK=1',
            'KERNEL=Linux',
            'ARCH=x86_64',
            'DISTRO_ID=ubuntu',
            'DISTRO_VER=24.04',
            'HAS_SUDO=1',
            'RAM_MB=4096',
            'DISK_GB=80',
            'COOLIFY_INSTALLED=0',
            'TAILSCALE_IP='
          ].join('\n')
        }
        return 'EGGY_COOLIFY_RESULT=healthy|TAILSCALE_IP=100.88.12.34\n'
      }
      if (file === 'gh' && args[0] === 'secret' && args[1] === 'set') {
        ghSecretCalls.push({ args, input: opts?.input })
        return ''
      }
      return ''
    }

    // 3. Test MITM SSH fingerprint mismatch aborts immediately BEFORE SSH connection!
    const mitmErr: string[] = []
    const mitmCode = await runCli(
      [
        'coolify',
        '--host',
        '198.51.100.77',
        '--generate-ssh-key',
        '--host-fingerprint',
        'SHA256:ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ=',
        '--domain',
        'app.acme.io',
        '--yes'
      ],
      {
        cwd: repoDir,
        homeDirectory: homeDir,
        sshDir,
        exec: mockExec,
        stdout: () => {},
        stderr: (l) => mitmErr.push(l)
      }
    )
    assert.equal(mitmCode, 1)
    assert.match(mitmErr.join('\n'), /SSH host key fingerprint mismatch/)
    assert.equal(sshCalls.length, 0)

    // 4. Full interactive `eggy coolify` execution with Tailscale, Cloudflare Tunnel, Resend, R2, Coolify API sync, & GitHub Secrets!
    const prompter = createStaticPrompter({
      'Coolify server IP or hostname (IPv4 / IPv6 / Tailscale MagicDNS / FQDN)': '198.51.100.77',
      'SSH username (root or passwordless sudo user)': 'root',
      'SSH port': '2222',
      'SSH key authentication mode (passwords disabled for zero-trust security)':
        'generate-ed25519-key',
      'Path for new Ed25519 SSH private key': join(sshDir, 'id_ed25519_eggy_coolify'),
      'Production application domain (e.g. app.example.com)': 'app.acme.io',
      'Coolify dashboard HTTPS domain (leave blank for private Tailscale-only :8000 access)':
        'coolify.acme.io',
      'Zero-Trust control-plane network security': 'tailscale',
      "Public HTTPS ingress architecture (traefik = Let's Encrypt 80/443, cloudflare-tunnel = 0 open inbound ports)":
        'cloudflare-tunnel',
      'Production PostgreSQL mode (supabase = managed pooled, coolify-postgres = self-hosted PG17 in Coolify)':
        'coolify-postgres',
      'Production Redis mode (upstash-redis = managed serverless, coolify-redis = self-hosted Redis 7 in Coolify)':
        'coolify-redis',
      'Tailscale Auth Key (tskey-auth-... from login.tailscale.com/admin/settings/keys)':
        'tskey-auth-secret-test',
      'Cloudflare Tunnel Token (eyJh... from Zero Trust -> Networks -> Tunnels)':
        'cf-tunnel-secret-token',
      'Coolify API Token (from Keys & Tokens -> API Tokens, for GitHub main release auto-deploy)':
        'coolify_api_tok_secret',
      'Coolify Application UUID (pinned to main branch)': 'app-uuid-prod-01'
    })

    const outLines: string[] = []
    const errLines: string[] = []
    const exitCode = await runCli(
      ['coolify', '--host-fingerprint', expectedFp, '--json'],
      {
        cwd: repoDir,
        homeDirectory: homeDir,
        sshDir,
        exec: mockExec,
        prompter,
        isInteractiveTty: true,
        env: {
          RESEND_API_KEY: 're_mock_secret_do_not_expose_in_argv',
          SENTRY_DSN: 'https://pub@o1.ingest.sentry.io/1'
        },
        stdout: (l) => outLines.push(l),
        stderr: (l) => errLines.push(l)
      }
    )
    assert.equal(exitCode, 0, errLines.join('\n'))

    const result = JSON.parse(outLines.join('\n')) as CoolifyWorkflowResult
    assert.equal(result.mode, 'provisioned')
    assert.equal(result.repository, 'eggysh/selfhost-saas')
    assert.equal(result.mainBranch, 'main')
    assert.equal(result.server.host, '198.51.100.77')
    assert.equal(result.server.port, 2222)
    assert.equal(result.server.preflight?.distroId, 'ubuntu')
    assert.equal(result.server.preflight?.tailscaleIpv4, '100.88.12.34')
    assert.equal(result.domains.appOrigin, 'https://app.acme.io')
    assert.equal(result.domains.coolifyUrl, 'https://coolify.acme.io')
    assert.equal(result.integrations.networkSecurity, 'tailscale')
    assert.equal(result.integrations.ingress, 'cloudflare-tunnel')
    assert.equal(result.integrations.emailProvider, 'resend')
    assert.equal(result.integrations.backupProvider, 'cloudflare-r2')
    assert.equal(result.integrations.databaseMode, 'coolify-postgres')
    assert.equal(result.integrations.redisMode, 'coolify-redis')
    assert.equal(result.coolifyApiConfigured, true)
    assert.deepEqual(result.syncedGithubSecrets, [
      'COOLIFY_URL',
      'COOLIFY_HEALTHCHECK_URL',
      'COOLIFY_API_TOKEN',
      'COOLIFY_APP_UUID',
      'COOLIFY_DEV_HEALTHCHECK_URL',
      'COOLIFY_STG_HEALTHCHECK_URL',
      'COOLIFY_HOT_HEALTHCHECK_URL'
    ])

    // Verify ZERO secrets ever leaked into SSH or gh argv!
    for (const call of sshCalls) {
      const joinedArgs = call.args.join(' ')
      assert.ok(call.args.includes('BatchMode=yes'))
      assert.ok(call.args.includes('PasswordAuthentication=no'))
      assert.ok(call.args.includes('--'))
      assert.doesNotMatch(joinedArgs, /tskey-auth-secret-test/)
      assert.doesNotMatch(joinedArgs, /cf-tunnel-secret-token/)
      assert.doesNotMatch(joinedArgs, /coolify_api_tok_secret/)
      assert.doesNotMatch(joinedArgs, /re_mock_secret_do_not_expose_in_argv/)
    }
    assert.equal(sshCalls.length, 3) // 1. preflight, 2. Coolify/Tailscale/UFW bootstrap, 3. loopback API env sync
    assert.match(sshCalls[1]!.input ?? '', /cdn\.coollabs\.io\/coolify\/install\.sh/)
    assert.match(sshCalls[1]!.input ?? '', /ufw delete allow 8000\/tcp/)
    assert.match(sshCalls[2]!.input ?? '', /127\.0\.0\.1:8000\/api\/v1\/applications/)

    for (const ghCall of ghSecretCalls) {
      assert.doesNotMatch(ghCall.args.join(' '), /coolify_api_tok_secret/)
    }
    assert.equal(
      ghSecretCalls.find((c) => c.args[2] === 'COOLIFY_API_TOKEN')?.input,
      'coolify_api_tok_secret'
    )

    // Verify generated Coolify compose & auto-deploy workflow content + production readiness verifier!
    const composeTxt = readFileSync(join(repoDir, 'coolify.compose.yaml'), 'utf8')
    assert.match(composeTxt, /postgres:17-alpine/)
    assert.match(composeTxt, /redis:7-alpine/)
    assert.match(composeTxt, /RESEND_API_KEY:/)
    assert.match(composeTxt, /R2_BUCKET_NAME:/)

    const deployWf = readFileSync(join(repoDir, '.github/workflows/coolify-deploy.yml'), 'utf8')
    assert.match(deployWf, /branches:\n\s+- main/)
    assert.match(deployWf, /release:\n\s+types:\n\s+- published/)
    assert.match(deployWf, /\/api\/v1\/deploy\?uuid=/)

    const finalVerifyOut = execFileSync(
      process.execPath,
      [join(repoDir, 'scripts/verify-production-readiness.mjs')],
      { cwd: repoDir, encoding: 'utf8' }
    )
    assert.match(finalVerifyOut, /verified cleanly/)
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('eggy coolify multi-cloud catalog sets Google Cloud (Always Free + $300 Credits) as #1 default, rejects Oracle Cloud completely, and provisions Cloud VMs via zero-dep REST API or cloud CLIs', async () => {
  assert.deepEqual(COOLIFY_CLOUD_PROVIDERS, [
    'google-cloud',
    'aws',
    'digitalocean',
    'azure',
    'hetzner',
    'custom-server'
  ])
  assert.equal(COOLIFY_CLOUD_PROVIDER_CATALOG[0]!.id, 'google-cloud')
  assert.equal(COOLIFY_CLOUD_PROVIDER_CATALOG[0]!.tierCategory, 'always-free')
  assert.equal(normalizeCoolifyCloudProvider(undefined), 'google-cloud')

  // Aliases normalize cleanly; Oracle / OCI is strictly rejected
  assert.throws(() => normalizeCoolifyCloudProvider('oracle-cloud'), /Invalid Coolify cloud provider/)
  assert.throws(() => normalizeCoolifyCloudProvider('oci'), /Invalid Coolify cloud provider/)
  assert.equal(normalizeCoolifyCloudProvider('gcp'), 'google-cloud')
  assert.equal(normalizeCoolifyCloudProvider('googlecloud'), 'google-cloud')
  assert.equal(normalizeCoolifyCloudProvider('aws'), 'aws')
  assert.equal(normalizeCoolifyCloudProvider('azure'), 'azure')
  assert.equal(normalizeCoolifyCloudProvider('do'), 'digitalocean')
  assert.equal(normalizeCoolifyCloudProvider('hetzner'), 'hetzner')
  assert.equal(normalizeCoolifyCloudProvider('own-server'), 'custom-server')

  // Cloud-Init & per-provider scripts contain hardened SSH + Tailscale + UFW port 8000 lockdown
  const cloudInit = buildCoolifyCloudInitYaml({
    sshPublicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestKey eggy@cloud',
    networkSecurity: 'tailscale',
    ingress: 'cloudflare-tunnel'
  })
  assert.match(cloudInit, /^#cloud-config/)
  assert.match(cloudInit, /ssh_pwauth: false/)
  assert.match(cloudInit, /ufw delete allow 8000\/tcp/)
  assert.match(cloudInit, /cdn\.coollabs\.io\/coolify\/install\.sh/)

  for (const [provider, expectedCliToken] of [
    ['google-cloud', 'gcloud compute instances create'],
    ['aws', 'aws ec2 run-instances'],
    ['azure', 'az vm create'],
    ['digitalocean', 'doctl compute droplet create'],
    ['hetzner', 'hcloud server create']
  ] as const) {
    const script = buildCloudProvisioningScript({
      provider,
      instanceName: 'eggy-node-01'
    })
    assert.ok(script.includes(expectedCliToken), `Expected ${provider} script to include ${expectedCliToken}`)
  }

  // End-to-end automated VM creation via zero-dependency DigitalOcean REST API v2 + SSH bootstrap
  const sb = mkdtempSync(join(tmpdir(), 'eggy-coolify-multicloud-'))
  const repoDir = join(sb, 'repo')
  const homeDir = join(sb, 'home')
  const sshDir = join(homeDir, '.ssh')
  try {
    const expectedFp = 'SHA256:0123456789abcdefghijklmnopqrstuvwxyzABCDEFG='
    const apiRequests: Array<{ url: string; method: string; body?: string }> = []

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = init?.method || 'GET'
      const body = typeof init?.body === 'string' ? init.body : undefined
      apiRequests.push({ url, method, body })

      if (url === 'https://api.digitalocean.com/v2/account/keys' && method === 'POST') {
        return new Response(JSON.stringify({ ssh_key: { id: 991122 } }), { status: 201 })
      }
      if (url === 'https://api.digitalocean.com/v2/droplets' && method === 'POST') {
        return new Response(JSON.stringify({ droplet: { id: 554433 } }), { status: 202 })
      }
      if (url === 'https://api.digitalocean.com/v2/droplets/554433' && method === 'GET') {
        return new Response(
          JSON.stringify({
            droplet: {
              id: 554433,
              status: 'active',
              networks: {
                v4: [{ type: 'public', ip_address: '203.0.113.88' }]
              }
            }
          }),
          { status: 200 }
        )
      }
      return new Response('Not found', { status: 404 })
    }

    const mockExec = (file: string, args: string[]): string => {
      if (file === 'ssh-keygen' && args.includes('ed25519')) {
        const targetKey = args[args.indexOf('-f') + 1]!
        writeFileSync(targetKey, 'PRIVATE_KEY_MOCK\n', { mode: 0o600 })
        writeFileSync(`${targetKey}.pub`, 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDoKey eggy\n')
        return ''
      }
      if (file === 'ssh-keyscan') {
        return '203.0.113.88 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHost\n'
      }
      if (file === 'ssh-keygen' && args[0] === '-lf') {
        return `256 ${expectedFp} 203.0.113.88 (ED25519)\n`
      }
      if (file === 'ssh') {
        const remoteCmd = args.at(-1) || ''
        if (remoteCmd.includes('EGGY_SSH_OK=1')) {
          return [
            'EGGY_SSH_OK=1',
            'KERNEL=Linux',
            'ARCH=x86_64',
            'DISTRO_ID=ubuntu',
            'DISTRO_VER=24.04',
            'HAS_SUDO=1',
            'RAM_MB=4096',
            'DISK_GB=80',
            'COOLIFY_INSTALLED=1',
            'TAILSCALE_IP=100.77.1.2'
          ].join('\n')
        }
        return 'EGGY_COOLIFY_RESULT=healthy|TAILSCALE_IP=100.77.1.2\n'
      }
      return ''
    }

    const outLines: string[] = []
    const errLines: string[] = []
    const code = await runCli(
      [
        'coolify',
        '--provider',
        'digitalocean',
        '--provision-vm',
        '--region',
        'sgp1',
        '--instance-type',
        's-2vcpu-4gb',
        '--instance-name',
        'eggy-do-prod',
        '--generate-ssh-key',
        '--host-fingerprint',
        expectedFp,
        '--domain',
        'cloud.acme.io',
        '--yes',
        '--json'
      ],
      {
        cwd: repoDir,
        homeDirectory: homeDir,
        sshDir,
        exec: mockExec,
        fetchImpl: mockFetch,
        env: {
          DIGITALOCEAN_ACCESS_TOKEN: 'dop_v1_mock_token_secret'
        },
        stdout: (l) => outLines.push(l),
        stderr: (l) => errLines.push(l)
      }
    )
    assert.equal(code, 0, errLines.join('\n'))
    const parsed = JSON.parse(outLines.join('\n')) as CoolifyWorkflowResult
    assert.equal(parsed.cloud.provider, 'digitalocean')
    assert.equal(parsed.cloud.vmProvisioned, true)
    assert.equal(parsed.cloud.provisionMethod, 'rest-api')
    assert.equal(parsed.server.host, '203.0.113.88')
    assert.ok(parsed.writtenFiles.includes('infra/coolify-cloud-init.yaml'))
    assert.ok(parsed.writtenFiles.includes('infra/provision-coolify-vm.sh'))
    assert.equal(existsSync(join(repoDir, 'infra/coolify-cloud-init.yaml')), true)
    assert.equal(existsSync(join(repoDir, 'infra/provision-coolify-vm.sh')), true)
    assert.equal(apiRequests.length, 3)
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('eggy coolify 1-run turnkey flow accepts --user-domain, auto-configures Cloudflare DNS + Resend SMTP + R2 Backup + Better Stack monitor + 1st-run Admin/API-Token/App-UUID + gh secrets, and auto-opens https://coolify.<user-domain> in a new browser tab', async () => {
  const sb = mkdtempSync(join(tmpdir(), 'eggy-coolify-turnkey-'))
  const repoDir = join(sb, 'repo')
  const homeDir = join(sb, 'home')
  const sshDir = join(homeDir, '.ssh')
  try {
    mkdirSync(repoDir, { recursive: true })
    const expectedFp = 'SHA256:0123456789abcdefghijklmnopqrstuvwxyzABCDEFG='
    const openedUrls: string[] = []
    const ghSecretCalls: Array<{ name: string; value: string }> = []
    const httpCalls: Array<{ url: string; method: string; body?: string }> = []
    const sshScripts: string[] = []

    const mockFetch: typeof fetch = async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = init?.method || 'GET'
      const body = typeof init?.body === 'string' ? init.body : undefined
      httpCalls.push({ url, method, body })

      if (url.startsWith('https://api.cloudflare.com/client/v4/zones?name=startupku.co.id')) {
        return new Response(
          JSON.stringify({ success: true, result: [{ id: 'cf-zone-01', name: 'startupku.co.id' }] }),
          { status: 200 }
        )
      }
      if (url.includes('api.cloudflare.com/client/v4/zones/cf-zone-01/dns_records?')) {
        return new Response(JSON.stringify({ success: true, result: [] }), { status: 200 })
      }
      if (
        url === 'https://api.cloudflare.com/client/v4/zones/cf-zone-01/dns_records' &&
        method === 'POST'
      ) {
        return new Response(JSON.stringify({ success: true, result: { id: 'dns-rec-1' } }), {
          status: 200
        })
      }
      if (url === 'https://api.resend.com/domains' && method === 'GET') {
        return new Response(
          JSON.stringify({ data: [{ name: 'startupku.co.id', status: 'verified' }] }),
          { status: 200 }
        )
      }
      if (url === 'https://uptime.betterstack.com/api/v2/monitors' && method === 'POST') {
        return new Response(JSON.stringify({ data: { id: 'bs-mon-01' } }), { status: 201 })
      }
      return new Response('Not found', { status: 404 })
    }

    const mockExec = (
      file: string,
      args: string[],
      opts?: { cwd?: string; input?: string }
    ): string => {
      if (file === 'git' && args[0] === 'remote') {
        return 'https://github.com/eggysh/startupku-web.git\n'
      }
      if (file === 'ssh-keygen' && args.includes('ed25519')) {
        const targetKey = args[args.indexOf('-f') + 1]!
        writeFileSync(targetKey, 'PRIVATE_KEY_MOCK\n', { mode: 0o600 })
        writeFileSync(`${targetKey}.pub`, 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITurnkey eggy\n')
        return ''
      }
      if (file === 'ssh-keyscan') {
        return '203.0.113.55 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHost55\n'
      }
      if (file === 'ssh-keygen' && args[0] === '-lf') {
        return `256 ${expectedFp} 203.0.113.55 (ED25519)\n`
      }
      if (file === 'ssh') {
        const remoteCmd = args.at(-1) || ''
        if (remoteCmd.includes('EGGY_SSH_OK=1')) {
          return [
            'EGGY_SSH_OK=1',
            'KERNEL=Linux',
            'ARCH=x86_64',
            'DISTRO_ID=ubuntu',
            'DISTRO_VER=24.04',
            'HAS_SUDO=1',
            'RAM_MB=4096',
            'DISK_GB=60',
            'COOLIFY_INSTALLED=0',
            'TAILSCALE_IP='
          ].join('\n')
        }
        sshScripts.push(opts?.input ?? '')
        if ((opts?.input ?? '').includes('cdn.coollabs.io/coolify/install.sh')) {
          return 'EGGY_COOLIFY_RESULT=healthy|TAILSCALE_IP=100.90.10.5\n'
        }
        // Simulate 1st-run turnkey container + loopback API response (0 prior admin/tokens/apps!)
        return [
          'EGGY_TURNKEY_SMTP=1',
          'EGGY_ADMIN_BOOTSTRAPPED=1',
          'EGGY_MINTED_API_TOKEN=1|minted_sanctum_coolify_token_secret',
          'EGGY_TURNKEY_R2_S3=1',
          'EGGY_MINTED_APP_UUID=app-minted-uuid-99',
          'EGGY_TURNKEY_API_SYNCED=1'
        ].join('\n')
      }
      if (file === 'gh' && args[0] === 'secret' && args[1] === 'set') {
        ghSecretCalls.push({ name: args[2]!, value: opts?.input ?? '' })
        return ''
      }
      return ''
    }

    const outLines: string[] = []
    const errLines: string[] = []
    const code = await runCli(
      [
        'coolify',
        '--user-domain',
        'https://www.StartupKu.co.id/',
        '--host',
        '203.0.113.55',
        '--generate-ssh-key',
        '--host-fingerprint',
        expectedFp,
        '--yes',
        '--json'
      ],
      {
        cwd: repoDir,
        homeDirectory: homeDir,
        sshDir,
        exec: mockExec,
        fetchImpl: mockFetch,
        openBrowserImpl: (url) => {
          openedUrls.push(url)
          return true
        },
        env: {
          CLOUDFLARE_API_TOKEN: 'cf_dns_edit_token_mock',
          RESEND_API_KEY: 're_live_mock_key',
          R2_ACCOUNT_ID: 'cf_acc_123',
          R2_ACCESS_KEY_ID: 'r2_ak_123',
          R2_SECRET_ACCESS_KEY: 'r2_sk_123',
          R2_BUCKET_NAME: 'startupku-backups',
          BETTERSTACK_API_KEY: 'bs_uptime_key_mock',
          SENTRY_DSN: 'https://pub@o1.ingest.sentry.io/99'
        },
        stdout: (l) => outLines.push(l),
        stderr: (l) => errLines.push(l)
      }
    )

    assert.equal(code, 0, errLines.join('\n'))
    const result = JSON.parse(outLines.join('\n')) as CoolifyWorkflowResult

    // 1. User domain auto-derived multi-TLD subdomains & sender emails cleanly
    assert.equal(result.domains.userDomain, 'startupku.co.id')
    assert.equal(result.domains.appDomain, 'app.startupku.co.id')
    assert.equal(result.domains.appOrigin, 'https://app.startupku.co.id')
    assert.equal(result.domains.coolifyDomain, 'coolify.startupku.co.id')
    assert.equal(result.domains.coolifyUrl, 'https://coolify.startupku.co.id')

    // 2. Auto-opened new browser tab directly to https://coolify.[user-domain]!
    assert.equal(result.browserOpened, true)
    assert.equal(result.openedBrowserUrl, 'https://coolify.startupku.co.id')
    assert.deepEqual(openedUrls, ['https://coolify.startupku.co.id'])

    // 3. All 3rd-party services & 1st-run Coolify chicken-and-egg items are 100% ready in 1 single run!
    assert.equal(result.coolifyApiConfigured, true)
    assert.equal(result.coolifyAppUuid, 'app-minted-uuid-99')
    assert.deepEqual(result.thirdPartyReadiness.cloudflareDnsSynced, [
      'coolify.startupku.co.id',
      'app.startupku.co.id',
      'dev.startupku.co.id',
      'stg.startupku.co.id',
      'hot.startupku.co.id',
      'api.startupku.co.id'
    ])
    assert.equal(result.thirdPartyReadiness.tailscaleReady, true)
    assert.equal(result.thirdPartyReadiness.resendAppConfigured, true)
    assert.equal(result.thirdPartyReadiness.resendSystemSmtpConfigured, true)
    assert.equal(result.thirdPartyReadiness.resendApiVerified, true)
    assert.equal(result.thirdPartyReadiness.r2AppConfigured, true)
    assert.equal(result.thirdPartyReadiness.r2CoolifyBackupConfigured, true)
    assert.equal(result.thirdPartyReadiness.betterStackMonitorCreated, true)
    assert.equal(result.thirdPartyReadiness.sentryConfigured, true)
    assert.equal(result.thirdPartyReadiness.authSecretGenerated, true)
    assert.equal(result.thirdPartyReadiness.adminBootstrapped, true)
    assert.ok(result.thirdPartyReadiness.adminCredentialsFile)
    assert.equal(
      statSync(result.thirdPartyReadiness.adminCredentialsFile!).mode & 0o777,
      0o600
    )

    // 4. Minted token & UUID were synced directly to GitHub Actions secrets in the same 1st run!
    assert.deepEqual(
      ghSecretCalls.map((c) => c.name),
      [
        'COOLIFY_URL',
        'COOLIFY_HEALTHCHECK_URL',
        'COOLIFY_API_TOKEN',
        'COOLIFY_APP_UUID',
        'COOLIFY_DEV_HEALTHCHECK_URL',
        'COOLIFY_STG_HEALTHCHECK_URL',
        'COOLIFY_HOT_HEALTHCHECK_URL'
      ]
    )
    assert.equal(
      ghSecretCalls.find((c) => c.name === 'COOLIFY_URL')?.value,
      'https://coolify.startupku.co.id'
    )
    assert.equal(
      ghSecretCalls.find((c) => c.name === 'COOLIFY_API_TOKEN')?.value,
      '1|minted_sanctum_coolify_token_secret'
    )
    assert.equal(
      ghSecretCalls.find((c) => c.name === 'COOLIFY_APP_UUID')?.value,
      'app-minted-uuid-99'
    )

    // 5. Compose defaults sender email & status page to the user's root domain (startupku.co.id)
    const compose = readFileSync(join(repoDir, 'coolify.compose.yaml'), 'utf8')
    assert.match(compose, /noreply@startupku\.co\.id/)
    assert.match(compose, /https:\/\/status\.startupku\.co\.id/)
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('eggy coolify zero-domain flows auto-provision free sslip.io HTTPS (on existing VPS IP & --provision-vm), fallback cleanly to Tailscale private :8000 or SSH tunnel, and never auto-open example.com', async () => {
  const sb = mkdtempSync(join(tmpdir(), 'eggy-coolify-zerodomain-'))
  const repoDir = join(sb, 'repo')
  const homeDir = join(sb, 'home')
  const sshDir = join(homeDir, '.ssh')
  try {
    mkdirSync(repoDir, { recursive: true })
    const expectedFp = 'SHA256:0123456789abcdefghijklmnopqrstuvwxyzABCDEFG='
    const openedUrls: string[] = []
    const httpCalls: string[] = []
    let activeTailscaleIp = '100.88.12.34'

    const mockFetch: typeof fetch = async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = init?.method || 'GET'
      httpCalls.push(`${method} ${url}`)

      if (url === 'https://api.digitalocean.com/v2/account/keys' && method === 'POST') {
        return new Response(JSON.stringify({ ssh_key: { id: 101 } }), { status: 201 })
      }
      if (url === 'https://api.digitalocean.com/v2/droplets' && method === 'POST') {
        return new Response(
          JSON.stringify({
            droplet: {
              id: 202,
              networks: { v4: [{ type: 'public', ip_address: '203.0.113.88' }] }
            }
          }),
          { status: 202 }
        )
      }
      if (url === 'https://api.resend.com/domains' && method === 'GET') {
        return new Response(JSON.stringify({ data: [] }), { status: 200 })
      }
      if (url === 'https://uptime.betterstack.com/api/v2/monitors' && method === 'POST') {
        return new Response(JSON.stringify({ data: { id: 'bs-sslip-01' } }), { status: 201 })
      }
      return new Response('Not found', { status: 404 })
    }

    const mockExec = (
      file: string,
      args: string[],
      opts?: { cwd?: string; input?: string }
    ): string => {
      if (file === 'git' && args[0] === 'remote') {
        return 'https://github.com/eggysh/zerodomain-saas.git\n'
      }
      if (file === 'ssh-keygen' && args.includes('ed25519')) {
        const targetKey = args[args.indexOf('-f') + 1]!
        writeFileSync(targetKey, 'PRIVATE_KEY_MOCK\n', { mode: 0o600 })
        writeFileSync(`${targetKey}.pub`, 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIZero eggy\n')
        return ''
      }
      if (file === 'ssh-keyscan') {
        const scannedHost = args.at(-1) || '203.0.113.55'
        return `${scannedHost} ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHost\n`
      }
      if (file === 'ssh-keygen' && args[0] === '-lf') {
        return `256 ${expectedFp} host (ED25519)\n`
      }
      if (file === 'ssh') {
        const remoteCmd = args.at(-1) || ''
        if (remoteCmd.includes('EGGY_SSH_OK=1')) {
          return [
            'EGGY_SSH_OK=1',
            'KERNEL=Linux',
            'ARCH=x86_64',
            'DISTRO_ID=ubuntu',
            'DISTRO_VER=24.04',
            'HAS_SUDO=1',
            'RAM_MB=4096',
            'DISK_GB=60',
            'COOLIFY_INSTALLED=0',
            `TAILSCALE_IP=${activeTailscaleIp}`
          ].join('\n')
        }
        if ((opts?.input ?? '').includes('cdn.coollabs.io/coolify/install.sh')) {
          return `EGGY_COOLIFY_RESULT=healthy|TAILSCALE_IP=${activeTailscaleIp}\n`
        }
        return [
          'EGGY_TURNKEY_SMTP=1',
          'EGGY_ADMIN_BOOTSTRAPPED=1',
          'EGGY_MINTED_API_TOKEN=1|minted_zerodomain_token',
          'EGGY_MINTED_APP_UUID=app-zerodomain-01',
          'EGGY_TURNKEY_API_SYNCED=1'
        ].join('\n')
      }
      return ''
    }

    // Scenario A: Existing VPS IP without any custom domain -> auto-assigns sslip.io HTTPS & auto-opens https://coolify.203-0-113-55.sslip.io
    const outA: string[] = []
    const errA: string[] = []
    const codeA = await runCli(
      [
        'coolify',
        '--host',
        '203.0.113.55',
        '--generate-ssh-key',
        '--host-fingerprint',
        expectedFp,
        '--yes',
        '--json'
      ],
      {
        cwd: repoDir,
        homeDirectory: homeDir,
        sshDir,
        exec: mockExec,
        fetchImpl: mockFetch,
        openBrowserImpl: (url) => {
          openedUrls.push(url)
          return true
        },
        env: {
          CLOUDFLARE_API_TOKEN: 'cf_token_should_skip_sslip',
          RESEND_API_KEY: 're_live_zero_domain',
          BETTERSTACK_API_KEY: 'bs_live_zero_domain'
        },
        stdout: (l) => outA.push(l),
        stderr: (l) => errA.push(l)
      }
    )
    assert.equal(codeA, 0, errA.join('\n'))
    const resA = JSON.parse(outA.join('\n')) as CoolifyWorkflowResult
    assert.equal(resA.domains.userDomain, null)
    assert.equal(resA.domains.zeroDomainMode, 'sslip-https')
    assert.equal(resA.domains.appDomain, 'app.203-0-113-55.sslip.io')
    assert.equal(resA.domains.devDomain, 'dev.203-0-113-55.sslip.io')
    assert.equal(resA.domains.stgDomain, 'stg.203-0-113-55.sslip.io')
    assert.equal(resA.domains.hotDomain, 'hot.203-0-113-55.sslip.io')
    assert.equal(resA.domains.coolifyDomain, 'coolify.203-0-113-55.sslip.io')
    assert.equal(resA.domains.coolifyUrl, 'https://coolify.203-0-113-55.sslip.io')
    assert.equal(resA.domains.sshTunnelCommand, null)
    assert.equal(resA.browserOpened, true)
    assert.equal(resA.openedBrowserUrl, 'https://coolify.203-0-113-55.sslip.io')
    assert.equal(resA.thirdPartyReadiness.betterStackMonitorCreated, true)
    assert.deepEqual(resA.thirdPartyReadiness.cloudflareDnsSynced, [])
    assert.equal(
      httpCalls.some((c) => c.includes('api.cloudflare.com')),
      false
    )
    const composeA = readFileSync(join(repoDir, 'coolify.compose.yaml'), 'utf8')
    assert.match(composeA, /onboarding@resend\.dev/)

    // Scenario B: --provision-vm without any custom domain -> dynamically upgrades to https://coolify.203-0-113-88.sslip.io after VM IP creation!
    openedUrls.length = 0
    const outB: string[] = []
    const errB: string[] = []
    const codeB = await runCli(
      [
        'coolify',
        '--provider',
        'digitalocean',
        '--provision-vm',
        '--generate-ssh-key',
        '--host-fingerprint',
        expectedFp,
        '--yes',
        '--json'
      ],
      {
        cwd: repoDir,
        homeDirectory: homeDir,
        sshDir,
        exec: mockExec,
        fetchImpl: mockFetch,
        openBrowserImpl: (url) => {
          openedUrls.push(url)
          return true
        },
        env: {
          DIGITALOCEAN_ACCESS_TOKEN: 'dop_v1_zero_domain_mock'
        },
        stdout: (l) => outB.push(l),
        stderr: (l) => errB.push(l)
      }
    )
    assert.equal(codeB, 0, errB.join('\n'))
    const resB = JSON.parse(outB.join('\n')) as CoolifyWorkflowResult
    assert.equal(resB.domains.zeroDomainMode, 'sslip-https')
    assert.equal(resB.domains.appDomain, 'app.203-0-113-88.sslip.io')
    assert.equal(resB.domains.devDomain, 'dev.203-0-113-88.sslip.io')
    assert.equal(resB.domains.stgDomain, 'stg.203-0-113-88.sslip.io')
    assert.equal(resB.domains.hotDomain, 'hot.203-0-113-88.sslip.io')
    assert.equal(resB.domains.coolifyUrl, 'https://coolify.203-0-113-88.sslip.io')
    assert.deepEqual(openedUrls, ['https://coolify.203-0-113-88.sslip.io'])

    // Scenario C: Private Tailscale zero-domain (--coolify-domain none) -> auto-opens http://100.88.12.34:8000
    openedUrls.length = 0
    const outC: string[] = []
    const codeC = await runCli(
      [
        'coolify',
        '--host',
        '203.0.113.55',
        '--coolify-domain',
        'none',
        '--host-fingerprint',
        expectedFp,
        '--yes',
        '--json'
      ],
      {
        cwd: repoDir,
        homeDirectory: homeDir,
        sshDir,
        exec: mockExec,
        fetchImpl: mockFetch,
        openBrowserImpl: (url) => {
          openedUrls.push(url)
          return true
        },
        stdout: (l) => outC.push(l),
        stderr: () => {}
      }
    )
    assert.equal(codeC, 0)
    const resC = JSON.parse(outC.join('\n')) as CoolifyWorkflowResult
    assert.equal(resC.domains.zeroDomainMode, 'tailscale-private')
    assert.equal(resC.domains.coolifyDomain, null)
    assert.equal(resC.domains.coolifyUrl, 'http://100.88.12.34:8000')
    assert.deepEqual(openedUrls, ['http://100.88.12.34:8000'])

    // Scenario D: Strict UFW-only without Tailscale or public Coolify domain -> provides exact SSH tunnel command & does NOT open dead browser tab
    openedUrls.length = 0
    activeTailscaleIp = ''
    const outD: string[] = []
    const codeD = await runCli(
      [
        'coolify',
        '--host',
        '203.0.113.55',
        '--network-security',
        'ufw-only',
        '--coolify-domain',
        'none',
        '--host-fingerprint',
        expectedFp,
        '--yes',
        '--json'
      ],
      {
        cwd: repoDir,
        homeDirectory: homeDir,
        sshDir,
        exec: mockExec,
        fetchImpl: mockFetch,
        openBrowserImpl: (url) => {
          openedUrls.push(url)
          return true
        },
        stdout: (l) => outD.push(l),
        stderr: () => {}
      }
    )
    assert.equal(codeD, 0)
    const resD = JSON.parse(outD.join('\n')) as CoolifyWorkflowResult
    assert.equal(resD.domains.zeroDomainMode, 'ssh-tunnel')
    assert.equal(resD.domains.coolifyUrl, 'http://127.0.0.1:8000')
    assert.match(resD.domains.sshTunnelCommand ?? '', /-N -L 8000:127\.0\.0\.1:8000 root@203\.0\.113\.55/)
    assert.equal(resD.browserOpened, false)
    assert.deepEqual(openedUrls, [])
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('eggy coolify deep hardening: blocks path/branch injection, hides curl tokens from ps aux, overrides Ubuntu 24.04 ssh.socket, retries VM SSH boot, preserves custom Dockerfile, registers private Deploy Key + R2 schedule, and polls deployment_uuid', async () => {
  // 1. Cloud-provider default SSH usernames prevent AWS/Azure/GCP lockout
  assert.equal(resolveDefaultCloudVmSshUser('aws'), 'ubuntu')
  assert.equal(resolveDefaultCloudVmSshUser('azure'), 'ubuntu')
  assert.equal(resolveDefaultCloudVmSshUser('google-cloud'), 'eggyadmin')
  assert.equal(resolveDefaultCloudVmSshUser('digitalocean'), 'root')
  assert.equal(resolveDefaultCloudVmSshUser('hetzner'), 'root')

  // 2. Shell injection resistance in cloud CLI scripts + 0 open 80/443 ports in cloudflare-tunnel mode
  const evilPath = '/tmp/$(touch /tmp/pwn)/id_ed25519.pub'
  const awsTunnelScript = buildCloudProvisioningScript({
    provider: 'aws',
    instanceName: 'zero-port-aws',
    sshPublicKeyPath: evilPath,
    cloudInitPath: '/tmp/`whoami`/cloud-init.yaml',
    ingress: 'cloudflare-tunnel',
    sshPort: 2222
  })
  assert.ok(awsTunnelScript.includes("SSH_PUB_FILE='/tmp/$(touch /tmp/pwn)/id_ed25519.pub'"))
  assert.ok(awsTunnelScript.includes("CLOUD_INIT_FILE='/tmp/`whoami`/cloud-init.yaml'"))
  assert.match(awsTunnelScript, /--port 2222/)
  assert.doesNotMatch(awsTunnelScript, /--port 80\b/)
  assert.doesNotMatch(awsTunnelScript, /--port 443\b/)

  // 3. Ubuntu 24.04 ssh.socket custom-port anti-lockout & cross-distro firewalld/iptables fallback
  const customPortCloudInit = buildCoolifyCloudInitYaml({
    sshPort: 2222,
    networkSecurity: 'tailscale',
    ingress: 'cloudflare-tunnel'
  })
  assert.match(customPortCloudInit, /ssh\.socket\.d\/override\.conf/)
  assert.match(customPortCloudInit, /ListenStream=0\.0\.0\.0:2222/)
  assert.doesNotMatch(customPortCloudInit, /ufw allow 80\/tcp/)

  const bootstrapSh = buildCoolifyServerBootstrapScript({
    networkSecurity: 'tailscale',
    ingress: 'traefik',
    sshPort: 2222,
    sshPublicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAuditKey eggy@audit'
  })
  assert.match(bootstrapSh, /HAS_AUTHORIZED_SSH_KEY/)
  assert.match(bootstrapSh, /firewall-cmd --permanent --remove-port=8000\/tcp/)
  assert.match(bootstrapSh, /iptables -C INPUT/)
  assert.match(bootstrapSh, /--proto '=https' --tlsv1\.2/)

  // 4. Turnkey script hides Bearer token & secret envs from curl argv (`--config -` & `--data-binary`)
  const turnkeySh = buildCoolifyTurnkeyConfigScript({
    coolifyUrl: 'https://coolify.203-0-113-55.sslip.io',
    appDomain: 'app.203-0-113-55.sslip.io',
    appOrigin: 'https://app.203-0-113-55.sslip.io',
    appPort: 3000,
    projectName: 'audit-app',
    repository: 'eggysh/private-saas',
    isPrivateRepo: true,
    useDockerCompose: true,
    mainBranch: 'main',
    adminEmail: 'admin@coolify.local',
    adminPassword: 'super_secret_admin_pw',
    existingApiToken: 'tok_secret_123',
    existingAppUuid: '',
    resendSmtp: {
      enabled: true,
      host: 'smtp.resend.com',
      port: 465,
      apiKey: 're_secret_123',
      fromAddress: 'onboarding@resend.dev',
      fromName: 'Audit Coolify'
    },
    r2Backup: {
      enabled: true,
      accountId: 'acc1',
      accessKeyId: 'ak1',
      secretAccessKey: 'sk1',
      bucket: 'bkt1'
    },
    envs: [{ key: 'AUTH_SECRET', value: 'env_secret_val', is_preview: false }]
  })
  assert.doesNotMatch(turnkeySh, /curl[^\n]*-H "Authorization: Bearer/)
  assert.match(turnkeySh, /curl -fsS --max-time 20 -X "\$method" --data-binary "@\$\{tmp_payload\}" --config -/)
  assert.match(turnkeySh, /applications\/dockercompose/)
  assert.match(turnkeySh, /applications\/private-deploy-key/)
  const phpB64Match = turnkeySh.match(/PHP_CODE=\$\(printf '%s' "([A-Za-z0-9+/=]+)"/)
  assert.ok(phpB64Match?.[1])
  const decodedPhp = Buffer.from(phpB64Match![1]!, 'base64').toString('utf8')
  assert.match(decodedPhp, /ScheduledDatabaseBackup/)
  assert.match(decodedPhp, /PrivateKey/)
  assert.match(decodedPhp, /EGGY_EXISTING_ADMIN_EMAIL=/)

  // 5. E2E: Newly provisioned VM transient SSH boot-wait retry (2 Connection Refused -> 3rd succeeds),
  //    custom Go Dockerfile preserved (not overwritten!), npm single-app detection, private GitHub Deploy Key sync,
  //    R2 backup schedule, Tailscale login URL notice, and deployment_uuid CI polling!
  const sb = mkdtempSync(join(tmpdir(), 'eggy-coolify-audit-'))
  const repoDir = join(sb, 'go-or-custom-repo')
  const homeDir = join(sb, 'home')
  const sshDir = join(homeDir, '.ssh')
  try {
    mkdirSync(repoDir, { recursive: true })
    const customGoDockerfile = 'FROM golang:1.24-alpine\nCMD ["/bin/server"]\n'
    writeFileSync(join(repoDir, 'Dockerfile'), customGoDockerfile, 'utf8')
    writeFileSync(join(repoDir, 'package-lock.json'), '{"lockfileVersion":3}\n', 'utf8')

    let preflightAttempts = 0
    const deployKeyCalls: Array<{ args: string[]; input?: string }> = []

    const res = await runCoolifyWorkflow({
      cwd: repoDir,
      homeDirectory: homeDir,
      sshDir,
      cloudProvider: 'hetzner',
      provisionVm: true,
      generateSshKey: true,
      yes: true,
      noBrowser: true,
      sshBootMaxRetries: 5,
      sshBootRetryDelayMs: 1,
      databaseMode: 'coolify-postgres',
      env: {
        HCLOUD_TOKEN: 'hcloud_tok_audit',
        R2_ACCOUNT_ID: 'acc_r2',
        R2_ACCESS_KEY_ID: 'ak_r2',
        R2_SECRET_ACCESS_KEY: 'sk_r2',
        R2_BUCKET_NAME: 'audit-bkt'
      },
      fetchImpl: async (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        if (url === 'https://api.hetzner.cloud/v1/ssh_keys' && init?.method === 'POST') {
          return new Response(JSON.stringify({ ssh_key: { id: 77 } }), { status: 201 })
        }
        if (url === 'https://api.hetzner.cloud/v1/servers' && init?.method === 'POST') {
          return new Response(
            JSON.stringify({ server: { public_net: { ipv4: { ip: '203.0.113.99' } } } }),
            { status: 201 }
          )
        }
        return new Response('Not found', { status: 404 })
      },
      exec: (file, args, opts) => {
        if (file === 'git' && args[0] === 'remote') {
          return 'https://github.com/eggysh/private-go-app.git\n'
        }
        if (file === 'gh' && args[0] === 'repo' && args[1] === 'view') {
          return 'true\n'
        }
        if (file === 'gh' && args[0] === 'repo' && args[1] === 'deploy-key') {
          deployKeyCalls.push({ args, input: opts?.input })
          return ''
        }
        if (file === 'ssh-keygen' && args.includes('ed25519')) {
          const targetKey = args[args.indexOf('-f') + 1]!
          writeFileSync(targetKey, 'PRIVATE_KEY_MOCK\n', { mode: 0o600 })
          writeFileSync(`${targetKey}.pub`, 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHetzner eggy\n')
          return ''
        }
        if (file === 'ssh') {
          const remoteCmd = args.at(-1) || ''
          if (remoteCmd.includes('EGGY_SSH_OK=1')) {
            preflightAttempts += 1
            if (preflightAttempts < 3) {
              throw new Error('ssh: connect to host 203.0.113.99 port 22: Connection refused')
            }
            return [
              'EGGY_SSH_OK=1',
              'KERNEL=Linux',
              'ARCH=aarch64',
              'DISTRO_ID=rocky',
              'DISTRO_VER=9.4',
              'HAS_SUDO=1',
              'RAM_MB=4096',
              'DISK_GB=40',
              'COOLIFY_INSTALLED=0',
              'TAILSCALE_IP='
            ].join('\n')
          }
          if ((opts?.input ?? '').includes('cdn.coollabs.io/coolify/install.sh')) {
            return 'EGGY_COOLIFY_RESULT=healthy|TAILSCALE_IP=|TAILSCALE_LOGIN_URL=https://login.tailscale.com/a/abc123def456\n'
          }
          return [
            'EGGY_ADMIN_BOOTSTRAPPED=1',
            'EGGY_MINTED_API_TOKEN=2|hetzner_tok',
            'EGGY_DEPLOY_KEY_UUID=pk-uuid-01',
            'EGGY_DEPLOY_PUBLIC_KEY=ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDeployKey deploy@coolify',
            'EGGY_TURNKEY_R2_S3=1',
            'EGGY_TURNKEY_R2_SCHEDULE=1',
            'EGGY_MINTED_APP_UUID=app-hetzner-01',
            'EGGY_TURNKEY_API_SYNCED=1',
            'EGGY_HTTPS_READY=1'
          ].join('\n')
        }
        return ''
      }
    })

    assert.equal(preflightAttempts, 3)
    assert.equal(res.domains.coolifyUrl, 'https://coolify.203-0-113-99.sslip.io')
    assert.equal(res.thirdPartyReadiness.deployKeyConfigured, true)
    assert.equal(res.thirdPartyReadiness.r2BackupScheduled, true)
    assert.equal(
      res.thirdPartyReadiness.tailscaleLoginUrl,
      'https://login.tailscale.com/a/abc123def456'
    )
    assert.equal(deployKeyCalls.length, 1)
    assert.match(deployKeyCalls[0]!.input ?? '', /^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDeployKey/)

    // Custom Go Dockerfile was preserved untouched!
    assert.equal(readFileSync(join(repoDir, 'Dockerfile'), 'utf8'), customGoDockerfile)
    assert.equal(res.writtenFiles.includes('Dockerfile'), false)
    assert.ok(res.warnings.some((w) => w.includes("Preserved existing custom 'Dockerfile'")))

    // Deploy workflow polls deployment_uuid and hides COOLIFY_API_TOKEN via `curl ... --config -`
    const wf = readFileSync(join(repoDir, '.github/workflows/coolify-deploy.yml'), 'utf8')
    assert.match(wf, /\/api\/v1\/deployments\/\$\{DEPLOYMENT_UUID\}/)
    assert.doesNotMatch(wf, /-H "Authorization: Bearer/)
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('TODO 6 hardening: validateCoolifyUrl, secret CLI flag rejection, symlink overwrite defense, custom SSH Port in sshd_config.d, and cleartext HTTP secret-sync refusal', async () => {
  assert.equal(
    validateCoolifyUrl('https://coolify.acme.io/'),
    'https://coolify.acme.io'
  )
  assert.equal(
    validateCoolifyUrl('http://100.88.12.34:8000/'),
    'http://100.88.12.34:8000'
  )
  assert.equal(
    validateCoolifyUrl('http://127.0.0.1:8000'),
    'http://127.0.0.1:8000'
  )
  assert.equal(isEncryptedOrPrivateCoolifyUrl('https://coolify.acme.io'), true)
  assert.equal(isEncryptedOrPrivateCoolifyUrl('http://100.88.12.34:8000'), true)
  assert.equal(isEncryptedOrPrivateCoolifyUrl('http://203.0.113.55:8000'), false)

  for (const unsafeUrl of [
    'http://203.0.113.55:8000',
    'http://coolify.acme.io',
    'https://admin:hunter2@coolify.acme.io',
    'file:///etc/passwd',
    'https://coolify.acme.io\nheader = "X-Injected: 1"',
    'https://coolify.acme.io?token=leak'
  ]) {
    assert.throws(() => validateCoolifyUrl(unsafeUrl), CliError)
  }

  for (const forbiddenFlag of [
    '--coolify-api-token=secret',
    '--tailscale-auth-key=tskey-123',
    '--resend-api-key=re_123'
  ]) {
    const errOut: string[] = []
    assert.equal(
      await runCli(['coolify', forbiddenFlag], {
        stdout: () => {},
        stderr: (l) => errOut.push(l)
      }),
      1
    )
    assert.match(errOut.join('\n'), /strictly forbidden on the command line/)
  }

  // Custom SSH port writes `Port 2222` to `99-eggy-coolify-hardening.conf` for non-socket sshd distros
  const customSh = buildCoolifyServerBootstrapScript({
    networkSecurity: 'tailscale',
    ingress: 'traefik',
    sshPort: 2222,
    sshPublicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPortTest eggy@port'
  })
  assert.match(customSh, /Port %s\\n' "\$EGGY_SSH_PORT" >> \/etc\/ssh\/sshd_config\.d\/99-eggy-coolify-hardening\.conf/)

  // Symlink overwrite defense on scaffold-only writes
  const sb = mkdtempSync(join(tmpdir(), 'eggy-coolify-todo6-'))
  try {
    const repoDir = join(sb, 'repo')
    mkdirSync(repoDir, { recursive: true })
    const targetOutside = join(sb, 'outside.txt')
    writeFileSync(targetOutside, 'DO_NOT_OVERWRITE\n', 'utf8')
    symlinkSync(targetOutside, join(repoDir, 'coolify.compose.yaml'))

    await assert.rejects(
      () =>
        runCoolifyWorkflow({
          cwd: repoDir,
          scaffoldOnly: true,
          yes: true
        }),
      /Refusing to overwrite symbolic link/
    )
    assert.equal(readFileSync(targetOutside, 'utf8'), 'DO_NOT_OVERWRITE\n')
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('Wave 3A hardening: DOCKER-USER conntrack single-interface firewall, prototype-safe resolveKnownEggyAppId, and IPv6/NAT64/8-hex SSRF guards', async () => {
  const {
    hasPrivateWildcardDnsIp,
    isPrivateOrReservedIpAddress,
    normalizeApiUrl,
    resolveKnownEggyAppId
  } = await import('../src/github.js')
  const { normalizeEggyPlatformUrl } = await import('../src/commands/login.js')

  // 1. Prototype-key lookup guard
  assert.equal(resolveKnownEggyAppId('constructor'), null)
  assert.equal(resolveKnownEggyAppId('__proto__'), null)
  assert.equal(resolveKnownEggyAppId('toString'), null)

  // 2. IPv6 link-local, NAT64, 6to4, 8-hex nip.io, and .localhost SSRF defenses
  assert.equal(isPrivateOrReservedIpAddress('fe80::1'), true)
  assert.equal(isPrivateOrReservedIpAddress('64:ff9b::169.254.169.254'), true)
  assert.equal(isPrivateOrReservedIpAddress('2002:a9fe:a9fe::1'), true)
  assert.equal(hasPrivateWildcardDnsIp('7f000001.nip.io'), true)
  assert.equal(hasPrivateWildcardDnsIp('a9fea9fe.sslip.io'), true)
  assert.throws(() => normalizeApiUrl('https://evil.localhost'), /localhost|private|disallowed/i)
  assert.throws(
    () => normalizeEggyPlatformUrl('https://64:ff9b::169.254.169.254'),
    /Invalid|private|disallowed/i
  )
  assert.throws(
    () => normalizeEggyPlatformUrl('https://[64:ff9b::169.254.169.254]'),
    /private|disallowed/i
  )
  assert.throws(
    () => normalizeEggyPlatformUrl('https://7f000001.nip.io'),
    /private|disallowed|wildcard/i
  )

  // 3. DOCKER-USER firewall uses conntrack --ctorigdstport and never passes duplicate -i flags
  const fwSh = buildCoolifyServerBootstrapScript({
    networkSecurity: 'tailscale',
    ingress: 'traefik',
    sshPort: 2222,
    sshPublicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFwTest eggy@fw'
  })
  assert.match(fwSh, /for blocked_port in 8000 6001 6002;/)
  assert.match(fwSh, /-m conntrack --ctorigdstport "\$blocked_port"/)
  assert.doesNotMatch(fwSh, /DOCKER-USER[^\n]*-i [^\n]*-i /)

  // 4. Coolify env payload sets write-only runtime-only secret flags
  const { buildCoolifyEnvVarPayload } = await import('../src/blueprints/secret-env-policy.js')
  const coolifySecret = buildCoolifyEnvVarPayload('DATABASE_URL', 'postgres://u:p@host:5432/db')
  assert.equal(coolifySecret.is_shown_once, true)
  assert.equal(coolifySecret.is_build_time, false)
  assert.equal(coolifySecret.is_literal, true)
  assert.equal(coolifySecret.is_preview, false)
})

test('H-20 hardening: tunnel token newline rejection, install.sh SHA-256 forwarding, known_hosts preservation + StrictHostKeyChecking=yes, least-privilege token, and exact repo/FQDN matching', async () => {
  const {
    buildHardenedSshArgs,
    upsertKnownHostsEntry,
    validateCloudflareTunnelToken,
    validateCoolifyInstallSha256
  } = await import('../src/commands/coolify.js')

  // 1. Cloudflare Tunnel token rejects systemd EnvironmentFile newline/whitespace injection
  assert.throws(
    () => validateCloudflareTunnelToken('eyJhIjoiMTIzNDU2Nzg5MCJ9\nLD_PRELOAD=/tmp/evil.so'),
    /Invalid CLOUDFLARE_TUNNEL_TOKEN/
  )
  assert.throws(
    () =>
      buildCoolifyServerBootstrapScript({
        networkSecurity: 'tailscale',
        ingress: 'cloudflare-tunnel',
        sshPort: 22,
        cloudflareTunnelToken: 'eyJhIjoiMTIzNDU2Nzg5MCJ9\r\nFOO=bar'
      }),
    /Invalid CLOUDFLARE_TUNNEL_TOKEN/
  )

  // 2. Coolify install.sh SHA-256 validation & forwarding into remote SSH bootstrap script
  assert.throws(() => validateCoolifyInstallSha256('not-a-sha256'), /Invalid COOLIFY_INSTALL_SHA256/)
  const validSha = 'a'.repeat(64)
  const pinnedScript = buildCoolifyServerBootstrapScript({
    networkSecurity: 'tailscale',
    ingress: 'traefik',
    sshPort: 22,
    coolifyInstallSha256: validSha.toUpperCase()
  })
  assert.ok(pinnedScript.includes(`EGGY_COOLIFY_INSTALL_SHA256="${validSha}"`))

  // 3. known_hosts preserves unrelated servers while updating target host & enabling StrictHostKeyChecking=yes
  const tmpDir = mkdtempSync(join(tmpdir(), 'eggy-kh-test-'))
  try {
    const khFile = join(tmpDir, 'coolify_known_hosts')
    writeFileSync(
      khFile,
      '[203.0.113.10]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOtherServerKey\n[198.51.100.77]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOldKey\n',
      { mode: 0o600 }
    )
    upsertKnownHostsEntry(
      khFile,
      '198.51.100.77',
      2222,
      '[198.51.100.77]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINewPinnedKey\n'
    )
    const updatedKh = readFileSync(khFile, 'utf8')
    assert.ok(updatedKh.includes('[203.0.113.10]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOtherServerKey'))
    assert.ok(updatedKh.includes('[198.51.100.77]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINewPinnedKey'))
    assert.equal(updatedKh.includes('AAAAC3NzaC1lZDI1NTE5AAAAIOldKey'), false)
    assert.equal(statSync(khFile).mode & 0o777, 0o600)

    const pinnedArgs = buildHardenedSshArgs({
      sshKeyPath: '/tmp/id_ed25519',
      port: 2222,
      knownHostsPath: khFile,
      strictHostKeyChecking: true
    })
    assert.ok(pinnedArgs.includes('StrictHostKeyChecking=yes'))
    const tofuArgs = buildHardenedSshArgs({
      sshKeyPath: '/tmp/id_ed25519',
      port: 2222,
      knownHostsPath: khFile
    })
    assert.ok(tofuArgs.includes('StrictHostKeyChecking=accept-new'))
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }

  // 4. Turnkey config script uses least-privilege Sanctum token abilities & exact repo/FQDN jq matching
  const turnkeyScript = buildCoolifyTurnkeyConfigScript({
    coolifyUrl: 'https://coolify.acme.io',
    appDomain: 'app.acme.io',
    appOrigin: 'https://app.acme.io',
    appPort: 3000,
    projectName: 'api',
    repository: 'acme/api',
    mainBranch: 'main',
    adminEmail: 'admin@acme.io',
    adminPassword: 'StrongPassword!123',
    existingApiToken: '',
    existingAppUuid: '',
    resendSmtp: {
      enabled: false,
      host: 'smtp.resend.com',
      port: 465,
      apiKey: '',
      fromAddress: '',
      fromName: ''
    },
    r2Backup: {
      enabled: false,
      accountId: '',
      accessKeyId: '',
      secretAccessKey: '',
      bucket: ''
    },
    envs: []
  })
  const b64Php = turnkeyScript.match(/PHP_CODE=\$\(printf '%s' "([^"]+)" \| base64 -d\)/)?.[1]
  assert.ok(b64Php)
  const decodedPhp = Buffer.from(b64Php, 'base64').toString('utf8')
  assert.ok(decodedPhp.includes("createToken('eggy-gitops-auto-deploy', ['read', 'write', 'deploy'])"))
  assert.equal(decodedPhp.includes("['*']"), false)

  const jqMatch = turnkeyScript.match(/jq -r --arg repo "\$REPO" --arg fqdn "\$APP_ORIGIN" '([^']+)'/)
  assert.ok(jqMatch?.[1])
  const sampleApps = JSON.stringify([
    { uuid: 'uuid-partial-repo-1', git_repository: 'https://github.com/acme/api-admin.git', fqdn: 'https://admin.acme.io' },
    { uuid: 'uuid-partial-repo-2', git_repository: 'git@github.com:evil-acme/api.git', fqdn: 'https://evil.acme.io' },
    { uuid: 'uuid-partial-fqdn', git_repository: 'https://github.com/other/repo.git', fqdn: 'https://app.acme.io.evil.test' },
    { uuid: 'uuid-exact-match', git_repository: 'git@github.com:acme/api.git', fqdn: 'https://other.acme.io' }
  ])
  const matchedUuid = execFileSync(
    'jq',
    ['-r', '--arg', 'repo', 'acme/api', '--arg', 'fqdn', 'https://app.acme.io', jqMatch[1]],
    { input: sampleApps, encoding: 'utf8' }
  ).trim()
  assert.equal(matchedUuid, 'uuid-exact-match')

  const emptyFqdnApps = JSON.stringify([
    { uuid: 'uuid-trailing-comma', git_repository: 'https://github.com/other/repo.git', fqdn: 'https://other.acme.io,' },
    { uuid: 'uuid-empty-fqdn', git_repository: '', fqdn: '' }
  ])
  const emptyMatchedUuid = execFileSync(
    'jq',
    ['-r', '--arg', 'repo', 'acme/unmatched', '--arg', 'fqdn', '', jqMatch[1]],
    { input: emptyFqdnApps, encoding: 'utf8' }
  ).trim()
  assert.equal(emptyMatchedUuid, '')
})
