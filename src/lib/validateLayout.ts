import { APPLIANCE_CODES, BATH_FIXTURE_CODES, CATALOG_SKU_COUNT, HIGHLAND_CATALOG, getSku } from './catalog'
import { isTrimCatalogSku, MAX_TRIM_ITEMS, MAX_TRIM_NOTE_CHARS, MAX_TRIM_QTY } from './trimCatalog'
import { polygonValidationError } from './polygon'
import { FINISHES, type Finish, type HouseProject, type Island, type Layout, type Opening, type PlanVertex, type PlacedItem, type RoomPresetId, type TrimItem, type UpperHeight, type Wall } from './types'
import { MAX_PROJECT_ROOMS } from './project'

export const MAX_SHARE_TEXT_CHARS = 120

export interface LayoutIssue {
  code: 'INVALID_SCHEMA' | 'UNKNOWN_SKU' | 'INVALID_DIMENSIONS'
  message: string
  path?: string
}

export type ValidateLayoutResult =
  | { ok: true; layout: Layout }
  | { ok: false; issues: LayoutIssue[] }

const PRESETS: ReadonlySet<string> = new Set([
  'single-wall',
  'l-shape',
  'u-shape',
  'galley',
  'kitchen-island',
  'bath-vanity',
  'laundry',
  'hallway',
  'bar-area',
  'custom',
])

const WALL_ROLES: ReadonlySet<string> = new Set(['north', 'west', 'east', 'south', 'free'])
const RUNS: ReadonlySet<string> = new Set(['lower', 'upper'])
const HIGHLAND_CODES = new Set(HIGHLAND_CATALOG.map((item) => item.code))
const APPLIANCE_SET = new Set<string>(APPLIANCE_CODES)
const BATH_FIXTURE_SET = new Set<string>(BATH_FIXTURE_CODES)

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function countPlacedItems(input: Record<string, unknown>): number {
  let count = 0
  if (Array.isArray(input.walls)) {
    for (const wall of input.walls) {
      if (isRecord(wall) && Array.isArray(wall.items)) count += wall.items.length
    }
  }
  if (isRecord(input.island) && Array.isArray(input.island.items)) count += input.island.items.length
  return count
}

