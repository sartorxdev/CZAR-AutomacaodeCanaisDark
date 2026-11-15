const PATTERNS: Array<[RegExp, string]> = [
  [/sk-ant-[A-Za-z0-9_\-]{8,}/g, 'sk-ant-[REDACTED]'],
  [/\bsk_[A-Za-z0-9]{16,}/g, 'sk_[REDACTED]'],
  [/\b(Bearer)\s+[A-Za-z0-9._\-]{8,}/gi, '$1 [REDACTED]'],
  [/\bya29\.[A-Za-z0-9._\-]+/g, 'ya29.[REDACTED]'],
  [/(["']?(?:api[_-]?key|xi-api-key|x-api-key|authorization|access[_-]?token|refresh[_-]?token|client[_-]?secret|key)["']?\s*[:=]\s*)(["']?)[^\s"',&}]{6,}\2/gi, '$1$2[REDACTED]$2'],
  [/([?&](?:key|api_key|access_token|client_secret|refresh_token)=)[^&\s]+/gi, '$1[REDACTED]']
]

/** Remove chaves de API, tokens e segredos de qualquer texto antes de logar. */
export function redact(input: string): string {
  let out = input
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep)
  return out
}

export function redactAny(value: unknown): string {
  if (typeof value === 'string') return redact(value)
  if (value instanceof Error) return redact(`${value.name}: ${value.message}`)
  try {
    return redact(JSON.stringify(value))
  } catch {
    return redact(String(value))
  }
}
