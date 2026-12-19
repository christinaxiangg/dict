import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

async function expectNoCriticalAxe(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
  if (bad.length) {
    console.log(
      `[axe:${label}]`,
      JSON.stringify(
        bad.map((v) => ({
          id: v.id,
          impact: v.impact,
          help: v.help,
          nodes: v.nodes.slice(0, 8).map((n) => ({ target: n.target, summary: n.failureSummary })),
        })),
        null,
        2,
      ),
    )
  }
  expect(results.violations.filter((v) => v.impact === 'critical'), `critical axe violations on ${label}`).toEqual([])
  expect(bad, `serious/critical axe violations on ${label}`).toEqual([])
}

test.describe('无障碍自动检查（axe-core）', () => {
  test('首页、搜索页与空状态', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.hero__title')).toBeVisible()
    await expect(page.locator('.level-card')).toHaveCount(7)
    await expectNoCriticalAxe(page, '首页')

    await page.goto('/#/search?q=hao3')
    await expect(page.locator('.char-card').first()).toBeVisible()
    await expectNoCriticalAxe(page, '搜索 hao3')

    await page.goto(`/#/search?q=${encodeURIComponent('好吃')}`)
    await expect(page.locator('.word-card').first()).toBeVisible()
    await expect(page.locator('.char-card').first()).toBeVisible()
    await expectNoCriticalAxe(page, '搜索词语 好吃')

    await page.goto('/#/search?q=zzz')
    await expect(page.locator('.empty-card__title')).toContainText('没有找到')
    await expectNoCriticalAxe(page, '搜索空结果')
  })

  test('单字页：人工审核与自动生成', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('#reading-panel')).toContainText(/走[\s\S]*路/)
    await expect(page.locator('.stroke-stage__target svg')).toBeVisible({ timeout: 15_000 })
    await expectNoCriticalAxe(page, '单字页 行')

    await page.goto(`/#/char/${encodeURIComponent('丁')}`)
    await expect(page.locator('.char-hero__reviewed')).toContainText('内容自动生成，未经人工审核')
    await expectNoCriticalAxe(page, '单字页 丁（自动生成）')
  })

  test('分级、部首与收藏页', async ({ page }) => {
    await page.goto('/#/level/1')
    await expect(page.locator('.tile-grid .char-tile').first()).toBeVisible()
    await expectNoCriticalAxe(page, '1 级')

    await page.goto('/#/radical')
    await expect(page.locator('.radical-chip').first()).toBeVisible()
    await expectNoCriticalAxe(page, '部首列表')

    await page.goto(`/#/radical/${encodeURIComponent('彳')}`)
    await expect(page.locator('#radical-title')).toHaveText('部首“彳”')
    await expect(page.locator('.tile-grid .char-tile').first()).toBeVisible()
    await expectNoCriticalAxe(page, '部首详情 彳')

    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    await page.getByRole('button', { name: '收藏“行”' }).click()

    await page.goto('/#/saved')
    await expect(page.locator('.saved-grid .saved-item')).toHaveCount(1)
    await expectNoCriticalAxe(page, '收藏页')

    await page.goto('/#/saved?tab=recent')
    await expect(page.locator('.saved-grid .saved-item').first()).toBeVisible()
    await expectNoCriticalAxe(page, '最近查过')

    await page.goto('/#/saved?tab=viewed')
    await expect(page.locator('.saved-grid .saved-item').first()).toBeVisible()
    await expectNoCriticalAxe(page, '已查看')

    await page.goto('/#/saved?tab=cache')
    await expect(page.locator('.cache-note')).toBeVisible()
    await expectNoCriticalAxe(page, '离线缓存')
  })

  test('本地审核页与未找到页面', async ({ page }) => {
    await page.goto('/#/review')
    await expect(page.locator('.page-title')).toHaveText('本地审核')
    await expect(page.locator('.empty-card__title')).toContainText('本地审核页只在开发服务器中可用')
    await expectNoCriticalAxe(page, '本地审核页（正式构建）')

    await page.goto(`/#/char/${encodeURIComponent('龘')}`)
    await expect(page.locator('.empty-card__title')).toContainText('没有找到')
    await expectNoCriticalAxe(page, '未收录汉字')

    await page.goto('/#/no-such-page')
    await expect(page.locator('.empty-card__title')).toBeVisible()
    await expectNoCriticalAxe(page, '404 页面')
  })
})
