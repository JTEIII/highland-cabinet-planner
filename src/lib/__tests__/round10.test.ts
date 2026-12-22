import { describe, expect, it } from 'vitest'
import { buildBom } from '../bom'
import { CATALOG_SKU_COUNT } from '../catalog'
import { collectWarnings } from '../collisions'
import { decodeDarrylLayout, encodeDarrylLayout } from '../darryl'
import {
  elevationBoxes,
  itemDrawsAsUpper,
  itemFootprint,
  itemOccupiesRun,
  itemVerticalSpan,
  planLayerItems,
} from '../geometry'
import { fillIslandGap, placeSkuOnIsland } from '../layout'
import { buildReviewCards } from '../orderBom'
import { createProject, migrateLayoutToProject } from '../project'
import { createLayoutFromPreset, ROOM_PRESETS, toggleIsland } from '../rooms'
import { createSampleLShape } from '../sample'
import type { Layout, PlacedItem } from '../types'

function placed(partial: Omit<PlacedItem, 'id'> & { id?: string }): PlacedItem {
  return { id: partial.id ?? `${partial.sku}-${partial.offsetIn}`, ...partial }
}

function withWallItem(layout: Layout, role: Layout['walls'][number]['role'], item: PlacedItem): Layout {
  return {
    ...layout,
    walls: layout.walls.map((wall) => (wall.role === role ? { ...wall, items: [...wall.items, item] } : wall)),
  }
}

function cornerMessages(layout: Layout): string[] {
  return collectWarnings(layout)
    .map((warning) => warning.message)
    .filter((message) => message.startsWith('Corner overlap'))
}

describe('lower-run wall cabinets follow item.run', () => {
  it('keeps W3630 on the lower run in plan and at base elevation', () => {
    let layout = createLayoutFromPreset('single-wall', 'Base wall cabinet')
    const wall = layout.walls[0]
    const lowerWallCab = placed({
      sku: 'W3630',
      run: 'lower',
      offsetIn: 0,
      widthIn: 36,
      heightIn: 30,
      depthIn: 12,
    })
    const upperWallCab = placed({
      id: 'upper-w3630',
      sku: 'W3630',
      run: 'upper',
      offsetIn: 48,
      widthIn: 36,
      heightIn: 30,
      depthIn: 12,
    })
    layout = {
      ...layout,
      walls: [{ ...wall, items: [lowerWallCab, upperWallCab] }],
    }
    const placedWall = layout.walls[0]

    expect(itemOccupiesRun(lowerWallCab, 'lower')).toBe(true)
    expect(itemOccupiesRun(lowerWallCab, 'upper')).toBe(false)
    expect(itemOccupiesRun(upperWallCab, 'upper')).toBe(true)
    expect(itemOccupiesRun(upperWallCab, 'lower')).toBe(false)
    expect(planLayerItems(placedWall.items, 'lower').map((item) => item.id)).toEqual([lowerWallCab.id])
    expect(planLayerItems(placedWall.items, 'upper').map((item) => item.id)).toEqual([upperWallCab.id])

    const footprint = itemFootprint(placedWall, lowerWallCab, itemDrawsAsUpper(lowerWallCab))
    expect(itemDrawsAsUpper(lowerWallCab)).toBe(false)
    expect(footprint.dashed).toBe(false)
    expect(footprint.depthIn).toBe(12)

    const boxes = elevationBoxes(placedWall, layout.room)
    const lowerBox = boxes.find((box) => box.item.id === lowerWallCab.id)!
    const upperBox = boxes.find((box) => box.item.id === upperWallCab.id)!
    expect(lowerBox.kind).toBe('base')
    expect(lowerBox.h).toBe(30)
    expect(itemVerticalSpan(lowerWallCab, layout.room)).toEqual({ bottom: 0, top: 30 })
    expect(itemVerticalSpan(upperWallCab, layout.room).bottom).toBeGreaterThan(layout.room.counterHeightIn)
    expect(upperBox.y).toBeLessThan(lowerBox.y)
    expect(CATALOG_SKU_COUNT).toBe(205)
  })

  it('still treats tall both-run cabinets as occupying both runs', () => {
    const pantry = placed({
      sku: 'PC3096',
      run: 'lower',
      offsetIn: 0,
      widthIn: 30,
      heightIn: 96,
      depthIn: 24,
    })
    expect(itemOccupiesRun(pantry, 'lower')).toBe(true)
    expect(itemOccupiesRun(pantry, 'upper')).toBe(true)
  })
})

