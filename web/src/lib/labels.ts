import type { Level } from './data'

export const LEVEL_ORDER: Level[] = ['1', '2', '3', '4', '5', '6', 'ext']

export const LEVEL_LABELS: Record<Level, string> = {
  '1': '1 级',
  '2': '2 级',
  '3': '3 级',
  '4': '4 级',
  '5': '5 级',
  '6': '6 级',
  ext: '扩展',
}

export const LEVEL_NAMES: Record<Level, string> = {
  '1': '一级',
  '2': '二级',
  '3': '三级',
  '4': '四级',
  '5': '五级',
  '6': '六级',
  ext: '扩展',
}

export const LEVEL_DESCRIPTIONS: Record<Level, string> = {
  '1': '最常用的入门汉字，适合刚开始认字的学习者。',
  '2': '日常生活中的常用字，继续扩大识字量。',
  '3': '阅读和表达中经常遇到的汉字。',
  '4': '覆盖更丰富的话题，适合中级学习者。',
  '5': '较复杂的阅读与写作常用字。',
  '6': '进阶阅读中的常用汉字。',
  ext: '不在大纲分级内、但属于一级字表的常用字。',
}

export function isLevel(value: string): value is Level {
  return (LEVEL_ORDER as string[]).includes(value)
}

export function levelLabel(level: string): string {
  return isLevel(level) ? LEVEL_LABELS[level] : '扩展'
}

export function levelName(level: string): string {
  return isLevel(level) ? LEVEL_NAMES[level] : '扩展'
}

/** 日期格式：“2026 年 12 月 16 日” */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return iso
  return `${Number(m[1])} 年 ${Number(m[2])} 月 ${Number(m[3])} 日`
}