function countOpenings(input: Record<string, unknown>): number {
  let count = 0
  if (Array.isArray(input.walls)) {
    for (const wall of input.walls) {
      if (isRecord(wall) && Array.isArray(wall.openings)) count += wall.openings.length
    }
  }
  return count
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function issue(code: LayoutIssue['code'], message: string, path?: string): LayoutIssue {
  return path ? { code, message, path } : { code, message }
}

function knownPlaceableSku(code: string): boolean {
  if (HIGHLAND_CODES.has(code) || APPLIANCE_SET.has(code) || BATH_FIXTURE_SET.has(code)) return true
  if (code.startsWith('CUT-')) {
    const stock = code.slice(4)
    return HIGHLAND_CODES.has(stock)
  }
  return false
}

function checkSku(code: unknown, path: string, issues: LayoutIssue[]): code is string {
  if (typeof code !== 'string' || !code) {
    issues.push(issue('INVALID_SCHEMA', `Missing SKU at ${path}`, path))
    return false
  }
  if (!knownPlaceableSku(code) || !getSku(code)) {
    issues.push(issue('UNKNOWN_SKU', `Unknown SKU "${code}" is not in the Highland 205-SKU catalog, appliance list, or bath fixture list`, path))
    return false
  }
  return true
}

function checkPositive(value: unknown, path: string, issues: LayoutIssue[], label: string): value is number {
  if (!isFiniteNumber(value) || value <= 0) {
    issues.push(issue('INVALID_DIMENSIONS', `${label} must be a positive number`, path))
    return false
  }
  return true
}

function checkFinite(value: unknown, path: string, issues: LayoutIssue[], label: string): value is number {
  if (!isFiniteNumber(value)) {
    issues.push(issue('INVALID_DIMENSIONS', `${label} must be a finite number`, path))
    return false
  }
  return true
}

function checkIslandCoord(value: unknown, path: string, issues: LayoutIssue[], label: string): value is number {
  if (!isFiniteNumber(value) || value < 0 || value > 2000) {
    issues.push(issue('INVALID_DIMENSIONS', `${label} must be between 0 and 2000 inches`, path))
    return false
  }
  return true
}

function validateItem(raw: unknown, path: string, issues: LayoutIssue[]): PlacedItem | null {
  if (!isRecord(raw)) {
    issues.push(issue('INVALID_SCHEMA', `Item at ${path} must be an object`, path))
    return null
  }
  const skuOk = checkSku(raw.sku, `${path}.sku`, issues)
  if (typeof raw.id !== 'string' || !raw.id) issues.push(issue('INVALID_SCHEMA', `Item at ${path} is missing id`, `${path}.id`))
  if (typeof raw.run !== 'string' || !RUNS.has(raw.run)) {
    issues.push(issue('INVALID_SCHEMA', `Item at ${path} has an invalid run`, `${path}.run`))
  }
  if (!isFiniteNumber(raw.offsetIn) || raw.offsetIn < 0) {
    issues.push(issue('INVALID_DIMENSIONS', 'Item offset must be zero or a positive number', `${path}.offsetIn`))
  }
  const widthOk = checkPositive(raw.widthIn, `${path}.widthIn`, issues, 'Item width')
  checkPositive(raw.heightIn, `${path}.heightIn`, issues, 'Item height')
  checkPositive(raw.depthIn, `${path}.depthIn`, issues, 'Item depth')

  if (raw.stockSku !== undefined) checkSku(raw.stockSku, `${path}.stockSku`, issues)
  if (raw.cutWidthIn !== undefined) checkPositive(raw.cutWidthIn, `${path}.cutWidthIn`, issues, 'Cut width')
  if (raw.hand !== undefined && raw.hand !== 'L' && raw.hand !== 'R') {
    issues.push(issue('INVALID_SCHEMA', `Item at ${path} has an invalid hand`, `${path}.hand`))
  }
  if (raw.label !== undefined && typeof raw.label !== 'string') {
    issues.push(issue('INVALID_SCHEMA', `Item at ${path} has an invalid label`, `${path}.label`))
  }
  if (raw.endPanelLeft !== undefined && typeof raw.endPanelLeft !== 'boolean') {
    issues.push(issue('INVALID_SCHEMA', `Item at ${path} has an invalid left end panel flag`, `${path}.endPanelLeft`))
  }
  if (raw.endPanelRight !== undefined && typeof raw.endPanelRight !== 'boolean') {
    issues.push(issue('INVALID_SCHEMA', `Item at ${path} has an invalid right end panel flag`, `${path}.endPanelRight`))
  }

  if (skuOk && widthOk) {
    const sku = raw.sku as string
    const catalog = getSku(sku)
    const cut = sku.startsWith('CUT-') || raw.cutWidthIn !== undefined || catalog?.isFiller || catalog?.isPanel
    if (catalog?.widthIn != null && !cut && Math.abs((raw.widthIn as number) - catalog.widthIn) > 0.05) {
      issues.push(
        issue(
          'INVALID_DIMENSIONS',
          `${sku} width ${raw.widthIn}" does not match catalog width ${catalog.widthIn}"`,
          `${path}.widthIn`,
        ),
      )
    }
  }

  if (issues.some((row) => row.path === path || row.path?.startsWith(`${path}.`))) return null
  return raw as unknown as PlacedItem
}

function validateOpening(raw: unknown, path: string, wallLength: number | null, issues: LayoutIssue[]): Opening | null {
  if (!isRecord(raw)) {
    issues.push(issue('INVALID_SCHEMA', `Opening at ${path} must be an object`, path))
    return null
  }
  if (typeof raw.id !== 'string' || !raw.id) issues.push(issue('INVALID_SCHEMA', `Opening at ${path} is missing id`, `${path}.id`))
  if (raw.kind !== 'window' && raw.kind !== 'door') {
    issues.push(issue('INVALID_SCHEMA', `Opening at ${path} must be a window or door`, `${path}.kind`))
  }
  if (raw.swing !== undefined && raw.swing !== 'none' && raw.swing !== 'in' && raw.swing !== 'out') {
    issues.push(issue('INVALID_SCHEMA', `Opening at ${path} has an invalid door swing`, `${path}.swing`))
  }
  if (raw.hinge !== undefined && raw.hinge !== 'start' && raw.hinge !== 'end') {
    issues.push(issue('INVALID_SCHEMA', `Opening at ${path} has an invalid door hinge`, `${path}.hinge`))
  }
  if (!isFiniteNumber(raw.offsetIn) || raw.offsetIn < 0) {
    issues.push(issue('INVALID_DIMENSIONS', 'Opening offset must be zero or a positive number', `${path}.offsetIn`))
  }
  const widthOk = checkPositive(raw.widthIn, `${path}.widthIn`, issues, 'Opening width')
  checkPositive(raw.heightIn, `${path}.heightIn`, issues, 'Opening height')
  if (!isFiniteNumber(raw.sillIn) || raw.sillIn < 0) {
    issues.push(issue('INVALID_DIMENSIONS', 'Opening sill must be zero or a positive number', `${path}.sillIn`))
  }
  if (widthOk && isFiniteNumber(raw.offsetIn) && wallLength != null) {
    if (raw.offsetIn < -0.01 || raw.offsetIn + (raw.widthIn as number) > wallLength + 0.01) {
      issues.push(issue('INVALID_DIMENSIONS', `Opening at ${path} extends past the wall`, path))
    }
  }
  if (issues.some((row) => row.path === path || row.path?.startsWith(`${path}.`))) return null
  return raw as unknown as Opening
}

function validateWall(raw: unknown, path: string, issues: LayoutIssue[], minLengthIn: number): Wall | null {
  if (!isRecord(raw)) {
    issues.push(issue('INVALID_SCHEMA', `Wall at ${path} must be an object`, path))
    return null
  }
  if (typeof raw.id !== 'string' || !raw.id) issues.push(issue('INVALID_SCHEMA', `Wall at ${path} is missing id`, `${path}.id`))
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    issues.push(issue('INVALID_SCHEMA', `Wall at ${path} is missing a name`, `${path}.name`))
  }
  const lengthOk = checkPositive(raw.lengthIn, `${path}.lengthIn`, issues, 'Wall length')
  if (lengthOk && ((raw.lengthIn as number) < minLengthIn || (raw.lengthIn as number) > 600)) {
    issues.push(issue('INVALID_DIMENSIONS', `Wall length must be between ${minLengthIn} and 600 inches`, `${path}.lengthIn`))
  }
  if (typeof raw.role !== 'string' || !WALL_ROLES.has(raw.role)) {
    issues.push(issue('INVALID_SCHEMA', `Wall at ${path} has an invalid role`, `${path}.role`))
  }
  for (const key of ['originX', 'originY', 'dirX', 'dirY', 'inwardX', 'inwardY'] as const) {
    checkFinite(raw[key], `${path}.${key}`, issues, `Wall ${key}`)
  }
  if (!Array.isArray(raw.items)) issues.push(issue('INVALID_SCHEMA', `Wall at ${path} is missing items`, `${path}.items`))
  if (!Array.isArray(raw.openings)) issues.push(issue('INVALID_SCHEMA', `Wall at ${path} is missing openings`, `${path}.openings`))

  const wallLength = lengthOk ? (raw.lengthIn as number) : null
  if (Array.isArray(raw.items)) {
    raw.items.forEach((item, index) => validateItem(item, `${path}.items[${index}]`, issues))
  }
  if (Array.isArray(raw.openings)) {
    raw.openings.forEach((opening, index) => validateOpening(opening, `${path}.openings[${index}]`, wallLength, issues))
  }
  if (issues.some((row) => row.path === path || row.path?.startsWith(`${path}.`))) return null
  return raw as unknown as Wall
}

