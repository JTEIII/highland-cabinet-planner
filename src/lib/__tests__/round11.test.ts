import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CATALOG_SKU_COUNT, HIGHLAND_CATALOG } from '../catalog'
import {
  dimensionTicks,
  ELEVATION_PAD_X,
  elevationOffsetFromClient,
  elevationOffsetFromSvgX,
  elevationSvgXFromClient,
  elevationTickAnchor,
  elevationTickLabelBox,
  elevationTickShowsLabel,
  elevationViewSize,
} from '../elevationLayout'
import { snapAlongRun } from '../geometry'
import { formatInches } from '../inches'
import { zoomedViewBox } from '../zoom'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

function source(relativePath: string): string {
  return readFileSync(join(root, relativePath), 'utf8')
}

describe('elevation dimension labels stay inside the viewBox', () => {
  it('keeps the rightmost tick label inside the padded elevation bounds', () => {
    expect(ELEVATION_PAD_X).toBeGreaterThanOrEqual(16)
    for (const lengthIn of [96, 150, 166, 168, 255.5]) {
      const { width } = elevationViewSize(lengthIn, 96)
      const ticks = dimensionTicks(lengthIn)
      const last = ticks[ticks.length - 1]
      const label = formatInches(last)
      const box = elevationTickLabelBox(last, lengthIn, label)
      expect(last).toBe(lengthIn)
      expect(elevationTickAnchor(last, lengthIn)).toBe('end')
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(width)
      expect(box.right).toBe(ELEVATION_PAD_X + lengthIn)

      const first = elevationTickLabelBox(0, lengthIn, formatInches(0))
      expect(elevationTickAnchor(0, lengthIn)).toBe('start')
      expect(first.left).toBeGreaterThanOrEqual(0)
      expect(first.right).toBeLessThanOrEqual(width)
    }
    expect(elevationTickShowsLabel(144, 150)).toBe(false)
    expect(elevationTickShowsLabel(150, 150)).toBe(true)
    expect(elevationTickShowsLabel(144, 168)).toBe(true)
    expect(elevationTickShowsLabel(168, 168)).toBe(true)
  })

  it('uses the shared elevation padding in ElevationView', () => {
    const view = source('src/components/ElevationView.tsx')
    expect(view).toContain('ELEVATION_PAD_X')
    expect(view).toContain('elevationTickAnchor')
    expect(view).not.toContain('const padX = 10')
  })
})

describe('elevation pointer offsets follow ELEVATION_PAD_X', () => {
  const lengthIn = 168
  const ceilingHeightIn = 96
  const size = elevationViewSize(lengthIn, ceilingHeightIn)
  const baseView = { x: 0, y: 0, w: size.width, h: size.height }
  const svgLeft = 40
  const svgWidth = 700

  function clientXForSvgX(svgX: number, viewBox: { x: number; w: number }): number {
    return svgLeft + ((svgX - viewBox.x) / viewBox.w) * svgWidth
  }

  it('centers tray drops and drag offsets on the elevation padding at 100% and zoomed viewBoxes', () => {
    const zoomed = zoomedViewBox(baseView, { scale: 2, panX: 36, panY: 10 })
    const cases = [
      { kind: 'tray cabinet', widthIn: 30, centerOffset: 48 },
      { kind: 'cabinet drag', widthIn: 24, centerOffset: 72 },
      { kind: 'opening drag', widthIn: 36, centerOffset: 60 },
    ]

    for (const viewBox of [baseView, zoomed]) {
      for (const row of cases) {
        const svgX = ELEVATION_PAD_X + row.centerOffset + row.widthIn / 2
        const clientX = clientXForSvgX(svgX, viewBox)
        expect(elevationSvgXFromClient(clientX, svgLeft, svgWidth, viewBox)).toBeCloseTo(svgX, 6)
        const raw = elevationOffsetFromClient(clientX, svgLeft, svgWidth, viewBox, row.widthIn)
        expect(raw).toBeCloseTo(row.centerOffset, 6)
        expect(snapAlongRun(raw, row.widthIn, lengthIn)).toBe(row.centerOffset)
        expect(elevationOffsetFromSvgX(svgX, row.widthIn)).toBeCloseTo(row.centerOffset, 6)
        expect(raw).not.toBeCloseTo(row.centerOffset + 8, 6)
      }
    }
  })

  it('keeps App elevation drops on the shared padding helper', () => {
    const app = source('src/App.tsx')
    expect(app).toContain('elevationOffsetFromSvgX')
    expect(app).not.toContain('pt.x - 10')
    expect(app).not.toContain('padX = 10')
  })
})

describe('printable crew sheet structure', () => {
  it('prints each diagram on its own card and lets the parts table paginate', () => {
    const app = source('src/App.tsx')
    const css = source('src/index.css')
    const printBlock = css.slice(css.indexOf('@media print'))

    expect(app).toContain('className="print-diagram"')
    expect(app).toContain('className="print-parts"')
    expect(app).toContain('Top-Down · Base')
    expect(app).toContain('Top-Down · Uppers')
    expect(app).toContain('Whole-house parts & filler cut list')
    expect(app.indexOf('className="print-diagram"')).toBeLessThan(app.indexOf('className="print-parts"'))
    expect(app).not.toMatch(/print-parts[\s\S]*print-card/)

    expect(printBlock).toContain('.print-diagram')
    expect(printBlock).toContain('break-inside: avoid')
    expect(printBlock).toContain('page-break-inside: avoid')
    expect(printBlock).toContain('height: 6.1in')
    expect(printBlock).toContain('max-height: 6.1in')
    expect(printBlock).not.toContain('max-height: 240px')
    expect(printBlock).toContain('.print-parts thead { display: table-header-group; }')
    expect(printBlock).toContain('.print-parts tr { break-inside: avoid; page-break-inside: avoid; }')
    expect(printBlock).toMatch(/\.print-parts \{[^}]*break-inside: auto/)
    expect(printBlock).toMatch(/\.print-parts table \{[^}]*break-inside: auto/)
    expect(printBlock).toContain('background: #fff !important')
    expect(printBlock).toContain('padding: 0')
    expect(HIGHLAND_CATALOG).toHaveLength(205)
    expect(CATALOG_SKU_COUNT).toBe(205)
  })
})
