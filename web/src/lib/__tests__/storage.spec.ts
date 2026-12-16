import { describe, expect, it } from 'vitest'
import { createStorage, KEY_PREFIX, STORAGE_KEYS, storage, type KeyValueBackend } from '../storage'

function memoryBackend(): { backend: KeyValueBackend; map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    backend: {
      getItem: (k) => (map.has(k) ? map.get(k)! : null),
      setItem: (k, v) => {
        map.set(k, v)
      },
      removeItem: (k) => {
        map.delete(k)
      },
    },
  }
}

describe('storage 前缀与基础读写', () => {
  it('所有键名统一带 hz- 前缀，且不会重复添加', () => {
    expect(KEY_PREFIX).toBe('hz-')
    expect(Object.values(STORAGE_KEYS).every((k) => !k.startsWith('hz-'))).toBe(true)

    const { backend, map } = memoryBackend()
    const s = createStorage(() => backend)
    expect(s.available).toBe(true)
    expect(s.setRaw('favorites', '[1]')).toBe(true)
    expect(map.has('hz-favorites')).toBe(true)
    expect(s.getRaw('favorites')).toBe('[1]')
    // 已带前缀的键不会写成 hz-hz-favorites
    expect(s.getRaw('hz-favorites')).toBe('[1]')
    s.setRaw('hz-viewed', '["行"]')
    expect(map.get('hz-viewed')).toBe('["行"]')
    expect(map.has('hz-hz-viewed')).toBe(false)
    expect(s.getRaw('viewed')).toBe('["行"]')
  })

  it('探测键在初始化后被清理，不留下垃圾数据', () => {
    const { backend, map } = memoryBackend()
    createStorage(() => backend)
    expect([...map.keys()]).toEqual([])
  })

  it('readJson / writeJson 正常解析并写入', () => {
    const { backend } = memoryBackend()
    const s = createStorage(() => backend)
    expect(s.readJson('missing', { a: 1 })).toEqual({ a: 1 })
    expect(s.writeJson('favorites', [{ c: '行', at: 1 }])).toBe(true)
    expect(s.readJson('favorites', [])).toEqual([{ c: '行', at: 1 }])
  })

  it('损坏的 JSON、null 或非预期内容返回 fallback', () => {
    const { backend } = memoryBackend()
    const s = createStorage(() => backend)
    s.setRaw('favorites', '{oops')
    expect(s.readJson('favorites', [])).toEqual([])
    s.setRaw('favorites', 'null')
    expect(s.readJson('favorites', ['fallback'])).toEqual(['fallback'])
    s.setRaw('favorites', '123')
    expect(s.readJson<number>('favorites', 0)).toBe(123)
  })

  it('removeRaw 同时删除后端与内存中的值', () => {
    const { backend, map } = memoryBackend()
    const s = createStorage(() => backend)
    s.setRaw('recent', '[]')
    s.removeRaw('recent')
    expect(map.has('hz-recent')).toBe(false)
    expect(s.getRaw('recent')).toBeNull()
  })

  it('自定义前缀生效', () => {
    const { backend, map } = memoryBackend()
    const s = createStorage(() => backend, 'test-')
    s.setRaw('a', '1')
    expect(map.get('test-a')).toBe('1')
    expect(s.getRaw('test-a')).toBe('1')
  })
})

describe('storage 不可用与异常降级', () => {
  it('拿不到后端（如隐私模式）时 available=false，但内存读写仍可用', () => {
    const s = createStorage(() => null)
    expect(s.available).toBe(false)
    expect(s.setRaw('favorites', 'x')).toBe(false)
    expect(s.getRaw('favorites')).toBe('x')
    expect(s.writeJson('viewed', ['行'])).toBe(false)
    expect(s.readJson('viewed', [])).toEqual(['行'])
    s.removeRaw('favorites')
    expect(s.getRaw('favorites')).toBeNull()
  })

  it('获取后端时抛错也不会影响应用启动', () => {
    const s = createStorage(() => {
      throw new Error('SecurityError')
    })
    expect(s.available).toBe(false)
    expect(s.getRaw('pinyin')).toBeNull()
    expect(s.setRaw('pinyin', '0')).toBe(false)
    expect(s.getRaw('pinyin')).toBe('0')
  })

  it('初始化探测写入失败时判定不可用', () => {
    const s = createStorage(() => ({
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => undefined,
    }))
    expect(s.available).toBe(false)
  })

  it('使用过程中写入失败（配额不足）自动退回内存，并且读到的是一致的新值', () => {
    const { backend, map } = memoryBackend()
    let failWrites = false
    const flaky: KeyValueBackend = {
      getItem: (k) => backend.getItem(k),
      setItem: (k, v) => {
        if (failWrites) throw new Error('QuotaExceededError')
        backend.setItem(k, v)
      },
      removeItem: (k) => backend.removeItem(k),
    }
    const s = createStorage(() => flaky)
    expect(s.available).toBe(true)
    expect(s.setRaw('viewed', '["甲"]')).toBe(true)
    failWrites = true
    expect(s.setRaw('viewed', '["甲","乙"]')).toBe(false)
    // 内存副本优先，读到新值；后端里仍是旧值
    expect(s.getRaw('viewed')).toBe('["甲","乙"]')
    expect(map.get('hz-viewed')).toBe('["甲"]')
    // 后端恢复后成功写入，内存副本被清理
    failWrites = false
    expect(s.setRaw('viewed', '["丙"]')).toBe(true)
    expect(s.getRaw('viewed')).toBe('["丙"]')
    expect(map.get('hz-viewed')).toBe('["丙"]')
  })

  it('后端读取抛错时按不存在处理', () => {
    const backend: KeyValueBackend = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => undefined,
      removeItem: () => {
        throw new Error('SecurityError')
      },
    }
    const s = createStorage(() => backend)
    expect(s.getRaw('favorites')).toBeNull()
    s.removeRaw('favorites')
  })
})

describe('默认 storage 单例（jsdom localStorage）', () => {
  it('前缀为 hz-，写入的数据可以从 localStorage 直接读到', () => {
    expect(storage.available).toBe(true)
    window.localStorage.clear()
    expect(storage.writeJson('favorites', [{ c: '行', at: 1 }])).toBe(true)
    const raw = window.localStorage.getItem('hz-favorites')
    expect(raw).not.toBeNull()
    expect(JSON.parse(raw!)).toEqual([{ c: '行', at: 1 }])
    expect(storage.readJson('favorites', [])).toEqual([{ c: '行', at: 1 }])
    window.localStorage.clear()
  })
})
