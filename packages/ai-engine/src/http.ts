import { Agent } from 'undici'

const DAY_MS = 24 * 60 * 60 * 1000

// Node/Undici uses a 300s default for response headers and body inactivity.
// AI generation uses a dedicated dispatcher: long header wait, no body-idle
// timeout, and a bounded connection establishment timeout.
export const aiHttpDispatcher = new Agent({
  headersTimeout: DAY_MS,
  bodyTimeout: 0,
  connectTimeout: 30_000
})

export async function aiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  return fetch(input, {
    ...init,
    dispatcher: aiHttpDispatcher
  } as RequestInit)
}
