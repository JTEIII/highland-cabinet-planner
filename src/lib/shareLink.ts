import { deflateSync, Inflate, strFromU8, strToU8 } from 'fflate'
import { newId } from './ids'
import { polygonFromWalls, wallPoseNeedsShare } from './polygon'
import { layoutWallGeometry } from './rooms'
import { MAX_PROJECT_ROOMS, migrateLayoutToProject } from './project'
import type { Finish, HouseProject, Island, IslandRotation, Layout, Opening, PlacedItem, RoomPresetId, TrimItem, Wall, WallRole } from './types'
import { MAX_TRIM_ITEMS } from './trimCatalog'
import { validateLayout, validateProject, type LayoutIssue } from './validateLayout'

export const SHARE_LAYOUT_VERSION = 'v1'
export const SHARE_PROJECT_VERSION = 'v2'
export const DEFAULT_SHARE_BASE_URL = 'https://jteiii.github.io/highland-cabinet-planner/'
export const MAX_SHARE_TOKEN_CHARS = 16_384
export const MAX_SHARE_INFLATED_BYTES = 131_072
export const MAX_SHARE_WALLS = 12
export const MAX_SHARE_ITEMS = 200
export const MAX_SHARE_OPENINGS = 40
export const MAX_SHARE_TRIM = MAX_TRIM_ITEMS
export const MAX_SHARE_ROOMS = MAX_PROJECT_ROOMS
export const MAX_PROJECT_SHARE_TOKEN_CHARS = 65_536
export const MAX_PROJECT_SHARE_INFLATED_BYTES = 524_288

export interface ShareLinkError {
  code:
    | 'MALFORMED'
    | 'UNSUPPORTED_VERSION'
    | 'INFLATE_FAILED'
    | 'INVALID_JSON'
    | 'INVALID_SCHEMA'
    | 'UNKNOWN_SKU'
    | 'INVALID_DIMENSIONS'
    | 'LIMIT_EXCEEDED'
  message: string
  details?: string[]
}

export type DecodeLayoutResult =
  | { ok: true; layout: Layout }
  | { ok: false; error: ShareLinkError }

export type DecodeProjectResult =
  | { ok: true; project: HouseProject }
  | { ok: false; error: ShareLinkError }

type WireItem = [string, 0 | 1, number, number, number, number] | [string, 0 | 1, number, number, number, number, WireItemExtras]
interface WireItemExtras {
  c?: number
  k?: string
  h?: 'L' | 'R'
  l?: string
  el?: 1
  er?: 1
}
type WireDoorSwing = 'is' | 'ie' | 'os' | 'oe'
type WireOpening = [0 | 1, number, number, number, number] | [0 | 1, number, number, number, number, WireDoorSwing]
type WireWallPose = [number, number, number, number, number, number]
type WireWall = [string, number, WallRole, WireItem[], WireOpening[]] | [string, number, WallRole, WireItem[], WireOpening[], WireWallPose]
type WireIsland =
  | [string, number, number, number, number, WireItem[], 0 | 1]
  | [string, number, number, number, number, WireItem[], 0 | 1, IslandRotation]
  | [string, number, number, number, number, WireItem[], 0 | 1, IslandRotation, 1]
type WireTrim = [string, number, Finish] | [string, number, Finish, string]
interface WireLayout {
  v: 1
  i: string
  n: string
  f: Finish
  u?: Finish
  p: RoomPresetId
  r: [number, number, number, number, number, number, number]
  w: WireWall[]
  s: WireIsland | null
  t?: WireTrim[]
}

function fail(code: ShareLinkError['code'], message: string, details?: string[]): { ok: false; error: ShareLinkError } {
  return details && details.length > 0 ? { ok: false, error: { code, message, details } } : { ok: false, error: { code, message } }
}

function issuesToError(issues: LayoutIssue[]): ShareLinkError {
  const unknown = issues.find((row) => row.code === 'UNKNOWN_SKU')
  const dims = issues.find((row) => row.code === 'INVALID_DIMENSIONS')
  const primary = unknown ?? dims ?? issues[0]
  return {
    code: primary?.code ?? 'INVALID_SCHEMA',
    message: primary?.message ?? 'Layout failed validation',
    details: issues.map((row) => row.message),
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '')
}

