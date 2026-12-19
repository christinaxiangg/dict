import { test, expect, type Locator, type Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

async function expectNoOverflow(page: Page, label: string): Promise<void> {
  await page.waitForTimeout(150)
  const info = await page.evaluate(() => {
    const doc = document.documentElement
    const scrollWidth = Math.max(doc.scrollWidth, document.body.scrollWidth)
    const offenders: string[] = []
    if (scrollWidth > window.innerWidth + 1) {
      for (const el of Array.from(document.querySelectorAll('body *'))) {
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.right > window.innerWidth + 1) {
          offenders.push(`${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).slice(0, 40)} right=${Math.round(r.right)}`)
          if (offenders.length >= 5) break
        }
      }
    }
    return { innerWidth: window.innerWidth, scrollWidth, offenders }
  })
  expect(info.scrollWidth, `${label} 出现横向溢出：${info.offenders.join('; ')}`).toBeLessThanOrEqual(info.innerWidth + 1)
}

async function boxes(locator: Locator): Promise<{ w: number; h: number }[]> {
  const all = await locator.all()
  const out: { w: number; h: number }[] = []
  for (const el of all) {
    if (!(await el.isVisible())) continue
    const b = await el.boundingBox()
    if (b) out.push({ w: b.width, h: b.height })
  }
  return out
}

/** 无声卡的 headless 浏览器里模拟一个中文语音，让词语/例句朗读按钮显示出来以便检查触控尺寸 */
async function stubChineseVoice(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const voice = { lang: 'zh-CN', name: '测试语音', default: true, localService: true, voiceURI: 'test' }
    const fakeSynth = {
      getVoices: () => [voice],
      speak: () => {},
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      speaking: false,
      pending: false,
      paused: false,
      onvoiceschanged: null,
    }
    try {
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: fakeSynth })
    } catch {
      /* 忽略 */
    }
  })
}

async function expectTargets(locator: Locator, label: string, min = 44): Promise<void> {
  const list = await boxes(locator)
  expect(list.length, `${label} 应该至少有一个可见元素`).toBeGreaterThan(0)
  for (const b of list) {
    expect(Math.round(b.w), `${label} 宽度不足 ${min}px`).toBeGreaterThanOrEqual(min)
    expect(Math.round(b.h), `${label} 高度不足 ${min}px`).toBeGreaterThanOrEqual(min)
  }
}