function validateIsland(raw: unknown, issues: LayoutIssue[]): Island | null {
  if (raw == null) return null
  if (!isRecord(raw)) {
    issues.push(issue('INVALID_SCHEMA', 'Island must be an object or null', 'island'))
    return null
  }
  if (typeof raw.enabled !== 'boolean') issues.push(issue('INVALID_SCHEMA', 'Island enabled must be boolean', 'island.enabled'))
  if (typeof raw.name !== 'string' || !raw.name.trim()) issues.push(issue('INVALID_SCHEMA', 'Island is missing a name', 'island.name'))
  checkIslandCoord(raw.xIn, 'island.xIn', issues, 'Island x')
  checkIslandCoord(raw.yIn, 'island.yIn', issues, 'Island y')
  checkPositive(raw.widthIn, 'island.widthIn', issues, 'Island width')
  checkPositive(raw.depthIn, 'island.depthIn', issues, 'Island depth')
  if (raw.rotationDeg !== undefined && raw.rotationDeg !== 0 && raw.rotationDeg !== 90 && raw.rotationDeg !== 180 && raw.rotationDeg !== 270) {
    issues.push(issue('INVALID_SCHEMA', 'Island rotation must be 0, 90, 180, or 270 degrees', 'island.rotationDeg'))
  }
  if (raw.backPanel !== undefined && typeof raw.backPanel !== 'boolean') {
    issues.push(issue('INVALID_SCHEMA', 'Island back panel must be true or false', 'island.backPanel'))
  }
  if (!Array.isArray(raw.items)) issues.push(issue('INVALID_SCHEMA', 'Island is missing items', 'island.items'))
  else raw.items.forEach((item, index) => validateItem(item, `island.items[${index}]`, issues))
  if (issues.some((row) => row.path === 'island' || row.path?.startsWith('island.'))) return null
  return raw as unknown as Island
}