function base64UrlToBytes(token: string): Uint8Array | null {
  if (!/^[A-Za-z0-9\-_]+$/.test(token)) return null
  const padded = token.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (token.length % 4)) % 4)
  try {
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

function packItem(item: PlacedItem): WireItem {
  const run: 0 | 1 = item.run === 'upper' ? 1 : 0
  const extras: WireItemExtras = {}
  if (item.cutWidthIn != null) extras.c = item.cutWidthIn
  if (item.stockSku) extras.k = item.stockSku
  if (item.hand) extras.h = item.hand
  if (item.label) extras.l = item.label
  if (item.endPanelLeft) extras.el = 1
  if (item.endPanelRight) extras.er = 1
  if (Object.keys(extras).length === 0) {
    return [item.sku, run, item.offsetIn, item.widthIn, item.heightIn, item.depthIn]
  }
  return [item.sku, run, item.offsetIn, item.widthIn, item.heightIn, item.depthIn, extras]
}

function unpackItem(raw: unknown): PlacedItem | null {
  if (!Array.isArray(raw) || raw.length < 6) return null
  const [sku, run, offsetIn, widthIn, heightIn, depthIn, extras] = raw
  if (typeof sku !== 'string' || (run !== 0 && run !== 1)) return null
  if (![offsetIn, widthIn, heightIn, depthIn].every((n) => typeof n === 'number')) return null
  const item: PlacedItem = {
    id: newId('item'),
    sku,
    run: run === 1 ? 'upper' : 'lower',
    offsetIn,
    widthIn,
    heightIn,
    depthIn,
  }
  if (extras && typeof extras === 'object' && !Array.isArray(extras)) {
    const extra = extras as WireItemExtras
    if (typeof extra.c === 'number') item.cutWidthIn = extra.c
    if (typeof extra.k === 'string') item.stockSku = extra.k
    if (extra.h === 'L' || extra.h === 'R') item.hand = extra.h
    if (typeof extra.l === 'string') item.label = extra.l
    if (extra.el === 1) item.endPanelLeft = true
    if (extra.er === 1) item.endPanelRight = true
  }
  return item
}

function packOpeningSwing(opening: Opening): WireDoorSwing | null {
  if (opening.kind !== 'door' || (opening.swing !== 'in' && opening.swing !== 'out')) return null
  const hingeEnd = opening.hinge === 'end'
  if (opening.swing === 'in') return hingeEnd ? 'ie' : 'is'
  return hingeEnd ? 'oe' : 'os'
}

function unpackOpeningSwing(code: unknown): Pick<Opening, 'swing' | 'hinge'> | null {
  if (code === 'is') return { swing: 'in', hinge: 'start' }
  if (code === 'ie') return { swing: 'in', hinge: 'end' }
  if (code === 'os') return { swing: 'out', hinge: 'start' }
  if (code === 'oe') return { swing: 'out', hinge: 'end' }
  return null
}

function packOpening(opening: Opening): WireOpening {
  const base: [0 | 1, number, number, number, number] = [
    opening.kind === 'door' ? 1 : 0,
    opening.offsetIn,
    opening.widthIn,
    opening.heightIn,
    opening.sillIn,
  ]
  const swing = packOpeningSwing(opening)
  return swing ? [...base, swing] : base
}

function unpackOpening(raw: unknown): Opening | null {
  if (!Array.isArray(raw) || raw.length < 5) return null
  const [kind, offsetIn, widthIn, heightIn, sillIn, swingRaw] = raw
  if ((kind !== 0 && kind !== 1) || ![offsetIn, widthIn, heightIn, sillIn].every((n) => typeof n === 'number')) return null
  const opening: Opening = {
    id: newId('open'),
    kind: kind === 1 ? 'door' : 'window',
    offsetIn,
    widthIn,
    heightIn,
    sillIn,
  }
  const swing = unpackOpeningSwing(swingRaw)
  if (swing) {
    opening.swing = swing.swing
    opening.hinge = swing.hinge
  }
  return opening
}

function unpackWallPose(raw: unknown): WireWallPose | null {
  if (!Array.isArray(raw) || raw.length < 6) return null
  const pose = raw.slice(0, 6)
  if (!pose.every((n) => typeof n === 'number' && Number.isFinite(n))) return null
  return pose as WireWallPose
}

function packTrim(item: TrimItem): WireTrim {
  return item.note ? [item.sku, item.qty, item.finish, item.note] : [item.sku, item.qty, item.finish]
}

function unpackTrim(raw: unknown): TrimItem | null {
  if (!Array.isArray(raw) || raw.length < 3) return null
  const [sku, qty, finish, note] = raw
  if (typeof sku !== 'string' || typeof qty !== 'number' || typeof finish !== 'string') return null
  const item: TrimItem = { id: newId('trim'), sku, qty, finish: finish as Finish }
  if (typeof note === 'string' && note) item.note = note
  return item
}

function packIsland(island: Island): WireIsland {
  const base: [string, number, number, number, number, WireItem[], 0 | 1] = [
    island.name,
    island.xIn,
    island.yIn,
    island.widthIn,
    island.depthIn,
    island.items.map(packItem),
    island.enabled ? 1 : 0,
  ]
  const rotation: IslandRotation =
    island.rotationDeg === 90 || island.rotationDeg === 180 || island.rotationDeg === 270 ? island.rotationDeg : 0
  if (island.backPanel) return [...base, rotation, 1]
  if (rotation !== 0) return [...base, rotation]
  return base
}

function packLayout(layout: Layout): WireLayout {
  const packed: WireLayout = {
    v: 1,
    i: layout.id,
    n: layout.name,
    f: layout.finish,
    p: layout.preset,
    r: [
      layout.room.ceilingHeightIn,
      layout.room.counterHeightIn,
      layout.room.baseHeightIn,
      layout.room.topThicknessIn,
      layout.room.backsplashGapIn,
      layout.room.upperHeightIn,
      layout.room.toeKickIn,
    ],
    w: layout.walls.map((wall) => {
      const row: WireWall = [
        wall.name,
        wall.lengthIn,
        wall.role,
        wall.items.map(packItem),
        wall.openings.map(packOpening),
      ]
      if (!wallPoseNeedsShare(wall, layout)) return row
      return [...row, [wall.originX, wall.originY, wall.dirX, wall.dirY, wall.inwardX, wall.inwardY]]
    }),
    s: layout.island ? packIsland(layout.island) : null,
  }
  if (layout.upperFinish && layout.upperFinish !== layout.finish) packed.u = layout.upperFinish
  if (layout.trim && layout.trim.length > 0) packed.t = layout.trim.map(packTrim)
  return packed
}

function wireCounts(wire: Partial<WireLayout>): { walls: number; items: number; openings: number } | null {
  if (!Array.isArray(wire.w)) return null
  let items = 0
  let openings = 0
  for (const row of wire.w) {
    if (!Array.isArray(row) || row.length < 5) return null
    const itemsRaw = row[3]
    const openingsRaw = row[4]
    if (!Array.isArray(itemsRaw) || !Array.isArray(openingsRaw)) return null
    items += itemsRaw.length
    openings += openingsRaw.length
  }
  if (wire.s != null) {
    if (!Array.isArray(wire.s) || wire.s.length < 7 || !Array.isArray(wire.s[5])) return null
    items += wire.s[5].length
  }
  return { walls: wire.w.length, items, openings }
}

function inflateCapped(bytes: Uint8Array, maxBytes: number): { ok: true; data: Uint8Array } | { ok: false; overflow: boolean } {
  const chunks: Uint8Array[] = []
  let total = 0
  let overflow = false
  const inflater = new Inflate((chunk) => {
    if (overflow) return
    total += chunk.byteLength
    if (total > maxBytes) {
      overflow = true
      chunks.length = 0
      return
    }
    chunks.push(chunk.slice())
  })
  try {
    const step = 512
    for (let offset = 0; offset < bytes.length; offset += step) {
      if (overflow) return { ok: false, overflow: true }
      const end = Math.min(bytes.length, offset + step)
      inflater.push(bytes.subarray(offset, end), end === bytes.length)
    }
    if (bytes.length === 0) inflater.push(bytes, true)
  } catch {
    return { ok: false, overflow: false }
  }
  if (overflow) return { ok: false, overflow: true }
  const data = new Uint8Array(total)
  let cursor = 0
  for (const chunk of chunks) {
    data.set(chunk, cursor)
    cursor += chunk.byteLength
  }
  return { ok: true, data }
}

function unpackLayout(raw: unknown): Layout | { error: ShareLinkError } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const wire = raw as Partial<WireLayout>
  if (wire.v !== 1 || typeof wire.n !== 'string' || typeof wire.f !== 'string' || typeof wire.p !== 'string') return null
  if (!Array.isArray(wire.r) || wire.r.length !== 7 || !wire.r.every((n) => typeof n === 'number')) return null
  if (!Array.isArray(wire.w) || wire.w.length === 0) return null
  const counts = wireCounts(wire)
  if (!counts) return null
  if (counts.walls > MAX_SHARE_WALLS) {
    return { error: { code: 'LIMIT_EXCEEDED', message: `Layout cannot include more than ${MAX_SHARE_WALLS} walls` } }
  }
  if (counts.items > MAX_SHARE_ITEMS) {
    return { error: { code: 'LIMIT_EXCEEDED', message: `Layout cannot include more than ${MAX_SHARE_ITEMS} placed items` } }
  }
  if (counts.openings > MAX_SHARE_OPENINGS) {
    return { error: { code: 'LIMIT_EXCEEDED', message: `Layout cannot include more than ${MAX_SHARE_OPENINGS} openings` } }
  }
  if (wire.t != null) {
    if (!Array.isArray(wire.t)) return null
    if (wire.t.length > MAX_SHARE_TRIM) {
      return { error: { code: 'LIMIT_EXCEEDED', message: `Layout cannot include more than ${MAX_SHARE_TRIM} trim items` } }
    }
  }

  const walls: Wall[] = []
  let preserveFreePoses = false
  for (const row of wire.w) {
    if (!Array.isArray(row) || row.length < 5) return null
    const [name, lengthIn, role, itemsRaw, openingsRaw, poseRaw] = row
    if (typeof name !== 'string' || typeof lengthIn !== 'number' || typeof role !== 'string') return null
    if (!Array.isArray(itemsRaw) || !Array.isArray(openingsRaw)) return null
    const items: PlacedItem[] = []
    for (const itemRaw of itemsRaw) {
      const item = unpackItem(itemRaw)
      if (!item) return null
      items.push(item)
    }
    const openings: Opening[] = []
    for (const openingRaw of openingsRaw) {
      const opening = unpackOpening(openingRaw)
      if (!opening) return null
      openings.push(opening)
    }
    const pose = unpackWallPose(poseRaw)
    if (pose) preserveFreePoses = true
    walls.push({
      id: newId('wall'),
      name,
      lengthIn,
      role: role as WallRole,
      originX: pose ? pose[0] : 0,
      originY: pose ? pose[1] : 0,
      dirX: pose ? pose[2] : 1,
      dirY: pose ? pose[3] : 0,
      inwardX: pose ? pose[4] : 0,
      inwardY: pose ? pose[5] : 1,
      items,
      openings,
    })
  }

  let island: Island | null = null
  if (wire.s != null) {
    if (!Array.isArray(wire.s) || wire.s.length < 7) return null
    const [name, xRaw, yRaw, widthRaw, depthRaw, itemsRaw, enabled, rotationRaw, backPanelRaw] = wire.s as unknown[]
    if (typeof name !== 'string' || ![xRaw, yRaw, widthRaw, depthRaw].every((n) => typeof n === 'number')) return null
    const xIn = xRaw as number
    const yIn = yRaw as number
    const widthIn = widthRaw as number
    const depthIn = depthRaw as number
    if (![xIn, yIn].every((n) => Number.isFinite(n) && n >= 0 && n <= 2000)) {
      return { error: { code: 'INVALID_DIMENSIONS', message: 'Island x and y must be between 0 and 2000 inches' } }
    }
    if (!Array.isArray(itemsRaw) || (enabled !== 0 && enabled !== 1)) return null
    if (wire.s.length >= 8 && rotationRaw !== 0 && rotationRaw !== 90 && rotationRaw !== 180 && rotationRaw !== 270) return null
    if (wire.s.length >= 9 && backPanelRaw !== 0 && backPanelRaw !== 1) return null
    const items: PlacedItem[] = []
    for (const itemRaw of itemsRaw) {
      const item = unpackItem(itemRaw)
      if (!item) return null
      items.push(item)
    }
    island = { enabled: enabled === 1, name, xIn, yIn, widthIn, depthIn, items }
    if (rotationRaw === 90 || rotationRaw === 180 || rotationRaw === 270) island.rotationDeg = rotationRaw
    if (backPanelRaw === 1) island.backPanel = true
  }

  const geo = layoutWallGeometry(walls, island, { preserveFreePoses })
  const polygon = polygonFromWalls(geo.walls)
  if (island && geo.island) {
    geo.island = {
      ...geo.island,
      xIn: island.xIn,
      yIn: island.yIn,
      ...(island.rotationDeg ? { rotationDeg: island.rotationDeg } : {}),
      ...(island.backPanel ? { backPanel: true } : {}),
    }
  }
  const trim: TrimItem[] = []
  if (Array.isArray(wire.t)) {
    for (const row of wire.t) {
      const item = unpackTrim(row)
      if (!item) return null
      trim.push(item)
    }
  }
  return {
    version: 1,
    id: typeof wire.i === 'string' && wire.i ? wire.i : newId('layout'),
    name: wire.n,
    finish: wire.f as Finish,
    ...(typeof wire.u === 'string' ? { upperFinish: wire.u as Finish } : {}),
    preset: wire.p as RoomPresetId,
    room: {
      ceilingHeightIn: wire.r[0],
      counterHeightIn: wire.r[1],
      baseHeightIn: wire.r[2],
      topThicknessIn: wire.r[3],
      backsplashGapIn: wire.r[4],
      upperHeightIn: wire.r[5] as Layout['room']['upperHeightIn'],
      toeKickIn: wire.r[6],
    },
    walls: geo.walls,
    island: geo.island,
    ...(trim.length > 0 ? { trim } : {}),
    ...(polygon ? { polygon } : {}),
  }
}

