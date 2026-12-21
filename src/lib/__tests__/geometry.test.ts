import { describe, expect, it } from 'vitest'
import { collectWarnings } from '../collisions'
import { computeWalkways, cornerReserveOnWall, hoodClearance, runMath } from '../geometry'
import { fillRemainingGap, placeSku } from '../layout'
import { createLayoutFromPreset, DEFAULT_ROOM, upperTopIn } from '../rooms'
import { createSampleLShape } from '../sample'
import { buildBom } from '../bom'

describe('room defaults and sample', () => {
  it('defaults to 42 inch uppers flush with a 96 inch ceiling', () => {
    expect(DEFAULT_ROOM.upperHeightIn).toBe(42)
    expect(upperTopIn(DEFAULT_ROOM)).toBe(96)
    const sample = createSampleLShape()
    expect(sample.room.upperHeightIn).toBe(42)
    expect(sample.walls.every((w) => w.items.filter((i) => i.run === 'upper' && i.sku.startsWith('W')).every((i) => i.sku.includes('42') || i.sku.startsWith('OTR') || i.sku.startsWith('WF') || i.sku.startsWith('CUT-')))).toBe(true)
    expect(sample.walls.some((w) => w.items.some((i) => i.stockSku === 'WF342' && i.cutWidthIn === 1.5))).toBe(true)
  })
})

describe('run math, corners, and fillers', () => {
  it('shares lowers, uppers, and talls on separate run totals', () => {
    let layout = createLayoutFromPreset('single-wall')
    const wallId = layout.walls[0].id
    layout = placeSku(layout, wallId, 'B36', 'lower', 0)
    layout = placeSku(layout, wallId, 'PC3096', 'lower', 36)
    layout = placeSku(layout, wallId, 'W3642', 'upper', 0)
    const wall = layout.walls[0]
    const lower = runMath(layout, wall, 'lower')
    const upper = runMath(layout, wall, 'upper')
    expect(lower.usedIn).toBe(66)
    expect(upper.usedIn).toBe(66)
    expect(lower.remainingIn).toBe(54)
  })

  it('reserves lazy susan and blind corner space on the adjacent wall', () => {
    const layout = createSampleLShape()
    const wallB = layout.walls.find((w) => w.role === 'west')!
    const lower = cornerReserveOnWall(layout, wallB, 'lower')
    const upper = cornerReserveOnWall(layout, wallB, 'upper')
    expect(lower.startIn).toBe(36)
    expect(upper.startIn).toBe(24)
    const math = runMath(layout, wallB, 'lower')
    expect(math.usedIn).toBe(150)
    expect(math.remainingIn).toBe(0)
  })

  it('does not treat a window as remaining upper-run gap', () => {
    let layout = createLayoutFromPreset('single-wall')
    const wallId = layout.walls[0].id
    layout = {
      ...layout,
      walls: [{
        ...layout.walls[0],
        lengthIn: 72,
        openings: [{ id: 'win', kind: 'window', offsetIn: 24, widthIn: 30, heightIn: 36, sillIn: 42 }],
        items: [
          { id: 'u1', sku: 'W2442', run: 'upper', offsetIn: 0, widthIn: 24, heightIn: 42, depthIn: 12 },
          { id: 'u2', sku: 'W1842', run: 'upper', offsetIn: 54, widthIn: 18, heightIn: 42, depthIn: 12 },
        ],
      }],
    }
    layout = fillRemainingGap(layout, wallId, 'upper')
    expect(layout.walls[0].items.filter((i) => i.stockSku)).toHaveLength(0)
  })

  it('fills a remaining 1.5 inch gap with a cut-down mapped to stock', () => {
    let layout = createLayoutFromPreset('single-wall')
    layout = { ...layout, walls: [{ ...layout.walls[0], lengthIn: 37.5 }] }
    const wallId = layout.walls[0].id
    layout = placeSku(layout, wallId, 'B36', 'lower', 0)
    layout = fillRemainingGap(layout, wallId, 'lower')
    const filler = layout.walls[0].items.find((i) => i.stockSku)
    expect(filler?.cutWidthIn).toBe(1.5)
    expect(filler?.stockSku).toBe('WF330')
    expect(filler?.heightIn).toBe(30)
    expect(filler?.sku).toBe('CUT-WF330')
    expect(runMath(layout, layout.walls[0], 'lower').remainingIn).toBe(0)
  })
})

describe('warnings, hoods, walkways, and BOM', () => {
  it('flags overlapping items, window hits, and tight aisles', () => {
    let layout = createLayoutFromPreset('galley')
    const a = layout.walls[0]
    layout = placeSku(layout, a.id, 'B36', 'lower', 0)
    layout = placeSku(layout, a.id, 'B30', 'lower', 12)
    layout = {
      ...layout,
      walls: layout.walls.map((w, i) =>
        i === 0
          ? {
              ...w,
              openings: [{ id: 'win', kind: 'window', offsetIn: 0, widthIn: 36, heightIn: 36, sillIn: 42 }],
              items: [...w.items, { id: 'up', sku: 'W3642', run: 'upper', offsetIn: 0, widthIn: 36, heightIn: 42, depthIn: 12 }],
            }
          : w,
      ),
    }
    const warnings = collectWarnings(layout)
    expect(warnings.some((w) => w.message.includes('overlaps'))).toBe(true)
    expect(warnings.some((w) => w.message.includes('window'))).toBe(true)
  })

  it('reports OTR clearance above a range', () => {
    const sample = createSampleLShape()
    const wallA = sample.walls.find((w) => w.role === 'north')!
    const hood = hoodClearance(wallA, sample.room)
    expect(hood?.requiredIn).toBe(18)
    expect(hood?.clearanceIn).toBe(18)
  })

  it('computes galley walkway clearance from opposing runs', () => {
    const layout = createLayoutFromPreset('galley')
    const walks = computeWalkways(layout)
    expect(walks.length).toBeGreaterThan(0)
    expect(walks[0].clearanceIn).toBe(42)
  })

  it('groups BOM rows and records custom filler rip notes', () => {
    const sample = createSampleLShape()
    const bom = buildBom(sample)
    const cut = bom.find((r) => r.sku === 'WF342')
    expect(cut?.notes.some((n) => n.includes('cut to 1.5"'))).toBe(true)
    const bases = bom.find((r) => r.sku === 'W2442')
    expect(bases?.qty).toBeGreaterThan(1)
    expect(bom.every((r) => r.sku && r.qty > 0)).toBe(true)
  })
})
