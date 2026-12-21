import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync, strToU8 } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildProjectBom, orderListCsv, projectBomToCsv } from '../bom'
import { decodeDarrylLayout, encodeDarrylLayout } from '../darryl'
import { placeSku } from '../layout'
import {
  addRoomToProject,
  createProject,
  migrateLayoutToProject,
  removeRoomFromProject,
  renameRoomInProject,
  replaceActiveRoomLayout,
  setActiveRoom,
} from '../project'
import { createLayoutFromPreset, renameWall, setWallLength } from '../rooms'
import { decodeLayoutFromUrlOrToken, decodeProjectFromUrlOrToken, encodeLayoutToHash, encodeProjectToHash } from '../shareLink'
import { importProjectJson, loadActiveProject, loadProject, saveProject } from '../storage'
import type { Layout } from '../types'

function withCabinet(layout: Layout, sku: string, run: 'lower' | 'upper' = 'lower'): Layout {
  return placeSku(layout, layout.walls[0].id, sku, run, 0)
}

describe('house project rooms', () => {
  it('adds laundry, hallway, bar, and custom rooms with the requested defaults', () => {
    let project = createProject('Example House')
    project = addRoomToProject(project, 'laundry')
    project = addRoomToProject(project, 'hallway')
    project = addRoomToProject(project, 'bar-area')
    project = addRoomToProject(project, 'custom')
    project = addRoomToProject(project, 'laundry')

    expect(project.rooms.map((room) => room.name)).toEqual([
      'Kitchen',
      'Laundry Room',
      'Hallway',
      'Bar Area',
      'Custom Room',
      'Laundry Room 2',
    ])
    expect(project.rooms.find((room) => room.preset === 'laundry')?.walls[0].lengthIn).toBe(96)
    expect(project.rooms.find((room) => room.preset === 'hallway')?.walls[0].lengthIn).toBe(72)
    expect(project.rooms.find((room) => room.preset === 'bar-area')?.walls[0].lengthIn).toBe(96)
    expect(project.rooms.find((room) => room.preset === 'custom')?.walls[0].lengthIn).toBe(120)
    expect(project.rooms.every((room) => room.room.ceilingHeightIn === 96)).toBe(true)
    expect(project.rooms.filter((room) => room.preset !== 'bath-vanity').every((room) => room.room.upperHeightIn === 42)).toBe(true)
  })

  it('replaces only the active room shape and keeps the other rooms plus room metadata', () => {
    let project = createProject('Example House', 'Shaker White')
    const kitchenId = project.activeRoomId
    project = addRoomToProject(project, 'laundry', 'Laundry, Upstairs', 'Signature Blue')
    const laundry = project.rooms.find((room) => room.name === 'Laundry, Upstairs')!
    project = setActiveRoom(project, kitchenId)
    project = {
      ...project,
      rooms: project.rooms.map((room) => (room.id === kitchenId ? { ...room, name: 'Main Kitchen', finish: 'Shaker Grey' } : room)),
    }

    const nextShape = createLayoutFromPreset('l-shape', 'Replacement kitchen')
    nextShape.finish = 'Onyx Black'
    const replaced = replaceActiveRoomLayout(project, nextShape)

    expect(replaced.rooms).toHaveLength(2)
    expect(replaced.activeRoomId).toBe(kitchenId)
    const kitchen = replaced.rooms.find((room) => room.id === kitchenId)
    expect(kitchen?.name).toBe('Main Kitchen')
    expect(kitchen?.finish).toBe('Shaker Grey')
    expect(kitchen?.preset).toBe('l-shape')
    expect(replaced.rooms.find((room) => room.id === laundry.id)).toEqual(laundry)
  })

  it('renames rooms, keeps the last room, and migrates a v1 layout', () => {
    let project = createProject('Example House')
    project = addRoomToProject(project, 'hallway', 'Hallway')
    const hallwayId = project.activeRoomId
    project = renameRoomInProject(project, hallwayId, 'Upstairs Hall')
    expect(project.rooms.find((room) => room.id === hallwayId)?.name).toBe('Upstairs Hall')

    const only = createProject()
    expect(removeRoomFromProject(only, only.activeRoomId).rooms).toHaveLength(1)

    project = removeRoomFromProject(project, hallwayId)
    expect(project.rooms.some((room) => room.id === hallwayId)).toBe(false)
    expect(project.rooms.length).toBe(1)

    const layout = createLayoutFromPreset('l-shape', 'Saved kitchen')
    const migrated = migrateLayoutToProject(layout)
    expect(migrated.version).toBe(2)
    expect(migrated.rooms).toHaveLength(1)
    expect(migrated.rooms[0].name).toBe('Saved kitchen')
    expect(migrated.activeRoomId).toBe(layout.id)
    expect(importProjectJson(JSON.stringify(layout)).rooms[0].preset).toBe('l-shape')
  })

  it('keeps opposite bath walls synced after a wall rename', () => {
    let layout = createLayoutFromPreset('bath-vanity', 'Hall bath')
    const wet = layout.walls.find((wall) => wall.role === 'north')!
    layout = renameWall(layout, wet.id, 'Vanity Wall')
    layout = setWallLength(layout, wet.id, 108)
    expect(layout.walls.find((wall) => wall.role === 'north')?.lengthIn).toBe(108)
    expect(layout.walls.find((wall) => wall.role === 'south')?.lengthIn).toBe(108)
  })
})

