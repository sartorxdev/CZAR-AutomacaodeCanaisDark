import { afterEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { openDatabase } from '@czar/database'
import { createCredentialVault, type StringCipher } from '../../apps/desktop/electron/main/services/credential-vault'

function makeCipher(): StringCipher {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(value.split('').reverse().join('')),
    decryptString: (value) => value.toString().split('').reverse().join('')
  }
}

describe('SQLite + cofre de credenciais', () => {
  let handle: ReturnType<typeof openDatabase> | null = null
  afterEach(() => { handle?.close(); handle = null })

  it('aplica as migrações e abre o esquema persistente', () => {
    handle = openDatabase(':memory:', join(process.cwd(), 'packages/database/drizzle'))
    const tables = handle.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>
    expect(tables.map((row) => row.name)).toContain('provider_secrets')
    expect(tables.map((row) => row.name)).toContain('productions')
    expect(handle.sqlite.pragma('foreign_keys', { simple: true })).toBe(1)
  })

  it('salva somente ciphertext, recupera a chave e lista apenas metadados', async () => {
    handle = openDatabase(':memory:', join(process.cwd(), 'packages/database/drizzle'))
    const vault = createCredentialVault(handle.db, makeCipher())
    await vault.save('anthropic', 'sk-ant-test-key-123456')
    const raw = handle.sqlite.prepare('SELECT ciphertext, hint FROM provider_secrets WHERE provider=?').get('anthropic') as { ciphertext: string; hint: string }
    expect(raw.ciphertext).not.toContain('sk-ant-test-key-123456')
    expect(raw.hint).toBe('3456')
    expect(await vault.read('anthropic')).toBe('sk-ant-test-key-123456')
    expect(await vault.list()).toEqual([expect.objectContaining({ provider: 'anthropic', hint: '3456' })])
  })

  it('não salva quando a criptografia do sistema não está disponível', async () => {
    handle = openDatabase(':memory:', join(process.cwd(), 'packages/database/drizzle'))
    const cipher = { ...makeCipher(), isEncryptionAvailable: () => false }
    const vault = createCredentialVault(handle.db, cipher)
    await expect(vault.save('anthropic', 'sk-ant-test-key-123456')).rejects.toThrow(/armazenamento seguro/)
    expect(handle.sqlite.prepare('SELECT count(*) AS n FROM provider_secrets').get()).toEqual({ n: 0 })
  })

  it('remove a credencial e registra resultado do teste sem revelar a chave', async () => {
    handle = openDatabase(':memory:', join(process.cwd(), 'packages/database/drizzle'))
    const vault = createCredentialVault(handle.db, makeCipher())
    await vault.save('elevenlabs', 'elevenlabs-secret-123')
    await vault.recordTest('elevenlabs', false, 'Chave inválida.')
    expect((await vault.list())[0].lastTestMessage).toBe('Chave inválida.')
    await vault.remove('elevenlabs')
    expect(await vault.read('elevenlabs')).toBeNull()
  })
})
