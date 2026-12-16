<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue'
import { trapTabKey } from '../lib/focus'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    message: string
    confirmText?: string
    cancelText?: string
    danger?: boolean
  }>(),
  { confirmText: '确定', cancelText: '取消', danger: false },
)

const emit = defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void }>()

const uid = useId()
const dialogEl = ref<HTMLElement | null>(null)
const cancelBtn = ref<HTMLButtonElement | null>(null)
let previousFocus: HTMLElement | null = null

watch(
  () => props.open,
  (open) => {
    if (open) {
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      nextTick(() => cancelBtn.value?.focus())
    } else if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true })
      previousFocus = null
    }
  },
)

function onKeydown(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    ev.preventDefault()
    ev.stopPropagation()
    emit('cancel')
    return
  }
  trapTabKey(ev, dialogEl.value)
}

function cancel(): void {
  emit('cancel')
}

function confirm(): void {
  emit('confirm')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="modal-backdrop" @click.self="cancel" @keydown="onKeydown">
      <div
        ref="dialogEl"
        class="modal"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="`${uid}-title`"
        :aria-describedby="`${uid}-desc`"
        tabindex="-1"
        @keydown="onKeydown"
      >
        <div class="modal__head">
          <h2 :id="`${uid}-title`" class="modal__title">{{ title }}</h2>
        </div>
        <p :id="`${uid}-desc`" class="modal__body">{{ message }}</p>
        <div class="modal__actions">
          <button ref="cancelBtn" type="button" class="btn btn-ghost" @click="cancel">{{ cancelText }}</button>
          <button type="button" class="btn" :class="danger ? 'btn-danger-solid' : 'btn-primary'" @click="confirm">{{ confirmText }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