export function shareLinkExceedsCap(urlOrToken: string): boolean {
  const token = extractLayoutToken(urlOrToken)
  return !token || token.length > MAX_PROJECT_SHARE_TOKEN_CHARS
}

export function extractLayoutToken(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  const hashIndex = trimmed.indexOf('#layout=')
  if (hashIndex >= 0) return trimmed.slice(hashIndex + '#layout='.length).split(/[&#]/)[0] || null
  if (trimmed.startsWith('layout=')) return trimmed.slice('layout='.length).split(/[&#]/)[0] || null
  if (trimmed.startsWith('#') && trimmed.includes('layout=')) {
    const part = trimmed.slice(1).split('&').find((piece) => piece.startsWith('layout='))
    return part ? part.slice('layout='.length) : null
  }
  try {
    const url = new URL(trimmed)
    const fromHash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash
    const hashToken = fromHash.split('&').find((piece) => piece.startsWith('layout='))
    if (hashToken) return hashToken.slice('layout='.length)
    const queryToken = url.searchParams.get('layout')
    if (queryToken) return queryToken
  } catch {
    // raw token
  }
  return trimmed
}

export function encodeLayoutToHash(project: Layout): string {
  const checked = validateLayout(project)
  if (!checked.ok) {
    throw new Error(checked.issues[0]?.message ?? 'Layout is not shareable')
  }
  const packed = strToU8(JSON.stringify(packLayout(checked.layout)))
  const compressed = deflateSync(packed, { level: 9 })
  return `#layout=${SHARE_LAYOUT_VERSION}.${bytesToBase64Url(compressed)}`
}

export function buildShareUrl(project: Layout, baseUrl: string = DEFAULT_SHARE_BASE_URL): string {
  const base = (baseUrl.trim() || DEFAULT_SHARE_BASE_URL).split('#')[0]
  return `${base}${encodeLayoutToHash(project)}`
}

interface WireProject {
  v: 2
  i: string
  n: string
  f: Finish
  a: string
  rooms: WireLayout[]
}

function packProject(project: HouseProject): WireProject {
  return {
    v: 2,
    i: project.id,
    n: project.name,
    f: project.defaultFinish,
    a: project.activeRoomId,
    rooms: project.rooms.map(packLayout),
  }
}

function unpackProject(raw: unknown): HouseProject | { error: ShareLinkError } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const wire = raw as Partial<WireProject>
  if (wire.v !== 2 || typeof wire.n !== 'string' || typeof wire.f !== 'string' || !Array.isArray(wire.rooms)) return null
  if (wire.rooms.length === 0) return { error: { code: 'INVALID_SCHEMA', message: 'Project must include at least one room' } }
  if (wire.rooms.length > MAX_SHARE_ROOMS) {
    return { error: { code: 'LIMIT_EXCEEDED', message: `Project cannot include more than ${MAX_SHARE_ROOMS} rooms` } }
  }
  const rooms: Layout[] = []
  for (const roomWire of wire.rooms) {
    const unpacked = unpackLayout(roomWire)
    if (!unpacked) return null
    if ('error' in unpacked) return unpacked
    rooms.push(unpacked)
  }
  const activeRoomId = typeof wire.a === 'string' && rooms.some((room) => room.id === wire.a) ? wire.a : rooms[0].id
  return {
    version: 2,
    id: typeof wire.i === 'string' && wire.i ? wire.i : rooms[0].id,
    name: wire.n,
    defaultFinish: wire.f as Finish,
    rooms,
    activeRoomId,
  }
}

function decodeSharePayload(input: string, maxTokenChars: number, maxInflatedBytes: number): { ok: true; version: string; parsed: unknown } | { ok: false; error: ShareLinkError } {
  const token = extractLayoutToken(input)
  if (!token) return fail('MALFORMED', 'No layout token found')
  if (token.length > maxTokenChars) {
    return fail('LIMIT_EXCEEDED', `Layout token exceeds ${maxTokenChars} characters`)
  }
  const dot = token.indexOf('.')
  if (dot <= 0) return fail('MALFORMED', 'Layout token is missing a version prefix')
  const version = token.slice(0, dot)
  const payload = token.slice(dot + 1)
  if (!payload) return fail('MALFORMED', 'Layout token payload is empty')
  const bytes = base64UrlToBytes(payload)
  if (!bytes) return fail('MALFORMED', 'Layout token is not valid base64url')
  const inflated = inflateCapped(bytes, maxInflatedBytes)
  if (!inflated.ok) {
    return inflated.overflow
      ? fail('LIMIT_EXCEEDED', `Decompressed layout exceeds ${maxInflatedBytes} bytes`)
      : fail('INFLATE_FAILED', 'Layout token could not be decompressed')
  }
  let json: string
  try {
    json = strFromU8(inflated.data)
  } catch {
    return fail('INFLATE_FAILED', 'Layout token could not be decompressed')
  }
  try {
    return { ok: true, version, parsed: JSON.parse(json) }
  } catch {
    return fail('INVALID_JSON', 'Layout token did not contain valid JSON')
  }
}

export function encodeProjectToHash(project: HouseProject): string {
  const checked = validateProject(project)
  if (!checked.ok) {
    throw new Error(checked.issues[0]?.message ?? 'Project is not shareable')
  }
  const packed = strToU8(JSON.stringify(packProject(checked.project)))
  const compressed = deflateSync(packed, { level: 9 })
  return `#layout=${SHARE_PROJECT_VERSION}.${bytesToBase64Url(compressed)}`
}

export function buildProjectShareUrl(project: HouseProject, baseUrl: string = DEFAULT_SHARE_BASE_URL): string {
  const base = (baseUrl.trim() || DEFAULT_SHARE_BASE_URL).split('#')[0]
  return `${base}${encodeProjectToHash(project)}`
}

export function decodeProjectFromUrlOrToken(input: string): DecodeProjectResult {
  try {
    const token = extractLayoutToken(input)
    const version = token?.slice(0, token.indexOf('.'))
    const payload = decodeSharePayload(
      input,
      version === SHARE_PROJECT_VERSION ? MAX_PROJECT_SHARE_TOKEN_CHARS : MAX_SHARE_TOKEN_CHARS,
      version === SHARE_PROJECT_VERSION ? MAX_PROJECT_SHARE_INFLATED_BYTES : MAX_SHARE_INFLATED_BYTES,
    )
    if (!payload.ok) return payload
    if (payload.version === SHARE_LAYOUT_VERSION) {
      const unpacked = unpackLayout(payload.parsed)
      if (!unpacked) return fail('INVALID_SCHEMA', 'Layout token is missing required layout fields')
      if ('error' in unpacked) return { ok: false, error: unpacked.error }
      const checked = validateLayout(unpacked)
      if (!checked.ok) return { ok: false, error: issuesToError(checked.issues) }
      return { ok: true, project: migrateLayoutToProject(checked.layout) }
    }
    if (payload.version !== SHARE_PROJECT_VERSION) {
      return fail('UNSUPPORTED_VERSION', `Unsupported layout version "${payload.version}"`)
    }
    const unpacked = unpackProject(payload.parsed)
    if (!unpacked) return fail('INVALID_SCHEMA', 'Project token is missing required project fields')
    if ('error' in unpacked) return { ok: false, error: unpacked.error }
    const checked = validateProject(unpacked)
    if (!checked.ok) return { ok: false, error: issuesToError(checked.issues) }
    return { ok: true, project: checked.project }
  } catch {
    return fail('MALFORMED', 'Layout token could not be decoded')
  }
}

export function decodeLayoutFromUrlOrToken(input: string): DecodeLayoutResult {
  const decoded = decodeProjectFromUrlOrToken(input)
  if (!decoded.ok) return decoded
  const layout = decoded.project.rooms.find((room) => room.id === decoded.project.activeRoomId) ?? decoded.project.rooms[0]
  return { ok: true, layout }
}
