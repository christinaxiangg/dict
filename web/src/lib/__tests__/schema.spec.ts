import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv2020 from 'ajv/dist/2020'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../../..')
const schemaPath = path.join(repoRoot, 'data/schema/character.schema.json')
const charsDir = path.join(repoRoot, 'data/chars')

const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as Record<string, unknown>
const ajv = new Ajv2020({ allErrors: true, strict: false })
const validate = ajv.compile(schema)

interface RawChar {
  char: string
  level: string
  status: string
  reviewedBy?: string
  reviewedAt?: string
  notes?: string
  readings: { pinyin: string; audio: string; meanings: unknown[]; words: unknown[]; sentences: unknown[] }[]
}

const files = fs.readdirSync(charsDir).filter((f) => f.endsWith('.json'))
const entries = files.map((file) => ({
  file,
  data: JSON.parse(fs.readFileSync(path.join(charsDir, file), 'utf8')) as RawChar,
}))

describe('JSON Schema（data/schema/character.schema.json）', () => {
  it('Schema 本身可以编译', () => {
    expect(typeof validate).toBe('function')
  })

  it('data/chars 下 3500 个单字 JSON 全部通过 Schema 校验', () => {
    expect(files).toHaveLength(3500)
    const invalid: string[] = []
    for (const { file, data } of entries) {
      if (!validate(data)) {
        invalid.push(`${file}: ${ajv.errorsText(validate.errors)}`)
      }
    }
    expect(invalid).toEqual([])
  })

  it('状态分布与审核字段符合约定：93 published、3407 占位 draft、0 checked', () => {
    const published = entries.filter((e) => e.data.status === 'published')
    const checked = entries.filter((e) => e.data.status === 'checked')
    const placeholders = entries.filter((e) => e.data.status === 'draft' && (e.data.notes ?? '').startsWith('占位初稿'))
    const authoredDrafts = entries.filter((e) => e.data.status === 'draft' && !(e.data.notes ?? '').startsWith('占位初稿'))

    expect(published).toHaveLength(93)
    expect(checked).toHaveLength(0)
    expect(authoredDrafts).toHaveLength(0)
    expect(placeholders).toHaveLength(3407)

    for (const { data } of [...published, ...checked]) {
      expect(data.reviewedBy, `${data.char} 缺 reviewedBy`).toBeTruthy()
      expect(data.reviewedAt, `${data.char} 缺 reviewedAt`).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
    for (const { data } of placeholders) {
      for (const r of data.readings) {
        expect(r.meanings).toHaveLength(0)
        expect(r.words).toHaveLength(0)
        expect(r.sentences).toHaveLength(0)
      }
    }
  })

  it('能拦住不合法的条目：非法级别、非法状态、缺少 readings 字段', () => {
    const base = entries[0]!.data
    expect(validate(base)).toBe(true)
    expect(validate({ ...base, level: '9' })).toBe(false)
    expect(validate({ ...base, status: 'done' })).toBe(false)
    const { readings: _readings, ...withoutReadings } = base
    expect(validate(withoutReadings)).toBe(false)
    expect(validate({ ...base, readings: [{ ...base.readings[0], pinyin: '' }] })).toBe(false)
    expect(validate({ ...base, image: { file: 'a.png' } })).toBe(false)
  })

  it('已发布条目的每个读音都有带调拼音、对应音频文件与完整内容', () => {
    const published = entries.filter((e) => e.data.status === 'published')
    const audioDir = path.join(repoRoot, 'web/public/audio')
    for (const { data } of published) {
      expect(data.readings.length).toBeGreaterThanOrEqual(1)
      for (const r of data.readings) {
        expect(r.pinyin).toMatch(/^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+$/u)
        // 轻声音节（如 le、de、zi）没有声调数字，其余为“音节 + 1–5”
        expect(r.audio).toMatch(/^[a-z]+(?:[1-5])?$/)
        expect(fs.existsSync(path.join(audioDir, `${r.audio}.mp3`)), `缺少音频 ${r.audio}.mp3`).toBe(true)
        expect(r.meanings.length).toBeGreaterThanOrEqual(1)
        expect(r.words.length).toBeGreaterThanOrEqual(2)
        expect(r.sentences.length).toBeGreaterThanOrEqual(1)
      }
    }
  })
})
