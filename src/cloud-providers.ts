/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Multi-Cloud Self-Hosted Coolify v4 Provider Catalog & Zero-Trust Cloud-Init / CLI / API Provisioning Blueprints.
 *
 * Ranked by Real-World Developer Experience + Free-First (Always Free / Free Credits) Reliability:
 *  1. google-cloud  — #1 Default (Always Free Forever e2-micro + 2 GB swap & $300 Free GCP Credits, Tier-1 reliability)
 *  2. aws           — 12-Month AWS Free Tier (EC2 Graviton t4g.small / t3.micro + 30 GB gp3) & up to $200 Credits
 *  3. digitalocean  — $200 Free Credits (GitHub Student / Trial) + simplest 1-Token REST API v2 Droplet auto-create
 *  4. azure         — 12-Month Azure Free Tier + $200 Free Credits (Ubuntu 24.04 LTS VM)
 *  5. hetzner       — Best Paid Value (~$4/mo CAX11 2 ARM vCPU, 4 GB RAM, 40 GB NVMe) + 1-Token REST API v1 auto-create
 *  6. custom-server — Existing Server / Bare-Metal / Home Lab (via Ed25519 SSH + Tailscale / Cloudflare Tunnel)
 */

import {
  COOLIFY_AUTO_PROVISION_PROVIDERS,
  COOLIFY_CLOUD_PROVIDERS,
  COOLIFY_INTERACTIVE_PROVIDERS,
  type CoolifyAutoProvisionProvider,
  type CoolifyCloudProvider,
  type CoolifyInteractiveProvider,
} from './enums/index.js'

export {
  COOLIFY_AUTO_PROVISION_PROVIDERS,
  COOLIFY_CLOUD_PROVIDERS,
  COOLIFY_INTERACTIVE_PROVIDERS,
  type CoolifyAutoProvisionProvider,
  type CoolifyCloudProvider,
  type CoolifyInteractiveProvider,
}

export function supportsDirectCoolifyVmAutoProvision(
  provider: CoolifyCloudProvider | string | undefined | null
): provider is CoolifyAutoProvisionProvider {
  return provider === 'digitalocean' || provider === 'hetzner'
}

export function coerceInteractiveCoolifyProvider(
  provider: CoolifyCloudProvider | string | undefined | null
): CoolifyInteractiveProvider {
  const clean = String(provider ?? '')
    .trim()
    .toLowerCase()
  if (clean === 'digitalocean' || clean === 'do' || clean === 'digital-ocean') {
    return 'digitalocean'
  }
  if (clean === 'hetzner') {
    return 'hetzner'
  }
  return 'custom-server'
}

export function isValidPublicIpv4Address(
  rawIp: string | undefined | null
): boolean {
  const clean = String(rawIp ?? '').trim()
  if (!clean) return false
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clean)
  if (!m) return false
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
  if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
    return false
  }
  const [a = 0, b = 0] = octets
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false
  if (a === 169 && b === 254) return false
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && b === 168) return false
  if (a === 100 && b >= 64 && b <= 127) return false
  return true
}

export function isValidCoolifyAccessToken(
  rawToken: string | undefined | null
): boolean {
  const clean = String(rawToken ?? '').trim()
  if (clean.length < 10 || clean.length > 512) return false
  if (/[\x00-\x20\x7f]/.test(clean)) return false
  if (clean.includes('...')) return false
  if (
    /^(?:\d+\|)?(?:coolify_api_token|your_token|replace_me|changeme|example|placeholder)/i.test(
      clean
    )
  ) {
    return false
  }
  return true
}

export function isValidTailscaleAuthKey(
  rawKey: string | undefined | null
): boolean {
  const clean = String(rawKey ?? '').trim()
  if (!/^tskey-(?:auth|client)-[A-Za-z0-9_-]{10,256}$/.test(clean)) {
    return false
  }
  const suffix = clean.replace(/^tskey-(?:auth|client)-/, '')
  if (
    /^(?:placeholder|replace[-_]?me|your[-_]?key|your[-_]?token|changeme|example)$/i.test(
      suffix
    )
  ) {
    return false
  }
  return true
}

