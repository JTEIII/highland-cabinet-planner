import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { darrylSchemaExample, decodeDarrylLayout, encodeDarrylLayout } from '../darryl'
import {
  computeWalkways,
  islandAsWall,
  islandItemPlanRect,
  islandPlanBox,
  islandRotation,
} from '../geometry'
import { createLayoutFromPreset, rotateIsland, setIslandPosition, setIslandSize, setWallLength, toggleIsland } from '../rooms'
import { decodeLayoutFromUrlOrToken, encodeLayoutToHash } from '../shareLink'
import type { Island, IslandRotation, Layout } from '../types'
import { validateLayout } from '../validateLayout'

function islandAt(rotationDeg: IslandRotation = 0): Island {
  return {
    enabled: true,
    name: 'Island',
    xIn: 20,
    yIn: 30,
    widthIn: 84,
    depthIn: 36,
    rotationDeg,
    items: [],
  }
}

function threeWallKitchen(rotationDeg: IslandRotation): Layout {
  let layout = createLayoutFromPreset('u-shape', 'Three wall kitchen')
  const north = layout.walls.find((wall) => wall.role === 'north')!
  const east = layout.walls.find((wall) => wall.role === 'east')!
  const west = layout.walls.find((wall) => wall.role === 'west')!
  layout = setWallLength(layout, north.id, 109)
  layout = setWallLength(layout, east.id, 166)
  layout = setWallLength(layout, west.id, 72)
  layout = toggleIsland(layout, true)
  layout = setIslandSize(layout, 84, 36)
  layout = rotateIsland(layout, rotationDeg)
  layout = setIslandPosition(layout, 36, 40)
  return layout
}

function encodeWire(wire: unknown): string {
  const compressed = deflateSync(strToU8(JSON.stringify(wire)), { level: 9 })
  return `v1.${Buffer.from(compressed).toString('base64url')}`
}

describe('island orientation geometry', () => {
  it('computes plan boxes, wall poses, and item rects for all 4 rotations', () => {
    const expected = {
      0: { w: 84, h: 36, dirX: 1, dirY: 0, inwardX: 0, inwardY: -1, originX: 20, originY: 66, item: { x: 32, y: 42, w: 24, h: 24 } },
      90: { w: 36, h: 84, dirX: 0, dirY: 1, inwardX: 1, inwardY: 0, originX: 20, originY: 30, item: { x: 20, y: 42, w: 24, h: 24 } },
      180: { w: 84, h: 36, dirX: 1, dirY: 0, inwardX: 0, inwardY: 1, originX: 20, originY: 30, item: { x: 32, y: 30, w: 24, h: 24 } },
      270: { w: 36, h: 84, dirX: 0, dirY: 1, inwardX: -1, inwardY: 0, originX: 56, originY: 30, item: { x: 32, y: 42, w: 24, h: 24 } },
    } as const

    for (const rotation of [0, 90, 180, 270] as const) {
      const island = islandAt(rotation)
      const box = islandPlanBox(island)
      const wall = islandAsWall(island)
      const rect = islandItemPlanRect(island, 12, 24, 24)
      expect(islandRotation({ ...island, rotationDeg: undefined })).toBe(0)
      expect(box).toMatchObject({ x: 20, y: 30, w: expected[rotation].w, h: expected[rotation].h, rotationDeg: rotation })
      expect(wall.dirX).toBe(expected[rotation].dirX)
      expect(wall.dirY).toBe(expected[rotation].dirY)
      expect(wall.inwardX).toBe(expected[rotation].inwardX)
      expect(wall.inwardY).toBe(expected[rotation].inwardY)
      expect(wall.originX).toBe(expected[rotation].originX)
      expect(wall.originY).toBe(expected[rotation].originY)
      expect(wall.lengthIn).toBe(84)
      expect(rect).toEqual(expected[rotation].item)
    }
  })

  it('cycles rotation while keeping the island center and clamping to the origin', () => {
    let layout = toggleIsland(createLayoutFromPreset('kitchen-island'), true)
    layout = setIslandSize(layout, 84, 36)
    layout = setIslandPosition(layout, 20, 30)
    const start = islandPlanBox(layout.island!)
    const cx = start.x + start.w / 2
    const cy = start.y + start.h / 2

    layout = rotateIsland(layout)
    expect(layout.island?.rotationDeg).toBe(90)
    const turned = islandPlanBox(layout.island!)
    expect(turned.w).toBe(36)
    expect(turned.h).toBe(84)
    expect(turned.x + turned.w / 2).toBeCloseTo(cx)
    expect(turned.y + turned.h / 2).toBeCloseTo(cy)

    layout = rotateIsland(layout, 180)
    expect(layout.island?.rotationDeg).toBe(180)
    layout = rotateIsland(layout, 270)
    expect(layout.island?.rotationDeg).toBe(270)
    layout = rotateIsland(layout)
    expect(layout.island?.rotationDeg ?? 0).toBe(0)

    layout = setIslandPosition(layout, 2, 2)
    layout = rotateIsland(layout, 90)
    expect(layout.island!.xIn).toBeGreaterThanOrEqual(0)
    expect(layout.island!.yIn).toBeGreaterThanOrEqual(0)

    const sized = setIslandSize(layout, 72, 30)
    expect(sized.island?.xIn).toBe(layout.island?.xIn)
    expect(sized.island?.yIn).toBe(layout.island?.yIn)
    expect(sized.island?.rotationDeg).toBe(90)
  })

  it('keeps a manually placed island X/Y when a wall length changes', () => {
    let layout = createLayoutFromPreset('kitchen-island', 'Island kitchen')
    layout = setIslandPosition(layout, 40, 50)
    layout = rotateIsland(layout, 90)
    const placed = { xIn: layout.island!.xIn, yIn: layout.island!.yIn }
    const north = layout.walls.find((wall) => wall.role === 'north')!
    layout = setWallLength(layout, north.id, 156)
    expect(layout.island?.xIn).toBe(placed.xIn)
    expect(layout.island?.yIn).toBe(placed.yIn)
    expect(layout.island?.rotationDeg).toBe(90)
  })

  it('keeps positive island clearances on a 3-wall kitchen with a vertical 84 by 36 island', () => {
    for (const rotation of [90, 270] as const) {
      const layout = threeWallKitchen(rotation)
      const walks = computeWalkways(layout).filter((walk) => walk.label.startsWith('Island'))
      expect(walks.length).toBeGreaterThan(0)
      expect(walks.every((walk) => walk.clearanceIn > 0)).toBe(true)
      const box = islandPlanBox(layout.island!)
      expect(box.w).toBe(36)
      expect(box.h).toBe(84)
      const wallWalk = computeWalkways(layout).find((walk) => walk.label.includes('Wall A') && walk.label.includes('Wall C'))
      expect(wallWalk).toBeTruthy()
      if (!wallWalk) return
      const crossesIsland =
        Math.min(wallWalk.x1, wallWalk.x2) < box.x + box.w &&
        Math.max(wallWalk.x1, wallWalk.x2) > box.x &&
        Math.min(wallWalk.y1, wallWalk.y2) < box.y + box.h &&
        Math.max(wallWalk.y1, wallWalk.y2) > box.y
      expect(crossesIsland).toBe(false)
    }
  })
})

