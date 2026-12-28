/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  MONITORING_EVENT_SOURCES,
  MONITORING_INCIDENT_LEVELS,
  type MonitoringEventSource,
  type MonitoringIncidentLevel,
} from './enums/index.js'

export {
  MONITORING_EVENT_SOURCES,
  MONITORING_INCIDENT_LEVELS,
  type MonitoringEventSource,
  type MonitoringIncidentLevel,
}

export interface MonitoringIncidentRecord {
  id: string
  eventId: string
  traceId: string
  spanId: string
  level: MonitoringIncidentLevel
  source: MonitoringEventSource
  errorType: string
  message: string
  route: string | null
  method: string | null
  requestId: string | null
  statusCode: number | null
  release: string
  environment: string
  sentryDelivered: boolean
  otlpDelivered: boolean
  createdAt: string
}

export interface ThirdPartyIntegrationItem {
  id:
    | 'sentry'
    | 'opentelemetry'
    | 'betterstack'
    | 'turnstile'
    | 'posthog'
    | 'resend'
    | 'supabase'
    | 'upstash-redis'
    | 'upstash-qstash'
    | 'polar'
    | 'stripe'
    | 'cloudflare-r2'
  name: string
  category: string
  freeTierSummary: string
  configured: boolean
  endpointOrDetail: string
}

export interface MonitoringStatusSummary {
  provider: 'sentry+otel' | 'sentry' | 'otel' | 'builtin-backoffice'
  plan: 'free' | 'team'
  sentryConfigured: boolean
  maskedDsn: string | null
  sentryHost: string | null
  sentryProjectId: string | null
  otlpConfigured: boolean
  otlpEndpoint: string | null
  betterStackStatusUrl: string | null
  environment: string
  release: string
  tracesSampleRate: number
  sendDefaultPii: false
  uptimeProbePath: '/api/health'
  integrations: ThirdPartyIntegrationItem[]
  metrics: {
    totalCaptured: number
    errorsCaptured: number
    warningsCaptured: number
    syntheticChecks: number
    lastCapturedAt: string | null
    lastSentryDeliveryAt: string | null
  }
  recentIncidents: MonitoringIncidentRecord[]
}
