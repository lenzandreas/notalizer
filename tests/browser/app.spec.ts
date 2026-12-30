/** What only a browser can show: drawing, mouse, finger, playback. Everything else is tested without one. */
import { expect, test, type Page } from '@playwright/test'

const heading = (page: Page) => page.locator('.panel .edit h3').first()
const notes = (page: Page) => page.locator('.pages g.note')

async function example(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /Open an example/ }).click()
  await expect(notes(page).first()).toBeVisible()
}
/** A new score, where notes can be written at once */
async function create(page: Page) {
  await page.getByRole('button', { name: /New lead sheet/ }).click()
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByRole('group', { name: 'Writing notes' })).toBeVisible()
  await expect(page.locator('[id="st-0-0-0"]')).toBeVisible()
}
async function empty(page: Page) {
  await page.goto('/')
  await create(page)
}
/** A place in a bar of the first staff: how far through the bar, and how many steps above the middle line */
async function spot(page: Page, m: number, along: number, steps: number) {
  const lines = page.locator(`[id="st-${m}-0-0"] > path`)
  const top = (await lines.nth(0).boundingBox())!
  const low = (await lines.nth(4).boundingBox())!
  const gap = (low.y - top.y) / 4
  return { x: top.x + top.width * along, y: top.y + top.height / 2 + 2 * gap - (steps * gap) / 2, step: gap / 2 }
}

test('writes with the keyboard, takes back, and keeps the score', async ({ page }) => {
  await empty(page)
  await page.keyboard.type('ceg')
  await expect(notes(page)).toHaveCount(3)
  await expect(heading(page)).toHaveText(/^G\d$/)
  await page.keyboard.press('Control+z')
  await expect(notes(page)).toHaveCount(2)
  await page.getByLabel('Title', { exact: true }).fill('Kept')
  await page.keyboard.press('Enter')
  await page.reload()
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Kept')
  await expect(notes(page)).toHaveCount(2)
})

test('an edit just before leaving is kept', async ({ page }) => {
  await empty(page)
  const title = page.getByLabel('Title', { exact: true })
  for (const name of ['One', 'Two', 'Three']) {
    await title.fill(name)
    await page.reload()
    await expect(title).toHaveValue(name)
  }
})

test('the mouse writes what the ghost shows', async ({ page }) => {
  await empty(page)
  const at = await spot(page, 1, 0.2, 1)
  await page.mouse.move(at.x, at.y)
  await expect(page.locator('.ghost span')).toHaveText('C5')
  await page.mouse.click(at.x, at.y)
  await expect(notes(page)).toHaveCount(1)
  await expect(heading(page)).toHaveText('C5')
  await expect(page.locator('.ghost.written')).toHaveCount(0)
})

test('the notes that a click would replace turn pale', async ({ page }) => {
  await example(page)
  const id = await notes(page).nth(1).getAttribute('id')
  const head = (await page.locator(`[id="${id}"] .notehead`).boundingBox())!
  await page.keyboard.press('n')
  await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2 - 12)
  await expect(page.locator('.pages .gone').first()).toBeAttached()
  await page.keyboard.press('Escape')
  await expect(page.locator('.pages .gone')).toHaveCount(0)
})

test('drags a note to another pitch', async ({ page }) => {
  await example(page)
  const head = (await notes(page).nth(1).locator('.notehead').boundingBox())!
  const [x, y] = [head.x + head.width / 2, head.y + head.height / 2]
  const { step } = await spot(page, 1, 0, 0)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect(heading(page)).toHaveText('G4')
  await expect(page.locator('.pages g.sel')).not.toHaveCount(0)
  await page.mouse.move(x, y - 2 * step, { steps: 4 })
  await page.mouse.up()
  await expect(heading(page)).toHaveText('B4')
})

test('selects bars by dragging and with Shift', async ({ page }) => {
  await example(page)
  // between the notes, above the staff
  const [a, b, c] = [await spot(page, 1, 0.97, 5), await spot(page, 2, 0.97, 5), await spot(page, 3, 0.97, 5)]
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('.overlay .bars')).toHaveCount(1)
  await expect(page.getByLabel('To bar')).toHaveValue('2')
  await page.keyboard.down('Shift')
  await page.mouse.click(c.x, c.y)
  await page.keyboard.up('Shift')
  await expect(page.getByLabel('From bar')).toHaveValue('1')
  await expect(page.getByLabel('To bar')).toHaveValue('3')
})

