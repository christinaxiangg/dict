import { test, expect } from '@playwright/test'

test.describe('单字页', () => {
  test('行：大字、读音标签页、释义、词语、例句和基本信息', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    const fontSize = await page.locator('.char-hero__glyph').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
    expect(fontSize).toBeGreaterThanOrEqual(96)
    await expect(page.locator('.char-hero__pinyin')).toHaveText('xíng')
    await expect(page.locator('.char-hero__tags')).toContainText('1 级')
    await expect(page.locator('.char-hero__tags')).toContainText('部首 彳')
    await expect(page.locator('.char-hero__tags')).toContainText('6 画')
    await expect(page.locator('.char-hero__reviewed')).toContainText('内容已审核')

    // 读音标签页
    const tabXing = page.getByRole('tab', { name: 'xíng', exact: true })
    const tabHang = page.getByRole('tab', { name: 'háng', exact: true })
    await expect(tabXing).toHaveAttribute('aria-selected', 'true')
    await expect(tabHang).toHaveAttribute('aria-selected', 'false')
    const panel = page.locator('#reading-panel')
    await expect(panel.locator('.meaning-list li').filter({ hasText: /走[\s\S]*路[\s\S]*。/ })).toHaveCount(1)
    await expect(panel.locator('.word-row').filter({ hasText: /步[\s\S]*行/ })).toHaveCount(1)
    await expect(panel.locator('.sentence-row').filter({ hasText: /我[\s\S]*们[\s\S]*步[\s\S]*行[\s\S]*回[\s\S]*家[\s\S]*。/ })).toHaveCount(1)

    await tabHang.click()
    await expect(tabHang).toHaveAttribute('aria-selected', 'true')
    await expect(tabXing).toHaveAttribute('aria-selected', 'false')
    await expect(panel.locator('.meaning-list li').filter({ hasText: /排[\s\S]*成[\s\S]*的[\s\S]*一[\s\S]*列[\s\S]*。/ })).toHaveCount(1)
    await expect(panel.locator('.word-row').filter({ hasText: /银[\s\S]*行/ })).toHaveCount(1)
    await expect(panel.locator('.sentence-row').filter({ hasText: /我[\s\S]*们[\s\S]*排[\s\S]*成[\s\S]*一[\s\S]*行[\s\S]*走[\s\S]*进[\s\S]*教[\s\S]*室[\s\S]*。/ })).toHaveCount(1)
    await expect(page.locator('.char-hero__pinyin')).toHaveText('háng')

    // 标签页键盘操作：方向键、Home、End
    await tabHang.focus()
    await page.keyboard.press('ArrowRight')
    await expect(tabXing).toHaveAttribute('aria-selected', 'true')
    await expect(tabXing).toBeFocused()
    await page.keyboard.press('End')
    await expect(tabHang).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Home')
    await expect(tabXing).toHaveAttribute('aria-selected', 'true')

    // 同一级别的上一个/下一个
    await expect(page.locator('.pager')).toContainText('上一个')
    await expect(page.locator('.pager')).toContainText('下一个')
  })

  test('形声字在部首后显示声旁，并可点击进入声旁字', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('佑')}`)
    await expect(page.locator('.char-hero__tags')).toContainText('声旁 右')
    const phoneticLink = page.getByRole('link', { name: '声旁 右，查看这个字' })
    await expect(phoneticLink).toBeVisible()
    await phoneticLink.click()
    await expect(page).toHaveURL(/#\/char\/(%E5%8F%B3|右)/)
    await expect(page.locator('.char-hero__glyph')).toHaveText('右')

    await page.goto(`/#/char/${encodeURIComponent('燃')}`)
    await expect(page.locator('.char-hero__tags')).toContainText('声旁 然')

    // 上游未标注时，从分解部件中推断读音一致的声旁
    await page.goto(`/#/char/${encodeURIComponent('机')}`)
    await expect(page.locator('.char-hero__tags')).toContainText('声旁 几')
    await page.getByRole('link', { name: '声旁 几，查看这个字' }).click()
    await expect(page).toHaveURL(/#\/char\/(%E5%87%A0|几)/)

    // makemeahanzi 把“赛”的声旁误标为“宀”，读音无关，应过滤掉
    await page.goto(`/#/char/${encodeURIComponent('赛')}`)
    await expect(page.locator('.char-hero__tags')).not.toContainText('声旁')
  })

  test('主菜单在单字页可用：跳转板块、键盘关闭、打开设置', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('好')}`)
    const trigger = page.getByRole('button', { name: '打开主菜单' })
    await expect(trigger).toBeVisible()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await trigger.click()
    const menu = page.getByRole('menu', { name: '主菜单' })
    await expect(menu).toBeVisible()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    for (const name of ['首页', '分级', '部首', '收藏', '打开设置']) {
      await expect(menu.getByRole('menuitem', { name })).toBeVisible()
    }

    // Esc 关闭并把焦点还给菜单按钮
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()

    await trigger.click()
    await menu.getByRole('menuitem', { name: '分级' }).click()
    await expect(page).toHaveURL(/#\/level\/1/)

    // 设置也能从单字页菜单打开
    await page.goto(`/#/char/${encodeURIComponent('好')}`)
    await page.getByRole('button', { name: '打开主菜单' }).click()
    await page.getByRole('menuitem', { name: '打开设置' }).click()
    await expect(page.getByRole('dialog', { name: '设置' })).toBeVisible()
  })

  test('点击正文里的汉字打开小卡片，可切换同部首字、Esc 关闭并归还焦点', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    // “银”出现在 háng 读音的词语“银行”里
    await page.getByRole('tab', { name: 'háng', exact: true }).click()
    const trigger = page.locator('.word-row .hz-click[data-hz="银"]').first()
    await expect(trigger).toBeVisible()
    await trigger.click()

    const pop = page.getByRole('dialog', { name: '汉字小卡片' })
    await expect(pop).toBeVisible()
    await expect(pop.locator('.hz-popover__glyph')).toHaveText('银')
    await expect(pop.locator('.hz-popover__py')).toHaveText('yín')
    await expect(pop.locator('.hz-popover__meta')).toContainText('4 级')
    await expect(pop.locator('.hz-popover__meta')).toContainText('部首 钅')
    const closeBtn = pop.getByRole('button', { name: '关闭汉字小卡片' })
    await expect(closeBtn).toBeFocused()

    // 同部首的字可以连续点击切换
    const chip = pop.locator('.hz-popover__chip').first()
    await expect(chip).toBeVisible()
    const nextChar = await chip.getAttribute('data-hz')
    await chip.click()
    await expect(pop.locator('.hz-popover__glyph')).toHaveText(nextChar ?? '')
    await expect(pop.locator('.hz-popover__chip').first()).not.toHaveAttribute('data-hz', nextChar ?? '')

    // Esc 关闭并把焦点还给触发元素
    await page.keyboard.press('Escape')
    await expect(pop).toBeHidden()
    await expect(trigger).toBeFocused()

    // 点击卡片外部也会关闭
    await trigger.click()
    await expect(pop).toBeVisible()
    await page.locator('.char-hero__glyph').click({ position: { x: 10, y: 10 } })
    await expect(pop).toBeHidden()

    // 点击“查看详情”跳转到对应单字页
    await trigger.click()
    await expect(pop).toBeVisible()
    await pop.getByRole('button', { name: '查看详情' }).click()
    await expect(page).toHaveURL(/#\/char\/(%E9%93%B6|银)/)
    await expect(page.locator('.char-hero__glyph')).toHaveText('银')
    await expect(page.locator('.notice-card')).toContainText('本字内容由程序自动生成')
    await expect(page.locator('.notice-card')).toContainText('未经人工审核')
  })

  test('正文汉字可用键盘回车/空格打开小卡片', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    const trigger = page.locator('.word-row .hz-click[data-hz="步"]').first()
    await trigger.focus()
    await page.keyboard.press('Enter')
    const pop = page.getByRole('dialog', { name: '汉字小卡片' })
    await expect(pop).toBeVisible()
    await expect(pop.locator('.hz-popover__glyph')).toHaveText('步')
    await page.keyboard.press('Escape')
    await expect(pop).toBeHidden()
    await trigger.focus()
    await page.keyboard.press('Space')
    await expect(pop).toBeVisible()
  })

  test('单字朗读：请求对应音节的音频，切换读音后请求另一个音节', async ({ page }) => {
    const resp = await page.request.get('/audio/xing2.mp3')
    expect(resp.status()).toBe(200)
    expect(resp.headers()['content-type']).toContain('audio/mpeg')
    expect((await resp.body()).length).toBeGreaterThan(1000)

    await page.addInitScript(() => {
      const played: string[] = []
      ;(window as unknown as { __playedAudio: string[] }).__playedAudio = played
      HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
        played.push(this.src)
        return Promise.resolve()
      }
    })

    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    const play = page.getByRole('button', { name: /朗读“行”的读音 xíng/ })
    await expect(play).toBeVisible()
    await play.click()
    await expect(play).toContainText('正在朗读')
    await expect(page.locator('.toast', { hasText: '音频不可用' })).toHaveCount(0)

    await page.getByRole('tab', { name: 'háng', exact: true }).click()
    const playHang = page.getByRole('button', { name: /朗读“行”的读音 háng/ })
    await playHang.click()
    await expect(playHang).toContainText('正在朗读')

    const played = await page.evaluate(() => (window as unknown as { __playedAudio: string[] }).__playedAudio)
    expect(played).toHaveLength(2)
    expect(played[0]).toMatch(/\/audio\/xing2\.mp3$/)
    expect(played[1]).toMatch(/\/audio\/hang2\.mp3$/)
  })

  test('音频加载失败时显示“音频不可用”并禁用按钮', async ({ page }) => {
    await page.route('**/audio/*.mp3', (route) => route.abort())
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    const play = page.getByRole('button', { name: /朗读“行”的读音 xíng/ })
    await expect(play).toBeVisible()
    await play.click()
    await expect(page.locator('.char-hero__pinyin-row .btn-primary')).toContainText('音频不可用')
    await expect(page.locator('.char-hero__pinyin-row .btn-primary')).toBeDisabled()
    await expect(page.locator('.toast').last()).toContainText('音频不可用')
  })

  test('笔顺：播放、逐笔、跟写（错误提示、跳过、退出）', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    const stage = page.locator('.stroke-stage')
    await expect(page.locator('.stroke-stage__target svg')).toBeVisible({ timeout: 15_000 })
    const status = page.locator('.stroke-status')
    await expect(status).toContainText('选择“播放”“逐笔”或“跟写”开始练习。')

    // 逐笔演示
    const stepBtn = page.getByRole('button', { name: /^逐笔/ })
    await expect(stepBtn).toBeEnabled()
    await stepBtn.click()
    await expect(status).toContainText('第 1 画')
    await expect(status).toContainText('第 1 画完成，还剩 5 画', { timeout: 15_000 })
    await expect(stepBtn).toContainText('1/6')
    await stepBtn.click()
    await expect(status).toContainText('第 2 画完成，还剩 4 画', { timeout: 15_000 })

    // 跟写：点错位置给出红线提示
    await page.getByRole('button', { name: '跟写', exact: true }).click()
    await expect(status).toContainText('跟写模式')
    const skipBtn = page.getByRole('button', { name: '跳过这一笔' })
    await expect(skipBtn).toBeVisible()
    // HanziWriter 会忽略只有一个点的“点击”，所以这里画一小段错误的笔画（右下角往左上划）
    const box = await stage.locator('.stroke-stage__target').boundingBox()
    expect(box).not.toBeNull()
    const sx = box!.x + box!.width * 0.84
    const sy = box!.y + box!.height * 0.88
    await page.mouse.move(sx, sy)
    await page.mouse.down()
    await page.mouse.move(sx - 26, sy - 22, { steps: 6 })
    await page.mouse.up()
    await expect(status).toContainText('这一笔不对', { timeout: 8_000 })
    await expect(status).toContainText('提示：红线')

    await skipBtn.click()
    await expect(page.locator('.toast').last()).toContainText('已跳过这一笔')

    await page.getByRole('button', { name: '退出跟写' }).click()
    await expect(status).toContainText('已退出跟写')
    await expect(page.getByRole('button', { name: '跟写', exact: true })).toBeVisible()
  })

  test('笔顺播放：减少动态效果偏好下快速完成', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('.stroke-stage__target svg')).toBeVisible({ timeout: 15_000 })
    const scrollBehavior = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)
    expect(scrollBehavior).toBe('auto')
    await page.getByRole('button', { name: '播放', exact: true }).click()
    await expect(page.locator('.stroke-status')).toContainText('播放完毕，共 6 画。', { timeout: 15_000 })
    await expect(page.getByRole('button', { name: '播放', exact: true })).toBeEnabled()
  })

  test('注音开关：隐藏/显示拼音并跨刷新保持', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    await expect(page.locator('.ruby-line rt').first()).toBeVisible()

    await page.getByRole('button', { name: '隐藏拼音注音' }).click()
    await expect(page.locator('.ruby-line rt')).toHaveCount(0)
    await expect(page.locator('.ruby-line').first()).toHaveClass(/no-pinyin/)
    expect(await page.evaluate(() => window.localStorage.getItem('hz-pinyin'))).toBe('0')

    await page.reload()
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    await expect(page.locator('.ruby-line rt')).toHaveCount(0)
    const showBtn = page.getByRole('button', { name: '显示拼音注音' })
    await expect(showBtn).toHaveAttribute('aria-pressed', 'false')

    await showBtn.click()
    await expect(page.locator('.ruby-line rt').first()).toBeVisible()
    expect(await page.evaluate(() => window.localStorage.getItem('hz-pinyin'))).toBe('1')
  })

  test('收藏与取消收藏：写入本地存储，刷新后保留，并出现在收藏页', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('行')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    await page.getByRole('button', { name: '收藏“行”' }).click()
    await expect(page.locator('.toast').last()).toContainText('已收藏“行”')
    const favBtn = page.getByRole('button', { name: /已收藏“行”/ })
    await expect(favBtn).toHaveAttribute('aria-pressed', 'true')
    const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('hz-favorites') ?? '[]'))
    expect(stored.map((x: { c: string }) => x.c)).toEqual(['行'])

    await page.reload()
    await expect(page.getByRole('button', { name: /已收藏“行”/ })).toHaveAttribute('aria-pressed', 'true')

    // 再收藏一个好字，收藏页按最新收藏在前
    await page.goto(`/#/char/${encodeURIComponent('好')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('好')
    await page.getByRole('button', { name: '收藏“好”' }).click()
    await page.goto('/#/saved')
    const items = page.locator('.saved-grid .saved-item')
    await expect(items).toHaveCount(2)
    await expect(items.nth(0).locator('.saved-item__glyph')).toHaveText('好')
    await expect(items.nth(1).locator('.saved-item__glyph')).toHaveText('行')
    await expect(items.nth(0).locator('.saved-item__py')).toHaveText('hǎo / hào')

    // 单个取消收藏
    await page.getByRole('button', { name: '取消收藏“好”' }).click()
    await expect(items).toHaveCount(1)
    await expect(items.nth(0).locator('.saved-item__glyph')).toHaveText('行')
    await page.reload()
    await expect(page.locator('.saved-grid .saved-item')).toHaveCount(1)

    // 清空收藏需要确认
    await page.getByRole('button', { name: '清空收藏' }).click()
    const dialog = page.getByRole('dialog', { name: '清空全部收藏？' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.saved-grid .saved-item')).toHaveCount(1)
    await page.getByRole('button', { name: '清空收藏' }).click()
    await dialog.getByRole('button', { name: '清空', exact: true }).click()
    await expect(page.locator('.empty-card__title')).toContainText('还没有收藏，去查一个字吧')
    expect(await page.evaluate(() => window.localStorage.getItem('hz-favorites'))).toBe('[]')
  })

  test('自动生成条目显示提示，未收录汉字给出提示', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('丁')}`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('丁')
    await expect(page.locator('.notice-card')).toContainText('本字内容由程序自动生成')
    await expect(page.locator('.notice-card')).toContainText('未经人工审核')
    await expect(page.locator('.char-hero__tags')).toContainText('2 级')
    await expect(page.locator('#reading-panel')).toBeVisible()
    await expect(page.locator('.stroke-card')).toHaveCount(1)

    await page.goto(`/#/char/${encodeURIComponent('龘')}`)
    await expect(page.locator('.empty-card__title')).toContainText('没有找到')
    await page.getByRole('link', { name: '回首页查字' }).click()
    await expect(page.locator('.hero__title')).toContainText('查一个字')
  })

  test('带 from=radical 打开时上一个/下一个按同部首切换', async ({ page }) => {
    await page.goto(`/#/char/${encodeURIComponent('行')}?from=radical&reading=h%C3%A1ng`)
    await expect(page.locator('.char-hero__glyph')).toHaveText('行')
    await expect(page.getByRole('tab', { name: 'háng', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.pager')).toContainText('部首“彳”')
    const next = page.locator('.pager__link--next')
    if (await next.count()) {
      const href = await next.getAttribute('href')
      expect(href).toContain('from=radical')
      await next.click()
      await expect(page.locator('.pager')).toContainText('部首“彳”')
    }
  })
})
