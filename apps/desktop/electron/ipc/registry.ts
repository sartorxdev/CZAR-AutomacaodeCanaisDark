import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { ErrorCodes, IPC_CHANNELS, type IpcResult } from '@czar/shared'
import { createInvoker, type Handlers, type LogFn } from './invoker'
import { isTrustedUrl } from './trust'

export function registerIpc(handlers: Handlers, log: LogFn): void {
  const invoke = createInvoker(handlers, log)
  for (const channel of IPC_CHANNELS) {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, raw: unknown): Promise<IpcResult<unknown>> => {
      if (!isTrustedUrl(event.senderFrame?.url)) {
        log('warn', `IPC ${channel} bloqueado: origem não confiável`)
        return { ok: false, error: { code: ErrorCodes.UNTRUSTED_SENDER, message: 'Origem não autorizada.' } }
      }
      return invoke(channel, raw)
    })
  }
}
