<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue'
import { useCatalogStore } from '../stores/catalog'
import { useSavedStore } from '../stores/saved'
import { useUiStore } from '../stores/ui'
import { assetUrl } from '../lib/data'
import { formatDate } from '../lib/labels'
import { trapTabKey } from '../lib/focus'
import { canSpeak, speechNote } from '../lib/audio'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const catalog = useCatalogStore()
const saved = useSavedStore()
const ui = useUiStore()
const uid = useId()
const dialogEl = ref<HTMLElement | null>(null)
const closeBtn = ref<HTMLButtonElement | null>(null)
const confirmingClear = ref(false)
let previousFocus: HTMLElement | null = null

watch(
  () => props.open,
  (open) => {
    confirmingClear.value = false
    if (open) {
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      nextTick(() => closeBtn.value?.focus())
    } else if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true })
      previousFocus = null
    }
  },
)

function close(): void {
  emit('close')
}

function onKeydown(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    ev.preventDefault()
    ev.stopPropagation()
    close()
    return
  }
  trapTabKey(ev, dialogEl.value)
}

function onPinyinChange(ev: Event): void {
  saved.setPinyin((ev.target as HTMLInputElement).checked)
}

function clearViewed(): void {
  saved.clearViewed()
  confirmingClear.value = false
  ui.showToast('已清除查看记录')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="modal-backdrop" @click.self="close">
      <div
        ref="dialogEl"
        class="modal"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="`${uid}-title`"
        tabindex="-1"
        @keydown="onKeydown"
      >
        <div class="modal__head">
          <h2 :id="`${uid}-title`" class="modal__title">设置</h2>
          <button ref="closeBtn" type="button" class="icon-btn" aria-label="关闭设置" @click="close">
            <AppIcon name="close" />
          </button>
        </div>

        <div class="modal__body">
          <div class="setting-row">
            <div>
              <div class="setting-row__title">拼音注音</div>
              <div class="setting-row__desc">在释义、词语和例句的汉字上方显示拼音，全站生效。</div>
            </div>
            <label class="switch">
              <span class="sr-only">显示拼音注音</span>
              <input type="checkbox" role="switch" :checked="saved.pinyinOn" @change="onPinyinChange" />
              <span class="switch__track" aria-hidden="true"></span>
            </label>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-row__title">已查看记录</div>
              <div class="setting-row__desc">
                已查看 {{ saved.viewed.length }} / {{ catalog.chars.length || 3500 }} 字，用于分级进度和“只看未查看”。
              </div>
            </div>
            <div v-if="!confirmingClear">
              <button type="button" class="btn btn-ghost btn-sm" :disabled="saved.viewed.length === 0" @click="confirmingClear = true">
                清除记录
              </button>
            </div>
            <div v-else class="setting-row__confirm">
              <button type="button" class="btn btn-danger btn-sm" @click="clearViewed">确定清除</button>
              <button type="button" class="btn btn-ghost btn-sm" @click="confirmingClear = false">取消</button>
            </div>
          </div>

          <p v-if="!saved.storageAvailable" class="storage-warning" role="status">
            <AppIcon name="warning" :size="18" />
            <span>此浏览器不支持保存，收藏和最近查过仅在本次打开期间有效。</span>
          </p>

          <div class="about-box">
            <p><strong>汉字小字典</strong>：纯中文、免费、无广告、无跟踪的常用汉字字典。</p>
            <p>收录《通用规范汉字表》一级字表 3500 字，按考试大纲认读字表分级；内容经人工审核后发布。</p>
            <p v-if="catalog.manifest">数据更新日期：{{ formatDate(catalog.manifest.date) }}。</p>
            <p>收藏、最近查过和查看记录只保存在这台设备的浏览器里，不会上传。</p>
            <p>单字读音为语音合成演示音频，正式使用前需确认授权；笔顺数据采用开源笔顺库。</p>
            <p>
              <a :href="assetUrl('licenses/ARPHICPL.TXT')" target="_blank" rel="noopener noreferrer">笔顺数据授权文本</a>
            </p>
            <p v-if="!canSpeak()" class="setting-row__desc">{{ speechNote() }}。词语和例句的朗读按钮已隐藏。</p>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
