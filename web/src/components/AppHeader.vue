<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useSavedStore } from '../stores/saved'
import AppIcon from './AppIcon.vue'

defineProps<{ settingsOpen: boolean }>()
defineEmits<{ (e: 'open-settings'): void }>()

const route = useRoute()
const saved = useSavedStore()

const nav = computed(() => [
  { to: '/', label: '首页', active: route.path === '/' },
  { to: '/level/1', label: '分级', active: route.path.startsWith('/level') },
  { to: '/radical', label: '部首', active: route.path.startsWith('/radical') },
  { to: '/saved', label: '收藏', active: route.path.startsWith('/saved') },
])
</script>

<template>
  <header class="app-header">
    <div class="app-header__inner">
      <router-link to="/" class="brand">
        <span class="brand__mark" aria-hidden="true"></span>
        <span class="brand__text">汉字小字典</span>
      </router-link>
      <span class="header-spacer"></span>
      <nav class="desktop-nav" aria-label="主导航">
        <router-link
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          class="nav-link"
          :class="{ 'is-active': item.active }"
          :aria-current="item.active ? 'page' : undefined"
        >
          {{ item.label }}
          <template v-if="item.label === '收藏' && saved.favorites.length">（{{ saved.favorites.length }}）</template>
        </router-link>
      </nav>
      <div class="header-actions">
        <button
          type="button"
          class="icon-btn"
          :class="{ 'is-on': settingsOpen }"
          aria-label="打开设置"
          :aria-haspopup="'dialog'"
          :aria-expanded="settingsOpen"
          @click="$emit('open-settings')"
        >
          <AppIcon name="settings" />
        </button>
      </div>
    </div>
  </header>
</template>
