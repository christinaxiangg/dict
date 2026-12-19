<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useCatalogStore } from './stores/catalog'
import { useUiStore } from './stores/ui'
import AppHeader from './components/AppHeader.vue'
import BottomNav from './components/BottomNav.vue'
import SettingsDialog from './components/SettingsDialog.vue'
import HanziPopover from './components/HanziPopover.vue'
import ToastHost from './components/ToastHost.vue'

const route = useRoute()
const catalog = useCatalogStore()
const ui = useUiStore()
const offline = ref(false)

const isCharPage = computed(() => route.name === 'char')
const showChrome = computed(() => route.name !== 'char')

function updateOnline(): void {
  offline.value = typeof navigator !== 'undefined' && navigator.onLine === false
}

onMounted(() => {
  // 直接打开单字、搜索、分级、部首、收藏等深链接时也要加载字表索引
  catalog.load()
  updateOnline()
  window.addEventListener('offline', updateOnline)
  window.addEventListener('online', updateOnline)
})

onBeforeUnmount(() => {
  window.removeEventListener('offline', updateOnline)
  window.removeEventListener('online', updateOnline)
})
</script>

<template>
  <a class="skip-link" href="#main">跳到主要内容</a>
  <div v-if="offline" class="offline-bar" role="status">
    当前离线：打开过的字仍可查看，词语和例句朗读暂不可用。
  </div>
  <AppHeader v-if="showChrome" :settings-open="ui.settingsOpen" @open-settings="ui.openSettings()" />
  <main id="main" tabindex="-1">
    <router-view v-slot="{ Component }">
      <component :is="Component" :key="isCharPage ? String(route.params.char) : undefined" />
    </router-view>
  </main>
  <BottomNav v-if="showChrome" />
  <SettingsDialog :open="ui.settingsOpen" @close="ui.closeSettings()" />
  <HanziPopover />
  <ToastHost />
</template>