function validateTrim(raw: unknown, issues: LayoutIssue[]): TrimItem[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) {
    issues.push(issue('INVALID_SCHEMA', 'Trim must be an array', 'trim'))
    return undefined
  }
  if (raw.length > MAX_TRIM_ITEMS) {
    issues.push(issue('INVALID_SCHEMA', `Layout cannot include more than ${MAX_TRIM_ITEMS} trim items`, 'trim'))
  }
  const trim: TrimItem[] = []
  raw.forEach((entry, index) => {
    const path = `trim[${index}]`
    if (!isRecord(entry)) {
      issues.push(issue('INVALID_SCHEMA', `Trim item at ${path} must be an object`, path))
      return
    }
    if (typeof entry.id !== 'string' || !entry.id) issues.push(issue('INVALID_SCHEMA', `Trim item at ${path} is missing id`, `${path}.id`))
    if (typeof entry.sku !== 'string' || !isTrimCatalogSku(entry.sku)) {
      issues.push(issue('UNKNOWN_SKU', `Trim SKU at ${path} is not a Highland trim, moulding, or panel SKU`, `${path}.sku`))
    }
    if (!Number.isInteger(entry.qty) || (entry.qty as number) < 1 || (entry.qty as number) > MAX_TRIM_QTY) {
      issues.push(issue('INVALID_DIMENSIONS', `Trim quantity must be an integer from 1 to ${MAX_TRIM_QTY}`, `${path}.qty`))
    }
    if (typeof entry.finish !== 'string' || !(FINISHES as readonly string[]).includes(entry.finish)) {
      issues.push(issue('INVALID_SCHEMA', `Trim finish at ${path} is not a Highland door style`, `${path}.finish`))
    }
    if (entry.note !== undefined && typeof entry.note !== 'string') {
      issues.push(issue('INVALID_SCHEMA', `Trim note at ${path} must be text`, `${path}.note`))
    } else if (typeof entry.note === 'string' && entry.note.length > MAX_TRIM_NOTE_CHARS) {
      issues.push(issue('INVALID_SCHEMA', `Trim note cannot exceed ${MAX_TRIM_NOTE_CHARS} characters`, `${path}.note`))
    }
    if (typeof entry.id === 'string' && typeof entry.sku === 'string' && isTrimCatalogSku(entry.sku) && Number.isInteger(entry.qty) && typeof entry.finish === 'string' && (FINISHES as readonly string[]).includes(entry.finish)) {
      const item: TrimItem = {
        id: entry.id,
        sku: entry.sku,
        qty: entry.qty as number,
        finish: entry.finish as Finish,
      }
      if (typeof entry.note === 'string' && entry.note) item.note = entry.note
      trim.push(item)
    }
  })
  return trim
}

