<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useSavedStore } from '../stores/saved'
import AppIcon from './AppIcon.vue'

const route = useRoute()
const saved = useSavedStore()

const nav = computed(() => [
  { to: '/', label: '首页', icon: 'home', active: route.path === '/' },
  { to: '/level/1', label: '分级', icon: 'levels', active: route.path.startsWith('/level') },
  { to: '/radical', label: '部首', icon: 'radical', active: route.path.startsWith('/radical') },
  { to: '/saved', label: '收藏', icon: 'heart', active: route.path.startsWith('/saved') },
])
</script>

<template>
  <nav class="bottom-nav" aria-label="底部导航">
    <div class="bottom-nav__inner">
      <router-link
        v-for="item in nav"
        :key="item.to"
        :to="item.to"
        class="bottom-link"
        :class="{ 'is-active': item.active }"
        :aria-current="item.active ? 'page' : undefined"
        :aria-label="item.label === '收藏' && saved.favorites.length ? `收藏，${saved.favorites.length} 个` : item.label"
      >
        <span class="bottom-link__icon" aria-hidden="true">
          <AppIcon :name="item.label === '收藏' && item.active ? 'heart-filled' : item.icon" />
        </span>
        <span>{{ item.label }}</span>
      </router-link>
    </div>
  </nav>
</template>
