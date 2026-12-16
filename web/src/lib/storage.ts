/**
 * localStorage 安全封装：全部键名带 hz- 前缀，读写都捕获异常。
 * 当浏览器禁用 localStorage（如隐私模式）时自动降级为仅内存保存，
 * 并通过 available 告知界面显示“此浏览器不支持保存”。
 */

export const KEY_PREFIX = 'hz-'

export const STORAGE_KEYS = {
  favorites: 'favorites',
  recent: 'recent',
  viewed: 'viewed',
  pinyin: 'pinyin',
  guide: 'guide-dismissed',
} as const

export interface KeyValueBackend {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface SafeStorage {
  /** 真正的 localStorage 是否可用（不可用时仍可用内存读写） */
  readonly available: boolean
  getRaw(key: string): string | null
  setRaw(key: string, value: string): boolean
  removeRaw(key: string): void
  readJson<T>(key: string, fallback: T): T
  writeJson(key: string, value: unknown): boolean
}

export function createStorage(getBackend: () => KeyValueBackend | null | undefined, prefix = KEY_PREFIX): SafeStorage {
  const memory = new Map<string, string>()
  let backend: KeyValueBackend | null = null
  let available = false
  try {
    const candidate = getBackend()
    if (candidate) {
      const probe = prefix + '__probe__'
      candidate.setItem(probe, '1')
      candidate.removeItem(probe)
      backend = candidate
      available = true
    }
  } catch {
    backend = null
    available = false
  }

  const fullKey = (key: string) => (key.startsWith(prefix) ? key : prefix + key)

  const getRaw = (key: string): string | null => {
    const k = fullKey(key)
    // 内存里只保存写入后端失败的降级副本，优先返回，保证同一会话里读到的是一致的新值
    if (memory.has(k)) return memory.get(k)!
    if (backend) {
      try {
        return backend.getItem(k)
      } catch {
        /* 读取异常时按不存在处理 */
      }
    }
    return null
  }

  const setRaw = (key: string, value: string): boolean => {
    const k = fullKey(key)
    try {
      if (backend) {
        backend.setItem(k, value)
        memory.delete(k)
        return true
      }
    } catch {
      /* 配额不足或权限变化：降级到内存 */
    }
    memory.set(k, value)
    return false
  }

  const removeRaw = (key: string): void => {
    const k = fullKey(key)
    memory.delete(k)
    try {
      backend?.removeItem(k)
    } catch {
      /* 忽略 */
    }
  }

  return {
    get available() {
      return available
    },
    getRaw,
    setRaw,
    removeRaw,
    readJson<T>(key: string, fallback: T): T {
      const raw = getRaw(key)
      if (raw === null) return fallback
      try {
        const parsed = JSON.parse(raw) as T
        return parsed === null || parsed === undefined ? fallback : parsed
      } catch {
        return fallback
      }
    },
    writeJson(key: string, value: unknown): boolean {
      try {
        return setRaw(key, JSON.stringify(value))
      } catch {
        return false
      }
    },
  }
}

function defaultBackend(): KeyValueBackend | null {
  try {
    if (typeof window === 'undefined') return null
    return window.localStorage
  } catch {
    return null
  }
}

export const storage: SafeStorage = createStorage(defaultBackend)
