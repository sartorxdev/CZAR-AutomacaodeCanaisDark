import { app } from 'electron'
import { join } from 'node:path'
import { backupDatabase, listBackups, openDatabaseWithRecovery, type DbHandle } from '@czar/database'
import { AppError } from '@czar/shared'

let handle: DbHandle | null = null
let databasePath = ''
let backupsPath = ''

export function initializeDatabase(): { path: string; recovered: boolean } {
  if (handle) return { path: handle.path, recovered: false }
  const userData = app.getPath('userData')
  databasePath = join(userData, 'database', 'czar.sqlite')
  backupsPath = join(userData, 'backups')
  const migrations = app.isPackaged
    ? join(process.resourcesPath, 'database', 'drizzle')
    : join(app.getAppPath(), 'packages', 'database', 'drizzle')
  const result = openDatabaseWithRecovery(databasePath, migrations, backupsPath)
  handle = result.handle
  return { path: databasePath, recovered: result.recovery !== null }
}

export function getDatabaseHandle(): DbHandle {
  if (!handle) throw new AppError('DB_NOT_READY', 'Banco de dados ainda não foi inicializado.')
  return handle
}

export async function createDatabaseBackup(): Promise<{ path: string; name: string; sizeBytes: number }> {
  const db = getDatabaseHandle()
  const path = await backupDatabase(db, backupsPath, { keep: 10 })
  const item = listBackups(backupsPath).find((entry) => entry.path === path)
  return { path, name: item?.name ?? path.split('/').pop() ?? 'backup.db', sizeBytes: item?.sizeBytes ?? 0 }
}

export function getDatabaseBackups(): Array<{ name: string; sizeBytes: number; mtimeMs: number }> {
  return listBackups(backupsPath).map(({ name, sizeBytes, mtimeMs }) => ({ name, sizeBytes, mtimeMs }))
}

export function closeDatabase(): void {
  handle?.close()
  handle = null
}