test('a double click opens the word under a note', async ({ page }) => {
  await example(page)
  await page.locator('.pages g.verse', { hasText: 'grace' }).dblclick()
  await expect(page.locator('.overlay .entry input')).toHaveValue('grace!')
})

test('words changed on the score change in the text, and pasted ones stay as they are', async ({ page }) => {
  await example(page)
  await page.keyboard.press('Shift+L')
  const field = page.getByRole('textbox', { name: 'Lyrics' })
  await expect(field).toHaveValue(/grace!/)
  await page.locator('.pages g.verse', { hasText: 'grace' }).dblclick()
  await page.locator('.overlay .entry input').fill('peace')
  await page.keyboard.press('Enter')
  await expect(field).toHaveValue(/peace/)
  await field.fill('one two three\nfour five six seven\neight nine ten eleven twelve')
  await field.blur()
  await expect(field).not.toHaveValue(/_/)
})

test('words the notes cannot take stand after the music, and are changed there', async ({ page }) => {
  await empty(page)
  await page.keyboard.type('cdef')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Shift+L')
  const under = page.getByRole('textbox', { name: 'Lyrics' })
  const after = page.getByRole('textbox', { name: 'Text after the music' })
  await under.pressSequentially('one two three four\n\nfive six se')
  await under.pressSequentially('ven')
  // the field keeps them while one types
  await expect(after).toHaveValue('five six seven')
  await expect(under).toHaveValue('one two three four\n\nfive six seven')
  await under.blur()
  await expect(under).toHaveValue('one two three four')
  await expect(after).toHaveValue('five six seven')
  const box = (await page.locator('.pages g.stanzas').boundingBox())!
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  const open = page.locator('.overlay .entry textarea')
  await expect(open).toHaveValue('five six seven')
  await open.fill('2. five six se-ven\n\n3. last')
  await page.locator('.pages g.clef').first().click()
  await expect(open).toHaveCount(0)
  await expect(page.locator('.pages g.stanzas')).toContainText('last')
  await page.getByLabel('Verses under the notes').fill('2')
  await expect(under).toHaveValue('one two three four\n\n2. five six se-ven')
  await expect(after).toHaveValue('3. last')
  await page.getByLabel('Verses under the notes').fill('1')
  await expect(after).toHaveValue('2. five six seven\n\n3. last')
})

test('plays, and the line moves over the notes', async ({ page }) => {
  await example(page)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  const line = page.locator('.playhead')
  await expect(line).toBeVisible({ timeout: 20000 })
  const from = (await line.boundingBox())!.x
  await expect(page.locator('.pages .lit').first()).toBeAttached()
  await expect.poll(async () => (await line.boundingBox())!.x).toBeGreaterThan(from + 10)
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(line).toBeHidden()
  await expect(page.locator('.pages .lit')).toHaveCount(0)
})

test('exports MusicXML and opens it again', async ({ page }) => {
  await example(page)
  const count = await notes(page).count()
  await page.getByRole('button', { name: 'Export or print' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^MusicXML/ }).click()])
  const path = test.info().outputPath(file.suggestedFilename())
  await file.saveAs(path)
  await page.getByRole('button', { name: /^Scores/ }).click()
  await create(page)
  await expect(notes(page)).toHaveCount(0)
  await page.getByRole('button', { name: /^Scores/ }).click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Open a file/ }).click()])
  await chooser.setFiles(path)
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Amazing Grace')
  await expect(notes(page)).toHaveCount(count)
})

