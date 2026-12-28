import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { darrylSchemaExample, decodeDarrylLayout, encodeDarrylLayout } from '../darryl'
import { islandItemPlanRect, islandPlanBox, planBounds } from '../geometry'
import { placeSku, placeSkuOnIsland, setIslandBackPanel, setItemEndPanel } from '../layout'
import {
  elevationDepTag,
  elevationEndPanelSides,
  islandBackPanelMark,
  islandEndPanelMarks,
  panelMarkPoints,
  wallEndPanelMarks,
} from '../panelMarks'
import { applyPolygonToLayout, POLYGON_STARTERS } from '../polygon'
import { migrateLayoutToProject } from '../project'
import { createLayoutFromPreset, rotateIsland, setIslandPosition, setIslandSize, toggleIsland } from '../rooms'
import { createSampleLShape } from '../sample'
import {
  decodeLayoutFromUrlOrToken,
  decodeProjectFromUrlOrToken,
  encodeLayoutToHash,
  encodeProjectToHash,
} from '../shareLink'
import { loadProject, saveProject } from '../storage'
import type { IslandRotation, Layout, PlacedItem, WallRole } from '../types'
import { validateLayout } from '../validateLayout'

function inflateShare(hash: string): unknown {
  const token = hash.replace(/^#layout=/, '')
  const payload = token.slice(token.indexOf('.') + 1)
  return JSON.parse(strFromU8(inflateSync(Buffer.from(payload, 'base64url'))))
}

function markEnds(layout: Layout, wallId: string, itemId: string, left: boolean, right: boolean): Layout {
  let next = setItemEndPanel(layout, wallId, itemId, 'left', left)
  next = setItemEndPanel(next, wallId, itemId, 'right', right)
  return next
}

function islandKitchen(): Layout {
  let layout = createLayoutFromPreset('single-wall', 'Island panel kitchen')
  layout = toggleIsland(layout, true)
  layout = setIslandSize(layout, 72, 36)
  layout = setIslandPosition(layout, 24, 60)
  layout = placeSku(layout, layout.walls[0].id, 'B24', 'lower', 12)
  layout = placeSkuOnIsland(layout, 'B24', 0)
  return layout
}

describe('end panel and back panel share codec', () => {
  it('decodes older v2 links without panel flags the same way', () => {
    const layout = createSampleLShape()
    const project = migrateLayoutToProject(layout)
    const hash = encodeProjectToHash(project)
    expect(hash.startsWith('#layout=v2.')).toBe(true)
    const wire = inflateShare(hash) as { rooms: Array<{ w: Array<[unknown, unknown, unknown, Array<unknown>]>; s: unknown }> }
    const firstItem = wire.rooms[0].w[0][3][0]
    expect(Array.isArray(firstItem) ? firstItem.length : 0).toBeLessThan(7)
    const decoded = decodeProjectFromUrlOrToken(hash)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    const item = decoded.project.rooms[0].walls[0].items[0]
    expect(item.endPanelLeft).toBeUndefined()
    expect(item.endPanelRight).toBeUndefined()
    expect(decoded.project.rooms[0].island?.backPanel).toBeUndefined()
  })

  it('round-trips endPanelLeft, endPanelRight, and backPanel through v2 and omits false flags', () => {
    let layout = islandKitchen()
    const wallItem = layout.walls[0].items.find((row) => row.sku === 'B24')
    const islandItem = layout.island?.items[0]
    expect(wallItem && islandItem).toBeTruthy()
    if (!wallItem || !islandItem || !layout.island) return
    layout = markEnds(layout, layout.walls[0].id, wallItem.id, true, true)
    layout = markEnds(layout, 'island', islandItem.id, true, false)
    layout = setIslandBackPanel(layout, true)

    const unmarked = islandKitchen()
    const markedHash = encodeProjectToHash(migrateLayoutToProject(layout))
    const unmarkedHash = encodeProjectToHash(migrateLayoutToProject(unmarked))
    expect(markedHash.length).toBeGreaterThan(unmarkedHash.length)

    const wire = inflateShare(markedHash) as {
      rooms: Array<{
        w: Array<[unknown, unknown, unknown, Array<[string, number, number, number, number, number, { el?: number; er?: number } | undefined]>]>
        s: [unknown, unknown, unknown, unknown, unknown, Array<[string, number, number, number, number, number, { el?: number; er?: number } | undefined]>, unknown, unknown, unknown]
      }>
    }
    const packedWall = wire.rooms[0].w[0][3].find((row) => row[0] === 'B24')
    expect(packedWall?.[6]).toEqual({ el: 1, er: 1 })
    const packedIslandItem = wire.rooms[0].s[5][0]
    expect(packedIslandItem[6]).toEqual({ el: 1 })
    expect(wire.rooms[0].s[8]).toBe(1)

    const decoded = decodeProjectFromUrlOrToken(markedHash)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    const room = decoded.project.rooms[0]
    const decodedWall = room.walls[0].items.find((row) => row.sku === 'B24')
    expect(decodedWall?.endPanelLeft).toBe(true)
    expect(decodedWall?.endPanelRight).toBe(true)
    expect(room.island?.items[0].endPanelLeft).toBe(true)
    expect(room.island?.items[0].endPanelRight).toBeUndefined()
    expect(room.island?.backPanel).toBe(true)

    const cleared = setIslandBackPanel(
      markEnds(layout, layout.walls[0].id, wallItem.id, false, false),
      false,
    )
    const clearedHash = encodeLayoutToHash(cleared)
    const clearedWire = inflateShare(clearedHash) as {
      w: Array<[unknown, unknown, unknown, Array<[string, ...unknown[]]>]>
      s: unknown[]
    }
    const clearedItem = clearedWire.w[0][3].find((row) => row[0] === 'B24')
    expect(clearedItem?.length).toBe(6)
    expect(clearedWire.s.length).toBeLessThan(9)
    const clearedDecoded = decodeLayoutFromUrlOrToken(clearedHash)
    expect(clearedDecoded.ok).toBe(true)
    if (!clearedDecoded.ok) return
    expect(clearedDecoded.layout.walls[0].items.find((row) => row.sku === 'B24')?.endPanelLeft).toBeUndefined()
    expect(clearedDecoded.layout.island?.backPanel).toBeUndefined()
  })

  it('keeps panel flags through localStorage save and load', () => {
    const memory = new Map<string, string>()
    const previous = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => { memory.set(key, value) },
        removeItem: (key: string) => { memory.delete(key) },
      },
    })
    let layout = islandKitchen()
    const wallItem = layout.walls[0].items.find((row) => row.sku === 'B24')
    expect(wallItem).toBeTruthy()
    if (!wallItem) return
    layout = markEnds(layout, layout.walls[0].id, wallItem.id, true, false)
    layout = setIslandBackPanel(layout, true)
    const project = migrateLayoutToProject(layout)
    saveProject(project)
    const loaded = loadProject(project.id)
    expect(loaded?.rooms[0].walls[0].items.find((row) => row.sku === 'B24')?.endPanelLeft).toBe(true)
    expect(loaded?.rooms[0].island?.backPanel).toBe(true)
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: previous })
  })

  it('rejects non-boolean panel flags', () => {
    const layout = islandKitchen()
    const badItem = {
      ...layout,
      walls: layout.walls.map((wall, index) =>
        index === 0
          ? { ...wall, items: wall.items.map((item, itemIndex) => (itemIndex === 0 ? { ...item, endPanelLeft: 'yes' } : item)) }
          : wall,
      ),
    }
    const checkedItem = validateLayout(badItem)
    expect(checkedItem.ok).toBe(false)

    const badIsland = { ...layout, island: layout.island ? { ...layout.island, backPanel: 1 } : null }
    const checkedIsland = validateLayout(badIsland)
    expect(checkedIsland.ok).toBe(false)
  })
})

