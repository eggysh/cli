/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Canonical Public OAuth, MFA, Messaging, Payment Gateways, AI Models, & 3rd-Party Stack Enums.
 *
 * Single Source of Truth (`@eggysh/core/enums`) — shared across `@eggysh/core`,
 * `@eggysh/cli`, and `@eggysh/platform`.
 */

export const SOCIAL_IDENTITY_PROVIDERS = [
  'google',
  'apple',
  'microsoft',
  'meta',
  'github',
  'gitlab',
  'bitbucket',
  'linkedin',
  'slack',
  'discord',
  'x',
  'amazon',
  'figma',
  'vercel',
] as const
export type SocialIdentityProviderId =
  (typeof SOCIAL_IDENTITY_PROVIDERS)[number]

export const AUTH_OAUTH_PROVIDERS = SOCIAL_IDENTITY_PROVIDERS
export type AuthOAuthProvider = (typeof AUTH_OAUTH_PROVIDERS)[number]

export const IDENTITY_AGENT_PLATFORMS = ['apple', 'microsoft', 'other'] as const
export type IdentityAgentPlatform = (typeof IDENTITY_AGENT_PLATFORMS)[number]

export const MFA_METHOD_KINDS = [
  'totp',
  'passkey',
  'recovery_code',
  'phone_otp',
] as const
export type MfaMethodKind = (typeof MFA_METHOD_KINDS)[number]

export const MESSAGING_CHANNELS = ['whatsapp', 'sms', 'telegram'] as const
export type MessagingChannel = (typeof MESSAGING_CHANNELS)[number]
export type MessagingChannelPreference = 'auto' | MessagingChannel

export const MESSAGING_PURPOSES = [
  'phone_verify',
  'login_mfa',
  'security_alert',
  'gitops_alert',
  'test',
] as const
export type MessagingPurpose = (typeof MESSAGING_PURPOSES)[number]

export const WHATSAPP_GATEWAY_PROVIDERS = [
  'none',
  'meta-cloud',
  'twilio-whatsapp',
  'custom-webhook',
] as const
export type WhatsAppGatewayProvider =
  (typeof WHATSAPP_GATEWAY_PROVIDERS)[number]

export const WHATSAPP_STACK_PROVIDERS = WHATSAPP_GATEWAY_PROVIDERS
export type WhatsAppGatewayStackProvider = WhatsAppGatewayProvider

export const SMS_GATEWAY_PROVIDERS = [
  'none',
  'twilio',
  'telnyx',
  'vonage',
  'aws-sms',
  'zenziva',
  'custom-webhook',
] as const
export type SmsGatewayProvider = (typeof SMS_GATEWAY_PROVIDERS)[number]

export const SMS_STACK_PROVIDERS = SMS_GATEWAY_PROVIDERS
export type SmsGatewayStackProvider = SmsGatewayProvider

export const TELEGRAM_GATEWAY_PROVIDERS = [
  'none',
  'telegram-bot',
  'telegram-gateway',
  'custom-webhook',
] as const
export type TelegramGatewayProvider =
  (typeof TELEGRAM_GATEWAY_PROVIDERS)[number]

export const TELEGRAM_STACK_PROVIDERS = TELEGRAM_GATEWAY_PROVIDERS
export type TelegramGatewayStackProvider = TelegramGatewayProvider

export const MESSAGING_ROUTING_STRATEGIES = [
  'geo-smart',
  'whatsapp-first',
  'sms-first',
] as const
export type MessagingRoutingStrategy =
  (typeof MESSAGING_ROUTING_STRATEGIES)[number]

export const MESSAGING_ROUTING_STACK_STRATEGIES = MESSAGING_ROUTING_STRATEGIES
export type MessagingRoutingStackStrategy = MessagingRoutingStrategy

export const INTEGRATION_CATEGORIES = [
  'deployment',
  'database',
  'nestjs',
  'ai-llm',
  'collab-pm',
  'cache-queue',
  'realtime-push',
  'email',
  'sms-whatsapp',
  'observability',
  'security-storage',
  'analytics-billing-qa',
] as const
export type IntegrationCategoryId = (typeof INTEGRATION_CATEGORIES)[number]

export const INTEGRATION_CONNECTION_STATUSES = [
  'disconnected',
  'configured',
  'verified',
  'error',
] as const
export type IntegrationConnectionStatus =
  (typeof INTEGRATION_CONNECTION_STATUSES)[number]

export const EMAIL_PROVIDERS = ['none', 'resend'] as const
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number]

export const EMAIL_PLANS = ['free', 'pro'] as const
export type EmailPlan = (typeof EMAIL_PLANS)[number]

export const REVIEWER_PROVIDERS = [
  'coderabbit',
  'greptile',
  'cursor',
  'copilot',
  'gemini',
  'claude',
  'none',
] as const
export type ReviewerProvider = (typeof REVIEWER_PROVIDERS)[number]

export const REVIEWER_PLANS = ['free', 'pro'] as const
export type ReviewerPlan = (typeof REVIEWER_PLANS)[number]

export const TESTER_PROVIDERS = ['codecov', 'none'] as const
export type TesterProvider = (typeof TESTER_PROVIDERS)[number]

export const TESTER_PLANS = ['free', 'pro'] as const
export type TesterPlan = (typeof TESTER_PLANS)[number]

export const MERGER_PROVIDERS = ['builtin', 'mergify', 'none'] as const
export type MergerProvider = (typeof MERGER_PROVIDERS)[number]

