import { applianceBom, buildBom, buildProjectBom, buildRoomBom } from './bom'
import { APPLIANCE_CODES, getSku } from './catalog'
import { collectWarnings } from './collisions'
import { newId } from './ids'
import { dropClosingVertex, polygonValidationError, wallsFormClosedLoop, wallsFromPolygon } from './polygon'
import { activeRoom, migrateLayoutToProject } from './project'
import { DEFAULT_ROOM, layoutWallGeometry } from './rooms'
import { createSampleLShape } from './sample'
import {
  buildProjectShareUrl,
  buildShareUrl,
  decodeProjectFromUrlOrToken,
  DEFAULT_SHARE_BASE_URL,
  extractLayoutToken,
} from './shareLink'
import type { DoorHinge, DoorSwing, HouseProject, Island, Layout, LayoutWarning, PlanVertex, Wall } from './types'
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

function asVertex(value: unknown): PlanVertex | null {
  if (Array.isArray(value) && value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
    return { x: value[0], y: value[1] }
  }
  if (isRecord(value) && typeof value.x === 'number' && typeof value.y === 'number') {
    return { x: value.x, y: value.y }
  }
  return null
}

function asSwing(value: unknown): DoorSwing | undefined {
  if (value === 'none' || value === 'in' || value === 'out') return value
  if (value === 'is' || value === 'ie') return 'in'
  if (value === 'os' || value === 'oe') return 'out'
  return undefined
}

function asHinge(value: unknown, swingCode?: unknown): DoorHinge | undefined {
  if (value === 'start' || value === 'end') return value
  if (value === 'left') return 'start'
  if (value === 'right') return 'end'
  if (swingCode === 'ie' || swingCode === 'oe') return 'end'
  if (swingCode === 'is' || swingCode === 'os') return 'start'
  return undefined
}

function normalizeOpening(raw: unknown, index: number): unknown {
  if (!isRecord(raw)) return raw
  const swing = asSwing(raw.swing)
  const hinge = asHinge(raw.hinge, raw.swing)
  const opening: Record<string, unknown> = {
    ...raw,
    id: typeof raw.id === 'string' && raw.id ? raw.id : `open-${index + 1}`,
    kind: raw.kind === 'door' || raw.kind === 1 ? 'door' : raw.kind === 'window' || raw.kind === 0 ? 'window' : raw.kind,
    heightIn: typeof raw.heightIn === 'number' ? raw.heightIn : raw.kind === 'window' ? 36 : 80,
    sillIn: typeof raw.sillIn === 'number' ? raw.sillIn : 0,
  }
  if (swing) opening.swing = swing
  if (hinge) opening.hinge = hinge
  return opening
}

function normalizeItem(raw: unknown, index: number): unknown {
  if (!isRecord(raw)) return raw
  return {
    ...raw,
    id: typeof raw.id === 'string' && raw.id ? raw.id : `item-${index + 1}`,
    run: raw.run === 'upper' || raw.run === 1 ? 'upper' : 'lower',
  }
}

function unitFromDelta(dx: number, dy: number): { dirX: number; dirY: number; lengthIn: number } {
  const lengthIn = Math.hypot(dx, dy)
  if (lengthIn < 1e-9) return { dirX: 1, dirY: 0, lengthIn: 0 }
  return { dirX: dx / lengthIn, dirY: dy / lengthIn, lengthIn }
}

function poseFromWallInput(raw: Record<string, unknown>): Partial<Wall> | null {
  const start = asVertex(raw.start)
  const end = asVertex(raw.end)
  if (start && end) {
    const unit = unitFromDelta(end.x - start.x, end.y - start.y)
    return {
      originX: start.x,
      originY: start.y,
      dirX: unit.dirX,
      dirY: unit.dirY,
      lengthIn: typeof raw.lengthIn === 'number' ? raw.lengthIn : unit.lengthIn,
    }
  }
  if (
    typeof raw.originX === 'number' &&
    typeof raw.originY === 'number' &&
    typeof raw.dirX === 'number' &&
    typeof raw.dirY === 'number'
  ) {
    const unit = unitFromDelta(raw.dirX, raw.dirY)
    return {
      originX: raw.originX,
      originY: raw.originY,
      dirX: unit.dirX,
      dirY: unit.dirY,
      ...(typeof raw.inwardX === 'number' ? { inwardX: raw.inwardX } : {}),
      ...(typeof raw.inwardY === 'number' ? { inwardY: raw.inwardY } : {}),
    }
  }
  return null
}