export interface CoolifyCloudProviderPreset {
  id: CoolifyCloudProvider
  name: string
  tierCategory: 'always-free' | 'free-credits' | 'best-value-paid' | 'bring-your-own'
  costBadge: string
  recommendedRank: number
  defaultRegion: string
  defaultInstanceType: string
  architecture: 'arm64' | 'amd64' | 'any'
  ramSummary: string
  cliTool: string | null
  supportsDirectRestApi: boolean
  freeAllowanceSummary: string
  signupUrl: string
}

export const COOLIFY_CLOUD_PROVIDER_CATALOG: readonly CoolifyCloudProviderPreset[] = [
  {
    id: 'google-cloud',
    name: 'Google Cloud (Compute Engine)',
    tierCategory: 'always-free',
    costBadge: 'Always Free + $300 Credits (Recommended #1)',
    recommendedRank: 1,
    defaultRegion: 'us-central1-a',
    defaultInstanceType: 'e2-medium',
    architecture: 'amd64',
    ramSummary: 'e2-micro Always Free (+2 GB swap) or e2-medium 4 GB RAM ($300 credit)',
    cliTool: 'gcloud',
    supportsDirectRestApi: false,
    freeAllowanceSummary:
      'Default recommended cloud: $300 Free Trial credits (90 days) + 1 Always Free Forever e2-micro VM (us-central1/us-west1/us-east1, 30 GB disk) with Tier-1 Google reliability and instant Google sign-in.',
    signupUrl: 'https://cloud.google.com/free',
  },
  {
    id: 'aws',
    name: 'Amazon Web Services (AWS EC2)',
    tierCategory: 'free-credits',
    costBadge: 'Free Tier (12 Months) + up to $200 Credits',
    recommendedRank: 2,
    defaultRegion: 'ap-southeast-1',
    defaultInstanceType: 't4g.small',
    architecture: 'arm64',
    ramSummary: '750 hrs/mo Free Tier EC2 + 30 GB gp3 SSD',
    cliTool: 'aws',
    supportsDirectRestApi: false,
    freeAllowanceSummary:
      'Up to $200 AWS Free Tier credits / 750 hours per month of Linux EC2 + 30 GB EBS gp3 storage + 100 GB egress/mo.',
    signupUrl: 'https://aws.amazon.com/free/',
  },
  {
    id: 'digitalocean',
    name: 'DigitalOcean (Droplets)',
    tierCategory: 'free-credits',
    costBadge: '$200 Free Credits (60 Days / GitHub Student)',
    recommendedRank: 3,
    defaultRegion: 'sgp1',
    defaultInstanceType: 's-2vcpu-4gb',
    architecture: 'amd64',
    ramSummary: '2 vCPU • 4 GB RAM • 80 GB NVMe SSD',
    cliTool: 'doctl',
    supportsDirectRestApi: true,
    freeAllowanceSummary:
      '$200 free trial / GitHub Student Developer Pack credits + Cloud Firewall + direct 1-token REST API v2 Droplet auto-provisioning.',
    signupUrl: 'https://www.digitalocean.com/',
  },
  {
    id: 'azure',
    name: 'Microsoft Azure (Linux Virtual Machines)',
    tierCategory: 'free-credits',
    costBadge: 'Free Tier (12 Months) + $200 Free Credits',
    recommendedRank: 4,
    defaultRegion: 'southeastasia',
    defaultInstanceType: 'Standard_B2pts_v2',
    architecture: 'arm64',
    ramSummary: '750 hrs/mo B1s / B2pts_v2 ARM + 64 GB Managed SSD',
    cliTool: 'az',
    supportsDirectRestApi: false,
    freeAllowanceSummary:
      '$200 Azure credit (30 days) + 12 months of 750 hrs/mo Linux B-series VM + 2x64 GB P6 SSDs + 100 GB/mo egress.',
    signupUrl: 'https://azure.microsoft.com/free/',
  },
  {
    id: 'hetzner',
    name: 'Hetzner Cloud (CAX Ampere / CX)',
    tierCategory: 'best-value-paid',
    costBadge: 'Best Paid Value (~$4/mo • 4 GB RAM)',
    recommendedRank: 5,
    defaultRegion: 'sin',
    defaultInstanceType: 'cax11',
    architecture: 'arm64',
    ramSummary: '2 ARM64 vCPU • 4 GB RAM • 40 GB NVMe • 20 TB Traffic',
    cliTool: 'hcloud',
    supportsDirectRestApi: true,
    freeAllowanceSummary:
      '#1 Coolify community paid favorite once free credits end + Cloud Firewall + direct 1-token REST API v1 provisioning.',
    signupUrl: 'https://www.hetzner.com/cloud/',
  },
  {
    id: 'custom-server',
    name: 'Own Server / Bare-Metal / Any VPS',
    tierCategory: 'bring-your-own',
    costBadge: 'Bring Your Own Server (SSH + Tailscale)',
    recommendedRank: 6,
    defaultRegion: 'on-premise',
    defaultInstanceType: 'custom',
    architecture: 'any',
    ramSummary: 'Min 2 GB RAM (+2 GB auto-swap) • 20+ GB Disk • Ubuntu/Debian LTS',
    cliTool: null,
    supportsDirectRestApi: false,
    freeAllowanceSummary:
      'Deploy to any existing VPS, bare-metal Linux machine, or home server behind CGNAT using Tailscale + Cloudflare Tunnel.',
    signupUrl: 'https://coolify.io/docs/',
  },
] as const

