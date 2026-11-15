import { safeStorage } from 'electron'
import { eq } from 'drizzle-orm'
import { AppError } from '@czar/shared'
import { providerSecrets } from '@czar/database'
import type { CzarDb } from '@czar/database'

export interface StringCipher {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
}

export function createCredentialVault(db: CzarDb, cipher: StringCipher = safeStorage) {
  function assertEncryption(): void {
    if (!cipher.isEncryptionAvailable()) {
      throw new AppError('ENCRYPTION_UNAVAILABLE', 'O armazenamento seguro do sistema não está disponível. Nenhuma chave foi salva.')
    }
  }

  return {
    async save(provider: string, apiKey: string): Promise<void> {
      assertEncryption()
      const normalized = apiKey.trim()
      if (normalized.length < 8 || normalized.length > 4096) {
        throw new AppError('INVALID_CREDENTIAL', 'A chave informada não possui um tamanho válido.')
      }
      const ciphertext = cipher.encryptString(normalized).toString('base64')
      await db.insert(providerSecrets).values({
        provider, ciphertext, encryption: 'safeStorage', hint: normalized.slice(-4),
        lastTestedAt: null, lastTestOk: null, lastTestMessage: null
      }).onConflictDoUpdate({
        target: providerSecrets.provider,
        set: { ciphertext, encryption: 'safeStorage', hint: normalized.slice(-4), lastTestedAt: null, lastTestOk: null, lastTestMessage: null, updatedAt: new Date() }
      })
    },

    async read(provider: string): Promise<string | null> {
      const [row] = await db.select().from(providerSecrets).where(eq(providerSecrets.provider, provider)).limit(1)
      if (!row) return null
      if (row.encryption !== 'safeStorage') throw new AppError('UNSAFE_CREDENTIAL', 'A credencial armazenada não usa criptografia segura.')
      assertEncryption()
      try {
        return cipher.decryptString(Buffer.from(row.ciphertext, 'base64'))
      } catch {
        throw new AppError('CREDENTIAL_DECRYPT_FAILED', 'Não foi possível desbloquear a credencial armazenada.')
      }
    },

    async remove(provider: string): Promise<void> {
      await db.delete(providerSecrets).where(eq(providerSecrets.provider, provider))
    },

    async list(): Promise<Array<{ provider: string; hint: string; lastTestedAt: Date | null; lastTestOk: boolean | null; lastTestMessage: string | null }>> {
      const rows = await db.select().from(providerSecrets)
      return rows.map((row) => ({ provider: row.provider, hint: row.hint, lastTestedAt: row.lastTestedAt, lastTestOk: row.lastTestOk, lastTestMessage: row.lastTestMessage }))
    },

    async recordTest(provider: string, ok: boolean, message: string): Promise<void> {
      await db.update(providerSecrets).set({ lastTestedAt: new Date(), lastTestOk: ok, lastTestMessage: message.slice(0, 240), updatedAt: new Date() }).where(eq(providerSecrets.provider, provider))
    }
  }
}
