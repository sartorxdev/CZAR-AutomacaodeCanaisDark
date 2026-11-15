import { defineConfig } from 'vitest/config'
import { czarAlias } from './aliases.mjs'

export default defineConfig({
  resolve: { alias: czarAlias },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'packages/**/*.test.ts'],
    testTimeout: 20000
  }
})