describe('island rotation share links and validation', () => {
  it('round-trips 90, 180, and 270 degree islands and still decodes a 7-tuple island', () => {
    for (const rotation of [90, 180, 270] as const) {
      const layout = threeWallKitchen(rotation)
      const decoded = decodeLayoutFromUrlOrToken(encodeLayoutToHash(layout))
      expect(decoded.ok).toBe(true)
      if (!decoded.ok) return
      expect(decoded.layout.island?.rotationDeg).toBe(rotation)
      expect(decoded.layout.island?.widthIn).toBe(84)
      expect(decoded.layout.island?.depthIn).toBe(36)
      expect(decoded.layout.island?.xIn).toBe(layout.island?.xIn)
      expect(decoded.layout.island?.yIn).toBe(layout.island?.yIn)
    }

    const legacy = encodeWire({
      v: 1,
      i: 'layout-legacy-island',
      n: 'Legacy island',
      f: 'Shaker White',
      p: 'kitchen-island',
      r: [96, 36, 34.5, 1.5, 18, 42, 4.5],
      w: [['Wall A', 144, 'north', [], []], ['Wall B', 120, 'west', [], []]],
      s: ['Island', 48, 72, 72, 36, [], 1],
    })
    const decodedLegacy = decodeLayoutFromUrlOrToken(legacy)
    expect(decodedLegacy.ok).toBe(true)
    if (!decodedLegacy.ok) return
    expect(decodedLegacy.layout.island?.enabled).toBe(true)
    expect(decodedLegacy.layout.island?.widthIn).toBe(72)
    expect(decodedLegacy.layout.island?.rotationDeg ?? 0).toBe(0)
    expect(decodedLegacy.layout.island?.xIn).toBe(48)
    expect(decodedLegacy.layout.island?.yIn).toBe(72)
  })

  it('rejects an invalid island rotation', () => {
    const layout = threeWallKitchen(90)
    const bad = {
      ...layout,
      island: { ...layout.island!, rotationDeg: 45 },
    }
    const checked = validateLayout(bad)
    expect(checked.ok).toBe(false)
    if (checked.ok) return
    expect(checked.issues.some((issue) => issue.code === 'INVALID_SCHEMA' && issue.message.includes('rotation'))).toBe(true)
  })

  it('preserves island rotation through Darryl encode and decode', () => {
    let layout = createLayoutFromPreset('single-wall', 'Rotated island kitchen')
    layout = toggleIsland(layout, true)
    layout = setIslandSize(layout, 72, 36)
    layout = rotateIsland(layout, 270)
    layout = setIslandPosition(layout, 42, 66)
    const encoded = encodeDarrylLayout(layout)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const decoded = decodeDarrylLayout(encoded.url)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.layout.island?.rotationDeg).toBe(270)

    const schema = darrylSchemaExample()
    expect(schema.island?.rotationDeg).toBe(90)
    const schemaEncoded = encodeDarrylLayout(schema)
    expect(schemaEncoded.ok).toBe(true)
    if (!schemaEncoded.ok) return
    expect(schemaEncoded.warnings.filter((message) => message.includes('tight under'))).toEqual([])

    const dir = mkdtempSync(join(tmpdir(), 'darryl-island-'))
    const layoutPath = join(dir, 'layout.json')
    const outPath = join(dir, 'decoded.json')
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
    const written = JSON.parse(readFileSync(outPath, 'utf8')) as Layout
    expect(written.island?.rotationDeg).toBe(270)
  })
})
