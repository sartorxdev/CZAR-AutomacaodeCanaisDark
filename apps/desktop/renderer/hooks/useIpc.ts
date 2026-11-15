import { useCallback, useEffect, useState } from 'react'
import type { IpcChannelName, IpcInput, IpcOutput, IpcResult } from '@czar/shared'

export class IpcError extends Error {
  constructor(public code: string, message: string) {
    super(message)
    this.name = 'IpcError'
  }
}

/** Cliente tipado do IPC: lança IpcError quando o main devolve { ok: false }. */
export async function ipc<C extends IpcChannelName>(channel: C, input?: IpcInput<C>): Promise<IpcOutput<C>> {
  const res = (await window.czar.invoke(channel, input ?? {})) as IpcResult<IpcOutput<C>>
  if (!res.ok) throw new IpcError(res.error.code, res.error.message)
  return res.data
}

export interface IpcQuery<T> {
  data: T | null
  error: IpcError | null
  loading: boolean
  reload: () => void
}

export function useIpc<C extends IpcChannelName>(channel: C, input?: IpcInput<C>): IpcQuery<IpcOutput<C>> {
  const [data, setData] = useState<IpcOutput<C> | null>(null)
  const [error, setError] = useState<IpcError | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const key = JSON.stringify(input ?? {})

  useEffect(() => {
    let alive = true
    setLoading(true)
    ipc(channel, JSON.parse(key) as IpcInput<C>)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e: unknown) => alive && setError(e instanceof IpcError ? e : new IpcError('UNKNOWN', String(e))))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [channel, key, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload }
}