function validateRoom(raw: unknown, issues: LayoutIssue[]): void {
  if (!isRecord(raw)) {
    issues.push(issue('INVALID_SCHEMA', 'Room settings are missing', 'room'))
    return
  }
  const ceilingOk = checkPositive(raw.ceilingHeightIn, 'room.ceilingHeightIn', issues, 'Ceiling height')
  if (ceilingOk && ((raw.ceilingHeightIn as number) < 60 || (raw.ceilingHeightIn as number) > 240)) {
    issues.push(issue('INVALID_DIMENSIONS', 'Ceiling height must be between 60 and 240 inches', 'room.ceilingHeightIn'))
  }
  checkPositive(raw.counterHeightIn, 'room.counterHeightIn', issues, 'Counter height')
  checkPositive(raw.baseHeightIn, 'room.baseHeightIn', issues, 'Base height')
  checkPositive(raw.topThicknessIn, 'room.topThicknessIn', issues, 'Top thickness')
  checkPositive(raw.backsplashGapIn, 'room.backsplashGapIn', issues, 'Backsplash gap')
  checkPositive(raw.toeKickIn, 'room.toeKickIn', issues, 'Toe kick')
  if (raw.upperHeightIn !== 30 && raw.upperHeightIn !== 36 && raw.upperHeightIn !== 42) {
    issues.push(issue('INVALID_DIMENSIONS', 'Upper height must be 30, 36, or 42 inches', 'room.upperHeightIn'))
  }
}

