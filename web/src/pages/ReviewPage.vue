<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { TextItem } from '../lib/data'
import HanziText from '../components/HanziText.vue'
import ErrorCard from '../components/ErrorCard.vue'
import EmptyCard from '../components/EmptyCard.vue'
import AppIcon from '../components/AppIcon.vue'

interface ReviewReading {
  pinyin?: string
  audio?: string
  meanings?: TextItem[]
  words?: TextItem[]
  sentences?: TextItem[]
}

interface ReviewEntry {
  char: string
  level?: string
  radical?: string
  strokes?: number
  readings?: ReviewReading[]
  image?: unknown
  status?: string
  notes?: string
  reviewedBy?: string
  reviewedAt?: string
  updatedAt?: string
  source?: Record<string, string>
  [key: string]: unknown
}

interface ReviewIssue {
  char?: string
  rule: string
  severity: string
  message: string
  path?: string
}

interface ReviewItem {
  entry: ReviewEntry
  issues: ReviewIssue[]
}

const STATUS_LABELS: Record<string, string> = { draft: '草案', checked: '已审', published: '已发布' }
const SEVERITY_LABELS: Record<string, string> = { block_build: '阻止构建', block_publish: '阻止发布', warning: '警告' }

const isDev = import.meta.env.DEV
const loading = ref(false)
const loadError = ref('')
const items = ref<ReviewItem[]>([])
const selectedChar = ref('')
const statusFilter = ref<'all' | 'draft' | 'checked' | 'published'>('all')
const jsonText = ref('')
const reviewer = ref('')
const rejectReason = ref('')
const busy = ref(false)
const output = ref('')
const actionError = ref('')

