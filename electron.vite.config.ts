import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { czarAlias } from './aliases.mjs'

const root = process.cwd()
const env = { ...loadEnv('development', root, ''), ...loadEnv('production', root, ''), ...process.env }

export default defineConfig({
  main: {
    define: {
      'process.env.CZAR_GOOGLE_CLIENT_ID': JSON.stringify(env.CZAR_GOOGLE_CLIENT_ID ?? ''),
      'process.env.CZAR_GOOGLE_CLIENT_SECRET': JSON.stringify(env.CZAR_GOOGLE_CLIENT_SECRET ?? '')
    },
    resolve: { alias: czarAlias },
    build: {
      outDir: resolve(root, 'out/main'),
      rollupOptions: {
        input: { index: resolve(root, 'apps/desktop/electron/main/index.ts') }
      }
    }
  },
  preload: {
    resolve: { alias: czarAlias },
    build: {
      outDir: resolve(root, 'out/preload'),
      rollupOptions: {
        input: { index: resolve(root, 'apps/desktop/electron/preload/index.ts') }
      }
    }
  },
  renderer: {
    root: resolve(root, 'apps/desktop/renderer'),
    resolve: { alias: czarAlias },
    plugins: [react(), tailwindcss()],
    build: {
      outDir: resolve(root, 'out/renderer'),
      rollupOptions: {
        input: { index: resolve(root, 'apps/desktop/renderer/index.html') }
      }
    }
  }
})