export function normalizeCoolifyCloudProvider(
  raw: string | undefined | null,
  fallback: CoolifyCloudProvider = 'google-cloud'
): CoolifyCloudProvider {
  if (!raw || !raw.trim()) return fallback
  const clean = raw.trim().toLowerCase()
  if (clean === 'gcp' || clean === 'googlecloud' || clean === 'google') return 'google-cloud'
  if (clean === 'do' || clean === 'digital-ocean') return 'digitalocean'
  if (clean === 'own-server' || clean === 'on-premise' || clean === 'self-hosted' || clean === 'custom') {
    return 'custom-server'
  }
  const found = COOLIFY_CLOUD_PROVIDERS.find((p) => p === clean)
  if (!found) {
    throw new Error(
      `Invalid Coolify cloud provider '${raw}'. Allowed values: ${COOLIFY_CLOUD_PROVIDERS.join(', ')} (aliases: gcp, googlecloud, do, own-server).`
    )
  }
  return found
}

export function getCoolifyCloudProviderPreset(
  provider: CoolifyCloudProvider
): CoolifyCloudProviderPreset {
  return (
    COOLIFY_CLOUD_PROVIDER_CATALOG.find((p) => p.id === provider) ??
    COOLIFY_CLOUD_PROVIDER_CATALOG[0]!
  )
}

function sanitizeSafeIdentifier(raw: string, fallback: string): string {
  const replaced = String(raw ?? '')
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '-')
  let start = 0
  let end = replaced.length
  while (start < end && replaced.charCodeAt(start) === 45) start += 1
  while (end > start && replaced.charCodeAt(end - 1) === 45) end -= 1
  const cleaned = replaced.slice(start, end)
  return cleaned || fallback
}

export function shellEscapePosixPath(raw: string, fallback: string): string {
  const cleaned = String(raw ?? '')
    .replace(/[\x00\r\n]+/g, '')
    .trim()
  const target = cleaned || fallback
  if (target.startsWith('$HOME/')) {
    const rest = target.slice('$HOME/'.length)
    return `"$HOME"/'${rest.replace(/'/g, "'\\''")}'`
  }
  return `'${target.replace(/'/g, "'\\''")}'`
}

export function resolveDefaultCloudVmSshUser(provider: CoolifyCloudProvider): string {
  if (provider === 'aws' || provider === 'azure') return 'ubuntu'
  if (provider === 'google-cloud') return 'eggyadmin'
  return 'root'
}

/**
 * Builds a deterministic Zero-Trust `#cloud-config` (`cloud-init.yaml`) user-data file
 * compatible with Google Cloud, AWS EC2, DigitalOcean, Azure, and Hetzner.
 * Disables SSH password auth from boot second 0, configures 2 GB swap, Fail2ban,
 * Docker log rotation, Tailscale, UFW blocking :8000, and official Coolify v4.
 */