export function validateLayout(input: unknown): ValidateLayoutResult {
  const issues: LayoutIssue[] = []
  if (HIGHLAND_CATALOG.length !== CATALOG_SKU_COUNT) {
    issues.push(issue('INVALID_SCHEMA', 'Highland catalog failed to load all 205 SKUs'))
  }
  if (!isRecord(input)) {
    return { ok: false, issues: [issue('INVALID_SCHEMA', 'Layout must be a JSON object')] }
  }
  if (input.version !== 1) issues.push(issue('INVALID_SCHEMA', 'Layout version must be 1', 'version'))
  if (typeof input.id !== 'string' || !input.id) issues.push(issue('INVALID_SCHEMA', 'Layout is missing id', 'id'))
  if (typeof input.name !== 'string') issues.push(issue('INVALID_SCHEMA', 'Layout is missing name', 'name'))
  if (typeof input.finish !== 'string' || !(FINISHES as readonly string[]).includes(input.finish)) {
    issues.push(issue('INVALID_SCHEMA', 'Layout finish is not a Highland door style', 'finish'))
  }
  if (input.upperFinish !== undefined && (typeof input.upperFinish !== 'string' || !(FINISHES as readonly string[]).includes(input.upperFinish))) {
    issues.push(issue('INVALID_SCHEMA', 'Upper finish is not a Highland door style', 'upperFinish'))
  }
  const trim = validateTrim(input.trim, issues)
  if (typeof input.preset !== 'string' || !PRESETS.has(input.preset)) {
    issues.push(issue('INVALID_SCHEMA', 'Layout preset is invalid', 'preset'))
  }
  validateRoom(input.room, issues)
  let polygon: PlanVertex[] | undefined
  if (input.polygon !== undefined) {
    if (!Array.isArray(input.polygon)) {
      issues.push(issue('INVALID_SCHEMA', 'Layout polygon must be an array of corners', 'polygon'))
    } else {
      const vertices: PlanVertex[] = []
      input.polygon.forEach((vertex, index) => {
        if (!isRecord(vertex) || !isFiniteNumber(vertex.x) || !isFiniteNumber(vertex.y)) {
          issues.push(issue('INVALID_DIMENSIONS', `Polygon corner ${index + 1} must have finite x and y`, `polygon[${index}]`))
          return
        }
        vertices.push({ x: vertex.x, y: vertex.y })
      })
      const polygonError = vertices.length === input.polygon.length ? polygonValidationError(vertices) : 'Layout polygon is invalid'
      if (polygonError) issues.push(issue('INVALID_DIMENSIONS', polygonError, 'polygon'))
      else polygon = vertices
    }
  }
  const minWallLength = polygon ? 3 : 12
  if (!Array.isArray(input.walls) || input.walls.length === 0) {
    issues.push(issue('INVALID_SCHEMA', 'Layout must include at least one wall', 'walls'))
  } else if (input.walls.length > 12) {
    issues.push(issue('INVALID_SCHEMA', 'Layout cannot include more than 12 walls', 'walls'))
  } else {
    input.walls.forEach((wall, index) => validateWall(wall, `walls[${index}]`, issues, minWallLength))
  }
  const itemCount = countPlacedItems(input)
  const openingCount = countOpenings(input)
  if (itemCount > 200) issues.push(issue('INVALID_SCHEMA', 'Layout cannot include more than 200 placed items', 'walls'))
  if (openingCount > 40) issues.push(issue('INVALID_SCHEMA', 'Layout cannot include more than 40 openings', 'walls'))
  if (input.island !== null && input.island !== undefined) validateIsland(input.island, issues)
  if (input.island === undefined) issues.push(issue('INVALID_SCHEMA', 'Layout island must be an object or null', 'island'))

  if (issues.length > 0) return { ok: false, issues }

  return {
    ok: true,
    layout: {
      version: 1,
      id: input.id as string,
      name: input.name as string,
      finish: input.finish as Finish,
      ...(typeof input.upperFinish === 'string' && input.upperFinish !== input.finish ? { upperFinish: input.upperFinish as Finish } : {}),
      preset: input.preset as RoomPresetId,
      room: {
        ceilingHeightIn: (input.room as Layout['room']).ceilingHeightIn,
        counterHeightIn: (input.room as Layout['room']).counterHeightIn,
        baseHeightIn: (input.room as Layout['room']).baseHeightIn,
        topThicknessIn: (input.room as Layout['room']).topThicknessIn,
        backsplashGapIn: (input.room as Layout['room']).backsplashGapIn,
        upperHeightIn: (input.room as Layout['room']).upperHeightIn as UpperHeight,
        toeKickIn: (input.room as Layout['room']).toeKickIn,
      },
      walls: input.walls as Wall[],
      island: (input.island as Island | null) ?? null,
      ...(trim && trim.length > 0 ? { trim } : {}),
      ...(polygon ? { polygon } : {}),
    },
  }
}

export type ValidateProjectResult =
  | { ok: true; project: HouseProject }
  | { ok: false; issues: LayoutIssue[] }

