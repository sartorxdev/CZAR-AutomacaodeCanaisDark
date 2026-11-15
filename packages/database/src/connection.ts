import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { AppError } from '@czar/shared'
import * as schema from './schema'

export type CzarDb = BetterSQLite3Database<typeof schema>

export interface DbHandle {
  db: CzarDb
  sqlite: Database.Database
  path: string
  close(): void
}

export function openDatabase(path: string, migrationsFolder: string): DbHandle {
  const inMemory = path === ':memory:'
  if (!inMemory) mkdirSync(dirname(path), { recursive: true })
  const sqlite = new Database(path)
  try {
    if (!inMemory) sqlite.pragma('journal_mode = WAL')
    sqlite.pragma('foreign_keys = ON')
    sqlite.pragma('busy_timeout = 5000')
    sqlite.pragma('synchronous = NORMAL')
    const check = sqlite.pragma('integrity_check', { simple: true })
    if (check !== 'ok') throw new AppError('DB_CORRUPT', `Verificação de integridade falhou: ${String(check)}`)
    const db = drizzle(sqlite, { schema })
    migrate(db, { migrationsFolder })
    return { db, sqlite, path, close: () => sqlite.close() }
  } catch (err) {
    sqlite.close()
    throw err
  }
}

// ───────────── Backup e recuperação ─────────────
const BACKUP_RE = /^czar-\d{8}-\d{6}(-[a-z0-9]+)?\.db$/

export function backupName(now = new Date(), tag?: string): string {
  const p = (n: number, l = 2) => String(n).padStart(l, '0')
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  return `czar-${stamp}${tag ? '-' + tag : ''}.db`
}

/** Backup consistente (API de backup do SQLite, seguro com o banco em uso). Mantém os `keep` mais recentes. */
export async function backupDatabase(handle: DbHandle, dir: string, opts: { keep?: number; tag?: string; now?: Date } = {}): Promise<string> {
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, backupName(opts.now, opts.tag))
  await handle.sqlite.backup(dest)
  pruneBackups(dir, opts.keep ?? 10)
  return dest
}

export function listBackups(dir: string): Array<{ name: string; path: string; sizeBytes: number; mtimeMs: number }> {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((n) => BACKUP_RE.test(n))
    .map((name) => {
      const path = join(dir, name)
      const st = statSync(path)
      return { name, path, sizeBytes: st.size, mtimeMs: st.mtimeMs }
    })
    .sort((a, b) => b.name.localeCompare(a.name))
}

function pruneBackups(dir: string, keep: number): void {
  for (const b of listBackups(dir).slice(keep)) rmSync(b.path, { force: true })
}

export interface RecoveryInfo {
  reason: string
  corruptCopy: string
  restoredFrom: string | null
}

/**
 * Abre o banco; se estiver corrompido, preserva o arquivo ruim ao lado (nunca apaga) e restaura o
 * backup mais recente. Sem backup, cria um banco novo e informa — o arquivo corrompido continua disponível.
 */
export function openDatabaseWithRecovery(path: string, migrationsFolder: string, backupsDir: string, now = Date.now()): { handle: DbHandle; recovery: RecoveryInfo | null } {
  try {
    return { handle: openDatabase(path, migrationsFolder), recovery: null }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const isFile = /SQLITE_(CORRUPT|NOTADB)|not a database|malformed|DB_CORRUPT/i.test(message)
    if (!isFile || !existsSync(path)) throw err
    const corruptCopy = `${path}.corrupt-${now}`
    renameSync(path, corruptCopy)
    for (const ext of ['-wal', '-shm']) if (existsSync(path + ext)) renameSync(path + ext, corruptCopy + ext)
    const latest = listBackups(backupsDir)[0]
    if (latest) copyFileSync(latest.path, path)
    return {
      handle: openDatabase(path, migrationsFolder),
      recovery: { reason: message, corruptCopy, restoredFrom: latest ? basename(latest.path) : null }
    }
  }
}