describe('Darryl panel flags', () => {
  it('exposes end-panel and back-panel fields in schema, encode, and decode', () => {
    const schemaCli = spawnSync('npx', ['tsx', 'scripts/darryl-layout.ts', 'schema'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    })
    expect(schemaCli.status).toBe(0)
    const schema = JSON.parse(schemaCli.stdout) as {
      walls: Array<{ items: Array<PlacedItem> }>
      island: { backPanel?: boolean }
      _schema: { endPanels: string; backPanel: string }
    }
    expect(schema._schema.endPanels).toMatch(/endPanelLeft/)
    expect(schema._schema.backPanel).toMatch(/backPanel/)
    expect(schema.walls[0].items[0].endPanelLeft).toBe(true)
    expect(schema.walls[0].items[0].endPanelRight).toBe(true)
    expect(schema.island.backPanel).toBe(true)

    const example = darrylSchemaExample()
    const encoded = encodeDarrylLayout(example)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const decoded = decodeDarrylLayout(encoded.url)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.layout.walls[0].items[0].endPanelLeft).toBe(true)
    expect(decoded.layout.walls[0].items[0].endPanelRight).toBe(true)
    expect(decoded.layout.island?.backPanel).toBe(true)

    const dir = mkdtempSync(join(tmpdir(), 'darryl-panels-'))
    const layoutPath = join(dir, 'layout.json')
    const outPath = join(dir, 'decoded.json')
    let layout = islandKitchen()
    const wallItem = layout.walls[0].items.find((row) => row.sku === 'B24')
    const islandItem = layout.island?.items[0]
    expect(wallItem && islandItem).toBeTruthy()
    if (!wallItem || !islandItem) return
    layout = markEnds(layout, layout.walls[0].id, wallItem.id, false, true)
    layout = markEnds(layout, 'island', islandItem.id, true, true)
    layout = setIslandBackPanel(layout, true)
    writeFileSync(layoutPath, JSON.stringify(layout, null, 2))
    const encodeCli = spawnSync('npx', ['tsx', 'scripts/darryl-layout.ts', 'encode', layoutPath], {
      cwd: process.cwd(),
      encoding: 'utf8',
    })
    expect(encodeCli.status).toBe(0)
    const encodeJson = JSON.parse(encodeCli.stdout) as { url: string }
    const decodeCli = spawnSync(
      'npx',
      ['tsx', 'scripts/darryl-layout.ts', 'decode', encodeJson.url, '--out', outPath],
      { cwd: process.cwd(), encoding: 'utf8' },
    )
    expect(decodeCli.status).toBe(0)
    const roundTrip = JSON.parse(readFileSync(outPath, 'utf8')) as Layout
    expect(roundTrip.walls[0].items.find((row) => row.sku === 'B24')?.endPanelRight).toBe(true)
    expect(roundTrip.island?.items[0].endPanelLeft).toBe(true)
    expect(roundTrip.island?.items[0].endPanelRight).toBe(true)
    expect(roundTrip.island?.backPanel).toBe(true)
  })
})

