import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS, IPC_EVENTS } from '@czar/shared/channels'

const channels: readonly string[] = IPC_CHANNELS
const events: readonly string[] = IPC_EVENTS

/**
 * Única superfície exposta ao renderer. Apenas canais/eventos da lista branca;
 * nenhum acesso a fs, banco, processos ou segredos.
 */
const api = {
  invoke(channel: string, payload?: unknown): Promise<unknown> {
    if (!channels.includes(channel)) return Promise.reject(new Error(`Canal não permitido: ${channel}`))
    return ipcRenderer.invoke(channel, payload ?? {})
  },
  on(event: string, cb: (data: unknown) => void): () => void {
    if (!events.includes(event)) throw new Error(`Evento não permitido: ${event}`)
    const listener = (_e: unknown, data: unknown): void => cb(data)
    ipcRenderer.on(`czar:${event}`, listener)
    return () => ipcRenderer.removeListener(`czar:${event}`, listener)
  }
}

contextBridge.exposeInMainWorld('czar', api)