describe('whole-house order list', () => {
  it('sums matching finish and SKU rows and keeps different finishes apart', () => {
    let project = createProject('Example House', 'Shaker White')
    project = {
      ...project,
      rooms: [{ ...withCabinet(project.rooms[0], 'B30'), name: 'Kitchen', finish: 'Shaker White' }],
    }
    project = addRoomToProject(project, 'laundry', 'Laundry Room', 'Shaker White')
    project = {
      ...project,
      rooms: project.rooms.map((room) => (room.name === 'Laundry Room' ? withCabinet(room, 'B30') : room)),
    }
    project = addRoomToProject(project, 'bath-vanity', 'Bath Vanity', 'Signature Blue')
    const bath = project.rooms.find((room) => room.name === 'Bath Vanity')!
    project = {
      ...project,
      rooms: project.rooms.map((room) => (room.id === bath.id ? withCabinet({ ...room, finish: 'Signature Blue' }, 'B30') : room)),
    }

    const rows = buildProjectBom(project)
    const white = rows.find((row) => row.sku === 'B30' && row.finish === 'Shaker White')
    const blue = rows.find((row) => row.sku === 'B30' && row.finish === 'Signature Blue')
    expect(white?.qty).toBe(2)
    expect(white?.roomBreakdown).toBe('Kitchen (1), Laundry Room (1)')
    expect(blue?.qty).toBe(1)
    expect(blue?.rooms).toEqual(['Bath Vanity'])
    expect(projectBomToCsv(rows).split('\n')[0]).toBe('Finish,Portal SKU,Catalog SKU,Qty,Category,Description,Width,Height,Depth,Rooms,Notes')
  })

  it('keeps room names that contain a comma in the whole-house breakdown', () => {
    let project = createProject('Example House', 'Shaker White')
    project = {
      ...project,
      rooms: [{ ...withCabinet(project.rooms[0], 'B30'), name: 'Kitchen', finish: 'Shaker White' }],
    }
    project = addRoomToProject(project, 'laundry', 'Laundry, Upstairs', 'Shaker White')
    project = {
      ...project,
      rooms: project.rooms.map((room) => (room.name === 'Laundry, Upstairs' ? withCabinet(room, 'B30') : room)),
    }

    const row = buildProjectBom(project).find((entry) => entry.sku === 'B30')
    expect(row?.qty).toBe(2)
    expect(row?.rooms).toEqual(['Kitchen', 'Laundry, Upstairs'])
    expect(row?.roomBreakdown).toBe('Kitchen (1), Laundry, Upstairs (1)')
    expect(row?.roomBreakdown).not.toBe('Kitchen (1), Upstairs (1)')
  })

  it('exports CSV for Current Room Only and Whole House with scoped filenames', () => {
    let project = createProject('Example House', 'Shaker White')
    project = {
      ...project,
      rooms: [{ ...withCabinet(project.rooms[0], 'B30'), name: 'Kitchen', finish: 'Shaker White' }],
    }
    project = addRoomToProject(project, 'laundry', 'Laundry Room', 'Shaker White')
    const laundry = project.rooms.find((room) => room.name === 'Laundry Room')!
    project = {
      ...project,
      rooms: project.rooms.map((room) => (room.id === laundry.id ? withCabinet(room, 'B24') : room)),
      activeRoomId: laundry.id,
    }
    const room = project.rooms.find((entry) => entry.id === laundry.id)!

    const current = orderListCsv('room', project, room)
    expect(current.filename).toBe('Example House-Laundry Room-current-room-bom.csv')
    expect(orderListCsv('room', { ...project, name: room.name }, room).filename).toBe('Laundry Room-current-room-bom.csv')
    expect(current.csv.split('\n')[0]).toBe('Finish,Portal SKU,Catalog SKU,Qty,Category,Description,Width,Height,Depth,Rooms,Notes')
    expect(current.csv).toContain('B24')
    expect(current.csv).not.toContain('B30')

    const house = orderListCsv('house', project, room)
    expect(house.filename).toBe('Example House-whole-house-bom.csv')
    expect(house.csv.split('\n')[0]).toBe('Finish,Portal SKU,Catalog SKU,Qty,Category,Description,Width,Height,Depth,Rooms,Notes')
    expect(house.csv).toContain('B24')
    expect(house.csv).toContain('B30')
  })
})