function normalizeWall(raw: unknown, index: number): Record<string, unknown> {
  const wall = isRecord(raw) ? raw : {}
  const pose = poseFromWallInput(wall)
  const items = Array.isArray(wall.items) ? wall.items.map((item, itemIndex) => normalizeItem(item, itemIndex)) : []
  const openings = Array.isArray(wall.openings) ? wall.openings.map((opening, openingIndex) => normalizeOpening(opening, openingIndex)) : []
  return {
    id: typeof wall.id === 'string' && wall.id ? wall.id : `wall-${index + 1}`,
    name: typeof wall.name === 'string' && wall.name.trim() ? wall.name : `Wall ${String.fromCharCode(65 + index)}`,
    lengthIn: typeof wall.lengthIn === 'number' ? wall.lengthIn : pose?.lengthIn ?? 120,
    role: typeof wall.role === 'string' ? wall.role : 'free',
    originX: pose?.originX ?? (typeof wall.originX === 'number' ? wall.originX : 0),
    originY: pose?.originY ?? (typeof wall.originY === 'number' ? wall.originY : 0),
    dirX: pose?.dirX ?? (typeof wall.dirX === 'number' ? wall.dirX : 1),
    dirY: pose?.dirY ?? (typeof wall.dirY === 'number' ? wall.dirY : 0),
    inwardX: pose?.inwardX ?? (typeof wall.inwardX === 'number' ? wall.inwardX : 0),
    inwardY: pose?.inwardY ?? (typeof wall.inwardY === 'number' ? wall.inwardY : 1),
    items,
    openings,
  }
}

function polygonFromInput(raw: unknown): PlanVertex[] | null {
  if (!Array.isArray(raw)) return null
  const vertices = raw.map(asVertex)
  if (vertices.some((vertex) => !vertex)) return null
  return dropClosingVertex(vertices as PlanVertex[])
}

function applyClosedLoopInward(walls: Record<string, unknown>[]): Record<string, unknown>[] {
  const asWalls = walls as unknown as Wall[]
  const vertices = asWalls.map((wall) => ({ x: wall.originX, y: wall.originY }))
  if (polygonValidationError(vertices)) return walls
  const rebuilt = wallsFromPolygon(vertices, asWalls)
  return rebuilt.map((wall, index) => ({
    ...walls[index],
    ...wall,
    items: walls[index].items,
    openings: walls[index].openings,
    name: walls[index].name,
    id: walls[index].id,
  }))
}

export function normalizeDarrylLayout(input: unknown): unknown {
  if (!isRecord(input)) return input
  const polygon = polygonFromInput(input.polygon)
  const sourceWalls = Array.isArray(input.walls) ? input.walls.map((wall, index) => normalizeWall(wall, index)) : []
  let walls = sourceWalls
  if (polygon && !polygonValidationError(polygon)) {
    const built = wallsFromPolygon(polygon, sourceWalls as unknown as Wall[])
    walls = built.map((wall, index) => ({
      ...wall,
      name: sourceWalls[index]?.name ?? wall.name,
      items: sourceWalls[index]?.items ?? [],
      openings: sourceWalls[index]?.openings ?? [],
      id: typeof sourceWalls[index]?.id === 'string' ? sourceWalls[index].id : wall.id,
    }))
  } else if (walls.length >= 3 && walls.every((wall) => wall.role === 'free' || wall.role === undefined)) {
    walls = applyClosedLoopInward(walls)
  }
  const island = (input.island === undefined ? null : input.island) as Island | null
  const typedWalls = walls as unknown as Wall[]
  const preserveFreePoses = Boolean(polygon && !polygonValidationError(polygon)) || wallsFormClosedLoop(typedWalls)
  const geo = layoutWallGeometry(typedWalls, island, { preserveFreePoses })
  return {
    version: 1,
    id: typeof input.id === 'string' && input.id ? input.id : newId('layout'),
    name: typeof input.name === 'string' ? input.name : 'Custom Room',
    finish: typeof input.finish === 'string' ? input.finish : 'Shaker White',
    ...(typeof input.upperFinish === 'string' ? { upperFinish: input.upperFinish } : {}),
    preset: typeof input.preset === 'string' ? input.preset : 'custom',
    room: isRecord(input.room) ? { ...DEFAULT_ROOM, ...input.room } : { ...DEFAULT_ROOM },
    walls: geo.walls,
    island: geo.island,
    ...(Array.isArray(input.trim) ? { trim: input.trim } : {}),
    ...(polygon && !polygonValidationError(polygon) ? { polygon } : {}),
  }
}

