import { applianceBom, buildBom, buildProjectBom, buildRoomBom } from './bom'
import { APPLIANCE_CODES, getSku } from './catalog'
import { collectWarnings } from './collisions'
import { activeRoom, migrateLayoutToProject } from './project'
import { DEFAULT_ROOM } from './rooms'
import { createSampleLShape } from './sample'
import {
  buildProjectShareUrl,
  buildShareUrl,
  decodeProjectFromUrlOrToken,
  DEFAULT_SHARE_BASE_URL,
  extractLayoutToken,
} from './shareLink'
import type { HouseProject, Layout, LayoutWarning } from './types'
import { layoutSkuCodes, validateLayout, validateProject, type LayoutIssue } from './validateLayout'

export interface DarrylWallSummary {
  name: string
  lengthIn: number
  itemCount: number
  openingCount: number
}

export interface DarrylRoomSummary {
  id: string
  name: string
  finish: string
  upperFinish?: string
  preset: string
  wallSummary: DarrylWallSummary[]
}

export interface DarrylEncodeSuccess {
  ok: true
  url: string
  urlLength: number
  warnings: string[]
  wallSummary: DarrylWallSummary[]
  skuCount: number
  applianceCount: number
  roomCount?: number
  activeRoomId?: string
  activeRoomName?: string
  rooms?: DarrylRoomSummary[]
}

export interface DarrylDecodeSuccess {
  ok: true
  projectName: string
  roomType: string
  shape: string
  walls: { name: string; lengthIn: number; role: string }[]
  warnings: string[]
  partsList: { sku: string; qty: number; description: string; finish?: string; rooms?: string; portalSku?: string }[]
  appliances: { sku: string; qty: number; description: string }[]
  layout: Layout
  project?: HouseProject
  version: 1 | 2
  activeRoomId?: string
  activeRoomName?: string
  rooms?: DarrylRoomSummary[]
}

export interface DarrylFailure {
  ok: false
  error: string
  details?: string[]
}

export type DarrylEncodeResult = DarrylEncodeSuccess | DarrylFailure
export type DarrylDecodeResult = DarrylDecodeSuccess | DarrylFailure

function warningMessages(warnings: LayoutWarning[]): string[] {
  return warnings.filter((row) => row.severity !== 'info').map((row) => row.message)
}

function collisionErrors(warnings: LayoutWarning[]): string[] {
  return warnings.filter((row) => row.severity === 'error').map((row) => row.message)
}

function wallSummaryOf(layout: Layout): DarrylWallSummary[] {
  return layout.walls.map((wall) => ({
    name: wall.name,
    lengthIn: wall.lengthIn,
    itemCount: wall.items.length,
    openingCount: wall.openings.length,
  }))
}

function roomSummaries(project: HouseProject): DarrylRoomSummary[] {
  return project.rooms.map((room) => ({
    id: room.id,
    name: room.name,
    finish: room.finish,
    ...(room.upperFinish ? { upperFinish: room.upperFinish } : {}),
    preset: room.preset,
    wallSummary: wallSummaryOf(room),
  }))
}

function countAppliances(layout: Layout): number {
  const codes = new Set<string>(APPLIANCE_CODES)
  let count = 0
  const tally = (sku: string) => {
    if (codes.has(sku) || getSku(sku)?.isAppliance) count += 1
  }
  for (const wall of layout.walls) for (const item of wall.items) tally(item.sku)
  if (layout.island?.enabled) for (const item of layout.island.items) tally(item.sku)
  return count
}

function highlandSkuCount(layout: Layout): number {
  return layoutSkuCodes(layout).filter((sku) => {
    const item = getSku(sku)
    return Boolean(item && !item.isSynthetic)
  }).length
}

function shapeOf(layout: Layout): string {
  if (layout.island?.enabled) return 'island'
  return layout.preset
}