test('opens ABC with the words under the notes and after the music', async ({ page }) => {
  await page.goto('/')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Open a file/ }).click()])
  const abc = 'X:1\nT:Tune\nM:4/4\nL:1/4\nK:C\nCDEF|GAGE|]\nw: one two three four five six se-ven\nW: 2. more words\nW: go on\n'
  await chooser.setFiles({ name: 'tune.abc', mimeType: 'text/plain', buffer: Buffer.from(abc) })
  await expect(notes(page)).toHaveCount(8)
  await expect(page.locator('.pages g.stanzas')).toContainText('go on')
  await page.keyboard.press('Shift+L')
  await expect(page.getByRole('textbox', { name: 'Lyrics' })).toHaveValue(/^one two three four/)
  await expect(page.getByRole('textbox', { name: 'Text after the music' })).toHaveValue('2. more words\ngo on')
})

test('fits the score on one page, and undo brings the sizes back', async ({ page }) => {
  await empty(page)
  await page.getByRole('tab', { name: 'Score' }).click()
  const space = page.getByRole('slider', { name: 'Line spacing' })
  const pages = page.locator('.pages .page')
  await expect(pages).toHaveCount(1)
  // larger notes and spaces until there are two pages
  await page.getByRole('slider', { name: 'Staff size' }).fill('130')
  await space.fill('200')
  await page.getByRole('combobox', { name: 'Bars per line' }).selectOption('2')
  await expect(pages).toHaveCount(2)
  await page.getByRole('button', { name: '1 page' }).click()
  await expect(pages).toHaveCount(1)
  await expect(space).not.toHaveValue('200')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(space).toHaveValue('200')
  await expect(pages).toHaveCount(2)
  await page.getByRole('button', { name: 'Back to the usual sizes' }).click()
  await expect(space).toHaveValue('100')
})

test('keys in an open menu move in the menu, not the notes', async ({ page }) => {
  await example(page)
  await notes(page).nth(3).locator('.notehead').click()
  await expect(heading(page)).toHaveText('A4')
  const more = page.getByRole('button', { name: 'More for notes' })
  await more.click()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('button', { name: /^Triplet/ })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('button', { name: /^Second voice/ })).toBeFocused()
  await expect(heading(page)).toHaveText('A4')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Space')
  await expect(heading(page)).toHaveText('Spoken note')
  await expect(page.locator('.menu')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await more.click()
  await page.setViewportSize({ width: 700, height: 800 })
  await expect(page.locator('.menu')).toHaveCount(0)
})

for (const width of [768, 1024])
  test(`nothing is cut off in a window of ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 })
    await example(page)
    expect(await page.locator('.scroller').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
    expect(await page.locator('.topbar').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
  })

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true })

  test('the notes bar shows that there is more of it, and all settings can be reached', async ({ page }) => {
    await example(page)
    const bar = page.getByRole('toolbar', { name: 'Notes' })
    await expect(bar).toHaveAttribute('data-more-right')
    await expect(bar).not.toHaveAttribute('data-more-left')
    await bar.evaluate((e) => (e.scrollLeft = e.scrollWidth))
    await expect(bar).toHaveAttribute('data-more-left')
    await expect(bar).not.toHaveAttribute('data-more-right')
    await page.getByRole('button', { name: 'Side panel' }).click()
    await page.getByRole('tab', { name: 'Score' }).click()
    await page.getByRole('switch', { name: 'Dark surroundings' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.getByRole('button', { name: 'Shortcuts and licences' }).click()
    await expect(page.getByRole('link', { name: 'Licences' })).toBeVisible()
  })

  test('a tap writes, holding and sliding chooses the pitch', async ({ page }) => {
    await empty(page)
    const at = await spot(page, 0, 0.6, 1)
    await page.touchscreen.tap(at.x, at.y)
    await expect(notes(page)).toHaveCount(1)
    const finger = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    const to = await spot(page, 1, 0.3, 1)
    await touch('touchStart', to.x, to.y)
    const lens = page.locator('.lens')
    await expect(lens).toBeVisible()
    await expect(lens.locator('b')).toHaveText('C5')
    // slower than the finger: 11 pixels for one step
    await touch('touchMove', to.x, to.y - 22)
    await expect(lens.locator('b')).toHaveText('E5')
    await touch('touchEnd', 0, 0)
    await expect(lens).toHaveCount(0)
    await expect(notes(page)).toHaveCount(2)
  })
})
