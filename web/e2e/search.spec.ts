import { test, expect } from '@playwright/test'

test.describe('搜索与查字', () => {
  test('首页输入拼音 hao3，先看到建议，提交后进入搜索页且同声调优先高亮', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.hero__title')).toContainText('查一个字')
    await expect(page.getByRole('heading', { name: '按级别学' })).toBeVisible()

    const input = page.getByRole('combobox', { name: '搜索汉字或拼音' })
    await input.fill('hao3')
    const suggestions = page.locator('.suggestions')
    await expect(suggestions).toBeVisible()
    await expect(page.locator('.suggestion').first()).toContainText('好')

    await input.press('Enter')
    await expect(page).toHaveURL(/#\/search\?q=hao3/)
    await expect(page.locator('.search-status')).toContainText('找到')
    await expect(page.locator('.search-status')).toContainText('第三声')

    const first = page.locator('.char-card').first()
    await expect(first.locator('.char-card__glyph')).toHaveText('好')
    await expect(first.locator('.py-exact').first()).toHaveText('hǎo')
  })

  test('首页用方向键选中建议后回车直接进入单字页', async ({ page }) => {
    await page.goto('/')
    const input = page.getByRole('combobox', { name: '搜索汉字或拼音' })
    await input.fill('hao3')
    await expect(page.locator('.suggestions')).toBeVisible()
    await input.press('ArrowDown')
    await expect(page.locator('.suggestion').first()).toHaveClass(/is-active/)
    await expect(input).toHaveAttribute('aria-activedescendant', /-opt-0$/)
    await input.press('Enter')
    await expect(page).toHaveURL(/#\/char\//)
    await expect(page.locator('.char-hero__glyph')).toHaveText('好')
  })

  test('拼音写法 hǎo、HAO3、带调符号都等价；不带声调时全部标为忽略声调', async ({ page }) => {
    await page.goto(`/#/search?q=${encodeURIComponent('hǎo')}`)
    await expect(page.locator('.char-card').first().locator('.char-card__glyph')).toHaveText('好')
    await expect(page.locator('.char-card').first().locator('.py-exact').first()).toHaveText('hǎo')

    await page.goto('/#/search?q=HAO3')
    await expect(page.locator('.char-card').first().locator('.char-card__glyph')).toHaveText('好')
    await expect(page.locator('.char-card').first().locator('.py-exact').first()).toHaveText('hǎo')

    await page.goto('/#/search?q=hao')
    await expect(page.locator('.search-status')).toContainText('未指定声调')
    const haoCard = page.locator('.char-card').filter({ has: page.locator('.char-card__glyph', { hasText: /^好$/ }) }).first()
    await expect(haoCard.locator('.py-ignore').first()).toBeVisible()
    await expect(page.locator('.char-card .py-exact')).toHaveCount(0)
  })

  test('v、u: 和 ü 等价：nv3、lv、lu:4', async ({ page }) => {
    await page.goto('/#/search?q=nv3')
    const first = page.locator('.char-card').first()
    await expect(first.locator('.char-card__glyph')).toHaveText('女')
    await expect(first.locator('.py-exact')).toHaveText('nǚ')

    await page.goto('/#/search?q=lv')
    await expect(page.locator('.search-status')).toContainText('找到')
    const glyphs = await page.locator('.char-card__glyph').allTextContents()
    expect(glyphs).toContain('绿')
    expect(glyphs).toContain('旅')

    await page.goto('/#/search?q=lu:4')
    const lvCard = page.locator('.char-card').filter({ has: page.locator('.char-card__glyph', { hasText: '绿' }) }).first()
    await expect(lvCard.locator('.py-exact')).toHaveText('lǜ')
  })

  test('首页输入单个汉字直接进入单字页', async ({ page }) => {
    await page.goto('/')
    const input = page.getByRole('combobox', { name: '搜索汉字或拼音' })
    await input.fill('行')
    await expect(page.locator('.suggestion').first()).toContainText('行')
    await input.press('Enter')
    await expect(page).toHaveURL(/#\/char\/(%E8%A1%8C|行)/)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    await expect(page.getByRole('tab', { name: 'xíng', exact: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'háng', exact: true })).toBeVisible()
  })

  test('多字词语：显示词语卡片和组成字，并朗读示例', async ({ page }) => {
    await page.goto(`/#/search?q=${encodeURIComponent('好吃')}`)
    const card = page.locator('.word-card').first()
    await expect(card).toBeVisible()
    await expect(card.locator('.word-card__word')).toContainText(/好[\s\S]*吃/)
    await expect(card.locator('.badge').first()).toContainText('1 级')
    await expect(card.locator('.word-card__examples')).toContainText(/好[\s\S]*吃/)
    await expect(card.locator('.word-card__examples li')).not.toHaveCount(0)

    await expect(page.locator('.word-chars-title')).toHaveText('组成字')
    const glyphs = await page.locator('.char-card__glyph').allTextContents()
    expect(glyphs).toEqual(['好', '吃'])

    // 词语卡片里的汉字也可以点开小卡片
    await card.locator('.word-card__word .hz-click[data-hz="吃"]').click()
    const pop = page.getByRole('dialog', { name: '汉字小卡片' })
    await expect(pop).toBeVisible()
    await expect(pop.locator('.hz-popover__glyph')).toHaveText('吃')
    await page.keyboard.press('Escape')
    await expect(pop).toBeHidden()
  })

  test('输入部首“彳”按部首查字，能找到“行”', async ({ page }) => {
    await page.goto(`/#/search?q=${encodeURIComponent('彳')}`)
    await expect(page.getByRole('heading', { name: '部首“彳”' })).toBeVisible()
    await expect(page.locator('.search-status')).toContainText('部首“彳”下共找到')
    const cards = page.locator('.result-list .char-card')
    await expect(cards.filter({ has: page.locator('.char-card__glyph', { hasText: /^行$/ }) })).toHaveCount(1)
    await expect(page.getByRole('link', { name: '打开部首页' })).toBeVisible()
  })

  test('方向键选择搜索结果并用回车打开对应读音', async ({ page }) => {
    await page.goto('/#/search?q=hao3')
    const input = page.getByRole('combobox', { name: '搜索汉字或拼音' })
    await expect(page.locator('.char-card').first()).toBeVisible()
    await input.focus()

    await page.keyboard.press('ArrowDown')
    await expect(page.locator('.char-card').first()).toHaveClass(/is-active/)
    await expect(input).toHaveAttribute('aria-activedescendant', 'result-opt-0')
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('.char-card').nth(1)).toHaveClass(/is-active/)
    await expect(page.locator('.char-card').first()).not.toHaveClass(/is-active/)
    await page.keyboard.press('ArrowUp')
    await expect(page.locator('.char-card').first()).toHaveClass(/is-active/)
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(/#\/char\/(%E5%A5%BD|好)\?reading=h/)
    await expect(page.locator('.char-hero__glyph')).toHaveText('好')
    await expect(page.getByRole('tab', { name: 'hǎo', exact: true })).toHaveAttribute('aria-selected', 'true')
  })

  test('空结果与未收录汉字给出清晰提示', async ({ page }) => {
    await page.goto('/#/search?q=zzz')
    await expect(page.locator('.empty-card__title')).toContainText('没有找到拼音“zzz”')
    await expect(page.locator('.empty-card__desc')).toContainText('hao3')

    await page.goto(`/#/search?q=${encodeURIComponent('龘')}`)
    await expect(page.locator('.empty-card__title')).toContainText('没有找到“龘”')
    await expect(page.locator('.notice-card')).toContainText('龘')
  })

  test('未输入时给出示例和按部首查字入口', async ({ page }) => {
    await page.goto('/#/search')
    await expect(page.locator('.empty-card__title')).toContainText('想查哪个字')
    await page.locator('.chip-btn', { hasText: 'hao3' }).first().click()
    await expect(page).toHaveURL(/#\/search\?q=hao3/)
    await expect(page.locator('.char-card').first().locator('.char-card__glyph')).toHaveText('好')
  })

  test('拼音结果超过 50 个时分页加载更多', async ({ page }) => {
    // 当前字表中读音为 ji 的字最多，验证“加载更多”只追加不重复
    await page.goto('/#/search?q=ji')
    const status = page.locator('.search-status')
    await expect(status).toContainText('找到')
    const totalText = await status.textContent()
    const total = Number(/找到\s*(\d+)\s*个字/.exec(totalText ?? '')?.[1] ?? '0')
    expect(total).toBeGreaterThan(50)
    await expect(page.locator('.char-card')).toHaveCount(50)
    await page.getByRole('button', { name: /加载更多/ }).click()
    await expect(page.locator('.char-card')).toHaveCount(Math.min(total, 100))
    const glyphs = await page.locator('.char-card__glyph').allTextContents()
    expect(new Set(glyphs).size).toBe(glyphs.length)
  })
})
