export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export const ErrorCodes = {
  INVALID_INPUT: 'INVALID_INPUT',
  UNKNOWN_CHANNEL: 'UNKNOWN_CHANNEL',
  UNTRUSTED_SENDER: 'UNTRUSTED_SENDER',
  NOT_CONFIGURED: 'NOT_CONFIGURED',
  NOT_FOUND: 'NOT_FOUND',
  INTEGRATION: 'INTEGRATION_ERROR',
  INTERNAL: 'INTERNAL_ERROR'
} as const