describe('v2 share links and Darryl house projects', () => {
  it('round-trips a multi-room project and still opens v1 links', () => {
    let project = createProject('Example House')
    project = addRoomToProject(project, 'laundry', 'Laundry Room', 'Signature Blue')
    project = {
      ...project,
      rooms: project.rooms.map((room) => (room.name === 'Laundry Room' ? withCabinet(room, 'B24') : withCabinet(room, 'B30'))),
    }
    const hash = encodeProjectToHash(project)
    expect(hash.startsWith('#layout=v2.')).toBe(true)
    const decoded = decodeProjectFromUrlOrToken(hash)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.project.rooms.map((room) => room.name)).toEqual(['Kitchen', 'Laundry Room'])
    expect(decoded.project.rooms[1].finish).toBe('Signature Blue')
    expect(decoded.project.rooms[1].walls[0].items[0].sku).toBe('B24')

    const v1 = encodeLayoutToHash(createLayoutFromPreset('single-wall', 'Legacy kitchen'))
    const legacy = decodeLayoutFromUrlOrToken(v1)
    expect(legacy.ok).toBe(true)
    if (!legacy.ok) return
    expect(legacy.layout.name).toBe('Legacy kitchen')
    const migrated = decodeProjectFromUrlOrToken(v1)
    expect(migrated.ok).toBe(true)
    if (!migrated.ok) return
    expect(migrated.project.rooms).toHaveLength(1)
  })

  it('rejects a share link with too many rooms', () => {
    let project = createProject()
    for (let i = 0; i < 12; i++) project = addRoomToProject(project, 'custom', `Room ${i + 2}`)
    expect(project.rooms.length).toBe(12)
    const tooMany = {
      v: 2,
      i: project.id,
      n: project.name,
      f: project.defaultFinish,
      a: project.activeRoomId,
      rooms: Array.from({ length: 13 }, () => ({
        v: 1,
        i: 'layout-x',
        n: 'Room',
        f: 'Shaker White',
        p: 'custom',
        r: [96, 36, 34.5, 1.5, 18, 42, 4.5],
        w: [['Wall A', 120, 'north', [], []]],
        s: null,
      })),
    }
    const token = `v2.${Buffer.from(deflateSync(strToU8(JSON.stringify(tooMany)), { level: 9 })).toString('base64url')}`
    const decoded = decodeProjectFromUrlOrToken(token)
    expect(decoded.ok).toBe(false)
    if (decoded.ok) return
    expect(decoded.error.code).toBe('LIMIT_EXCEEDED')
  })

  it('rejects duplicate room ids and oversized project or room names on v2 decode', () => {
    const roomWire = {
      v: 1,
      i: 'room-shared',
      n: 'Kitchen',
      f: 'Shaker White',
      p: 'custom',
      r: [96, 36, 34.5, 1.5, 18, 42, 4.5],
      w: [['Wall A', 120, 'north', [], []]],
      s: null,
    }
    const encodeWire = (wire: unknown) =>
      `v2.${Buffer.from(deflateSync(strToU8(JSON.stringify(wire)), { level: 9 })).toString('base64url')}`

    const duplicate = decodeProjectFromUrlOrToken(encodeWire({
      v: 2,
      i: 'project-dup',
      n: 'Example House',
      f: 'Shaker White',
      a: 'room-shared',
      rooms: [roomWire, { ...roomWire, n: 'Laundry Room' }],
    }))
    expect(duplicate.ok).toBe(false)
    if (duplicate.ok) return
    expect(duplicate.error.message).toMatch(/duplicate room ids/)

    const longName = 'N'.repeat(121)
    const oversizedProject = decodeProjectFromUrlOrToken(encodeWire({
      v: 2,
      i: 'project-long',
      n: longName,
      f: 'Shaker White',
      a: 'room-1',
      rooms: [{ ...roomWire, i: 'room-1' }],
    }))
    expect(oversizedProject.ok).toBe(false)
    if (oversizedProject.ok) return
    expect(oversizedProject.error.message).toMatch(/cannot exceed 120 characters/)

    const oversizedRoom = decodeProjectFromUrlOrToken(encodeWire({
      v: 2,
      i: 'project-room-long',
      n: 'Example House',
      f: 'Shaker White',
      a: 'room-1',
      rooms: [{ ...roomWire, i: 'room-1', n: longName }],
    }))
    expect(oversizedRoom.ok).toBe(false)
    if (oversizedRoom.ok) return
    expect(oversizedRoom.error.message).toMatch(/cannot exceed 120 characters/)
  })

  it('encodes single-room and multi-room Darryl JSON, including schema', () => {
    const schema = spawnSync('npx', ['tsx', 'scripts/darryl-layout.ts', 'schema'], { cwd: process.cwd(), encoding: 'utf8' })
    expect(schema.status).toBe(0)
    const schemaPath = join(mkdtempSync(join(tmpdir(), 'darryl-schema-')), 'schema.json')
    writeFileSync(schemaPath, schema.stdout)
    const schemaEncode = spawnSync('npx', ['tsx', 'scripts/darryl-layout.ts', 'encode', schemaPath], { cwd: process.cwd(), encoding: 'utf8' })
    expect(schemaEncode.status).toBe(0)
    const schemaJson = JSON.parse(schemaEncode.stdout) as { ok: boolean; warnings: string[] }
    expect(schemaJson.ok).toBe(true)
    expect(schemaJson.warnings).toEqual([])

    let kitchen = createLayoutFromPreset('single-wall', 'Kitchen')
    kitchen = withCabinet(kitchen, 'B30')
    let laundry = createLayoutFromPreset('laundry', 'Laundry Room')
    laundry = { ...laundry, finish: 'Signature Blue' }
    laundry = withCabinet(laundry, 'B24')
    const house = {
      name: 'Example House',
      finish: 'Shaker White',
      rooms: [kitchen, laundry],
    }
    const encoded = encodeDarrylLayout(house)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    expect(encoded.url).toContain('#layout=v2.')
    expect(encoded.roomCount).toBe(2)
    expect(encoded.activeRoomId).toBe(kitchen.id)
    expect(encoded.activeRoomName).toBe('Kitchen')
    expect(encoded.rooms?.map((room) => room.name)).toEqual(['Kitchen', 'Laundry Room'])
    expect(encoded.rooms?.[0].wallSummary[0]?.itemCount).toBe(1)
    expect(encoded.rooms?.[1].wallSummary[0]?.itemCount).toBe(1)

    const decoded = decodeDarrylLayout(encoded.url)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.version).toBe(2)
    expect(decoded.activeRoomId).toBe(decoded.project?.activeRoomId)
    expect(decoded.activeRoomName).toBe('Kitchen')
    expect(decoded.rooms?.[1].wallSummary[0]?.name).toBeTruthy()
    expect(decoded.project?.rooms.map((room) => room.name)).toEqual(['Kitchen', 'Laundry Room'])

    const single = encodeDarrylLayout(kitchen)
    expect(single.ok).toBe(true)
    if (!single.ok) return
    expect(single.url).toContain('#layout=v1.')
    const singleDecoded = decodeDarrylLayout(single.url)
    expect(singleDecoded.ok).toBe(true)
    if (!singleDecoded.ok) return
    expect(singleDecoded.layout.name).toBe('Kitchen')

    const dir = mkdtempSync(join(tmpdir(), 'darryl-house-'))
    const housePath = join(dir, 'house.json')
    const outPath = join(dir, 'decoded.json')
    writeFileSync(housePath, JSON.stringify(house, null, 2))
    const encodeCli = spawnSync('npx', ['tsx', 'scripts/darryl-layout.ts', 'encode', housePath], { cwd: process.cwd(), encoding: 'utf8' })
    expect(encodeCli.status).toBe(0)
    const encodeJson = JSON.parse(encodeCli.stdout) as {
      ok: boolean
      url: string
      activeRoomId: string
      activeRoomName: string
      rooms: { name: string; wallSummary: { name: string; itemCount: number }[] }[]
    }
    expect(encodeJson.activeRoomName).toBe('Kitchen')
    expect(encodeJson.activeRoomId).toBeTruthy()
    expect(encodeJson.rooms.map((room) => room.name)).toEqual(['Kitchen', 'Laundry Room'])
    expect(encodeJson.rooms[0].wallSummary[0].itemCount).toBe(1)
    const decodeCli = spawnSync('npx', ['tsx', 'scripts/darryl-layout.ts', 'decode', encodeJson.url, '--out', outPath], {
      cwd: process.cwd(),
      encoding: 'utf8',
    })
    expect(decodeCli.status).toBe(0)
    const decodeJson = JSON.parse(decodeCli.stdout) as {
      activeRoomId: string
      activeRoomName: string
      rooms: { name: string; wallSummary: { itemCount: number }[] }[]
    }
    expect(decodeJson.activeRoomName).toBe('Kitchen')
    expect(decodeJson.rooms[1].wallSummary[0].itemCount).toBe(1)
    const written = JSON.parse(readFileSync(outPath, 'utf8')) as { version: number; rooms: Layout[] }
    expect(written.version).toBe(2)
    expect(written.rooms).toHaveLength(2)
  })
})

