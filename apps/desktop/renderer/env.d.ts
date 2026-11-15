/// <reference types="vite/client" />

interface CzarBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>
  on(event: string, cb: (data: unknown) => void): () => void
}

declare global {
  interface Window {
    czar: CzarBridge
  }
}

export {}
