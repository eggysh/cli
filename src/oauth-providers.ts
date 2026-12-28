/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Canonical 14 Social Login & Identity Providers supported across Eggy Studio,
 * User Profile integrations, and `eggy create` Full-Stack Scaffolding.
 *
 * Browser-safe module (zero `node:*` imports) so UI components, Configurator,
 * Blueprints, and Server OAuth handlers share a single source of truth.
 */

import {
  IDENTITY_AGENT_PLATFORMS,
  SOCIAL_IDENTITY_PROVIDERS,
  type IdentityAgentPlatform,
  type SocialIdentityProviderId,
} from './enums/index.js'

export {
  IDENTITY_AGENT_PLATFORMS,
  SOCIAL_IDENTITY_PROVIDERS,
  type IdentityAgentPlatform,
  type SocialIdentityProviderId,
}

export interface LinkedSocialProviderSummary {
  provider: SocialIdentityProviderId
  handle: string
  email?: string | null
  linkedAt: string
}

export interface StoredLinkedSocialAccount {
  provider: SocialIdentityProviderId
  subjectId: string
  handle: string
  email: string | null
  linkedAt: string
}

export interface SocialIdentityProviderDefinition {
  id: SocialIdentityProviderId
  label: string
  fullLabel: string
  category: 'identity' | 'git' | 'workspace' | 'cloud'
  purposeSummary: string
  defaultEnabledInScaffolding: boolean
  agentPlatformFilter: 'any' | 'apple' | 'microsoft'
  featuredInProfileIntegrations: boolean
  clientIdEnvKeys: readonly string[]
  clientSecretEnvKeys: readonly string[]
  redirectUriEnvKey: string
  developerConsoleUrl: string
  authorizeUrl: string
  tokenUrl: string
  userInfoUrl: string
  oidcDiscoveryUrl?: string
  extraEnvKeys?: readonly string[]
  scopes: readonly string[]
  scopeSeparator: ' ' | ','
  usePkce: boolean
  tokenAuthMethod: 'body' | 'basic'
  responseMode?: 'query' | 'form_post'
}