describe('end panel and back panel geometry', () => {
  it('draws wall DEP marks on the start and end edges for every cardinal wall', () => {
    const roles: WallRole[] = ['north', 'west', 'east', 'south']
    for (const role of roles) {
      let layout = createLayoutFromPreset(role === 'south' ? 'galley' : role === 'east' ? 'u-shape' : 'l-shape')
      const wall = layout.walls.find((row) => row.role === role)
      expect(wall, role).toBeTruthy()
      if (!wall) continue
      layout = placeSku(layout, wall.id, 'B24', 'lower', 24)
      const placedWall = layout.walls.find((row) => row.id === wall.id)
      const item = placedWall?.items.find((row) => row.sku === 'B24')
      expect(placedWall && item).toBeTruthy()
      if (!placedWall || !item) continue
      layout = markEnds(layout, placedWall.id, item.id, true, true)
      const markedWall = layout.walls.find((row) => row.id === placedWall.id)!
      const marked = markedWall.items.find((row) => row.id === item.id)!
      const marks = wallEndPanelMarks(markedWall, marked)
      expect(marks.map((mark) => mark.side).sort()).toEqual(['left', 'right'])
      const left = marks.find((mark) => mark.side === 'left')!
      const right = marks.find((mark) => mark.side === 'right')!
      expect(Math.hypot(left.x2 - left.x1, left.y2 - left.y1)).toBeCloseTo(marked.depthIn, 5)
      expect(Math.hypot(right.x2 - right.x1, right.y2 - right.y1)).toBeCloseTo(marked.depthIn, 5)
      const startMid = { x: (left.x1 + left.x2) / 2, y: (left.y1 + left.y2) / 2 }
      const endMid = { x: (right.x1 + right.x2) / 2, y: (right.y1 + right.y2) / 2 }
      expect(Math.hypot(endMid.x - startMid.x, endMid.y - startMid.y)).toBeCloseTo(marked.widthIn, 5)
    }
  })

  it('draws wall DEP marks on an angled custom polygon wall', () => {
    let layout = createLayoutFromPreset('custom', 'Angled panel room')
    layout = applyPolygonToLayout(layout, POLYGON_STARTERS[2].vertices)
    const wall = layout.walls.find((row) => Math.abs(row.dirX) > 0.2 && Math.abs(row.dirY) > 0.2) ?? layout.walls[0]
    layout = placeSku(layout, wall.id, 'B18', 'lower', 6)
    const placed = layout.walls.find((row) => row.id === wall.id)!
    const item = placed.items.find((row) => row.sku === 'B18')!
    layout = markEnds(layout, placed.id, item.id, true, true)
    const markedWall = layout.walls.find((row) => row.id === placed.id)!
    const marked = markedWall.items.find((row) => row.id === item.id)!
    const marks = wallEndPanelMarks(markedWall, marked)
    expect(marks).toHaveLength(2)
    const bounds = planBounds(layout)
    for (const point of panelMarkPoints(layout)) {
      expect(point.x).toBeGreaterThanOrEqual(bounds.x)
      expect(point.x).toBeLessThanOrEqual(bounds.x + bounds.w)
      expect(point.y).toBeGreaterThanOrEqual(bounds.y)
      expect(point.y).toBeLessThanOrEqual(bounds.y + bounds.h)
    }
  })

  it('maps island DEP edges and the back panel for horizontal and vertical islands', () => {
    const rotations: IslandRotation[] = [0, 90, 180, 270]
    for (const rotation of rotations) {
      let layout = islandKitchen()
      layout = toggleIsland(layout, true)
      layout = rotateIsland(layout, rotation)
      const islandItem = layout.island!.items[0]
      layout = markEnds(layout, 'island', islandItem.id, true, true)
      layout = setIslandBackPanel(layout, true)
      const island = layout.island!
      const item = island.items[0]
      const marks = islandEndPanelMarks(island, item)
      expect(marks).toHaveLength(2)
      const rect = islandItemPlanRect(island, item.offsetIn, item.widthIn, Math.min(item.depthIn, island.depthIn))
      const left = marks.find((mark) => mark.side === 'left')!
      const right = marks.find((mark) => mark.side === 'right')!
      const vertical = rotation === 90 || rotation === 270
      if (vertical) {
        expect(left.y1).toBeCloseTo(rect.y, 5)
        expect(left.y2).toBeCloseTo(rect.y, 5)
        expect(right.y1).toBeCloseTo(rect.y + rect.h, 5)
      } else {
        expect(left.x1).toBeCloseTo(rect.x, 5)
        expect(left.x2).toBeCloseTo(rect.x, 5)
        expect(right.x1).toBeCloseTo(rect.x + rect.w, 5)
      }
      const back = islandBackPanelMark(island)
      expect(back).toBeTruthy()
      const box = islandPlanBox(island)
      if (rotation === 0) {
        expect(back!.y1).toBeCloseTo(box.y, 5)
        expect(back!.y2).toBeCloseTo(box.y, 5)
      } else if (rotation === 90) {
        expect(back!.x1).toBeCloseTo(box.x + box.w, 5)
      } else if (rotation === 180) {
        expect(back!.y1).toBeCloseTo(box.y + box.h, 5)
      } else {
        expect(back!.x1).toBeCloseTo(box.x, 5)
      }
      const bounds = planBounds(layout)
      for (const point of panelMarkPoints(layout)) {
        expect(point.x).toBeGreaterThanOrEqual(bounds.x - 0.01)
        expect(point.x).toBeLessThanOrEqual(bounds.x + bounds.w + 0.01)
        expect(point.y).toBeGreaterThanOrEqual(bounds.y - 0.01)
        expect(point.y).toBeLessThanOrEqual(bounds.y + bounds.h + 0.01)
      }
    }
  })

  it('mirrors elevation DEP sides on west and south walls and keeps tags inside the cabinet', () => {
    let layout = createLayoutFromPreset('galley')
    const south = layout.walls.find((wall) => wall.role === 'south')!
    layout = placeSku(layout, south.id, 'B24', 'lower', 12)
    const item = layout.walls.find((wall) => wall.id === south.id)!.items.find((row) => row.sku === 'B24')!
    layout = markEnds(layout, south.id, item.id, true, false)
    const markedWall = layout.walls.find((wall) => wall.id === south.id)!
    const marked = markedWall.items.find((row) => row.id === item.id)!
    expect(elevationEndPanelSides(markedWall, marked)).toEqual({ left: false, right: true })

    const north = createLayoutFromPreset('single-wall').walls[0]
    expect(elevationEndPanelSides(north, { ...marked, endPanelLeft: true, endPanelRight: false })).toEqual({
      left: true,
      right: false,
    })

    const tag = elevationDepTag(18, 40, 24, 160, 'left')
    expect(tag.x).toBeGreaterThanOrEqual(18)
    expect(tag.x + tag.w).toBeLessThanOrEqual(18 + 24)
    const rightTag = elevationDepTag(42, 40, 24, 160, 'right')
    expect(rightTag.x).toBeGreaterThanOrEqual(18)
    expect(rightTag.x + rightTag.w).toBeLessThanOrEqual(42)
  })
})
