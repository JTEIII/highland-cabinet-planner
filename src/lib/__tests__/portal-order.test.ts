import { describe, expect, it } from 'vitest'
import { buildProjectBom, orderListCsv, orderListTsv } from '../bom'
import { collectFillerCuts, consolidateFillerCuts, type FillerCut } from '../fillerConsolidation'
import { buildRoomOrder } from '../orderBom'
import { createLayoutFromPreset } from '../rooms'
import { formatPortalSku } from '../portalSku'
import { fillRemainingGap, placeCustomFiller, placeStandardFiller } from '../layout'
import { addRoomToProject, createProject, replaceActiveRoomLayout, setRoomUpperFinish } from '../project'
import { layoutHasWork } from '../storage'
import { decodeProjectFromUrlOrToken, encodeLayoutToHash, encodeProjectToHash } from '../shareLink'
import { createSampleLShape } from '../sample'
import { suggestTrimFromLayout } from '../trimCatalog'
import type { Finish, Layout, PlacedItem } from '../types'
import { validateLayout } from '../validateLayout'
import { darrylSchemaExample, decodeDarrylLayout, encodeDarrylLayout } from '../darryl'
import { placeSku } from '../layout'

function cut(partial: Partial<FillerCut> & Pick<FillerCut, 'widthIn' | 'heightIn'>): FillerCut {
  return {
    finish: 'Shaker White',
    roomId: 'room-1',
    roomName: 'Kitchen',
    wallName: 'Wall A',
    run: partial.heightIn === 96 ? 'lower' : 'upper',
    ...partial,
  }
}

function withUpper(layout: Layout, sku: string): Layout {
  return placeSku(layout, layout.walls[0].id, sku, 'upper', 0)
}

describe('portal SKUs', () => {
  it('prefixes flat-pack finishes and rewrites panel dimension hyphens', () => {
    expect(formatPortalSku('Shaker Luxe', 'B30')).toBe('S-LUX-B30')
    expect(formatPortalSku('Shaker Modern Slate', 'W2442')).toBe('S-MSL-W2442')
    expect(formatPortalSku('Shaker White', 'WF342')).toBe('S-WHS-WF342')
    expect(formatPortalSku('Shaker Grey', 'TK8')).toBe('S-GRY-TK8')
    expect(formatPortalSku('Onyx Black', 'SM8')).toBe('S-ONX-SM8')
    expect(formatPortalSku('Signature Blue', 'BM8')).toBe('S-BLU-BM8')
    expect(formatPortalSku('Nano White', 'B30')).toBe('N-WHT-B30')
    expect(formatPortalSku('Nano Green', 'B30')).toBe('N-GRN-B30')
    expect(formatPortalSku('Shaker Luxe', 'DEP24-34.5-1/4')).toBe('S-LUX-DEP24*34.5*1/4')
    expect(formatPortalSku('Shaker Luxe', 'DEP12-42-1/4')).toBe('S-LUX-DEP12*42*1/4')
    expect(formatPortalSku('Shaker Luxe', 'PNL24-96-1/4')).toBe('S-LUX-PNL24*96*1/4')
    expect(formatPortalSku('Shaker Luxe', 'REP3-96')).toBe('S-LUX-REP3*96')
    expect(formatPortalSku('Shaker White', 'TF1.5-96')).toBe('S-WHS-TF1.5*96')
    expect(formatPortalSku('Shaker White', 'TF3-96')).toBe('S-WHS-TF3*96')
    expect(formatPortalSku('Shaker White', 'TF6-96')).toBe('S-WHS-TF6*96')
    expect(formatPortalSku('Shaker Luxe', 'B30')).not.toContain('-AS')
  })
})