export function normalizeDarrylInput(input: unknown): unknown {
  if (!isRecord(input)) return input
  if (looksLikeProject(input)) {
    const rooms = Array.isArray(input.rooms) ? input.rooms.map((room) => normalizeDarrylLayout(room)) : []
    return { ...input, rooms }
  }
  if (input.polygon !== undefined || (Array.isArray(input.walls) && input.walls.some((wall) => isRecord(wall) && (wall.start !== undefined || wall.end !== undefined)))) {
    return normalizeDarrylLayout(input)
  }
  if (Array.isArray(input.walls)) {
    return {
      ...input,
      walls: input.walls.map((wall) => {
        if (!isRecord(wall)) return wall
        return {
          ...wall,
          openings: Array.isArray(wall.openings) ? wall.openings.map((opening, openingIndex) => normalizeOpening(opening, openingIndex)) : wall.openings,
        }
      }),
    }
  }
  return input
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
  const normalized = normalizeDarrylInput(input)
  if (looksLikeProject(normalized) && isRecord(normalized)) {
    const checked = validateProject(projectFromDarrylInput(normalized))
    if (!checked.ok) {
      return {
        ok: false,
        error: checked.issues[0]?.message ?? 'Project failed validation',
        details: checked.issues.map((row: LayoutIssue) => row.message),
      }
    }
    return encodeValidatedProject(checked.project, baseUrl)
  }

  const checked = validateLayout(normalized)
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

export function darrylSchemaNotes(): Record<string, unknown> {
  return {
    polygon: 'Optional ordered corners [{ x, y }, ...] or [[x, y], ...] in inches. 3 to 12 vertices, clockwise or counter-clockwise. wallsFromPolygon computes origin, length, direction, and inward normals so cabinets face into the room.',
    walls: 'Each wall may use role north/west/east/south/free. Custom walls may set originX, originY, dirX, dirY, inwardX, inwardY, or start: [x, y] and end: [x, y]. Closed free-wall loops keep those poses instead of stacking as strips.',
    openings: 'Door openings accept swing: none | in | out and hinge: start | end (left/right aliases). Compact share codes are is, ie, os, oe. Omit swing for cased openings and older layouts.',
    endPanels: 'Placed wall and island cabinets accept optional endPanelLeft and endPanelRight booleans. Left is the cabinet start edge (smaller offset); right is the end edge (offset + width). Omit false flags.',
    backPanel: 'Islands accept optional backPanel: true for a finished back panel on the edge opposite the cabinet fronts. Omit the flag when there is no back panel.',
    share: 'Wire walls append [originX, originY, dirX, dirY, inwardX, inwardY] only for custom polygon or angled walls. Wire openings append is|ie|os|oe only when a door swings. Item extras use el/er only when an end panel is on. Island tuples append rotation and 1 only when needed, including backPanel.',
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
      items: wall.items.map((item, itemIndex) => ({
        ...item,
        id: `item-${wallIndex + 1}-${itemIndex + 1}`,
        ...(wallIndex === 0 && itemIndex === 0 ? { endPanelLeft: true, endPanelRight: true } : {}),
      })),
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
      backPanel: true,
      items: [],
    },
  }
}