export function buildCoolifyCloudInitYaml(params: {
  sshPublicKey?: string | null
  sshUser?: string
  sshPort?: number
  networkSecurity?: 'tailscale' | 'ufw-only'
  ingress?: 'traefik' | 'cloudflare-tunnel'
}): string {
  const sshUser = /^[a-z_][a-z0-9_-]{0,31}$/.test(params.sshUser ?? '')
    ? params.sshUser!
    : 'eggyadmin'
  const sshPort =
    Number.isInteger(params.sshPort) && (params.sshPort ?? 22) >= 1 && (params.sshPort ?? 22) <= 65535
      ? params.sshPort!
      : 22
  const netMode = params.networkSecurity ?? 'tailscale'
  const ingress = params.ingress ?? 'traefik'
  const pubKeyLine =
    params.sshPublicKey && /^ssh-(?:ed25519|rsa)|^ecdsa-sha2-/.test(params.sshPublicKey.trim())
      ? params.sshPublicKey.trim().replace(/[\r\n,]+/g, '')
      : 'ssh-ed25519 REPLACE_WITH_YOUR_ED25519_PUBLIC_KEY eggy-coolify'

  const sshPortDirective = sshPort !== 22 ? `      Port ${sshPort}\n` : ''
  const systemdSshSocketOverrideFile =
    sshPort !== 22
      ? `  - path: /etc/systemd/system/ssh.socket.d/override.conf
    permissions: "0644"
    content: |
      [Socket]
      ListenStream=
      ListenStream=0.0.0.0:${sshPort}
      ListenStream=[::]:${sshPort}
`
      : ''

  const sshReloadCmds =
    sshPort !== 22
      ? [
          '  - systemctl daemon-reload || true',
          '  - systemctl restart ssh.socket || systemctl restart ssh || systemctl restart sshd || true',
        ]
      : ['  - systemctl reload ssh || systemctl reload sshd || true']

  const ufwIngressCmds =
    ingress === 'traefik'
      ? ['  - ufw allow 80/tcp', '  - ufw allow 443/tcp', '  - ufw allow 443/udp']
      : ['  # Cloudflare Tunnel selected: 0 public HTTP/HTTPS inbound ports opened on UFW']

  const tailscaleCmds =
    netMode === 'tailscale'
      ? [
          '  - mkdir -p --mode=0755 /usr/share/keyrings',
          "  - curl --proto '=https' --tlsv1.2 -fsSL https://pkgs.tailscale.com/stable/ubuntu/noble.noarmor.gpg -o /usr/share/keyrings/tailscale-archive-keyring.gpg",
          "  - curl --proto '=https' --tlsv1.2 -fsSL https://pkgs.tailscale.com/stable/ubuntu/noble.tailscale-keyring.list -o /etc/apt/sources.list.d/tailscale.list",
          '  - apt-get update -y && DEBIAN_FRONTEND=noninteractive apt-get install -y tailscale',
          '  - systemctl enable --now tailscaled || true',
          '  - ufw allow in on tailscale0 || true',
        ]
      : ['  # ufw-only mode selected']

  return `#cloud-config
# Generated by Eggy (https://eggy.sh) — Zero-Trust Coolify v4 Cloud-Init Bootstrap
package_update: true
package_upgrade: true
ssh_pwauth: false
disable_root: false

users:
  - default
  - name: ${sshUser}
    groups: [sudo]
    shell: /bin/bash
    sudo: ["ALL=(ALL) NOPASSWD:ALL"]
    ssh_authorized_keys:
      - ${JSON.stringify(pubKeyLine)}

packages:
  - curl
  - ca-certificates
  - ufw
  - fail2ban
  - unattended-upgrades
  - jq
  - openssl

write_files:
  - path: /etc/ssh/sshd_config.d/99-eggy-coolify-hardening.conf
    permissions: "0644"
    content: |
${sshPortDirective}      PermitRootLogin prohibit-password
      PasswordAuthentication no
      KbdInteractiveAuthentication no
      ChallengeResponseAuthentication no
      PermitEmptyPasswords no
      PubkeyAcceptedAlgorithms ssh-ed25519,sk-ssh-ed25519@openssh.com,rsa-sha2-512,rsa-sha2-256
      LoginGraceTime 20
      MaxAuthTries 3
      MaxSessions 3
      AllowAgentForwarding no
      AllowTcpForwarding local
      X11Forwarding no
      ClientAliveInterval 300
      ClientAliveCountMax 2
${systemdSshSocketOverrideFile}  - path: /etc/docker/daemon.json
    permissions: "0644"
    content: |
      {
        "log-driver": "json-file",
        "log-opts": {
          "max-size": "10m",
          "max-file": "3"
        },
        "live-restore": true
      }

runcmd:
  - |
    if [ ! -f /swapfile ]; then
      fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
      chmod 600 /swapfile
      mkswap /swapfile
      swapon /swapfile
      echo '/swapfile none swap sw 0 0' >> /etc/fstab
    fi
  - sysctl -w vm.swappiness=10 || true
  - systemctl enable --now fail2ban || true
${sshReloadCmds.join('\n')}
${tailscaleCmds.join('\n')}
  - ufw default deny incoming
  - ufw default allow outgoing
  - ufw limit ${sshPort}/tcp
${ufwIngressCmds.join('\n')}
  - ufw delete allow 8000/tcp || true
  - ufw delete allow 6001/tcp || true
  - ufw delete allow 6002/tcp || true
  - |
    if command -v tailscale >/dev/null 2>&1 && tailscale ip -4 2>/dev/null | grep -Eq '^100\\.'; then
      tailscale set --ssh || true
      ufw delete limit ${sshPort}/tcp || true
      ufw delete allow ${sshPort}/tcp || true
    fi
  - ufw --force enable
  - curl --proto '=https' --tlsv1.2 -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
  - |
    if command -v iptables >/dev/null 2>&1 && iptables -L DOCKER-USER >/dev/null 2>&1; then
      for p in 8000 6001 6002; do
        if iptables -m conntrack -h >/dev/null 2>&1; then
          iptables -C DOCKER-USER ! -i tailscale0 ! -s 172.16.0.0/12 -p tcp -m conntrack --ctorigdstport "$p" -j DROP 2>/dev/null || iptables -I DOCKER-USER 1 ! -i tailscale0 ! -s 172.16.0.0/12 -p tcp -m conntrack --ctorigdstport "$p" -j DROP || true
          iptables -C DOCKER-USER -s 127.0.0.0/8 -p tcp -m conntrack --ctorigdstport "$p" -j RETURN 2>/dev/null || iptables -I DOCKER-USER 1 -s 127.0.0.0/8 -p tcp -m conntrack --ctorigdstport "$p" -j RETURN || true
          iptables -C DOCKER-USER -s 100.64.0.0/10 -p tcp -m conntrack --ctorigdstport "$p" -j RETURN 2>/dev/null || iptables -I DOCKER-USER 1 -s 100.64.0.0/10 -p tcp -m conntrack --ctorigdstport "$p" -j RETURN || true
        else
          iptables -C DOCKER-USER ! -i tailscale0 ! -s 172.16.0.0/12 -p tcp --dport "$p" -j DROP 2>/dev/null || iptables -I DOCKER-USER 1 ! -i tailscale0 ! -s 172.16.0.0/12 -p tcp --dport "$p" -j DROP || true
          iptables -C DOCKER-USER -s 127.0.0.0/8 -p tcp --dport "$p" -j RETURN 2>/dev/null || iptables -I DOCKER-USER 1 -s 127.0.0.0/8 -p tcp --dport "$p" -j RETURN || true
          iptables -C DOCKER-USER -s 100.64.0.0/10 -p tcp --dport "$p" -j RETURN 2>/dev/null || iptables -I DOCKER-USER 1 -s 100.64.0.0/10 -p tcp --dport "$p" -j RETURN || true
        fi
      done
    fi
    if command -v ip6tables >/dev/null 2>&1 && ip6tables -L DOCKER-USER >/dev/null 2>&1; then
      for p in 8000 6001 6002; do
        if ip6tables -m conntrack -h >/dev/null 2>&1; then
          ip6tables -C DOCKER-USER ! -i tailscale0 ! -s fd00::/8 -p tcp -m conntrack --ctorigdstport "$p" -j DROP 2>/dev/null || ip6tables -I DOCKER-USER 1 ! -i tailscale0 ! -s fd00::/8 -p tcp -m conntrack --ctorigdstport "$p" -j DROP || true
          ip6tables -C DOCKER-USER -s ::1/128 -p tcp -m conntrack --ctorigdstport "$p" -j RETURN 2>/dev/null || ip6tables -I DOCKER-USER 1 -s ::1/128 -p tcp -m conntrack --ctorigdstport "$p" -j RETURN || true
          ip6tables -C DOCKER-USER -s fd7a:115c:a1e0::/48 -p tcp -m conntrack --ctorigdstport "$p" -j RETURN 2>/dev/null || ip6tables -I DOCKER-USER 1 -s fd7a:115c:a1e0::/48 -p tcp -m conntrack --ctorigdstport "$p" -j RETURN || true
        else
          ip6tables -C DOCKER-USER ! -i tailscale0 ! -s fd00::/8 -p tcp --dport "$p" -j DROP 2>/dev/null || ip6tables -I DOCKER-USER 1 ! -i tailscale0 ! -s fd00::/8 -p tcp --dport "$p" -j DROP || true
          ip6tables -C DOCKER-USER -s ::1/128 -p tcp --dport "$p" -j RETURN 2>/dev/null || ip6tables -I DOCKER-USER 1 -s ::1/128 -p tcp --dport "$p" -j RETURN || true
          ip6tables -C DOCKER-USER -s fd7a:115c:a1e0::/48 -p tcp --dport "$p" -j RETURN 2>/dev/null || ip6tables -I DOCKER-USER 1 -s fd7a:115c:a1e0::/48 -p tcp --dport "$p" -j RETURN || true
        fi
      done
    fi
`
}