describe('filler consolidation', () => {
  it('packs the required kerf cases onto the fewest stock fillers', () => {
    const twoWide = consolidateFillerCuts([
      cut({ widthIn: 1.5, heightIn: 42 }),
      cut({ widthIn: 1.5, heightIn: 42, wallName: 'Wall B' }),
    ])
    expect(twoWide).toHaveLength(1)
    expect(twoWide[0].stockSku).toBe('WF642')

    const twoNarrow = consolidateFillerCuts([
      cut({ widthIn: 1, heightIn: 30 }),
      cut({ widthIn: 1, heightIn: 30, wallName: 'Wall B' }),
    ])
    expect(twoNarrow).toHaveLength(1)
    expect(twoNarrow[0].stockSku).toBe('WF330')

    const mixed = consolidateFillerCuts([
      cut({ widthIn: 4.5, heightIn: 42 }),
      cut({ widthIn: 1, heightIn: 42, wallName: 'Wall B' }),
    ])
    expect(mixed).toHaveLength(1)
    expect(mixed[0].stockSku).toBe('WF642')

    const eighths = consolidateFillerCuts([
      cut({ widthIn: 2.125, heightIn: 36 }),
      cut({ widthIn: 2.125, heightIn: 36, wallName: 'Wall B' }),
    ])
    expect(eighths).toHaveLength(1)
    expect(eighths[0].stockSku).toBe('WF636')
  })

  it('keeps different finishes and heights on separate stock pieces', () => {
    const packed = consolidateFillerCuts([
      cut({ widthIn: 1.5, heightIn: 42, finish: 'Shaker White' }),
      cut({ widthIn: 1.5, heightIn: 42, finish: 'Shaker Grey' }),
      cut({ widthIn: 1, heightIn: 30 }),
    ])
    expect(packed).toHaveLength(3)
  })

  it('records rip notes and room breakdown across rooms', () => {
    let project = createProject('Example House', 'Shaker White')
    const kitchen = project.rooms[0]
    const kitchenCut: PlacedItem = {
      id: 'cut-k',
      sku: 'CUT-WF342',
      run: 'upper',
      offsetIn: 0,
      widthIn: 1.5,
      heightIn: 42,
      depthIn: 0.75,
      cutWidthIn: 1.5,
      stockSku: 'WF342',
    }
    project = {
      ...project,
      rooms: [{ ...kitchen, name: 'Kitchen', walls: kitchen.walls.map((wall, index) => (index === 0 ? { ...wall, items: [kitchenCut] } : wall)) }],
    }
    project = addRoomToProject(project, 'laundry', 'Laundry Room', 'Shaker White')
    const laundry = project.rooms.find((room) => room.name === 'Laundry Room')!
    project = {
      ...project,
      rooms: project.rooms.map((room) => (
        room.id === laundry.id
          ? { ...room, walls: room.walls.map((wall, index) => (index === 0 ? { ...wall, items: [{ ...kitchenCut, id: 'cut-l' }] } : wall)) }
          : room
      )),
    }
    const row = buildProjectBom(project).find((entry) => entry.sku === 'WF642')
    expect(row?.qty).toBe(1)
    expect(row?.notes[0]).toContain('1.5"')
    expect(row?.notes[0]).toContain('Kitchen')
    expect(row?.notes[0]).toContain('Laundry Room')
    expect(row?.roomBreakdown).toMatch(/Kitchen \(1\)|Laundry Room \(1\)/)
    expect(row?.rooms.length).toBeGreaterThan(0)
  })

  it('keeps lower-run 30 inch base and vanity cuts on WF330 instead of TF3-96', () => {
    const baseCut = (id: string, offsetIn: number): PlacedItem => ({
      id,
      sku: 'CUT-WF330',
      run: 'lower',
      offsetIn,
      widthIn: 1,
      heightIn: 30,
      depthIn: 0.75,
      cutWidthIn: 1,
      stockSku: 'WF330',
    })

    for (const finish of ['Shaker Modern Slate', 'Shaker Luxe'] as const) {
      const layout = createLayoutFromPreset('bath-vanity', 'Vanity')
      layout.finish = finish
      layout.walls[0].items = [baseCut('cut-a', 0), baseCut('cut-b', 2)]
      const cuts = collectFillerCuts(layout)
      expect(cuts.every((entry) => entry.heightIn === 30 && entry.run === 'lower')).toBe(true)
      const packed = consolidateFillerCuts(cuts)
      expect(packed).toHaveLength(1)
      expect(packed[0].stockSku).toBe('WF330')
      const row = buildRoomOrder(layout).find((entry) => entry.sku === 'WF330')
      expect(row?.qty).toBe(1)
      expect(row?.portalSku).toBe(finish === 'Shaker Luxe' ? 'S-LUX-WF330' : 'S-MSL-WF330')
      expect(buildRoomOrder(layout).some((entry) => entry.sku === 'TF3-96' || entry.sku.startsWith('TF'))).toBe(false)
    }
  })

  it('still consolidates tall 96 inch fillers onto TF stock', () => {
    const tallCut = (id: string, widthIn: number, stockSku: string): PlacedItem => ({
      id,
      sku: `CUT-${stockSku}`,
      run: 'lower',
      offsetIn: 0,
      widthIn,
      heightIn: 96,
      depthIn: 0.75,
      cutWidthIn: widthIn,
      stockSku,
    })

    const narrow = createLayoutFromPreset('single-wall', 'Pantry')
    narrow.walls[0].items = [tallCut('tall-a', 1, 'TF3-96')]
    expect(collectFillerCuts(narrow)[0]?.heightIn).toBe(96)
    expect(buildRoomOrder(narrow).find((row) => row.sku.startsWith('TF'))?.sku).toBe('TF1.5-96')

    const paired = createLayoutFromPreset('single-wall', 'Pantry')
    paired.walls[0].items = [tallCut('tall-b', 1, 'TF3-96'), { ...tallCut('tall-c', 1, 'TF3-96'), offsetIn: 2 }]
    const pairedRow = buildRoomOrder(paired).find((row) => row.sku.startsWith('TF'))
    expect(pairedRow?.sku).toBe('TF3-96')
    expect(pairedRow?.qty).toBe(1)

    const wide = createLayoutFromPreset('single-wall', 'Pantry')
    wide.walls[0].items = [tallCut('tall-d', 4, 'TF6-96')]
    expect(buildRoomOrder(wide).find((row) => row.sku.startsWith('TF'))?.sku).toBe('TF6-96')
  })

  it('places lower-run UI fillers as 30 inch WF330 cuts and keeps explicit tall fillers on TF stock', () => {
    let layout = createLayoutFromPreset('single-wall', 'Kitchen')
    layout = { ...layout, walls: [{ ...layout.walls[0], lengthIn: 37.5 }] }
    layout = placeCustomFiller(layout, layout.walls[0].id, 1.5, 'lower')
    const cut = layout.walls[0].items[0]
    expect(cut.sku).toBe('CUT-WF330')
    expect(cut.stockSku).toBe('WF330')
    expect(cut.heightIn).toBe(30)

    layout = fillRemainingGap(layout, layout.walls[0].id, 'lower')
    expect(layout.walls[0].items.every((item) => item.stockSku !== 'TF1.5-96' && item.stockSku !== 'TF3-96')).toBe(true)

    layout = placeStandardFiller(layout, layout.walls[0].id, 'TF3-96', 'lower')
    const tall = layout.walls[0].items.find((item) => item.stockSku === 'TF3-96')
    expect(tall?.heightIn).toBe(96)
    expect(tall?.sku).toBe('TF3-96')
  })

  it('leaves a cut wider than 6 inches unconsolidated with a split note', () => {
    const packed = consolidateFillerCuts([
      cut({ widthIn: 7, heightIn: 30, stockSku: 'WF630' }),
      cut({ widthIn: 1, heightIn: 30, stockSku: 'WF330', wallName: 'Wall B' }),
    ])
    const oversized = packed.find((piece) => piece.note.includes('Exceeds 6"'))
    expect(oversized?.cuts).toHaveLength(1)
    expect(oversized?.cuts[0].widthIn).toBe(7)
    expect(oversized?.stockWidthIn).toBe(7)
    expect(packed.some((piece) => piece.stockSku === 'WF330' && piece.cuts.every((entry) => entry.widthIn <= 6))).toBe(true)
  })
})