export const SOCIAL_IDENTITY_PROVIDER_CATALOG: readonly SocialIdentityProviderDefinition[] = [
  {
    id: 'google',
    label: 'Google',
    fullLabel: 'Google',
    category: 'identity',
    purposeSummary: 'Primary Google Workspace & Gmail OpenID Connect sign-in.',
    defaultEnabledInScaffolding: true,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_CLIENT_ID'],
    clientSecretEnvKeys: ['GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_CLIENT_SECRET'],
    redirectUriEnvKey: 'GOOGLE_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://console.cloud.google.com/apis/credentials',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    userInfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
    oidcDiscoveryUrl: 'https://accounts.google.com/.well-known/openid-configuration',
    scopes: ['openid', 'email', 'profile'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'body',
  },
  {
    id: 'apple',
    label: 'Apple',
    fullLabel: 'Apple',
    category: 'identity',
    purposeSummary: 'Sign in with Apple ID & iCloud Keychain (auto-detected on Apple devices).',
    defaultEnabledInScaffolding: true,
    agentPlatformFilter: 'apple',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['APPLE_OAUTH_CLIENT_ID', 'APPLE_CLIENT_ID'],
    clientSecretEnvKeys: ['APPLE_OAUTH_CLIENT_SECRET', 'APPLE_CLIENT_SECRET'],
    redirectUriEnvKey: 'APPLE_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://developer.apple.com/account/resources/identifiers/list/serviceId',
    authorizeUrl: 'https://appleid.apple.com/auth/authorize',
    tokenUrl: 'https://appleid.apple.com/auth/token',
    userInfoUrl: 'https://appleid.apple.com/auth/keys',
    oidcDiscoveryUrl: 'https://appleid.apple.com/.well-known/openid-configuration',
    extraEnvKeys: ['APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY_BASE64'],
    scopes: ['name', 'email'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'body',
    responseMode: 'form_post',
  },
  {
    id: 'microsoft',
    label: 'Microsoft',
    fullLabel: 'Microsoft',
    category: 'identity',
    purposeSummary: 'Microsoft Entra ID & personal account sign-in (auto-detected on Windows/Microsoft agents).',
    defaultEnabledInScaffolding: true,
    agentPlatformFilter: 'microsoft',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['MICROSOFT_OAUTH_CLIENT_ID', 'MICROSOFT_CLIENT_ID'],
    clientSecretEnvKeys: ['MICROSOFT_OAUTH_CLIENT_SECRET', 'MICROSOFT_CLIENT_SECRET'],
    redirectUriEnvKey: 'MICROSOFT_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
    authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    userInfoUrl: 'https://graph.microsoft.com/oidc/userinfo',
    oidcDiscoveryUrl:
      'https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration',
    extraEnvKeys: ['MICROSOFT_TENANT_ID'],
    scopes: ['openid', 'email', 'profile', 'User.Read'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'body',
  },
  {
    id: 'github',
    label: 'GitHub',
    fullLabel: 'GitHub',
    category: 'git',
    purposeSummary: 'GitHub repository governance, PR automation, and developer identity.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['GITHUB_OAUTH_CLIENT_ID', 'GITHUB_CLIENT_ID'],
    clientSecretEnvKeys: ['GITHUB_OAUTH_CLIENT_SECRET', 'GITHUB_CLIENT_SECRET'],
    redirectUriEnvKey: 'GITHUB_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://github.com/settings/developers',
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    userInfoUrl: 'https://api.github.com/user',
    scopes: ['read:user', 'user:email', 'read:org', 'repo'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'body',
  },
  {
    id: 'gitlab',
    label: 'GitLab',
    fullLabel: 'GitLab',
    category: 'git',
    purposeSummary: 'GitLab repository & CI/CD pipeline OAuth identity integration.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['GITLAB_OAUTH_CLIENT_ID', 'GITLAB_CLIENT_ID'],
    clientSecretEnvKeys: ['GITLAB_OAUTH_CLIENT_SECRET', 'GITLAB_CLIENT_SECRET'],
    redirectUriEnvKey: 'GITLAB_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://gitlab.com/-/user_settings/applications',
    authorizeUrl: 'https://gitlab.com/oauth/authorize',
    tokenUrl: 'https://gitlab.com/oauth/token',
    userInfoUrl: 'https://gitlab.com/api/v4/user',
    oidcDiscoveryUrl: 'https://gitlab.com/.well-known/openid-configuration',
    scopes: ['read_user', 'openid', 'profile', 'email'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'body',
  },
  {
    id: 'bitbucket',
    label: 'Bitbucket',
    fullLabel: 'Bitbucket',
    category: 'git',
    purposeSummary: 'Atlassian Bitbucket Cloud repository & workspace identity integration.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['BITBUCKET_OAUTH_CLIENT_ID', 'BITBUCKET_CLIENT_ID'],
    clientSecretEnvKeys: ['BITBUCKET_OAUTH_CLIENT_SECRET', 'BITBUCKET_CLIENT_SECRET'],
    redirectUriEnvKey: 'BITBUCKET_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://support.atlassian.com/bitbucket-cloud/docs/use-oauth-on-bitbucket-cloud/',
    authorizeUrl: 'https://bitbucket.org/site/oauth2/authorize',
    tokenUrl: 'https://bitbucket.org/site/oauth2/access_token',
    userInfoUrl: 'https://api.bitbucket.org/2.0/user',
    scopes: ['account', 'email'],
    scopeSeparator: ' ',
    usePkce: false,
    tokenAuthMethod: 'basic',
  },
  {
    id: 'vercel',
    label: 'Vercel',
    fullLabel: 'Vercel',
    category: 'cloud',
    purposeSummary: 'Sign in with Vercel for zero-config preview & production deployment linking.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['VERCEL_OAUTH_CLIENT_ID', 'VERCEL_CLIENT_ID'],
    clientSecretEnvKeys: ['VERCEL_OAUTH_CLIENT_SECRET', 'VERCEL_CLIENT_SECRET'],
    redirectUriEnvKey: 'VERCEL_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://vercel.com/dashboard',
    authorizeUrl: 'https://vercel.com/oauth/authorize',
    tokenUrl: 'https://api.vercel.com/login/oauth/token',
    userInfoUrl: 'https://api.vercel.com/login/oauth/userinfo',
    scopes: ['openid', 'email', 'profile'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'body',
  },
  {
    id: 'amazon',
    label: 'Amazon',
    fullLabel: 'Amazon',
    category: 'cloud',
    purposeSummary: 'Login with Amazon identity & AWS developer ecosystem linking.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['AMAZON_OAUTH_CLIENT_ID', 'AMAZON_CLIENT_ID'],
    clientSecretEnvKeys: ['AMAZON_OAUTH_CLIENT_SECRET', 'AMAZON_CLIENT_SECRET'],
    redirectUriEnvKey: 'AMAZON_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://developer.amazon.com/loginwithamazon/console/site/lwa/overview.html',
    authorizeUrl: 'https://www.amazon.com/ap/oa',
    tokenUrl: 'https://api.amazon.com/auth/o2/token',
    userInfoUrl: 'https://api.amazon.com/user/profile',
    scopes: ['profile'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'body',
  },
  {
    id: 'slack',
    label: 'Slack',
    fullLabel: 'Slack',
    category: 'workspace',
    purposeSummary: 'Sign in with Slack OpenID Connect for ChatOps release & incident routing.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['SLACK_OAUTH_CLIENT_ID', 'SLACK_CLIENT_ID'],
    clientSecretEnvKeys: ['SLACK_OAUTH_CLIENT_SECRET', 'SLACK_CLIENT_SECRET'],
    redirectUriEnvKey: 'SLACK_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://api.slack.com/apps',
    authorizeUrl: 'https://slack.com/openid/connect/authorize',
    tokenUrl: 'https://slack.com/api/openid.connect.token',
    userInfoUrl: 'https://slack.com/api/openid.connect.userInfo',
    oidcDiscoveryUrl: 'https://slack.com/.well-known/openid-configuration',
    scopes: ['openid', 'profile', 'email'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'body',
  },
  {
    id: 'discord',
    label: 'Discord',
    fullLabel: 'Discord',
    category: 'workspace',
    purposeSummary: 'Discord developer identity & automated release channel notifications.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: true,
    clientIdEnvKeys: ['DISCORD_OAUTH_CLIENT_ID', 'DISCORD_CLIENT_ID'],
    clientSecretEnvKeys: ['DISCORD_OAUTH_CLIENT_SECRET', 'DISCORD_CLIENT_SECRET'],
    redirectUriEnvKey: 'DISCORD_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://discord.com/developers/applications',
    authorizeUrl: 'https://discord.com/api/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    userInfoUrl: 'https://discord.com/api/users/@me',
    scopes: ['identify', 'email'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'body',
  },
  {
    id: 'meta',
    label: 'Meta',
    fullLabel: 'Meta (Facebook)',
    category: 'identity',
    purposeSummary: 'Meta / Facebook OAuth 2.0 consumer & business account sign-in.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: false,
    clientIdEnvKeys: ['META_OAUTH_CLIENT_ID', 'META_CLIENT_ID', 'FACEBOOK_CLIENT_ID'],
    clientSecretEnvKeys: ['META_OAUTH_CLIENT_SECRET', 'META_CLIENT_SECRET', 'FACEBOOK_CLIENT_SECRET'],
    redirectUriEnvKey: 'META_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://developers.facebook.com/apps/',
    authorizeUrl: 'https://www.facebook.com/v22.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v22.0/oauth/access_token',
    userInfoUrl: 'https://graph.facebook.com/v22.0/me?fields=id,name,email,picture.type(large)',
    scopes: ['public_profile', 'email'],
    scopeSeparator: ',',
    usePkce: true,
    tokenAuthMethod: 'body',
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    fullLabel: 'LinkedIn',
    category: 'identity',
    purposeSummary: 'Sign in with LinkedIn OpenID Connect for B2B & professional teams.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: false,
    clientIdEnvKeys: ['LINKEDIN_OAUTH_CLIENT_ID', 'LINKEDIN_CLIENT_ID'],
    clientSecretEnvKeys: ['LINKEDIN_OAUTH_CLIENT_SECRET', 'LINKEDIN_CLIENT_SECRET'],
    redirectUriEnvKey: 'LINKEDIN_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://www.linkedin.com/developers/apps',
    authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    userInfoUrl: 'https://api.linkedin.com/v2/userinfo',
    oidcDiscoveryUrl: 'https://www.linkedin.com/oauth/.well-known/openid-configuration',
    scopes: ['openid', 'profile', 'email'],
    scopeSeparator: ' ',
    usePkce: false,
    tokenAuthMethod: 'body',
  },
  {
    id: 'x',
    label: 'X',
    fullLabel: 'X (Twitter)',
    category: 'identity',
    purposeSummary: 'Sign in with X OAuth 2.0 PKCE for creator & developer profiles.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: false,
    clientIdEnvKeys: ['X_OAUTH_CLIENT_ID', 'X_CLIENT_ID', 'TWITTER_CLIENT_ID'],
    clientSecretEnvKeys: ['X_OAUTH_CLIENT_SECRET', 'X_CLIENT_SECRET', 'TWITTER_CLIENT_SECRET'],
    redirectUriEnvKey: 'X_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://developer.x.com/en/portal/dashboard',
    authorizeUrl: 'https://x.com/i/oauth2/authorize',
    tokenUrl: 'https://api.x.com/2/oauth2/token',
    userInfoUrl:
      'https://api.x.com/2/users/me?user.fields=id,name,username,profile_image_url,confirmed_email',
    scopes: ['users.read', 'tweet.read', 'users.email'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'basic',
  },
  {
    id: 'figma',
    label: 'Figma',
    fullLabel: 'Figma',
    category: 'workspace',
    purposeSummary: 'Figma design-system & product engineering team OAuth connection.',
    defaultEnabledInScaffolding: false,
    agentPlatformFilter: 'any',
    featuredInProfileIntegrations: false,
    clientIdEnvKeys: ['FIGMA_OAUTH_CLIENT_ID', 'FIGMA_CLIENT_ID'],
    clientSecretEnvKeys: ['FIGMA_OAUTH_CLIENT_SECRET', 'FIGMA_CLIENT_SECRET'],
    redirectUriEnvKey: 'FIGMA_OAUTH_REDIRECT_URI',
    developerConsoleUrl: 'https://www.figma.com/developers/apps',
    authorizeUrl: 'https://www.figma.com/oauth',
    tokenUrl: 'https://api.figma.com/v1/oauth/token',
    userInfoUrl: 'https://api.figma.com/v1/me',
    scopes: ['current_user:read'],
    scopeSeparator: ' ',
    usePkce: true,
    tokenAuthMethod: 'basic',
  },
] as const

const PROVIDER_BY_ID = new Map<SocialIdentityProviderId, SocialIdentityProviderDefinition>(
  SOCIAL_IDENTITY_PROVIDER_CATALOG.map((item) => [item.id, item])
)

export function isSocialIdentityProviderId(raw: unknown): raw is SocialIdentityProviderId {
  return typeof raw === 'string' && PROVIDER_BY_ID.has(raw as SocialIdentityProviderId)
}

export function getSocialIdentityProviderDefinition(
  id: SocialIdentityProviderId
): SocialIdentityProviderDefinition {
  return PROVIDER_BY_ID.get(id)!
}

/**
 * Detects whether the visitor's User-Agent belongs to an Apple device
 * (macOS, iOS, iPadOS, visionOS, watchOS, AppleTV) or a Microsoft device
 * (Windows NT / Win64 / Win32 / Xbox), returning `'other'` for Linux,
 * Android, ChromeOS, and unknown agents.
 *
 * Note: Intentionally avoids matching `AppleWebKit`, which appears in
 * Chrome/Chromium User-Agent strings on Linux, Android, and Windows.
 */
export function detectIdentityAgentPlatform(
  userAgent?: string | null
): IdentityAgentPlatform {
  if (!userAgent || typeof userAgent !== 'string') {
    return 'other'
  }
  const ua = userAgent.trim()
  if (!ua) {
    return 'other'
  }

  // Android and Linux X11/Wayland/CrOS send "AppleWebKit/537.36" — classify them before Apple checks
  if (/\b(?:Windows NT|Win64|Win32|Windows Phone|Xbox)\b/i.test(ua)) {
    return 'microsoft'
  }
  if (/\b(?:Android|CrOS)\b/i.test(ua)) {
    return 'other'
  }
  if (/\b(?:Macintosh|Mac OS X|iPhone|iPad|iPod|AppleTV|Watch OS|visionOS)\b/i.test(ua)) {
    return 'apple'
  }
  return 'other'
}

/**
 * Determines whether an enabled Social Login provider should be rendered on the
 * authentication screen for a visitor's User-Agent:
 * - `apple`: rendered ONLY when visitor agent is `'apple'`
 * - `microsoft`: rendered ONLY when visitor agent is `'microsoft'`
 * - All other enabled providers (`google`, `github`, `gitlab`, etc.): rendered on every agent.
 *
 * As a result, with the default scaffolding configuration (`google`, `apple`, `microsoft`, + Passkey):
 * - Apple agent (macOS / iOS / iPadOS) -> Google + Apple + Passkey
 * - Microsoft agent (Windows)          -> Google + Microsoft + Passkey
 * - Linux / Android / ChromeOS agent   -> Google + Passkey
 */
export function shouldRenderProviderForUserAgent(
  providerId: SocialIdentityProviderId,
  userAgent?: string | null
): boolean {
  const def = PROVIDER_BY_ID.get(providerId)
  if (!def) return false
  if (def.agentPlatformFilter === 'any') {
    return true
  }
  const platform = detectIdentityAgentPlatform(userAgent)
  return platform === def.agentPlatformFilter
}

export function filterProvidersForUserAgent(
  enabledProviders: readonly SocialIdentityProviderId[],
  userAgent?: string | null
): SocialIdentityProviderId[] {
  return enabledProviders.filter((id) => shouldRenderProviderForUserAgent(id, userAgent))
}

export function buildOAuthCallbackPath(providerId: SocialIdentityProviderId): string {
  return `/auth/${providerId}/callback`
}

export function buildOAuthCallbackUrl(
  origin: string,
  providerId: SocialIdentityProviderId
): string {
  let cleanOrigin = (origin || 'http://localhost:3000').trim()
  while (cleanOrigin.endsWith('/')) {
    cleanOrigin = cleanOrigin.slice(0, -1)
  }
  return `${cleanOrigin}${buildOAuthCallbackPath(providerId)}`
}
