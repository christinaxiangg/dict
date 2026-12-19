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
  '1': '最常用、笔画较少的入门汉字，每级 300 字。',
  '2': '高频日常用字，继续扩大识字量。',
  '3': '阅读和表达中常遇到的汉字。',
  '4': '更丰富话题的常见字，适合中级学习者。',
  '5': '阅读与写作中逐步出现的汉字。',
  '6': '进阶阅读用字，学完六级可认识 1800 字。',
  ext: '一级字表中其余 1700 字，供进阶查阅。',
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
