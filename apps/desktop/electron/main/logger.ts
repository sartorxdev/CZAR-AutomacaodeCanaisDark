import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { redact } from '@czar/shared'

const MAX_BYTES = 5 * 1024 * 1024
let file: string | null = null

function logFile(): string {
  if (file) return file
  const dir = join(app.getPath('userData'), 'logs')
  mkdirSync(dir, { recursive: true })
  file = join(dir, 'czar.log')
  return file
}

/** Logger do processo principal. Todo texto passa por redact() antes de ir para o disco. */
export function log(level: 'info' | 'warn' | 'error', msg: string): void {
  const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${redact(msg)}\n`
  try {
    const f = logFile()
    if (existsSync(f) && statSync(f).size > MAX_BYTES) renameSync(f, f + '.1')
    appendFileSync(f, line)
  } catch {
    /* logging nunca pode derrubar o app */
  }
  if (!app.isPackaged) process.stdout.write(line)
}
