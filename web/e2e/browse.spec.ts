import { test, expect, type APIRequestContext } from '@playwright/test'

async function levelChars(request: APIRequestContext, level: string): Promise<string[]> {
  const manifest = await (await request.get('/data/manifest.json')).json()
  const index = await (await request.get('/' + manifest.index.file)).json()
  return (index.chars as { c: string; l: string }[]).filter((c) => c.l === level).map((c) => c.c)
}

const tile = (page: import('@playwright/test').Page, ch: string) =>
  page.locator(`.tile-grid .char-tile[aria-label^="${ch}，"]`)

test.describe('分级浏览', () => {
  test('1 级页面：进度、字块跳转、查看后对勾与进度更新', async ({ page }) => {
    await page.goto('/#/level/1')
    await expect(page.locator('.page-title')).toContainText('1 级')
    await expect(page.locator('.level-progress__num')).toContainText('0')
    await expect(page.locator('.level-progress__num')).toContainText('246')
    await expect(page.locator('.result-count')).toContainText('本级共 246 字')
    await expect(page.locator('.level-progress')).toContainText('还没有查看过这一级的字')

    const hao = tile(page, '好')
    await expect(hao).toBeVisible()
    await expect(hao).toHaveClass(/lv-1/)
    await expect(hao.locator('.char-tile__check')).toHaveCount(0)
    const ming = tile(page, '明')
    await expect(ming).toBeVisible()
    await expect(ming).not.toHaveClass(/is-viewed/)

    // 点字块进入单字页，带上来源标记
    await hao.click()
    await expect(page).toHaveURL(/#\/char\/(%E5%A5%BD|好)\?from=level/)
    await expect(page.locator('.char-hero__glyph')).toHaveText('好')
    await expect(page.locator('.pager')).toContainText('一级')

    // 回到 1 级：进度 +1，好字显示对勾
    await page.goto('/#/level/1')
    await expect(page.locator('.level-progress__num')).toContainText('1')
    await expect(page.locator('.result-count')).toContainText('本级共 246 字')
    await expect(tile(page, '好')).toHaveClass(/is-viewed/)
    await expect(tile(page, '好').locator('.char-tile__check')).toBeVisible()
    await expect(tile(page, '明')).not.toHaveClass(/is-viewed/)
    await expect(page.locator('.level-progress')).toContainText('还有 245 个字没看过')
    const now = await page.locator('.level-progress .progress').getAttribute('aria-valuenow')
    expect(Number(now)).toBe(1)
  })

  test('只看未查看：隐藏已查看的字，全部看过时给出空状态', async ({ page, request }) => {
    const chars = await levelChars(request, '1')
    expect(chars.length).toBe(246)

    await page.goto('/')
    await page.evaluate((list) => window.localStorage.setItem('hz-viewed', JSON.stringify(list)), ['好'])
    await page.goto('/#/level/1')
    await page.reload()
    await expect(page.locator('.result-count')).toContainText('本级共 246 字')

    const toggle = page.getByRole('switch', { name: '只看未查看' })
    await expect(toggle).not.toBeChecked()
    await expect(tile(page, '好')).toBeVisible()
    await toggle.check()
    await expect(page.locator('.result-count')).toContainText('未查看 245 字')
    await expect(tile(page, '好')).toHaveCount(0)
    await expect(tile(page, '明')).toBeVisible()
    await expect(page.locator('.tile-grid .char-tile')).toHaveCount(245)

    // 模拟这一级全部看过
    await page.evaluate((list) => window.localStorage.setItem('hz-viewed', JSON.stringify(list)), chars)
    await page.reload()
    await expect(page.locator('.level-progress__num')).toContainText('246')
    await expect(page.locator('.level-progress')).toContainText('这一级的字都看过了，真棒！')
    const toggle2 = page.getByRole('switch', { name: '只看未查看' })
    await toggle2.check()
    await expect(page.locator('.empty-card__title')).toContainText('这一级的字都看过了')
    await expect(page.locator('.tile-grid .char-tile')).toHaveCount(0)

    // 点“显示全部”恢复完整列表
    await page.getByRole('button', { name: '显示全部' }).click()
    await expect(toggle2).not.toBeChecked()
    await expect(page.locator('.tile-grid .char-tile')).toHaveCount(246)
  })

  test('右键快速收藏与取消收藏：不跳转页面，写入本地存储并显示标记', async ({ page }) => {
    await page.goto('/#/level/1')
    const ming = tile(page, '明')
    await expect(ming).toBeVisible()

    await ming.click({ button: 'right' })
    await expect(page).toHaveURL(/#\/level\/1$/)
    await expect(page.locator('.toast').last()).toContainText('已收藏“明”')
    await expect(ming.locator('.char-tile__fav')).toBeVisible()
    await expect(ming).toHaveAttribute('aria-label', /已收藏/)
    const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('hz-favorites') ?? '[]'))
    expect(stored.map((x: { c: string }) => x.c)).toEqual(['明'])

    await page.reload()
    await expect(tile(page, '明').locator('.char-tile__fav')).toBeVisible()

    // 再次右键取消收藏（验证右键标记不会卡住第二次切换）
    await tile(page, '明').click({ button: 'right' })
    await expect(page.locator('.toast').last()).toContainText('已取消收藏“明”')
    await expect(tile(page, '明').locator('.char-tile__fav')).toHaveCount(0)
    expect(await page.evaluate(() => window.localStorage.getItem('hz-favorites'))).toBe('[]')

    // 普通左键仍然是进入单字页
    await tile(page, '明').click()
    await expect(page).toHaveURL(/#\/char\/(%E6%98%8E|明)\?from=level/)
  })

  test('切换级别与无效级别提示', async ({ page }) => {
    await page.goto('/#/level/1')
    await expect(page.locator('.char-tile')).toHaveCount(246)

    await page.getByRole('link', { name: '2 级', exact: true }).click()
    await expect(page).toHaveURL(/#\/level\/2$/)
    await expect(page.locator('.page-title')).toContainText('2 级')
    await expect(page.locator('.result-count')).toContainText('本级共 125 字')
    await expect(page.getByRole('link', { name: '2 级', exact: true })).toHaveAttribute('aria-current', 'page')

    await page.goto('/#/level/ext')
    await expect(page.locator('.page-title')).toContainText('扩展')
    await expect(page.locator('.result-count')).toContainText('1562 字')

    await page.goto('/#/level/9')
    await expect(page.locator('.empty-card__title')).toContainText('没有这个级别')
    await page.getByRole('link', { name: '去 1 级' }).click()
    await expect(page).toHaveURL(/#\/level\/1$/)
    await expect(page.locator('.result-count')).toContainText('本级共 246 字')
  })
})

test.describe('部首浏览', () => {
  test('部首列表按笔画分组，点“彳”进入详情能看到“行”', async ({ page }) => {
    await page.goto('/#/radical')
    await expect(page.locator('.page-title')).toHaveText('部首查字')
    await expect(page.locator('.radicals-note')).toContainText('225')
    await expect(page.locator('.radicals-note')).toContainText('3500')
    await expect(page.getByRole('heading', { name: /^3 画部首/ })).toBeVisible()

    const sui = page.locator('.radical-chip[aria-label^="部首“彳”"]')
    await expect(sui).toHaveAttribute('aria-label', '部首“彳”，3 画，23 个字')
    await sui.click()
    await expect(page).toHaveURL(/#\/radical\/(%E5%BD%B3|彳)$/)
    await expect(page.locator('#radical-title')).toHaveText('部首“彳”')
    await expect(page.locator('.radical-hero .page-sub')).toContainText('3 画 · 共 23 个字')
    await expect(page.locator('.radical-hero .page-sub')).toContainText('已查看 0 字 · 未查看 23 字')
    await expect(page.locator('.radical-hero__glyph')).toHaveText('彳')

    // 按去掉部首后的剩余笔画分组：行 6 画 = 3 + 3 在“余 3 画”，得 11 画 = 3 + 8 在“余 8 画”
    const group3 = page.locator('.tile-section', { has: page.locator('.tile-section__title', { hasText: '余 3 画' }) })
    await expect(group3.locator('.tile-section__title')).toContainText('余 3 画')
    await expect(group3.locator('.tile-section__count')).toContainText('1 字')
    const xing = group3.locator('.char-tile[aria-label^="行，"]')
    await expect(xing).toBeVisible()
    await expect(xing).toHaveClass(/lv-3/)
    await expect(xing).toHaveAttribute('href', /\/char\/(%E8%A1%8C|行)\?from=radical$/)
    const group8 = page.locator('.tile-section', { has: page.locator('.tile-section__title', { hasText: '余 8 画' }) })
    await expect(group8.locator('.tile-section__count')).toContainText('3 字')
    await expect(group8.locator('.char-tile[aria-label^="得，"]')).toBeVisible()
    await expect(page.locator('.tile-grid .char-tile')).toHaveCount(23)

    // 进入行字页，返回后显示已查看，并可用“只看未查看”筛掉
    await xing.click()
    await expect(page).toHaveURL(/#\/char\/(%E8%A1%8C|行)\?from=radical$/)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    await page.goBack()
    await expect(page.locator('#radical-title')).toHaveText('部首“彳”')
    await expect(page.locator('.radical-hero .page-sub')).toContainText('已查看 1 字 · 未查看 22 字')
    await expect(page.locator('.tile-grid .char-tile[aria-label^="行，"]')).toHaveClass(/is-viewed/)
    await expect(page.locator('.tile-grid .char-tile[aria-label^="行，"] .char-tile__check')).toBeVisible()

    await page.getByRole('switch', { name: '只看未查看' }).check()
    await expect(page.locator('.result-count')).toContainText('未查看 22 字')
    await expect(page.locator('.tile-grid .char-tile')).toHaveCount(22)
    await expect(page.locator('.tile-grid .char-tile[aria-label^="行，"]')).toHaveCount(0)
  })

  test('部首详情：地址里不是部首时给出提示', async ({ page }) => {
    await page.goto(`/#/radical/${encodeURIComponent('龘')}`)
    await expect(page.locator('.empty-card__title')).toContainText('没有找到部首“龘”')
    await page.getByRole('link', { name: '全部部首' }).first().click()
    await expect(page.locator('.page-title')).toHaveText('部首查字')

    await page.goto('/#/radical/abc')
    await expect(page.locator('.empty-card__title')).toContainText('部首格式不对')
  })
})

test.describe('收藏与记录页', () => {
  test('最近查过、已查看、删除、清空确认与标签页键盘操作', async ({ page }) => {
    // 依次查看三个字
    for (const ch of ['行', '好', '明']) {
      await page.goto(`/#/char/${encodeURIComponent(ch)}`)
      await expect(page.locator('.char-hero__glyph')).toHaveText(ch)
    }

    await page.goto('/#/saved')
    await expect(page.locator('.page-title')).toHaveText('收藏与记录')

    // 默认在收藏标签页，还没有收藏
    const favTab = page.locator('#saved-tab-favorites')
    await expect(favTab).toHaveAttribute('aria-selected', 'true')
    await expect(favTab).toContainText('0')
    await expect(page.locator('.empty-card__title')).toContainText('还没有收藏，去查一个字吧')

    // 键盘：方向键切换到“最近查过”，焦点跟随，地址同步
    await favTab.focus()
    await page.keyboard.press('ArrowRight')
    const recentTab = page.locator('#saved-tab-recent')
    await expect(recentTab).toHaveAttribute('aria-selected', 'true')
    await expect(recentTab).toBeFocused()
    await expect(page).toHaveURL(/#\/saved\?tab=recent$/)
    await expect(favTab).toHaveAttribute('tabindex', '-1')

    const items = page.locator('.saved-grid .saved-item')
    await expect(items).toHaveCount(3)
    await expect(items.nth(0).locator('.saved-item__glyph')).toHaveText('明')
    await expect(items.nth(1).locator('.saved-item__glyph')).toHaveText('好')
    await expect(items.nth(2).locator('.saved-item__glyph')).toHaveText('行')
    await expect(page.locator('.result-count')).toContainText('最近查过 3 个字')

    // 删除单条最近记录
    await page.getByRole('button', { name: '从最近查过中删除“好”' }).click()
    await expect(page.locator('.toast').last()).toContainText('已从最近查过中删除“好”')
    await expect(items).toHaveCount(2)
    await expect(items.nth(0).locator('.saved-item__glyph')).toHaveText('明')
    await expect(items.nth(1).locator('.saved-item__glyph')).toHaveText('行')

    // 清空需要确认：取消不清空，确认后清空
    await page.getByRole('button', { name: '清空记录' }).click()
    const dialog = page.getByRole('dialog', { name: '清空最近查过？' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
    await expect(items).toHaveCount(2)
    await page.getByRole('button', { name: '清空记录' }).click()
    await dialog.getByRole('button', { name: '清空', exact: true }).click()
    await expect(page.locator('.empty-card__title')).toContainText('还没有最近查过的字')
    expect(await page.evaluate(() => window.localStorage.getItem('hz-recent'))).toBe('[]')

    // 已查看标签页：统计、列表、清除确认
    await page.locator('#saved-tab-viewed').click()
    await expect(page).toHaveURL(/#\/saved\?tab=viewed$/)
    await expect(page.locator('.viewed-summary__num')).toContainText('3')
    await expect(page.locator('.viewed-summary__num')).toContainText('3500')
    await expect(items).toHaveCount(3)
    await expect(items.nth(0).locator('.saved-item__glyph')).toHaveText('明')
    await expect(items.nth(2).locator('.saved-item__glyph')).toHaveText('行')

    await page.keyboard.press('End')
    // 焦点此时在“已查看”标签上，End 跳到最后一个标签“离线缓存”
    await expect(page.locator('#saved-tab-cache')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#saved-tab-cache')).toBeFocused()
    await expect(page).toHaveURL(/#\/saved\?tab=cache$/)
    await expect(page.locator('.cache-note')).toContainText('联网时打开过的单字页会自动保存到本机')

    // 回到已查看，清除记录
    await page.locator('#saved-tab-viewed').click()
    await page.getByRole('button', { name: '清除查看记录' }).click()
    const dialog2 = page.getByRole('dialog', { name: '清除查看记录？' })
    await expect(dialog2).toBeVisible()
    await dialog2.getByRole('button', { name: '清除记录' }).click()
    await expect(page.locator('.empty-card__title')).toContainText('还没有查看过的字')
    await expect(page.locator('.viewed-summary__num')).toContainText('0')
    expect(await page.evaluate(() => window.localStorage.getItem('hz-viewed'))).toBe('[]')
  })

  test('通过地址栏直接打开指定标签页；收藏页里可以移除收藏', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('水')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('水')
    await page.getByRole('button', { name: '收藏“水”' }).click()
    await page.goto(`/#/char/${encodeURIComponent('火')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('火')
    await page.getByRole('button', { name: '收藏“火”' }).click()

    await page.goto('/#/saved?tab=favorites')
    const favTab = page.locator('#saved-tab-favorites')
    await expect(favTab).toHaveAttribute('aria-selected', 'true')
    await expect(favTab).toContainText('2')
    const items = page.locator('.saved-grid .saved-item')
    await expect(items).toHaveCount(2)
    await expect(items.nth(0).locator('.saved-item__glyph')).toHaveText('火')
    await expect(items.nth(1).locator('.saved-item__glyph')).toHaveText('水')
    await expect(items.nth(0).locator('.saved-item__py')).toHaveText('huǒ')
    await expect(items.nth(0).locator('.saved-item__meta')).toContainText('1 级')
    await expect(items.nth(0).locator('.saved-item__meta')).toContainText('部首 火')
    await expect(items.nth(0).locator('.saved-item__meta')).toContainText('4 画')

    // 点条目进入单字页
    await items.nth(1).locator('.saved-item__link').click()
    await expect(page).toHaveURL(/#\/char\/(%E6%B0%B4|水)$/)
    await expect(page.locator('.char-hero__glyph')).toHaveText('水')
    await page.goBack()

    // 在收藏页移除“火”
    await expect(items).toHaveCount(2)
    await page.getByRole('button', { name: '取消收藏“火”' }).click()
    await expect(page.locator('.toast').last()).toContainText('已取消收藏“火”')
    await expect(items).toHaveCount(1)
    await expect(items.nth(0).locator('.saved-item__glyph')).toHaveText('水')

    // 最近查过里也记录了刚才看过的字
    await page.locator('#saved-tab-recent').click()
    await expect(page.locator('.saved-grid .saved-item').first().locator('.saved-item__glyph')).toHaveText('水')
  })
})