describe('two-tone rooms and trim', () => {
  it('orders uppers with upperFinish and lowers with finish', () => {
    let project = createProject('Example House', 'Shaker White')
    project = setRoomUpperFinish(project, project.rooms[0].id, 'Shaker Grey')
    const room = withUpper({ ...project.rooms[0], name: 'Kitchen' }, 'W2442')
    const withBase = placeSku(room, room.walls[0].id, 'B30', 'lower', 0)
    project = { ...project, rooms: [withBase] }
    const rows = buildProjectBom(project)
    expect(rows.find((row) => row.sku === 'W2442')?.finish).toBe('Shaker Grey')
    expect(rows.find((row) => row.sku === 'W2442')?.portalSku).toBe('S-GRY-W2442')
    expect(rows.find((row) => row.sku === 'B30')?.finish).toBe('Shaker White')
    expect(rows.find((row) => row.sku === 'B30')?.portalSku).toBe('S-WHS-B30')
  })

  it('round-trips upperFinish and trim through v1 and v2 share links', () => {
    const layout = createSampleLShape()
    layout.upperFinish = 'Shaker Grey'
    layout.trim = [{ id: 'trim-1', sku: 'TK8', qty: 2, finish: 'Shaker White', note: 'Base toe kick' }]
    const checked = validateLayout(layout)
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.layout.upperFinish).toBe('Shaker Grey')
    expect(checked.layout.trim?.[0].sku).toBe('TK8')

    const v1 = decodeProjectFromUrlOrToken(encodeLayoutToHash(checked.layout))
    expect(v1.ok).toBe(true)
    if (!v1.ok) return
    expect(v1.project.rooms[0].upperFinish).toBe('Shaker Grey')
    expect(v1.project.rooms[0].trim?.[0]).toMatchObject({ sku: 'TK8', qty: 2, finish: 'Shaker White' })

    let project = createProject('Example House', 'Shaker White')
    project = { ...project, rooms: [checked.layout], activeRoomId: checked.layout.id }
    const v2 = decodeProjectFromUrlOrToken(encodeProjectToHash(project))
    expect(v2.ok).toBe(true)
    if (!v2.ok) return
    expect(v2.project.rooms[0].upperFinish).toBe('Shaker Grey')
    expect(v2.project.rooms[0].trim?.[0].qty).toBe(2)

    const encoded = encodeDarrylLayout(checked.layout)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const decoded = decodeDarrylLayout(encoded.url)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.layout.upperFinish).toBe('Shaker Grey')
    expect(decoded.layout.trim?.[0].sku).toBe('TK8')
    expect(decoded.partsList.some((row) => row.sku === 'TK8' && row.portalSku === 'S-WHS-TK8')).toBe(true)
  })

  it('rejects trim SKUs that are not catalog panels or moulding', () => {
    const layout = createSampleLShape()
    const bad = validateLayout({
      ...layout,
      trim: [{ id: 'trim-bad', sku: 'B30', qty: 1, finish: 'Shaker White' }],
    })
    expect(bad.ok).toBe(false)
  })

  it('includes trim in the portal CSV and suggests toe kick from the sample kitchen', () => {
    const layout = createSampleLShape()
    layout.trim = [{ id: 'trim-1', sku: 'DEP24-34.5-1/4', qty: 2, finish: 'Shaker Luxe' as Finish }]
    const project = { ...createProject('Example House'), rooms: [layout], activeRoomId: layout.id, name: 'Example House' }
    const csv = orderListCsv('room', project, layout).csv
    expect(csv).toContain('S-LUX-DEP24*34.5*1/4')
    expect(csv).toContain('DEP24-34.5-1/4')
    expect(orderListTsv('house', project, layout)).toContain('Portal SKU')
    const suggested = suggestTrimFromLayout(layout)
    expect(suggested.some((row) => row.sku === 'TK8' && row.qty >= 1)).toBe(true)
  })

  it('keeps the schema example shareable with upper finish and trim', () => {
    const encoded = encodeDarrylLayout(darrylSchemaExample())
    expect(encoded.ok).toBe(true)
  })

  it('preserves upperFinish and trim when the active room shape changes', () => {
    let project = createProject('Example House', 'Shaker White')
    const roomId = project.activeRoomId
    project = setRoomUpperFinish(project, roomId, 'Shaker Grey')
    project = {
      ...project,
      rooms: project.rooms.map((room) => (
        room.id === roomId
          ? { ...room, trim: [{ id: 'trim-1', sku: 'TK8', qty: 2, finish: 'Shaker White' }] }
          : room
      )),
    }
    expect(layoutHasWork(project.rooms[0])).toBe(true)
    const next = createLayoutFromPreset('u-shape', 'Replacement')
    const replaced = replaceActiveRoomLayout(project, next)
    expect(replaced.rooms[0].preset).toBe('u-shape')
    expect(replaced.rooms[0].upperFinish).toBe('Shaker Grey')
    expect(replaced.rooms[0].trim?.[0]).toMatchObject({ sku: 'TK8', qty: 2 })
    expect(replaced.rooms[0].id).toBe(roomId)
  })
})