describe('local saved names longer than 120 characters', () => {
  const memory = new Map<string, string>()

  beforeEach(() => {
    memory.clear()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => { memory.set(key, value) },
        removeItem: (key: string) => { memory.delete(key) },
      },
    })
  })

  afterEach(() => {
    memory.clear()
  })

  it('loads a saved project with 125-char names truncated to 120, while a share link with a 125-char name is rejected', () => {
    const longName = 'N'.repeat(125)
    const truncated = 'N'.repeat(120)
    let project = createProject('Example House')
    project = {
      ...project,
      name: longName,
      rooms: project.rooms.map((room) => ({
        ...room,
        name: longName,
        walls: room.walls.map((wall, index) => (index === 0 ? { ...wall, name: longName } : wall)),
      })),
    }

    localStorage.setItem(`highland-project-v2:${project.id}`, JSON.stringify(project))
    localStorage.setItem('highland-project-active-v2', project.id)

    const loaded = loadActiveProject()
    expect(loaded).not.toBeNull()
    expect(loaded?.name).toBe(truncated)
    expect(loaded?.rooms[0].name).toBe(truncated)
    expect(loaded?.rooms[0].walls[0].name).toBe(truncated)
    expect(loadProject(project.id)?.name).toBe(truncated)

    saveProject(project)
    expect(loadProject(project.id)?.rooms[0].walls[0].name).toBe(truncated)
    expect(importProjectJson(JSON.stringify(project)).name).toBe(truncated)

    const token = `v2.${Buffer.from(deflateSync(strToU8(JSON.stringify({
      v: 2,
      i: 'project-long-share',
      n: longName,
      f: 'Shaker White',
      a: 'room-1',
      rooms: [{
        v: 1,
        i: 'room-1',
        n: 'Kitchen',
        f: 'Shaker White',
        p: 'custom',
        r: [96, 36, 34.5, 1.5, 18, 42, 4.5],
        w: [['Wall A', 120, 'north', [], []]],
        s: null,
      }],
    })), { level: 9 })).toString('base64url')}`
    const decoded = decodeProjectFromUrlOrToken(token)
    expect(decoded.ok).toBe(false)
    if (decoded.ok) return
    expect(decoded.error.message).toMatch(/cannot exceed 120 characters/)
  })
})