describe('cross-wall corner overlap warnings', () => {
  it('warns when a fridge and a west-wall base overlap in plan', () => {
    let layout = createLayoutFromPreset('l-shape', 'Corner kitchen')
    const north = layout.walls.find((wall) => wall.role === 'north')!
    const west = layout.walls.find((wall) => wall.role === 'west')!
    layout = withWallItem(layout, 'north', placed({
      sku: 'FRIDGE36',
      run: 'lower',
      offsetIn: 0,
      widthIn: 36,
      heightIn: 70,
      depthIn: 30,
    }))
    layout = withWallItem(layout, 'west', placed({
      sku: 'W3630',
      run: 'lower',
      offsetIn: 0,
      widthIn: 36,
      heightIn: 30,
      depthIn: 12,
    }))

    const messages = cornerMessages(layout)
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('Corner overlap (lower)')
    expect(messages[0]).toContain('FRIDGE36')
    expect(messages[0]).toContain(north.name)
    expect(messages[0]).toContain('W3630')
    expect(messages[0]).toContain(west.name)
    expect(messages[0]).toMatch(/12" × 30"/)

    const encoded = encodeDarrylLayout(layout)
    expect(encoded.ok).toBe(true)
    if (encoded.ok) {
      expect(encoded.warnings.some((message) => message.includes('Corner overlap (lower)'))).toBe(true)
      const decoded = decodeDarrylLayout(encoded.url)
      expect(decoded.ok).toBe(true)
      if (decoded.ok) {
        expect(decoded.warnings.some((message) => message.includes('FRIDGE36') && message.includes('W3630'))).toBe(true)
      }
    }
  })

  it('warns when a north shower overlaps a west vanity', () => {
    let layout = createLayoutFromPreset('bath-vanity', 'Hall bath')
    layout = withWallItem(layout, 'north', placed({
      sku: 'SHOWER36',
      run: 'lower',
      offsetIn: 0,
      widthIn: 36,
      heightIn: 80,
      depthIn: 36,
    }))
    layout = withWallItem(layout, 'west', placed({
      sku: 'VB12',
      run: 'lower',
      offsetIn: 0,
      widthIn: 12,
      heightIn: 34.5,
      depthIn: 21,
    }))
    const messages = cornerMessages(layout)
    expect(messages.some((message) => message.includes('SHOWER36') && message.includes('VB12') && message.includes('lower'))).toBe(true)
  })

  it('warns when a north toilet overlaps an east tub', () => {
    let layout = createLayoutFromPreset('bath-vanity', 'Hall bath')
    const north = layout.walls.find((wall) => wall.role === 'north')!
    layout = withWallItem(layout, 'north', placed({
      sku: 'TOILET',
      run: 'lower',
      offsetIn: north.lengthIn - 18,
      widthIn: 18,
      heightIn: 30,
      depthIn: 28,
    }))
    layout = withWallItem(layout, 'east', placed({
      sku: 'TUB60',
      run: 'lower',
      offsetIn: 0,
      widthIn: 60,
      heightIn: 18,
      depthIn: 30,
    }))
    const messages = cornerMessages(layout)
    expect(messages.some((message) => message.includes('TOILET') && message.includes('TUB60'))).toBe(true)
  })

  it('does not warn when cabinets meet cleanly at a corner', () => {
    let layout = createLayoutFromPreset('l-shape', 'Clean corner')
    layout = withWallItem(layout, 'north', placed({
      sku: 'B30',
      run: 'lower',
      offsetIn: 24,
      widthIn: 30,
      heightIn: 34.5,
      depthIn: 24,
    }))
    layout = withWallItem(layout, 'west', placed({
      sku: 'B30',
      run: 'lower',
      offsetIn: 24,
      widthIn: 30,
      heightIn: 34.5,
      depthIn: 24,
    }))
    expect(cornerMessages(layout)).toEqual([])
  })

  it('warns when an island cabinet overlaps a wall cabinet', () => {
    let layout = toggleIsland(createLayoutFromPreset('kitchen-island', 'Island kitchen'), true)
    layout = withWallItem(layout, 'north', placed({
      sku: 'B30',
      run: 'lower',
      offsetIn: 0,
      widthIn: 30,
      heightIn: 34.5,
      depthIn: 24,
    }))
    layout = {
      ...layout,
      island: layout.island
        ? { ...layout.island, xIn: 0, yIn: 0, items: [] }
        : layout.island,
    }
    layout = placeSkuOnIsland(layout, 'B24', 0)
    expect(cornerMessages(layout).some((message) => message.includes('B30') && message.includes('B24'))).toBe(true)
  })

  it('reports no corner overlap on built-in presets or the sample layout', () => {
    for (const preset of ROOM_PRESETS) {
      expect(cornerMessages(createLayoutFromPreset(preset.id, preset.label))).toEqual([])
    }
    expect(cornerMessages(createSampleLShape())).toEqual([])
  })
})