const today = (): string => {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

const counts = computed(() => {
  const c = { all: items.value.length, draft: 0, checked: 0, published: 0 }
  for (const it of items.value) {
    const s = it.entry.status ?? 'draft'
    if (s === 'draft') c.draft++
    else if (s === 'checked') c.checked++
    else if (s === 'published') c.published++
  }
  return c
})

const filtered = computed(() => {
  if (statusFilter.value === 'all') return items.value
  return items.value.filter((it) => (it.entry.status ?? 'draft') === statusFilter.value)
})

const selected = computed<ReviewItem | undefined>(() => items.value.find((it) => it.entry.char === selectedChar.value))
const selectedStatus = computed(() => selected.value?.entry.status ?? 'draft')
const blockingIssues = computed(() => (selected.value?.issues ?? []).filter((i) => i.severity !== 'warning'))
const warningIssues = computed(() => (selected.value?.issues ?? []).filter((i) => i.severity === 'warning'))

function pretty(entry: ReviewEntry): string {
  return JSON.stringify(entry, null, 2)
}

function syncJson(): void {
  jsonText.value = selected.value ? pretty(selected.value.entry) : ''
}

watch(selectedChar, () => {
  syncJson()
  output.value = ''
  actionError.value = ''
  rejectReason.value = ''
})

async function load(keepSelection = true): Promise<void> {
  if (!isDev) return
  loading.value = true
  loadError.value = ''
  try {
    const res = await fetch('/api/review/list', { cache: 'no-store' })
    const contentType = res.headers.get('content-type') ?? ''
    if (!contentType.includes('application/json')) {
      throw new Error('没有收到审核接口的响应。')
    }
    const data = (await res.json()) as { ok?: boolean; items?: ReviewItem[]; error?: string }
    if (!res.ok || !data.ok) throw new Error(data.error || '审核接口返回了错误。')
    items.value = Array.isArray(data.items) ? data.items : []
    if (keepSelection && selectedChar.value && items.value.some((it) => it.entry.char === selectedChar.value)) {
      // 保持当前选择
    } else {
      selectedChar.value = items.value[0]?.entry.char ?? ''
    }
    syncJson()
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '未知错误'
  } finally {
    loading.value = false
  }
}

function selectChar(ch: string): void {
  selectedChar.value = ch
}

const statusDot: Record<string, string> = { draft: '草', checked: '审', published: '发' }

async function act(action: 'save' | 'approve-checked' | 'approve-published' | 'reject' | 'reopen'): Promise<void> {
  if (!selected.value || busy.value) return
  actionError.value = ''
  output.value = ''
  const ch = selected.value.entry.char
  let payload: Record<string, string>
  if (action === 'save') {
    try {
      JSON.parse(jsonText.value)
    } catch {
      actionError.value = 'JSON 格式有误，无法解析。请检查括号、引号和逗号。'
      return
    }
    payload = { action: 'save', char: ch, entry: jsonText.value }
  } else if (action === 'approve-checked' || action === 'approve-published') {
    if (!reviewer.value.trim()) {
      actionError.value = '审核通过前请先填写审核人姓名。'
      return
    }
    payload = {
      action: 'approve',
      char: ch,
      status: action === 'approve-published' ? 'published' : 'checked',
      reviewer: reviewer.value.trim(),
      date: today(),
    }
  } else if (action === 'reject') {
    if (!rejectReason.value.trim()) {
      actionError.value = '退回修改前请填写退回原因。'
      return
    }
    payload = { action: 'reject', char: ch, reason: rejectReason.value.trim(), reviewer: reviewer.value.trim(), date: today() }
  } else {
    payload = { action: 'reopen', char: ch, date: today() }
  }

  busy.value = true
  try {
    const res = await fetch('/api/review/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const contentType = res.headers.get('content-type') ?? ''
    if (!contentType.includes('application/json')) {
      throw new Error('审核接口没有响应，请确认正在使用 npm run dev 启动的开发服务器。')
    }
    const data = (await res.json()) as { ok?: boolean; output?: string; error?: string; warning?: string }
    if (!res.ok || !data.ok) {
      actionError.value = data.error || '操作失败。'
      return
    }
    output.value = (data.output || '操作成功。') + (data.warning ? `\n提示：${data.warning}` : '')
    if (action === 'reject') rejectReason.value = ''
    await load(true)
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : '操作失败。'
  } finally {
    busy.value = false
  }
}

function readingLists(r: ReviewReading | undefined): { meanings: TextItem[]; words: TextItem[]; sentences: TextItem[] } {
  return {
    meanings: Array.isArray(r?.meanings) ? r!.meanings : [],
    words: Array.isArray(r?.words) ? r!.words : [],
    sentences: Array.isArray(r?.sentences) ? r!.sentences : [],
  }
}

onMounted(() => {
  document.title = '本地审核 · 汉字小字典'
  if (isDev) load()
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">本地审核</h1>
      <p class="page-sub">仅在本机开发服务器中使用的审核工作台：修改草案、查看校验问题、通过或退回。内容保存在本机数据文件里。</p>
    </div>

    <EmptyCard
      v-if="!isDev"
      icon="info"
      title="本地审核页只在开发服务器中可用"
      desc="这是给编写和审核内容用的本地工具，正式网站上不开放。请在项目目录运行开发服务器（npm run dev），再打开 #/review。"
    >
      <router-link class="btn btn-primary" to="/">回首页</router-link>
    </EmptyCard>

    <template v-else>
      <ErrorCard
        v-if="loadError"
        title="无法读取审核数据"
        :desc="`${loadError} 请确认正在运行 npm run dev，并且已生成单字数据（python scripts/import.py、generate.py、build.py）。`"
        @retry="load(false)"
      />

      <div v-else-if="loading && !items.length" aria-label="正在加载审核数据" role="status" class="review-layout">
        <div class="skeleton" style="height: 420px; border-radius: 16px"></div>
        <div class="skeleton" style="height: 420px; border-radius: 16px"></div>
      </div>

      <EmptyCard v-else-if="!items.length" icon="book" title="没有可审核的已撰稿条目" desc="先用 generate.py 生成草案并完善内容，再回到这里审核。">
        <router-link class="btn btn-primary" to="/">回首页</router-link>
      </EmptyCard>

      <div v-else class="review-layout">
        <!-- 左侧：条目列表 -->
        <aside class="card" aria-label="待审核条目">
          <label class="review-filter">
            <span>按状态筛选</span>
            <select v-model="statusFilter" class="review-select">
              <option value="all">全部（{{ counts.all }}）</option>
              <option value="draft">草案（{{ counts.draft }}）</option>
              <option value="checked">已审（{{ counts.checked }}）</option>
              <option value="published">已发布（{{ counts.published }}）</option>
            </select>
          </label>
          <p class="review-count" role="status">显示 {{ filtered.length }} 个已撰稿条目</p>
          <ul class="review-list">
            <li v-for="it in filtered" :key="it.entry.char">
              <button
                type="button"
                class="review-list__btn"
                :class="{ 'is-active': it.entry.char === selectedChar }"
                :aria-pressed="it.entry.char === selectedChar"
                @click="selectChar(it.entry.char)"
              >
                <span class="review-list__char" aria-hidden="true">{{ it.entry.char }}</span>
                <span class="review-list__meta">
                  <span class="review-list__py">{{ (it.entry.readings ?? []).map((r) => r.pinyin).filter(Boolean).join(' / ') }}</span>
                  <span class="review-list__status">
                    {{ STATUS_LABELS[it.entry.status ?? 'draft'] ?? it.entry.status }} · {{ it.issues.length }} 条提示
                  </span>
                </span>
                <span class="badge review-status-badge" :class="`is-${it.entry.status ?? 'draft'}`">{{ statusDot[it.entry.status ?? 'draft'] }}</span>
              </button>
            </li>
          </ul>
        </aside>

        <!-- 右侧：详情与操作 -->
        <section v-if="selected" class="card card--pad-lg" aria-label="条目详情">
          <div class="review-head">
            <div class="review-head__char" aria-hidden="true">{{ selected.entry.char }}</div>
            <div class="review-head__info">
              <h2 class="review-head__title">
                “{{ selected.entry.char }}”
                <span class="badge review-status-badge" :class="`is-${selectedStatus}`">{{ STATUS_LABELS[selectedStatus] ?? selectedStatus }}</span>
              </h2>
              <p class="review-head__meta">
                级别 {{ selected.entry.level ?? '—' }} · 部首 {{ selected.entry.radical ?? '—' }} · {{ selected.entry.strokes ?? '—' }} 画
                <template v-if="selected.entry.reviewedBy"> · 审核人 {{ selected.entry.reviewedBy }}</template>
                <template v-if="selected.entry.reviewedAt"> · {{ selected.entry.reviewedAt }}</template>
              </p>
            </div>
          </div>

          <p v-if="selected.entry.notes" class="review-notes">备注：{{ selected.entry.notes }}</p>

          <!-- 校验问题 -->
          <div class="review-section">
            <h3 class="review-section__title">校验结果</h3>
            <template v-if="blockingIssues.length || warningIssues.length">
              <p v-for="(issue, i) in blockingIssues" :key="`b-${i}`" class="review-issue">
                <strong>{{ SEVERITY_LABELS[issue.severity] ?? issue.severity }}</strong>
                <span v-if="issue.path">（{{ issue.path }}）</span>：{{ issue.message }}
              </p>
              <p v-for="(issue, i) in warningIssues" :key="`w-${i}`" class="review-issue is-warning">
                <strong>{{ SEVERITY_LABELS[issue.severity] ?? issue.severity }}</strong>
                <span v-if="issue.path">（{{ issue.path }}）</span>：{{ issue.message }}
              </p>
            </template>
            <p v-else class="review-ok">没有发现阻止发布的问题或警告。</p>
          </div>

          <!-- 预览 -->
          <div class="review-section">
            <h3 class="review-section__title">内容预览</h3>
            <div v-for="(r, ri) in selected.entry.readings ?? []" :key="ri" class="review-reading">
              <p class="review-reading__py">{{ r.pinyin }} <span class="review-reading__audio">音频键：{{ r.audio ?? '—' }}</span></p>
              <div v-for="(m, mi) in readingLists(r).meanings" :key="`m-${mi}`" class="review-reading__line">
                <span class="review-reading__tag">释义</span>
                <HanziText :item="m" />
              </div>
              <div v-for="(w, wi) in readingLists(r).words" :key="`w-${wi}`" class="review-reading__line">
                <span class="review-reading__tag">词语</span>
                <HanziText :item="w" />
              </div>
              <div v-for="(s, si) in readingLists(r).sentences" :key="`s-${si}`" class="review-reading__line">
                <span class="review-reading__tag">例句</span>
                <HanziText :item="s" />
              </div>
              <p v-if="!readingLists(r).meanings.length && !readingLists(r).words.length && !readingLists(r).sentences.length" class="review-ok">
                这个读音还没有释义、词语或例句。
              </p>
            </div>
            <p v-if="!(selected.entry.readings ?? []).length" class="review-ok">这个条目还没有读音。</p>
          </div>

          <!-- JSON 编辑 -->
          <div class="review-section">
            <h3 class="review-section__title">条目 JSON</h3>
            <p v-if="selectedStatus !== 'draft'" class="review-hint">
              只有草案可以直接保存。需要修改已审或已发布条目，请先“重新打开为草案”。
            </p>
            <textarea
              v-model="jsonText"
              class="review-json"
              spellcheck="false"
              aria-label="条目 JSON 内容"
              :readonly="selectedStatus !== 'draft'"
            ></textarea>
            <div class="review-actions">
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="busy || selectedStatus !== 'draft'"
                @click="act('save')"
              >
                保存草案并校验
              </button>
            </div>
          </div>

          <!-- 审核操作 -->
          <div class="review-section">
            <h3 class="review-section__title">审核操作</h3>
            <div class="review-fields">
              <label class="review-field">
                <span>审核人姓名</span>
                <input v-model="reviewer" type="text" class="review-inline-input" placeholder="例如：陈老师" autocomplete="name" />
              </label>
              <label class="review-field review-field--grow">
                <span>退回原因（退回修改时必填）</span>
                <input v-model="rejectReason" type="text" class="review-inline-input" placeholder="例如：例句里出现了超纲字" />
              </label>
            </div>
            <div class="review-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="busy || selectedStatus === 'checked' || selectedStatus === 'published'"
                @click="act('approve-checked')"
              >
                <AppIcon name="check" :size="16" />
                通过为已审
              </button>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="busy || selectedStatus === 'published'"
                @click="act('approve-published')"
              >
                <AppIcon name="refresh-check" :size="16" />
                通过并发布
              </button>
              <button
                type="button"
                class="btn btn-danger btn-sm"
                :disabled="busy || selectedStatus !== 'checked'"
                @click="act('reject')"
              >
                退回修改
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="busy || selectedStatus === 'draft'"
                @click="act('reopen')"
              >
                重新打开为草案
              </button>
            </div>
            <p class="review-hint">通过和发布前会重新运行校验；存在阻止发布的问题时不会通过。发布后运行 python scripts/build.py 更新网站数据。</p>
          </div>

          <div v-if="actionError" class="review-output review-output--error" role="alert">{{ actionError }}</div>
          <pre v-if="output" class="review-output" aria-live="polite">{{ output }}</pre>
        </section>

        <EmptyCard v-else title="从左侧选择一个条目" desc="选中后可以预览内容、修改 JSON 并执行审核操作。" />
      </div>
    </template>
  </div>
</template>