export function validateProject(input: unknown): ValidateProjectResult {
  const issues: LayoutIssue[] = []
  if (!isRecord(input)) {
    return { ok: false, issues: [issue('INVALID_SCHEMA', 'Project must be a JSON object')] }
  }
  if (input.version !== 2) issues.push(issue('INVALID_SCHEMA', 'Project version must be 2', 'version'))
  if (typeof input.id !== 'string' || !input.id) issues.push(issue('INVALID_SCHEMA', 'Project is missing id', 'id'))
  if (typeof input.name !== 'string') issues.push(issue('INVALID_SCHEMA', 'Project is missing name', 'name'))
  else if (input.name.length > MAX_SHARE_TEXT_CHARS) {
    issues.push(issue('INVALID_SCHEMA', `Project name cannot exceed ${MAX_SHARE_TEXT_CHARS} characters`, 'name'))
  }
  if (typeof input.id === 'string' && input.id.length > MAX_SHARE_TEXT_CHARS) {
    issues.push(issue('INVALID_SCHEMA', `Project id cannot exceed ${MAX_SHARE_TEXT_CHARS} characters`, 'id'))
  }
  if (typeof input.defaultFinish !== 'string' || !(FINISHES as readonly string[]).includes(input.defaultFinish)) {
    issues.push(issue('INVALID_SCHEMA', 'Project finish is not a Highland door style', 'defaultFinish'))
  }
  if (!Array.isArray(input.rooms) || input.rooms.length === 0) {
    issues.push(issue('INVALID_SCHEMA', 'Project must include at least one room', 'rooms'))
  } else if (input.rooms.length > MAX_PROJECT_ROOMS) {
    issues.push(issue('INVALID_SCHEMA', `Project cannot include more than ${MAX_PROJECT_ROOMS} rooms`, 'rooms'))
  }

  const rooms: Layout[] = []
  if (Array.isArray(input.rooms)) {
    input.rooms.forEach((room, index) => {
      const checked = validateLayout(room)
      if (!checked.ok) {
        for (const row of checked.issues) {
          issues.push({ ...row, path: row.path ? `rooms[${index}].${row.path}` : `rooms[${index}]`, message: `Room ${index + 1}: ${row.message}` })
        }
        return
      }
      rooms.push(checked.layout)
      checkProjectTextLengths(checked.layout, index, issues)
    })
  }

  const roomIds = rooms.map((room) => room.id)
  if (new Set(roomIds).size !== roomIds.length) {
    issues.push(issue('INVALID_SCHEMA', 'Project cannot include duplicate room ids', 'rooms'))
  }

  const activeRoomId = typeof input.activeRoomId === 'string' ? input.activeRoomId : rooms[0]?.id
  if (rooms.length > 0 && activeRoomId && !rooms.some((room) => room.id === activeRoomId)) {
    issues.push(issue('INVALID_SCHEMA', 'Project active room is missing', 'activeRoomId'))
  }

  if (issues.length > 0) return { ok: false, issues }
  return {
    ok: true,
    project: {
      version: 2,
      id: input.id as string,
      name: input.name as string,
      defaultFinish: input.defaultFinish as Finish,
      rooms,
      activeRoomId: activeRoomId ?? rooms[0].id,
    },
  }
}

function checkTextLength(value: string | undefined, path: string, label: string, issues: LayoutIssue[]): void {
  if (typeof value === 'string' && value.length > MAX_SHARE_TEXT_CHARS) {
    issues.push(issue('INVALID_SCHEMA', `${label} cannot exceed ${MAX_SHARE_TEXT_CHARS} characters`, path))
  }
}

function checkProjectTextLengths(layout: Layout, index: number, issues: LayoutIssue[]): void {
  const prefix = `rooms[${index}]`
  checkTextLength(layout.id, `${prefix}.id`, 'Room id', issues)
  checkTextLength(layout.name, `${prefix}.name`, 'Room name', issues)
  for (const wall of layout.walls) {
    checkTextLength(wall.id, `${prefix}.walls`, 'Wall id', issues)
    checkTextLength(wall.name, `${prefix}.walls`, 'Wall name', issues)
    for (const item of wall.items) {
      checkTextLength(item.id, `${prefix}.items`, 'Item id', issues)
      checkTextLength(item.label, `${prefix}.items`, 'Item label', issues)
    }
  }
  if (layout.island) {
    checkTextLength(layout.island.name, `${prefix}.island.name`, 'Island name', issues)
    for (const item of layout.island.items) {
      checkTextLength(item.id, `${prefix}.island.items`, 'Item id', issues)
      checkTextLength(item.label, `${prefix}.island.items`, 'Item label', issues)
    }
  }
  for (const item of layout.trim ?? []) {
    checkTextLength(item.id, `${prefix}.trim`, 'Trim id', issues)
    checkTextLength(item.note, `${prefix}.trim`, 'Trim note', issues)
  }
}

export function layoutSkuCodes(layout: Layout): string[] {
  const codes: string[] = []
  for (const wall of layout.walls) {
    for (const item of wall.items) codes.push(item.stockSku ?? (item.sku.startsWith('CUT-') ? item.sku.slice(4) : item.sku))
  }
  if (layout.island?.enabled) {
    for (const item of layout.island.items) codes.push(item.stockSku ?? (item.sku.startsWith('CUT-') ? item.sku.slice(4) : item.sku))
  }
  for (const item of layout.trim ?? []) {
    for (let i = 0; i < item.qty; i++) codes.push(item.sku)
  }
  return codes
}