/**
 * Generates an audited, copy-pasteable & executable POSIX provisioning script
 * for the chosen cloud provider (Google Cloud, AWS, DigitalOcean, Azure, Hetzner).
 */
export function buildCloudProvisioningScript(params: {
  provider: CoolifyCloudProvider
  instanceName?: string
  region?: string
  instanceType?: string
  cloudInitPath?: string
  sshPublicKeyPath?: string
  ingress?: 'traefik' | 'cloudflare-tunnel'
  sshPort?: number
}): string {
  const preset = getCoolifyCloudProviderPreset(params.provider)
  const vmName = sanitizeSafeIdentifier(params.instanceName || 'eggy-coolify-prod', 'eggy-coolify-prod')
  const region = sanitizeSafeIdentifier(params.region || preset.defaultRegion, preset.defaultRegion)
  const size = sanitizeSafeIdentifier(
    params.instanceType || preset.defaultInstanceType,
    preset.defaultInstanceType
  )
  const ingress = params.ingress ?? 'traefik'
  const sshPort =
    Number.isInteger(params.sshPort) && (params.sshPort ?? 22) >= 1 && (params.sshPort ?? 22) <= 65535
      ? params.sshPort!
      : 22
  const cloudInitQ = shellEscapePosixPath(
    params.cloudInitPath || 'infra/coolify-cloud-init.yaml',
    'infra/coolify-cloud-init.yaml'
  )
  const sshPubQ = shellEscapePosixPath(
    params.sshPublicKeyPath || '$HOME/.ssh/id_ed25519_eggy_coolify.pub',
    '$HOME/.ssh/id_ed25519_eggy_coolify.pub'
  )

  if (params.provider === 'google-cloud') {
    const gcpAllowedPorts = [
      ...(sshPort !== 22 ? [`tcp:${sshPort}`] : []),
      ...(ingress === 'traefik' ? ['tcp:80', 'tcp:443', 'udp:443'] : []),
    ]
    const gcpFirewallBlock =
      gcpAllowedPorts.length > 0
        ? `gcloud compute firewall-rules create "${vmName}-ingress" \\
  --allow=${gcpAllowedPorts.join(',')} \\
  --target-tags=eggy-coolify \\
  --description="Eggy Coolify Zero-Trust ingress (port 8000 blocked)" 2>/dev/null || true\n\n`
        : '# Cloudflare Tunnel mode: 0 public HTTP/HTTPS firewall rules created (port 8000 blocked)\n\n'

    return `#!/usr/bin/env bash
# Google Cloud Compute Engine (Always Free e2-micro / $300 Free Credits)
# Prerequisites: 'gcloud auth login' and 'gcloud config set project <PROJECT_ID>'
set -euo pipefail

CLOUD_INIT_FILE=${cloudInitQ}
SSH_PUB_FILE=${sshPubQ}

${gcpFirewallBlock}SSH_META_ARG=()
if [ -f "$SSH_PUB_FILE" ]; then
  SSH_META_ARG=(--metadata="ssh-keys=eggyadmin:$(tr -d '\\r\\n,' < "$SSH_PUB_FILE")")
fi

gcloud compute instances create "${vmName}" \\
  --zone="${region}" \\
  --machine-type="${size}" \\
  --image-family="ubuntu-2404-lts-amd64" \\
  --image-project="ubuntu-os-cloud" \\
  --boot-disk-size="40GB" \\
  --boot-disk-type="pd-balanced" \\
  --tags="eggy-coolify" \\
  "\${SSH_META_ARG[@]}" \\
  --metadata-from-file=user-data="$CLOUD_INIT_FILE"

gcloud compute instances describe "${vmName}" \\
  --zone="${region}" \\
  --format="get(networkInterfaces[0].accessConfigs[0].natIP)"
`
  }

  if (params.provider === 'aws') {
    const awsIngressRules =
      ingress === 'traefik'
        ? `  aws ec2 authorize-security-group-ingress --region "$AWS_REGION" --group-id "$SG_ID" --protocol tcp --port 80 --cidr 0.0.0.0/0
  aws ec2 authorize-security-group-ingress --region "$AWS_REGION" --group-id "$SG_ID" --protocol tcp --port 443 --cidr 0.0.0.0/0
  aws ec2 authorize-security-group-ingress --region "$AWS_REGION" --group-id "$SG_ID" --protocol udp --port 443 --cidr 0.0.0.0/0\n`
        : '  # Cloudflare Tunnel selected: 0 public 80/443 rules opened on AWS Security Group\n'

    return `#!/usr/bin/env bash
# Amazon Web Services EC2 (AWS 12-Month Free Tier + Credits — Ubuntu 24.04 LTS, port 8000 blocked)
# Prerequisites: 'aws configure' or 'aws sso login'
set -euo pipefail

AWS_REGION="${region}"
KEY_NAME="${vmName}-ed25519"
SG_NAME="${vmName}-sg"
ARCH_PARAM="${preset.architecture === 'arm64' ? 'arm64' : 'amd64'}"
CLOUD_INIT_FILE=${cloudInitQ}
SSH_PUB_FILE=${sshPubQ}

aws ec2 import-key-pair \\
  --region "$AWS_REGION" \\
  --key-name "$KEY_NAME" \\
  --public-key-material "fileb://\${SSH_PUB_FILE}" >/dev/null 2>&1 || true

SG_ID=$(aws ec2 describe-security-groups --region "$AWS_REGION" --filters "Name=group-name,Values=$SG_NAME" --query 'SecurityGroups[0].GroupId' --output text 2>/dev/null || echo "None")
if [ "$SG_ID" = "None" ] || [ -z "$SG_ID" ]; then
  SG_ID=$(aws ec2 create-security-group --region "$AWS_REGION" --group-name "$SG_NAME" --description "Eggy Coolify Zero-Trust SG (port 8000 closed)" --query 'GroupId' --output text)
  aws ec2 authorize-security-group-ingress --region "$AWS_REGION" --group-id "$SG_ID" --protocol tcp --port ${sshPort} --cidr 0.0.0.0/0
${awsIngressRules}fi

AMI_ID=$(aws ssm get-parameter \\
  --region "$AWS_REGION" \\
  --name "/aws/service/canonical/ubuntu/server/24.04/stable/current/\${ARCH_PARAM}/hvm/ebs-gp3/ami-id" \\
  --query 'Parameter.Value' --output text)

INSTANCE_ID=$(aws ec2 run-instances \\
  --region "$AWS_REGION" \\
  --image-id "$AMI_ID" \\
  --instance-type "${size}" \\
  --key-name "$KEY_NAME" \\
  --security-group-ids "$SG_ID" \\
  --user-data "file://\${CLOUD_INIT_FILE}" \\
  --block-device-mappings '[{"DeviceName":"/dev/sda1","Ebs":{"VolumeSize":30,"VolumeType":"gp3","Encrypted":true}}]' \\
  --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=${vmName}}]" \\
  --query 'Instances[0].InstanceId' --output text)

aws ec2 wait instance-running --region "$AWS_REGION" --instance-ids "$INSTANCE_ID"
aws ec2 describe-instances --region "$AWS_REGION" --instance-ids "$INSTANCE_ID" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text
`
  }

  if (params.provider === 'azure') {
    const azureCustomSshRule =
      sshPort !== 22
        ? `az vm open-port --resource-group "$RG_NAME" --name "${vmName}" --port ${sshPort} --priority 1005 >/dev/null\n`
        : ''
    const azureIngressRules =
      ingress === 'traefik'
        ? `az vm open-port --resource-group "$RG_NAME" --name "${vmName}" --port 80 --priority 1010 >/dev/null
az vm open-port --resource-group "$RG_NAME" --name "${vmName}" --port 443 --priority 1020 >/dev/null\n`
        : '# Cloudflare Tunnel selected: 0 public 80/443 ports opened on Azure NSG\n'

    return `#!/usr/bin/env bash
# Microsoft Azure Linux VM (12-Month Free Tier + $200 Credits — Ubuntu 24.04 LTS)
# Prerequisites: 'az login'
set -euo pipefail

RG_NAME="${vmName}-rg"
LOCATION="${region}"
CLOUD_INIT_FILE=${cloudInitQ}
SSH_PUB_FILE=${sshPubQ}

az group create --name "$RG_NAME" --location "$LOCATION" >/dev/null

VM_IP=$(az vm create \\
  --resource-group "$RG_NAME" \\
  --name "${vmName}" \\
  --location "$LOCATION" \\
  --image "Canonical:ubuntu-24_04-lts:server:latest" \\
  --size "${size}" \\
  --admin-username "ubuntu" \\
  --authentication-type ssh \\
  --ssh-key-values "$SSH_PUB_FILE" \\
  --custom-data "$CLOUD_INIT_FILE" \\
  --public-ip-sku Standard \\
  --os-disk-size-gb 64 \\
  --query 'publicIpAddress' -o tsv)

${azureCustomSshRule}${azureIngressRules}printf '%s\\n' "$VM_IP"
`
  }

  if (params.provider === 'digitalocean') {
    return `#!/usr/bin/env bash
# DigitalOcean Droplet ($200 Free Credits — Ubuntu 24.04 LTS)
# Tip: 'eggy coolify --provider digitalocean --provision-vm' can also provision directly via DIGITALOCEAN_ACCESS_TOKEN REST API without doctl!
set -euo pipefail

CLOUD_INIT_FILE=${cloudInitQ}
SSH_PUB_FILE=${sshPubQ}

KEY_FP=$(ssh-keygen -l -E md5 -f "$SSH_PUB_FILE" | awk '{print $2}' | sed 's/^MD5://')
doctl compute ssh-key import "${vmName}-key" --public-key-file "$SSH_PUB_FILE" >/dev/null 2>&1 || true

doctl compute droplet create "${vmName}" \\
  --region "${region}" \\
  --size "${size}" \\
  --image "ubuntu-24-04-x64" \\
  --ssh-keys "$KEY_FP" \\
  --user-data-file "$CLOUD_INIT_FILE" \\
  --wait \\
  --format PublicIPv4 \\
  --no-header
`
  }

  if (params.provider === 'hetzner') {
    return `#!/usr/bin/env bash
# Hetzner Cloud (Best Price-Performance CAX11 ARM64 4 GB RAM — Ubuntu 24.04 LTS)
# Tip: 'eggy coolify --provider hetzner --provision-vm' can also provision directly via HCLOUD_TOKEN REST API without hcloud CLI!
set -euo pipefail

CLOUD_INIT_FILE=${cloudInitQ}
SSH_PUB_FILE=${sshPubQ}

hcloud ssh-key create --name "${vmName}-key" --public-key-from-file "$SSH_PUB_FILE" >/dev/null 2>&1 || true

hcloud server create \\
  --name "${vmName}" \\
  --location "${region}" \\
  --type "${size}" \\
  --image "ubuntu-24.04" \\
  --ssh-key "${vmName}-key" \\
  --user-data-from-file "$CLOUD_INIT_FILE" >/dev/null

hcloud server ip "${vmName}"
`
  }

  return `#!/usr/bin/env bash
# Own Server / Bare-Metal / Existing Linux VPS Bootstrap
set -euo pipefail
echo "Connect your existing server directly via:"
echo "  eggy coolify --provider custom-server --host <YOUR_SERVER_IP> --ssh-key ~/.ssh/id_ed25519_eggy_coolify"
`
}
