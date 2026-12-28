/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
export class CliError extends Error {
  constructor(
    message: string,
    public readonly exitCode = 1
  ) {
    super(message)
    this.name = 'CliError'
  }
}

export class AppHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'AppHttpError'
  }
}

export { AppHttpError as BrokerHttpError }

export interface RepositoryIdentityTarget {
  owner: string
  repo: string
  repository: string
  repositoryId: string
  ownerId: string
  installationId?: number
}

export interface VerifiedOidcClaims extends RepositoryIdentityTarget {
  ref: string
  workflowRef: string
  jobWorkflowRef: string
  eventName: string
  actor: string
  runId: string
  jti: string
  /** Optional 40-char commit SHA from GitHub Actions OIDC token (`sha` claim). */
  sha?: string
  /** OIDC token expiry, seconds since epoch. */
  expiresAt: number
}
