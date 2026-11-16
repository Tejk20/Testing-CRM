type RandomSource = Partial<Pick<Crypto, 'randomUUID' | 'getRandomValues'>>
const uuidV4 = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i

export class SecureIdError extends Error {
  constructor() {
    super('This browser cannot securely create record IDs. Use a current browser over HTTPS or localhost and try again. No new record was saved.')
    this.name = 'SecureIdError'
  }
}
function browserRandom(): RandomSource | null {
  try { return globalThis.crypto ?? null } catch { return null }
}

/** UUID v4: native when available, otherwise 122 random bits from Web Crypto. Never weak randomness. */
export function createSecureUuid(source: RandomSource | null = browserRandom()): string {
  try {
    if (typeof source?.randomUUID === 'function') {
      const value = source.randomUUID()
      if (uuidV4.test(value)) return value.toLowerCase()
    }
  } catch { /* A blocked native method may still permit getRandomValues. */ }
  try {
    if (typeof source?.getRandomValues === 'function') {
      const bytes = new Uint8Array(16)
      source.getRandomValues(bytes)
      bytes[6] = (bytes[6]! & 0x0f) | 0x40
      bytes[8] = (bytes[8]! & 0x3f) | 0x80
      const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
    }
  } catch { /* A failed secure generator must not fall back to Math.random or a timestamp. */ }
  throw new SecureIdError()
}

/** Entropy is requested on first valid submission, never while a form renders; retries keep their ID. */
export function createRecordIdProvider(generate: () => string = createSecureUuid): () => string {
  let value: string | null = null
  return () => value ?? (value = generate())
}
