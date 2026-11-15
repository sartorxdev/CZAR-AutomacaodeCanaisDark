/** Origens autorizadas a chamar o IPC: o dev server do Vite (em dev) ou o arquivo local empacotado. */
export function isTrustedUrl(url: string | undefined, devUrl: string | undefined = process.env['ELECTRON_RENDERER_URL']): boolean {
  if (!url) return false
  if (devUrl) {
    try {
      if (new URL(url).origin === new URL(devUrl).origin) return true
    } catch {
      return false
    }
  }
  return url.startsWith('file://') && /\/renderer\/index\.html(#.*)?$/.test(url)
}
