<script setup lang="ts">
import { useUiStore } from '../stores/ui'

const ui = useUiStore()
</script>

<template>
  <div class="toast-host" role="status" aria-live="polite" aria-atomic="true">
    <div v-for="t in ui.toasts" :key="t.id" class="toast">{{ t.text }}</div>
  </div>
</template>
