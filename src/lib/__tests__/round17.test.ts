import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  APPLIANCE_CATALOG,
  BATH_FIXTURE_CATALOG,
  HIGHLAND_CATALOG,
  getSku,
} from '../catalog'
import {
  cabinetFaceColorsAreMonochrome,
  cabinetFaceExcludesToeKick,
  cabinetFaceHeightIn,
  cabinetFaceLayout,
  cabinetFacePalette,
  countFaceKinds,
  facePanelsInsideBounds,
  isCabinetFaceSku,
} from '../cabinetFaces'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

function faceSize(sku: string): { widthIn: number; heightIn: number } {
  const item = getSku(sku)
  if (!item?.widthIn || !item.heightIn) throw new Error(`missing dims for ${sku}`)
  return {
    widthIn: item.widthIn,
    heightIn: cabinetFaceHeightIn(sku, item.heightIn, 4.5),
  }
}

function layoutFor(sku: string) {
  const size = faceSize(sku)
  const layout = cabinetFaceLayout(sku, size.widthIn, size.heightIn)
  if (!layout) throw new Error(`missing face layout for ${sku}`)
  return layout
}

describe('round 17 cabinet face layouts', () => {
  it('returns a non-empty face layout for every real cabinet SKU and skips non-cabinets', () => {
    const cabinets = HIGHLAND_CATALOG.filter((item) => isCabinetFaceSku(item.code))
    const skipped = HIGHLAND_CATALOG.filter((item) => !isCabinetFaceSku(item.code))
    expect(cabinets.length).toBeGreaterThan(120)
    expect(skipped.length).toBeGreaterThan(40)

    for (const item of cabinets) {
      expect(item.widthIn).toBeTruthy()
      expect(item.heightIn).toBeTruthy()
      const layout = layoutFor(item.code)
      expect(layout.panels.length).toBeGreaterThan(0)
      expect(facePanelsInsideBounds(layout)).toBe(true)
    }

    for (const item of skipped) {
      expect(cabinetFaceLayout(item.code, item.widthIn ?? 12, item.heightIn ?? 12)).toBeNull()
    }
    for (const item of [...APPLIANCE_CATALOG, ...BATH_FIXTURE_CATALOG]) {
      expect(isCabinetFaceSku(item.code)).toBe(false)
      expect(cabinetFaceLayout(item.code, item.widthIn ?? 12, item.heightIn ?? 12)).toBeNull()
    }
    expect(cabinetFaceLayout('CUT-WF342', 3, 42)).toBeNull()
    expect(cabinetFaceLayout('WF342', 3, 42)).toBeNull()
    expect(cabinetFaceLayout('REP3-96', 24, 96)).toBeNull()
    expect(cabinetFaceLayout('FD1242', 12, 42)).toBeNull()
  })

  it('draws zero faces for every Accessory category, including Wall - Accessory wine glass racks', () => {
    const accessories = HIGHLAND_CATALOG.filter((item) => item.category.includes('Accessory'))
    expect(accessories.map((item) => item.code)).toEqual(expect.arrayContaining(['30GR', '36GR']))
    expect(accessories.length).toBeGreaterThan(2)
    for (const item of accessories) {
      expect(item.hasDoorFace).toBe(false)
      expect(isCabinetFaceSku(item.code)).toBe(false)
      expect(cabinetFaceLayout(item.code, item.widthIn ?? 12, item.heightIn ?? 12)).toBeNull()
    }
    expect(getSku('30GR')?.hasDoorFace).toBe(false)
    expect(getSku('36GR')?.hasDoorFace).toBe(false)
    expect(getSku('W3042')?.hasDoorFace).toBe(true)
    expect(getSku('B24')?.hasDoorFace).toBe(true)
    expect(isCabinetFaceSku('W3042')).toBe(true)
    expect(isCabinetFaceSku('B24')).toBe(true)
  })

  it('maps the key Highland face structures exactly', () => {
    expect(countFaceKinds(layoutFor('VSD4821D'))).toMatchObject({ drawer: 6, 'false-front': 1, door: 2 })
    expect(countFaceKinds(layoutFor('VSD6021DD'))).toMatchObject({ drawer: 3, 'false-front': 2, door: 4 })

    const left = layoutFor('VSD3021DL')
    const right = layoutFor('VSD3021DR')
    const leftDrawers = left.panels.filter((panel) => panel.kind === 'drawer')
    const rightDrawers = right.panels.filter((panel) => panel.kind === 'drawer')
    expect(leftDrawers).toHaveLength(2)
    expect(rightDrawers).toHaveLength(2)
    expect(Math.max(...leftDrawers.map((panel) => panel.x + panel.w))).toBeLessThan(left.widthIn / 2)
    expect(Math.min(...rightDrawers.map((panel) => panel.x))).toBeGreaterThan(right.widthIn / 2)
    expect(left.panels.some((panel) => panel.kind === 'false-front' && !panel.pull)).toBe(true)
    expect(right.panels.some((panel) => panel.kind === 'false-front' && !panel.pull)).toBe(true)

    const three = layoutFor('3DB24')
    expect(countFaceKinds(three).drawer).toBe(3)
    const drawerHeights = three.panels.filter((panel) => panel.kind === 'drawer').map((panel) => panel.h)
    expect(drawerHeights[0]).toBeLessThan(drawerHeights[1])
    expect(drawerHeights[1]).toBeCloseTo(drawerHeights[2], 5)

    expect(countFaceKinds(layoutFor('B18'))).toMatchObject({ drawer: 1, door: 1 })
    expect(countFaceKinds(layoutFor('B30'))).toMatchObject({ drawer: 1, door: 2 })
    expect(countFaceKinds(layoutFor('B36'))).toMatchObject({ drawer: 2, door: 2 })

    const sink = layoutFor('SB36')
    expect(countFaceKinds(sink)).toMatchObject({ 'false-front': 2, door: 2, drawer: 0 })
    expect(sink.panels.filter((panel) => panel.kind === 'false-front').every((panel) => !panel.pull)).toBe(true)

    expect(countFaceKinds(layoutFor('W1842'))).toMatchObject({ door: 1 })
    expect(countFaceKinds(layoutFor('W3042'))).toMatchObject({ door: 2 })
    expect(countFaceKinds(layoutFor('BMC30'))).toMatchObject({ cutout: 1, drawer: 1 })
    expect(countFaceKinds(layoutFor('PC2490'))).toMatchObject({ door: 4 })
    expect(countFaceKinds(layoutFor('OC3390'))).toMatchObject({ door: 2, cutout: 1, drawer: 2 })
    expect(countFaceKinds(layoutFor('KD30'))).toMatchObject({ drawer: 1, door: 0 })
  })

  it('keeps face panels inside the rendered cabinet bounds above the toe-kick', () => {
    for (const sku of ['B18', 'B30', 'SB36', 'VSD4821D', 'PC2490', 'OC3390', 'W3042', 'KD30']) {
      const item = getSku(sku)!
      const faceH = cabinetFaceHeightIn(sku, item.heightIn!, 4.5)
      if (cabinetFaceExcludesToeKick(sku)) expect(faceH).toBeCloseTo(item.heightIn! - 4.5, 5)
      else expect(faceH).toBe(item.heightIn)
      const layout = cabinetFaceLayout(sku, item.widthIn!, faceH)!
      expect(facePanelsInsideBounds(layout)).toBe(true)
      expect(layout.panels.every((panel) => panel.y + panel.h <= faceH + 1e-6)).toBe(true)
    }
  })

  it('renders Crew B&W cabinet faces with only monochrome strokes and fills', () => {
    const palette = cabinetFacePalette(true)
    expect(Object.values(palette).every((color) => color === '#000000' || color === '#ffffff' || color === '#f2f2f2')).toBe(true)

    const renderer = readFileSync(join(root, 'src/components/CabinetFaceElevation.tsx'), 'utf8')
    const elevation = readFileSync(join(root, 'src/components/ElevationView.tsx'), 'utf8')
    expect(renderer).toContain('cabinetFacePalette(crewBw)')
    expect(renderer).toContain("panel.kind === 'false-front'")
    expect(elevation).toContain('CabinetFaceElevation')
    expect(elevation).toContain('cabinet-label-halo')
    expect(elevation).toContain('cabinetFaceHeightIn')

    const crewMarkup = Object.values(palette).map((color) => `fill="${color}" stroke="${color}"`).join(' ')
    expect(cabinetFaceColorsAreMonochrome(crewMarkup)).toBe(true)
    expect(cabinetFaceColorsAreMonochrome('fill="#5c6b73"')).toBe(false)

    for (const sku of ['SB36', 'VSD4821D', 'VSB30']) {
      const layout = layoutFor(sku)
      expect(layout.panels.filter((panel) => panel.kind === 'false-front').every((panel) => !panel.pull)).toBe(true)
      expect(layout.panels.filter((panel) => panel.kind === 'drawer' || panel.kind === 'door').every((panel) => Boolean(panel.pull))).toBe(true)
    }
  })

  it('forces Crew B&W print fills to white for both hex and rgb/rgba SVG paints', () => {
    const css = readFileSync(join(root, 'src/index.css'), 'utf8')
    const printBlock = css.slice(css.indexOf('@media print'))
    const fixtures = readFileSync(join(root, 'src/components/BathFixtureGraphics.tsx'), 'utf8')
    expect(fixtures).toContain('fill="rgba(')
    expect(printBlock).toContain('.print-sheet.crew-bw svg :is(rect, polygon, ellipse, circle, path, polyline)[fill^="#"]')
    expect(printBlock).toContain('.print-sheet.crew-bw svg :is(rect, polygon, ellipse, circle, path, polyline)[fill^="rgb"]')
    expect(printBlock).toContain('fill: #fff !important')
  })
})
