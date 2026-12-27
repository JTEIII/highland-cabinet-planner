import { expect, test, type Page } from '@playwright/test'

const SELF_INTERSECT_MESSAGE =
  'Walls cannot cross each other — adjust the corner coordinates so the outline does not self-intersect.'

function watchPageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
  })
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return errors
}

async function openPlanner(page: Page): Promise<void> {
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Cabinet Layout' })).toBeVisible()
  await expect(page.getByTestId('step-1')).toBeVisible()
}

async function goToStep(page: Page, label: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Layout steps' }).getByRole('button', { name: label }).click()
}

async function placeSku(page: Page, tab: string, sku: string): Promise<void> {
  await page.getByRole('button', { name: tab, exact: true }).click()
  await page.getByPlaceholder('SKU or keyword').fill(sku)
  await page.locator('.sku-row').filter({ has: page.locator('strong', { hasText: new RegExp(`^${sku}$`) }) }).click()
  await expect(page.locator(`[data-testid="elev-svg"] .cabinet-faces[data-sku="${sku}"]`)).toBeVisible()
}

async function setInchField(page: Page, label: string, value: string): Promise<void> {
  const field = page.getByLabel(label, { exact: true })
  await field.scrollIntoViewIfNeeded()
  await field.fill(value)
  await field.blur()
}

async function dragCabinet(page: Page, sku: string): Promise<void> {
  const item = page.locator(`[data-testid="plan-svg-lower"] [data-sku="${sku}"]`).first()
  await item.scrollIntoViewIfNeeded()
  const box = await item.boundingBox()
  expect(box, `${sku} should be visible on the base plan`).toBeTruthy()
  if (!box) return
  const startX = box.x + box.width / 2
  const startY = box.y + box.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 56, startY, { steps: 12 })
  await page.mouse.up()
}