describe('island fillers and empty review cards', () => {
  it('places whole WF330 and WF630 on an exact island gap', () => {
    let three = toggleIsland(createLayoutFromPreset('kitchen-island', 'Island fill'), true)
    three = {
      ...three,
      island: three.island ? { ...three.island, widthIn: 33, items: [] } : three.island,
    }
    three = placeSkuOnIsland(three, 'B30', 0)
    three = fillIslandGap(three)
    const threeFiller = three.island?.items[1]
    expect(threeFiller?.sku).toBe('WF330')
    expect(threeFiller?.cutWidthIn).toBe(3)
    expect(buildBom(three).some((row) => row.notes.some((note) => note.includes('cut to')))).toBe(false)

    let six = toggleIsland(createLayoutFromPreset('kitchen-island', 'Island fill'), true)
    six = {
      ...six,
      island: six.island ? { ...six.island, widthIn: 36, items: [] } : six.island,
    }
    six = placeSkuOnIsland(six, 'B30', 0)
    six = fillIslandGap(six)
    const sixFiller = six.island?.items[1]
    expect(sixFiller?.sku).toBe('WF630')
    expect(sixFiller?.cutWidthIn).toBe(6)
    expect(buildBom(six).some((row) => row.notes.some((note) => note.includes('cut to')))).toBe(false)
  })

  it('omits an empty Fillers & Trim review card', () => {
    let layout = createLayoutFromPreset('single-wall', 'Pantry')
    layout = {
      ...layout,
      walls: [{
        ...layout.walls[0],
        items: [placed({ sku: 'B30', run: 'lower', offsetIn: 0, widthIn: 30, heightIn: 34.5, depthIn: 24 })],
      }],
    }
    const project = migrateLayoutToProject(layout, 'Demo House')
    const cards = buildReviewCards(project, 'room', layout)
    expect(cards.some((card) => card.title === 'Fillers & Trim')).toBe(false)
    expect(cards.some((card) => card.lines.length === 0)).toBe(false)

    const emptyHouse = createProject('Demo House')
    expect(buildReviewCards(emptyHouse, 'room', emptyHouse.rooms[0]).some((card) => card.title.endsWith('Fillers & Trim'))).toBe(false)
  })
})
