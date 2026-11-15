import {
  AppError, ErrorCodes, IpcContract, redact,
  type IpcChannelName, type IpcInput, type IpcOutput, type IpcResult
} from '@czar/shared'

export type Handler<C extends IpcChannelName> = (input: IpcInput<C>) => Promise<IpcOutput<C>> | IpcOutput<C>
export type Handlers = Partial<{ [C in IpcChannelName]: Handler<C> }>
export type LogFn = (level: 'info' | 'warn' | 'error', msg: string) => void

/**
 * Executa um canal IPC com validação rigorosa:
 *  1) o canal precisa existir no contrato;  2) a entrada é validada (zod, strict);
 *  3) o handler roda;  4) a saída é validada;  5) erros são sanitizados antes de chegar ao renderer.
 */
export function createInvoker(handlers: Handlers, log: LogFn = () => {}) {
  return async function invoke(channel: unknown, raw: unknown): Promise<IpcResult<unknown>> {
    if (typeof channel !== 'string' || !Object.prototype.hasOwnProperty.call(IpcContract, channel)) {
      return fail(ErrorCodes.UNKNOWN_CHANNEL, 'Canal IPC desconhecido.')
    }
    const name = channel as IpcChannelName
    const contract = IpcContract[name]
    const parsed = contract.input.safeParse(raw ?? {})
    if (!parsed.success) {
      log('warn', `IPC ${name}: entrada inválida`)
      return fail(ErrorCodes.INVALID_INPUT, 'Dados inválidos: ' + parsed.error.issues.map((i) => `${i.path.join('.') || 'valor'} ${i.message}`).join('; '))
    }
    const handler = handlers[name]
    if (typeof handler !== 'function') return fail(ErrorCodes.NOT_FOUND, 'Funcionalidade ainda não disponível.')
    try {
      const result = await (handler as Handler<any>)(parsed.data)
      const out = contract.output.safeParse(result)
      if (!out.success) {
        log('error', `IPC ${name}: saída fora do contrato`)
        return fail(ErrorCodes.INTERNAL, 'Resposta interna inválida.')
      }
      return { ok: true, data: out.data }
    } catch (err) {
      if (err instanceof AppError) {
        log('warn', `IPC ${name}: ${err.code} ${redact(err.message)}`)
        return fail(err.code, redact(err.message))
      }
      log('error', `IPC ${name}: ${redact(err instanceof Error ? (err.stack ?? err.message) : String(err))}`)
      return fail(ErrorCodes.INTERNAL, 'Erro interno. Consulte os logs.')
    }
  }
}

function fail(code: string, message: string): IpcResult<never> {
  return { ok: false, error: { code, message } }
}