function roomTypeOf(layout: Layout): string {
  if (layout.preset === 'bath-vanity') return 'bath'
  if (layout.preset === 'laundry') return 'laundry'
  if (layout.preset === 'hallway') return 'hallway'
  if (layout.preset === 'bar-area') return 'bar'
  if (layout.preset === 'custom') return 'custom'
  return 'kitchen'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function looksLikeProject(input: unknown): boolean {
  if (!isRecord(input)) return false
  if (input.version === 2) return true
  return Array.isArray(input.rooms) && !Array.isArray(input.walls)
}

function projectFromDarrylInput(input: Record<string, unknown>): unknown {
  if (input.version === 2) return input
  const rooms = Array.isArray(input.rooms) ? input.rooms : []
  const finish = typeof input.finish === 'string' ? input.finish : typeof input.defaultFinish === 'string' ? input.defaultFinish : 'Shaker White'
  const normalizedRooms = rooms.map((room, index) => {
    if (!isRecord(room)) return room
      return {
      ...room,
      version: 1,
      finish: typeof room.finish === 'string' ? room.finish : finish,
      name: typeof room.name === 'string' ? room.name : `Room ${index + 1}`,
      island: room.island === undefined ? null : room.island,
    }
  })
  const firstId = isRecord(normalizedRooms[0]) && typeof normalizedRooms[0].id === 'string' ? normalizedRooms[0].id : 'room-1'
  return {
    version: 2,
    id: typeof input.id === 'string' && input.id ? input.id : 'project-darryl',
    name: typeof input.name === 'string' ? input.name : 'House Project',
    defaultFinish: finish,
    rooms: normalizedRooms,
    activeRoomId: typeof input.activeRoomId === 'string' ? input.activeRoomId : firstId,
  }
}

function encodeValidatedProject(project: HouseProject, baseUrl: string): DarrylEncodeResult {
  const warnings = project.rooms.flatMap((room) => collectWarnings(room).map((warning) => ({ room, warning })))
  const errors = warnings.filter((row) => row.warning.severity === 'error').map((row) => `${row.room.name}: ${row.warning.message}`)
  if (errors.length > 0) {
    return { ok: false, error: 'Layout failed collision, clearance, or bounds checks', details: errors }
  }
  const url = buildProjectShareUrl(project, baseUrl)
  const layout = activeRoom(project)
  return {
    ok: true,
    url,
    urlLength: url.length,
    warnings: warnings.filter((row) => row.warning.severity !== 'info').map((row) => `${row.room.name}: ${row.warning.message}`),
    wallSummary: wallSummaryOf(layout),
    skuCount: project.rooms.reduce((sum, room) => sum + highlandSkuCount(room), 0),
    applianceCount: project.rooms.reduce((sum, room) => sum + countAppliances(room), 0),
    roomCount: project.rooms.length,
    activeRoomId: layout.id,
    activeRoomName: layout.name,
    rooms: roomSummaries(project),
  }
}

export function encodeDarrylLayout(input: unknown, baseUrl: string = DEFAULT_SHARE_BASE_URL): DarrylEncodeResult {
  if (looksLikeProject(input) && isRecord(input)) {
    const checked = validateProject(projectFromDarrylInput(input))
    if (!checked.ok) {
      return {
        ok: false,
        error: checked.issues[0]?.message ?? 'Project failed validation',
        details: checked.issues.map((row: LayoutIssue) => row.message),
      }
    }
    return encodeValidatedProject(checked.project, baseUrl)
  }

  const checked = validateLayout(input)
  if (!checked.ok) {
    return {
      ok: false,
      error: checked.issues[0]?.message ?? 'Layout failed validation',
      details: checked.issues.map((row: LayoutIssue) => row.message),
    }
  }
  const warnings = collectWarnings(checked.layout)
  const errors = collisionErrors(warnings)
  if (errors.length > 0) {
    return { ok: false, error: 'Layout failed collision, clearance, or bounds checks', details: errors }
  }
  const url = buildShareUrl(checked.layout, baseUrl)
  return {
    ok: true,
    url,
    urlLength: url.length,
    warnings: warningMessages(warnings),
    wallSummary: wallSummaryOf(checked.layout),
    skuCount: highlandSkuCount(checked.layout),
    applianceCount: countAppliances(checked.layout),
  }
}

export function decodeDarrylLayout(input: string): DarrylDecodeResult {
  const decoded = decodeProjectFromUrlOrToken(input)
  if (!decoded.ok) {
    return { ok: false, error: decoded.error.message, details: decoded.error.details }
  }
  const project = decoded.project
  const layout = activeRoom(project)
  const warnings = project.rooms.flatMap((room) => collectWarnings(room))
  const token = extractLayoutToken(input)
  const multi = Boolean(token?.startsWith('v2.'))
  if (multi) {
    const bom = buildProjectBom(project)
    return {
      ok: true,
      projectName: project.name,
      roomType: 'house',
      shape: 'multi-room',
      walls: layout.walls.map((wall) => ({ name: wall.name, lengthIn: wall.lengthIn, role: wall.role })),
      warnings: warningMessages(warnings),
      partsList: bom.map((row) => ({ sku: row.sku, qty: row.qty, description: row.description, finish: row.finish, rooms: row.roomBreakdown, portalSku: row.portalSku })),
      appliances: project.rooms.flatMap((room) => applianceBom(buildBom(room)).map((row) => ({ sku: row.sku, qty: row.qty, description: row.description }))),
      layout,
      project,
      version: 2,
      activeRoomId: layout.id,
      activeRoomName: layout.name,
      rooms: roomSummaries(project),
    }
  }
  const bom = buildBom(layout)
  const order = buildRoomBom(layout)
  return {
    ok: true,
    projectName: layout.name,
    roomType: roomTypeOf(layout),
    shape: shapeOf(layout),
    walls: layout.walls.map((wall) => ({ name: wall.name, lengthIn: wall.lengthIn, role: wall.role })),
    warnings: warningMessages(warnings),
    partsList: order.map((row) => ({ sku: row.sku, qty: row.qty, description: row.description, finish: row.finish, portalSku: row.portalSku })),
    appliances: applianceBom(bom).map((row) => ({ sku: row.sku, qty: row.qty, description: row.description })),
    layout,
    project: migrateLayoutToProject(layout),
    version: 1,
  }
}

export function darrylSchemaExample(): Layout {
  const sample = createSampleLShape()
  return {
    ...sample,
    id: 'layout-example-l-shape',
    name: 'Example L-Shape Kitchen',
    upperFinish: 'Shaker Grey',
    trim: [{ id: 'trim-1', sku: 'TK8', qty: 2, finish: 'Shaker White', note: 'Base toe kick' }],
    walls: sample.walls.map((wall, wallIndex) => ({
      ...wall,
      id: `wall-${wallIndex + 1}`,
      items: wall.items.map((item, itemIndex) => ({ ...item, id: `item-${wallIndex + 1}-${itemIndex + 1}` })),
      openings: wall.openings.map((opening, openingIndex) => ({ ...opening, id: `open-${wallIndex + 1}-${openingIndex + 1}` })),
    })),
    room: { ...DEFAULT_ROOM, ...sample.room },
    island: {
      enabled: true,
      name: 'Island',
      xIn: 72,
      yIn: 68,
      widthIn: 84,
      depthIn: 36,
      rotationDeg: 90,
      items: [],
    },
  }
}
