import { test, expect, type Page } from '@playwright/test'

async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller)
  if (!controlled) {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 8000 }).catch(() => {})
  }
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
    await page.reload()
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 15_000 })
  }
}

async function cacheUrls(page: Page, name: string): Promise<string[]> {
  return page.evaluate(async (cacheName) => {
    if (typeof caches === 'undefined' || !(await caches.has(cacheName))) return []
    const cache = await caches.open(cacheName)
    return (await cache.keys()).map((r) => r.url)
  }, name)
}

test.describe('离线与 PWA 缓存', () => {
  test('联网打开过的字（行）断网刷新后仍能查看，包括释义、词语和笔顺', async ({ page, context }) => {
    await page.goto('/')
    await waitForServiceWorker(page)

    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    await expect(page.locator('#reading-panel')).toContainText(/走[\s\S]*路/)
    await expect(page.locator('.stroke-stage__target svg')).toBeVisible({ timeout: 15_000 })

    // 等待 Workbox 运行时缓存写入单字 JSON 与笔顺 JSON
    await expect
      .poll(async () => (await cacheUrls(page, 'hz-chars')).some((u) => u.includes('/data/chars/884c.json')), { timeout: 15_000 })
      .toBe(true)
    await expect
      .poll(async () => (await cacheUrls(page, 'hz-strokes')).some((u) => decodeURIComponent(u).includes('/strokes/行.json')), { timeout: 15_000 })
      .toBe(true)

    await expect(page.locator('.offline-bar')).toHaveCount(0)
    await context.setOffline(true)
    await expect(page.locator('.offline-bar')).toBeVisible()
    await expect(page.locator('.offline-bar')).toContainText('当前离线')

    // 断网后整页刷新：应用外壳来自预缓存，单字内容来自 hz-chars 缓存
    await page.reload()
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    await expect(page.locator('#reading-panel')).toContainText(/走[\s\S]*路/)
    await expect(page.locator('#reading-panel')).toContainText(/步[\s\S]*行/)
    await expect(page.locator('.word-row').first()).toContainText(/步[\s\S]*行/)
    await expect(page.locator('.offline-bar')).toBeVisible()
    await expect(page.locator('.offline-bar')).toContainText('当前离线')
    await expect(page.locator('.stroke-stage__target svg')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.char-hero__tags')).toContainText('已收录')

    // 断网时打开没有缓存过的已发布字（明）：给出“尚未缓存”提示和缓存列表入口
    await page.goto(`/#/char/${encodeURIComponent('明')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('明')
    const alert = page.locator('.error-card')
    await expect(alert).toBeVisible()
    await expect(alert.locator('.error-card__title')).toHaveText('此字尚未缓存，联网后可查看')
    await expect(alert.locator('.error-card__desc')).toContainText('还没有保存到本机')
    await expect(page.locator('#reading-panel')).toHaveCount(0)

    // 入口链接跳到收藏与记录页的“离线缓存”标签
    await alert.getByRole('link', { name: '查看已缓存字列表' }).click()
    await expect(page).toHaveURL(/#\/saved\?tab=cache$/)
    await expect(page.locator('#saved-tab-cache')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.cache-note')).toContainText('联网时打开过的单字页会自动保存到本机')
    await expect(page.locator('.tile-section__title')).toContainText('已缓存到本机')
    const cachedTiles = page.locator('.tile-grid .char-tile')
    await expect(cachedTiles).toHaveCount(1)
    await expect(cachedTiles.first()).toHaveAttribute('aria-label', /^行，/)
    await expect(page.locator('.tile-grid .char-tile[aria-label^="明，"]')).toHaveCount(0)
    await expect(page.locator('.offline-bar')).toBeVisible()

    // 重新联网：离线提示消失，之前没缓存的明字可以正常加载内容
    await context.setOffline(false)
    await expect(page.locator('.offline-bar')).toHaveCount(0)
    await page.goto(`/#/char/${encodeURIComponent('明')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('明')
    await expect(page.locator('#reading-panel .meaning-list li').first()).toBeVisible()
    await expect(page.locator('.error-card')).toHaveCount(0)
  })

  test('断网后刷新首页和拼音搜索仍可用（应用外壳与字表索引已预缓存）', async ({ page, context }) => {
    await page.goto('/')
    await waitForServiceWorker(page)
    await expect(page.locator('.hero__title')).toBeVisible()

    await context.setOffline(true)
    await page.reload()
    await expect(page.locator('.hero__title')).toContainText('查一个字')
    await expect(page.locator('.offline-bar')).toBeVisible()
    // 首页的级别卡片来自预缓存索引
    const levelCards = page.locator('.level-card')
    await expect(levelCards).toHaveCount(7)
    await expect(levelCards.first()).toContainText('1 级')
    await expect(levelCards.first()).toContainText('共 246 字')

    // 拼音搜索只依赖索引，断网也能查
    await page.getByRole('combobox', { name: '搜索汉字或拼音' }).fill('hao3')
    await expect(page.locator('.suggestions')).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#\/search\?q=hao3/)
    await expect(page.locator('.char-card').first().locator('.char-card__glyph')).toHaveText('好')

    await context.setOffline(false)
    await expect(page.locator('.offline-bar')).toHaveCount(0)
  })
})