test.describe('手机端（360×740）布局与触控', () => {
  test('首页、分级与部首页：底部导航、无横向溢出、44px 触控目标', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.hero__title')).toContainText('查一个字')
    const bottomNav = page.locator('.bottom-nav')
    await expect(bottomNav).toBeVisible()
    await expect(page.locator('.desktop-nav')).toBeHidden()
    await expect(bottomNav.locator('.bottom-link')).toHaveCount(4)
    await expectNoOverflow(page, '手机首页')
    await expectTargets(page.locator('.bottom-link'), '底部导航项')
    await expectTargets(page.getByRole('button', { name: '打开设置' }), '设置按钮')
    await expectTargets(page.getByRole('combobox', { name: '搜索汉字或拼音' }), '搜索框')
    await expectTargets(page.locator('.search-tips .chip-btn'), '示例快捷词')
    await expect(page.locator('.level-card')).toHaveCount(7)

    // 可点击的元素不超出视口
    const cardBox = await page.locator('.level-card').first().boundingBox()
    expect(cardBox).not.toBeNull()
    expect(cardBox!.x).toBeGreaterThanOrEqual(0)
    expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(361)

    await page.goto('/#/level/1')
    await expect(page.locator('.tile-grid .char-tile').first()).toBeVisible()
    await expect(page.locator('.tile-grid .char-tile')).toHaveCount(300)
    await expectNoOverflow(page, '手机 1 级')
    await expectTargets(page.locator('.tile-grid .char-tile').first(), '字块')
    await expectTargets(page.locator('.filter-row .switch'), '只看未查看开关')
    await expectTargets(bottomNav.locator('.bottom-link'), '底部导航项')
    await expect(bottomNav.getByRole('link', { name: '分级' })).toHaveAttribute('aria-current', 'page')

    // 底部导航可跳到部首页
    await bottomNav.getByRole('link', { name: '部首' }).click()
    await expect(page).toHaveURL(/#\/radical$/)
    await expect(page.locator('.radical-chip').first()).toBeVisible()
    await expectNoOverflow(page, '手机部首列表')
    await expectTargets(page.locator('.radical-chip').first(), '部首字块')

    await page.goto(`/#/radical/${encodeURIComponent('彳')}`)
    await expect(page.locator('#radical-title')).toHaveText('部首“彳”')
    await expect(page.locator('.tile-grid .char-tile').first()).toBeVisible()
    await expectNoOverflow(page, '手机部首详情')
    await expectTargets(page.locator('.radical-hero__glyph'), '部首大字', 44)
  })

  test('手机单字页：隐藏底部导航、大字 ≥96px、正文 18px、控件 44px、小卡片不超出屏幕', async ({ page }) => {
    await stubChineseVoice(page)
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('#reading-panel')).toContainText(/走[\s\S]*路/)
    await expect(page.locator('.char-topbar')).toBeVisible()
    await expect(page.locator('.bottom-nav')).toHaveCount(0)
    await expect(page.locator('.app-header')).toHaveCount(0)

    const glyph = page.locator('.char-hero__glyph')
    const fontSize = await glyph.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
    expect(fontSize).toBeGreaterThanOrEqual(96)
    const bodyFont = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize))
    expect(bodyFont).toBeGreaterThanOrEqual(18)

    await expectNoOverflow(page, '手机单字页')
    await expectTargets(page.locator('.char-topbar .icon-btn'), '单字页返回按钮')
    await expectTargets(page.locator('.char-topbar .btn'), '单字页顶部按钮')
    await expectTargets(page.locator('.reading-tab'), '读音标签')
    await expectTargets(page.locator('.word-row__speak').first(), '词语朗读按钮')
    await expectTargets(page.locator('.stroke-actions .btn').first(), '笔顺控制按钮')

    // 点击正文里的“银”（在 háng 读音的“银行”里）打开小卡片，卡片完整落在 360px 视口内
    await page.getByRole('tab', { name: 'háng', exact: true }).click()
    await page.locator('.word-row .hz-click[data-hz="银"]').first().click()
    const pop = page.getByRole('dialog', { name: '汉字小卡片' })
    await expect(pop).toBeVisible()
    const box = await pop.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(360.5)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    await expectTargets(pop.locator('.hz-popover__chip').first(), '小卡片里的同部首字')
    await expectTargets(pop.getByRole('button', { name: '关闭汉字小卡片' }), '关闭小卡片按钮')
    await pop.getByRole('button', { name: '关闭汉字小卡片' }).click()
    await expect(pop).toBeHidden()
  })

  test('手机搜索页与收藏页无横向溢出', async ({ page }) => {
    await stubChineseVoice(page)
    await page.goto('/#/search?q=hao3')
    await expect(page.locator('.char-card').first()).toBeVisible()
    await expectNoOverflow(page, '手机搜索结果')
    await expectTargets(page.locator('.char-card').first(), '搜索结果卡片', 44)

    await page.goto(`/#/search?q=${encodeURIComponent('好吃')}`)
    await expect(page.locator('.word-card').first()).toBeVisible()
    await expect(page.locator('.char-card').first()).toBeVisible()
    await expectNoOverflow(page, '手机词语搜索')
    // 词语卡片里的组成字按钮是内联小字，不按 44px 要求；但卡片的朗读按钮需要 44px
    await expectTargets(page.locator('.word-card .word-card__speak'), '词语朗读按钮')

    await page.goto('/#/saved')
    await expect(page.locator('.page-title')).toHaveText('收藏与记录')
    await expectNoOverflow(page, '手机收藏页')
    await expectTargets(page.locator('.saved-tab'), '收藏页标签')

    await page.goto('/#/char/%E6%B0%B4')
    await expect(page.locator('.char-hero__glyph')).toHaveText('水')
    await page.getByRole('button', { name: '收藏“水”' }).click()
    await page.goto('/#/saved')
    await expect(page.locator('.saved-grid .saved-item')).toHaveCount(1)
    await expectNoOverflow(page, '手机收藏列表')
    await expectTargets(page.locator('.saved-item__remove'), '移除收藏按钮')
  })
})