export const MERGER_PLANS = ['free', 'pro'] as const
export type MergerPlan = (typeof MERGER_PLANS)[number]

export const MONITORING_PROVIDERS = ['none', 'sentry', 'otel'] as const
export type MonitoringProvider = (typeof MONITORING_PROVIDERS)[number]

export const MONITORING_PLANS = ['free', 'team'] as const
export type MonitoringPlan = (typeof MONITORING_PLANS)[number]

export const BOT_PROTECTION_PROVIDERS = ['none', 'turnstile'] as const
export type BotProtectionProvider = (typeof BOT_PROTECTION_PROVIDERS)[number]

export const UPTIME_PROVIDERS = ['none', 'betterstack', 'checkly'] as const
export type UptimeProvider = (typeof UPTIME_PROVIDERS)[number]

export const ANALYTICS_PROVIDERS = [
  'none',
  'posthog',
  'vercel',
  'plausible',
] as const
export type AnalyticsProvider = (typeof ANALYTICS_PROVIDERS)[number]

export const CACHE_PROVIDERS = ['none', 'upstash-redis'] as const
export type CacheProvider = (typeof CACHE_PROVIDERS)[number]

export const QUEUE_PROVIDERS = [
  'none',
  'inngest',
  'qstash',
  'triggerdev',
] as const
export type QueueProvider = (typeof QUEUE_PROVIDERS)[number]

export const BILLING_PROVIDERS = [
  'none',
  'polar',
  'stripe',
  'lemonsqueezy',
] as const
export type BillingStackProvider = (typeof BILLING_PROVIDERS)[number]

export const STORAGE_PROVIDERS = [
  'none',
  'cloudflare-r2',
  'supabase-storage',
  'uploadthing',
] as const
export type StorageProvider = (typeof STORAGE_PROVIDERS)[number]

export const E2E_PROVIDERS = ['none', 'playwright'] as const
export type E2EProvider = (typeof E2E_PROVIDERS)[number]

export const AI_PROVIDERS = ['none', 'gemini', 'claude', 'chatgpt'] as const
export type AiStackProvider = (typeof AI_PROVIDERS)[number]

export const MESSAGING_PROVIDERS = [
  'none',
  'slack',
  'discord',
  'telegram',
] as const
export type MessagingStackProvider = (typeof MESSAGING_PROVIDERS)[number]

export const PROJECT_MANAGEMENT_PROVIDERS = [
  'none',
  'linear',
  'notion',
  'clickup',
  'jira',
] as const
export type ProjectManagementStackProvider =
  (typeof PROJECT_MANAGEMENT_PROVIDERS)[number]

export const CONTAINER_REGISTRY_PROVIDERS = ['none', 'docker'] as const
export type ContainerRegistryStackProvider =
  (typeof CONTAINER_REGISTRY_PROVIDERS)[number]

export const CREATE_MERGER_PROVIDERS = ['builtin', 'mergify', 'none'] as const
export const CREATE_MONITORING_PROVIDERS = ['sentry', 'otel', 'none'] as const
export const CREATE_UPTIME_PROVIDERS = ['betterstack', 'checkly', 'none'] as const
export const CREATE_ANALYTICS_PROVIDERS = [
  'posthog',
  'vercel',
  'plausible',
  'none',
] as const
export const CREATE_QUEUE_PROVIDERS = [
  'inngest',
  'qstash',
  'triggerdev',
  'none',
] as const
export const CREATE_BILLING_PROVIDERS = [
  'polar',
  'stripe',
  'lemonsqueezy',
  'none',
] as const
export const CREATE_STORAGE_PROVIDERS = [
  'cloudflare-r2',
  'supabase-storage',
  'uploadthing',
  'none',
] as const
export const CREATE_AI_SDK_PROVIDERS = [
  'gemini',
  'claude',
  'chatgpt',
  'none',
] as const
export const CREATE_CHATOPS_PROVIDERS = [
  'slack',
  'discord',
  'telegram',
  'none',
] as const
export const CREATE_PM_PROVIDERS = [
  'linear',
  'notion',
  'clickup',
  'jira',
  'none',
] as const
export const CREATE_CONTAINER_REGISTRIES = ['docker', 'none'] as const

export const CREATE_PAYMENT_GATEWAYS = [
  'xendit',
  'midtrans',
  'doku',
  'stripe',
  'polar',
  'lemonsqueezy',
  'paddle',
  'paypal',
] as const
export type EggyCreatePaymentGatewayId =
  (typeof CREATE_PAYMENT_GATEWAYS)[number]

export const CREATE_AI_MODELS = [
  'gemini-3.1-pro',
  'gemini-3-flash',
  'claude-opus-4-6',
  'claude-sonnet-4-6',
  'gpt-5.4',
] as const
export type EggyCreateAiModelId = (typeof CREATE_AI_MODELS)[number]

export const COMMIT_AI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'claude-sonnet-4-6',
  'gpt-4.1-mini',
] as const
export type EggyCommitAiModelId = (typeof COMMIT_AI_MODELS)[number]

export const CREATE_AI_THINKING_LEVELS = [
  'low',
  'medium',
  'high',
  'max',
] as const
export type EggyCreateAiThinkingLevel =
  (typeof CREATE_AI_THINKING_LEVELS)[number]

export const INDONESIA_TIMEZONES = [
  'Asia/Jakarta',
  'Asia/Pontianak',
  'Asia/Makassar',
  'Asia/Ujung_Pandang',
  'Asia/Jayapura',
] as const
export type IndonesiaTimezone = (typeof INDONESIA_TIMEZONES)[number]
