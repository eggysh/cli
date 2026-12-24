/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFileSync } from 'node:child_process'

const TOKEN_FORMAT_RE = /^[\x21-\x7e]{10,4096}$/
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const SAFE_HOSTNAME_RE = /^[A-Za-z0-9.-]{1,253}$/

export type TokenSource = 'GH_TOKEN' | 'GITHUB_TOKEN' | 'gh-cli'

export interface ResolvedAuth {
  token: string
  source: TokenSource
  hostname: string
}

export class CliError extends Error {
  constructor(
    message: string,
    public readonly exitCode = 1
  ) {
    super(message)
    this.name = 'CliError'
  }
}

export function resolveGhHostname(rawApiUrl?: string, rawGhHost?: string): string {
  const trimmed = rawApiUrl?.trim()
  if (trimmed) {
    let url: URL
    try {
      url = new URL(trimmed)
    } catch {
      throw new CliError('GITHUB_API_URL is not a valid URL.')
    }

    const host = url.hostname.toLowerCase()
    if (host === 'api.github.com' || LOOPBACK_HOSTS.has(host)) {
      return 'github.com'
    }

    const ghHost = host.startsWith('api.') && host.split('.').length >= 3 ? host.slice(4) : host
    if (!SAFE_HOSTNAME_RE.test(ghHost) || ghHost.startsWith('-') || ghHost.startsWith('.')) {
      throw new CliError('GITHUB_API_URL contains an invalid hostname.')
    }

    return ghHost
  }

  const trimmedGhHost = rawGhHost?.trim()
  if (trimmedGhHost) {
    let candidate = trimmedGhHost.toLowerCase()
    if (/^https?:\/\//i.test(candidate)) {
      try {
        candidate = new URL(candidate).hostname.toLowerCase()
      } catch {
        throw new CliError('GH_HOST is not a valid hostname.')
      }
    }
    if (
      candidate === 'github.com' ||
      candidate === 'api.github.com' ||
      LOOPBACK_HOSTS.has(candidate)
    ) {
      return 'github.com'
    }
    const ghHost =
      candidate.startsWith('api.') && candidate.split('.').length >= 3
        ? candidate.slice(4)
        : candidate
    if (!SAFE_HOSTNAME_RE.test(ghHost) || ghHost.startsWith('-') || ghHost.startsWith('.')) {
      throw new CliError('GH_HOST contains an invalid hostname.')
    }
    return ghHost
  }

  return 'github.com'
}

export function formatLoginInstructions(hostname = 'github.com'): string {
  const hostFlag = hostname === 'github.com' ? '' : ` --hostname ${hostname}`
  return [
    `Not logged in to GitHub (${hostname}).`,
    'Authenticate with GitHub CLI using the required repository scopes:',
    `  gh auth login${hostFlag} --scopes repo,read:org,workflow`,
    'Or set the GH_TOKEN / GITHUB_TOKEN environment variable with `repo` permissions.'
  ].join('\n')
}

export function defaultReadGhCliToken(
  hostname = 'github.com',
  env: NodeJS.ProcessEnv = process.env
): string | null {
  const cleanHost = String(hostname ?? '').trim()
  if (!SAFE_HOSTNAME_RE.test(cleanHost) || cleanHost.startsWith('-') || cleanHost.startsWith('.')) {
    return null
  }
  try {
    const stdout = execFileSync('gh', ['auth', 'token', '--hostname', cleanHost], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000
    })
    const trimmed = stdout.trim()
    return trimmed || null
  } catch {
    return null
  }
}

function assertValidToken(raw: string, sourceLabel: string): string {
  const token = raw.trim()
  if (!TOKEN_FORMAT_RE.test(token)) {
    throw new CliError(`Invalid GitHub token format from ${sourceLabel}.`)
  }
  return token
}

/**
 * Resolve a GitHub API token automatically:
 * 1. `GH_TOKEN` environment variable
 * 2. `GITHUB_TOKEN` environment variable
 * 3. `gh auth token --hostname <host>` (GitHub CLI keyring/session)
 */
export function resolveGitHubToken(options?: {
  env?: NodeJS.ProcessEnv
  readGhCliToken?: (hostname: string) => string | null
}): ResolvedAuth {
  const env = options?.env ?? process.env
  const hostname = resolveGhHostname(env.GITHUB_API_URL, env.GH_HOST)
  const graphqlUrl = env.GITHUB_GRAPHQL_URL?.trim()
  if (graphqlUrl) {
    let gqlHost = ''
    try {
      gqlHost = new URL(graphqlUrl).hostname.toLowerCase()
    } catch {
      throw new CliError('GITHUB_GRAPHQL_URL is not a valid URL.')
    }
    const apiUrl = env.GITHUB_API_URL?.trim()
    const expectedHost = apiUrl ? new URL(apiUrl).hostname.toLowerCase() : hostname === 'github.com' ? 'api.github.com' : hostname
    if (gqlHost !== expectedHost && gqlHost !== hostname.toLowerCase()) {
      throw new CliError(`GITHUB_GRAPHQL_URL host '${gqlHost}' must match GitHub host '${expectedHost}'.`)
    }
  }
  const readGhCliToken =
    options?.readGhCliToken ?? ((host: string) => defaultReadGhCliToken(host, env))

  const ghToken = env.GH_TOKEN?.trim()
  if (ghToken) {
    return { token: assertValidToken(ghToken, 'GH_TOKEN'), source: 'GH_TOKEN', hostname }
  }

  const githubToken = env.GITHUB_TOKEN?.trim()
  if (githubToken) {
    return { token: assertValidToken(githubToken, 'GITHUB_TOKEN'), source: 'GITHUB_TOKEN', hostname }
  }

  const cliToken = readGhCliToken(hostname)
  if (cliToken) {
    return { token: assertValidToken(cliToken, 'gh auth token'), source: 'gh-cli', hostname }
  }

  throw new CliError(formatLoginInstructions(hostname))
}