test.describe('Highland cabinet planner', () => {
  test('loads cleanly and places Shaker cabinet faces', async ({ page }) => {
    const errors = watchPageErrors(page)
    await openPlanner(page)
    await expect(page.getByTestId('custom-polygon')).toBeVisible()

    await goToStep(page, 'Cabinets & Fillers')
    await expect(page.getByTestId('step-3')).toBeVisible()
    await placeSku(page, 'Vanity', 'VSD4821D')
    await placeSku(page, 'Base', '3DB24')
    await placeSku(page, 'Base', 'SB36')

    const vanity = page.locator('[data-testid="elev-svg"] .cabinet-faces[data-sku="VSD4821D"]')
    await expect(vanity.locator('.cabinet-face-door')).toHaveCount(2)
    await expect(vanity.locator('.cabinet-face-drawer')).toHaveCount(6)
    await expect(vanity.locator('.cabinet-face-false-front')).toHaveCount(1)
    await expect(vanity.locator('.cabinet-face-pull')).toHaveCount(8)

    const drawers = page.locator('[data-testid="elev-svg"] .cabinet-faces[data-sku="3DB24"]')
    await expect(drawers.locator('.cabinet-face-drawer')).toHaveCount(3)
    await expect(drawers.locator('.cabinet-face-drawer .cabinet-face-pull')).toHaveCount(3)

    const sink = page.locator('[data-testid="elev-svg"] .cabinet-faces[data-sku="SB36"]')
    await expect(sink.locator('.cabinet-face-false-front')).toHaveCount(2)
    await expect(sink.locator('.cabinet-face-false-front .cabinet-face-pull')).toHaveCount(0)
    await expect(sink.locator('.cabinet-face-door')).toHaveCount(2)
    await expect(sink.locator('.cabinet-face-door .cabinet-face-pull')).toHaveCount(2)

    await page.locator('[data-testid="plan-svg-lower"] [data-sku="3DB24"]').click()
    const offset = page.getByLabel('Offset', { exact: true })
    await expect(offset).toBeVisible()
    const before = await offset.inputValue()
    await dragCabinet(page, '3DB24')
    await expect(offset).not.toHaveValue(before)

    expect(errors, errors.join('\n')).toEqual([])
  })

  test('edits a custom polygon without losing untouched wall cabinets', async ({ page }) => {
    const errors = watchPageErrors(page)
    await openPlanner(page)
    await page.getByTestId('custom-polygon').click()
    await expect(page.getByTestId('polygon-editor')).toBeVisible()

    await goToStep(page, 'Cabinets & Fillers')
    await page.getByRole('button', { name: 'Wall B', exact: true }).click()
    await placeSku(page, 'Base', 'B18')
    await page.getByRole('button', { name: 'Wall D', exact: true }).click()
    await placeSku(page, 'Base', 'B24')

    await goToStep(page, 'Room & Walls')
    await setInchField(page, 'Corner 2 Y', '100')
    await expect(page.getByTestId('polygon-notice')).toHaveText(SELF_INTERSECT_MESSAGE)
    await expect(page.getByLabel('Corner 2 Y', { exact: true })).toHaveValue('0')

    await setInchField(page, 'Corner 3 Y', '58')
    await expect(page.getByTestId('polygon-notice')).toHaveCount(0)
    await expect(page.getByLabel('Corner 3 Y', { exact: true })).toHaveValue('58')

    await page.getByRole('button', { name: 'Remove corner' }).first().click()
    await expect(page.getByLabel('Corner 6 X', { exact: true })).toHaveCount(0)
    await expect(page.getByLabel('Corner 5 X', { exact: true })).toBeVisible()

    await goToStep(page, 'Cabinets & Fillers')
    await page.getByRole('button', { name: 'Wall B', exact: true }).click()
    await expect(page.locator('[data-testid="elev-svg"] .cabinet-faces[data-sku="B18"]')).toBeVisible()
    await page.getByRole('button', { name: 'Wall D', exact: true }).click()
    await expect(page.locator('[data-testid="elev-svg"] .cabinet-faces[data-sku="B24"]')).toBeVisible()

    expect(errors, errors.join('\n')).toEqual([])
  })

  test('renders inswing and outswing door arcs on the overhead plan', async ({ page }) => {
    const errors = watchPageErrors(page)
    await openPlanner(page)
    await goToStep(page, 'Openings & Appliances')
    await page.getByRole('button', { name: 'Doorway', exact: true }).click()
    await page.locator('[data-testid="elev-svg"] .opening-hit').click()
    await expect(page.getByTestId('door-swing')).toBeVisible()

    await page.getByTestId('door-swing').selectOption('in-start')
    const inswing = page.locator('[data-testid="plan-svg-lower"] .door-swing[data-swing="in"]')
    await expect(inswing).toBeVisible()
    await expect(inswing.locator('.door-swing-arc')).toBeVisible()

    await page.getByTestId('door-swing').selectOption('out-start')
    const outswing = page.locator('[data-testid="plan-svg-lower"] .door-swing[data-swing="out"]')
    await expect(outswing).toBeVisible()
    await expect(outswing.locator('.door-swing-arc')).toBeVisible()
    await expect(page.locator('[data-testid="plan-svg-lower"] .door-swing[data-swing="in"]')).toHaveCount(0)

    expect(errors, errors.join('\n')).toEqual([])
  })

  test('round-trips a v2 share link and toggles the crew printout', async ({ page }) => {
    const errors = watchPageErrors(page)
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await openPlanner(page)
    await goToStep(page, 'Cabinets & Fillers')
    await placeSku(page, 'Base', 'SB36')

    await goToStep(page, 'Crew Sheet')
    await expect(page.getByTestId('step-4')).toBeVisible()
    await page.getByTestId('copy-link').click()

    const copied = await page.evaluate(async () => {
      try {
        return await navigator.clipboard.readText()
      } catch {
        return ''
      }
    })
    const fallback = page.getByTestId('share-fallback')
    const shareUrl = copied.includes('#layout=v2.')
      ? copied
      : ((await fallback.textContent()) ?? '')
    expect(shareUrl).toContain('#layout=v2.')

    await page.goto(shareUrl)
    await expect(page.getByTestId('step-3')).toBeVisible()
    await expect(page.locator('[data-testid="elev-svg"] .cabinet-faces[data-sku="SB36"]')).toBeVisible()

    await goToStep(page, 'Crew Sheet')
    await page.getByLabel('Crew B&W Printout').check()
    await expect(page.locator('.print-sheet')).toHaveClass(/crew-bw/)
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('.print-sheet.crew-bw')).toBeVisible()
    await expect(page.locator('.print-sheet.crew-bw .cabinet-faces[data-sku="SB36"]')).toBeVisible()

    expect(errors, errors.join('\n')).toEqual([])
  })
})
