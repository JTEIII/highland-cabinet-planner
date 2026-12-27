import { applyDefaultWallFillers } from './defaultFillers'
import { newId } from './ids'
import { applyPolygonToLayout, wallsFormClosedLoop } from './polygon'
import type { Island, IslandRotation, Layout, PlanVertex, RoomPresetId, RoomSettings, UpperHeight, Wall, WallRole } from './types'

export const DEFAULT_ROOM: RoomSettings = {
  ceilingHeightIn: 96,
  counterHeightIn: 36,
  baseHeightIn: 34.5,
  topThicknessIn: 1.5,
  backsplashGapIn: 18,
  upperHeightIn: 42,
  toeKickIn: 4.5,
}

export const ROOM_PRESETS: { id: RoomPresetId; label: string }[] = [
  { id: 'single-wall', label: 'Single Wall' },
  { id: 'l-shape', label: 'L-Shape' },
  { id: 'u-shape', label: 'U-Shape' },
  { id: 'galley', label: 'Galley' },
  { id: 'kitchen-island', label: 'Kitchen + Island' },
  { id: 'bath-vanity', label: 'Bath Vanity' },
  { id: 'laundry', label: 'Laundry Room' },
  { id: 'hallway', label: 'Hallway' },
  { id: 'bar-area', label: 'Bar Area' },
  { id: 'custom', label: 'Custom Room' },
]

interface WallSeed {
  name: string
  lengthIn: number
  role: WallRole
}

function wallFromSeed(seed: WallSeed): Wall {
  return {
    id: newId('wall'),
    name: seed.name,
    lengthIn: seed.lengthIn,
    role: seed.role,
    originX: 0,
    originY: 0,
    dirX: 1,
    dirY: 0,
    inwardX: 0,
    inwardY: 1,
    items: [],
    openings: [],
  }
}

function defaultIsland(): Island {
  return {
    enabled: true,
    name: 'Island',
    xIn: 48,
    yIn: 72,
    widthIn: 72,
    depthIn: 36,
    items: [],
  }
}

export function seedsForPreset(preset: RoomPresetId): { walls: WallSeed[]; island: boolean; room?: Partial<RoomSettings> } {
  switch (preset) {
    case 'single-wall':
      return { walls: [{ name: 'Wall A', lengthIn: 120, role: 'north' }], island: false }
    case 'l-shape':
      return {
        walls: [
          { name: 'Wall A', lengthIn: 144, role: 'north' },
          { name: 'Wall B', lengthIn: 120, role: 'west' },
        ],
        island: false,
      }
    case 'u-shape':
      return {
        walls: [
          { name: 'Wall A', lengthIn: 120, role: 'west' },
          { name: 'Wall B', lengthIn: 144, role: 'north' },
          { name: 'Wall C', lengthIn: 120, role: 'east' },
        ],
        island: false,
      }
    case 'galley':
      return {
        walls: [
          { name: 'Wall A', lengthIn: 144, role: 'north' },
          { name: 'Wall B', lengthIn: 144, role: 'south' },
        ],
        island: false,
      }
    case 'kitchen-island':
      return {
        walls: [
          { name: 'Wall A', lengthIn: 144, role: 'north' },
          { name: 'Wall B', lengthIn: 120, role: 'west' },
        ],
        island: true,
      }
    case 'bath-vanity':
      return {
        walls: [
          { name: 'Wet Wall (Vanity)', lengthIn: 96, role: 'north' },
          { name: 'Tub Wall', lengthIn: 60, role: 'east' },
          { name: 'Opposite Wall', lengthIn: 96, role: 'south' },
          { name: 'Entry Wall', lengthIn: 60, role: 'west' },
        ],
        island: false,
        room: { upperHeightIn: 30 },
      }
    case 'laundry':
      return { walls: [{ name: 'Wall A', lengthIn: 96, role: 'north' }], island: false }
    case 'hallway':
      return { walls: [{ name: 'Wall A', lengthIn: 72, role: 'north' }], island: false }
    case 'bar-area':
      return { walls: [{ name: 'Wall A', lengthIn: 96, role: 'north' }], island: false }
    case 'custom':
      return { walls: [{ name: 'Wall A', lengthIn: 120, role: 'north' }], island: false }
  }
}

export function hasFourCardinalWalls(walls: Wall[]): boolean {
  const roles = new Set(walls.map((wall) => wall.role))
  return roles.has('north') && roles.has('south') && roles.has('east') && roles.has('west')
}

function setPose(wall: Wall, originX: number, originY: number, dirX: number, dirY: number, inwardX: number, inwardY: number): Wall {
  return { ...wall, originX, originY, dirX, dirY, inwardX, inwardY }
}

export interface LayoutWallGeometryOptions {
  /** Keep explicit free-wall poses from polygon rooms or packed share-link geometry. */
  preserveFreePoses?: boolean
}

/** Place walls in plan inches. North wall sits at the top; cabinets face into the room. */
export function layoutWallGeometry(
  walls: Wall[],
  island: Island | null,
  options?: LayoutWallGeometryOptions,
): { walls: Wall[]; island: Island | null } {
  const preserveFree = Boolean(options?.preserveFreePoses) || wallsFormClosedLoop(walls)
  const byRole = (role: WallRole) => walls.find((w) => w.role === role)
  const north = byRole('north')
  const west = byRole('west')
  const east = byRole('east')
  const south = byRole('south')
  const free = walls.filter((w) => w.role === 'free')

  const roomDepth = west || east ? Math.max(west?.lengthIn ?? 0, east?.lengthIn ?? 0) : 96
  const galleyGap = 42
  const baseDepth = 24

  const placed: Wall[] = walls.map((wall) => {
    if (wall.role === 'north') {
      return setPose(wall, 0, 0, 1, 0, 0, 1)
    }
    if (wall.role === 'west') {
      return setPose(wall, 0, 0, 0, 1, 1, 0)
    }
    if (wall.role === 'east') {
      const x = north?.lengthIn ?? 120
      return setPose(wall, x, 0, 0, 1, -1, 0)
    }
    if (wall.role === 'south') {
      const y = (west || east ? roomDepth : baseDepth + galleyGap + baseDepth)
      return setPose(wall, 0, y, 1, 0, 0, -1)
    }
    return wall
  })

  let cursorY = Math.max(
    roomDepth,
    south ? (south.originY || 0) : 0,
    ...placed.filter((w) => w.role !== 'free').map((w) => w.originY + Math.abs(w.dirY) * w.lengthIn),
    48,
  ) + 36

  const withFree = placed.map((wall) => {
    if (wall.role !== 'free') return wall
    if (preserveFree) return wall
    const posed = setPose(wall, 0, cursorY, 1, 0, 0, 1)
    cursorY += 48
    return posed
  })

  void free

  return { walls: withFree, island }
}

function centerIslandInRoom(walls: Wall[], island: Island): Island {
  const byRole = (role: WallRole) => walls.find((wall) => wall.role === role)
  const north = byRole('north')
  const west = byRole('west')
  const east = byRole('east')
  const south = byRole('south')
  const roomDepth = west || east ? Math.max(west?.lengthIn ?? 0, east?.lengthIn ?? 0) : 96
  const galleyGap = 42
  const baseDepth = 24
  const roomW = north?.lengthIn ?? south?.lengthIn ?? 144
  const roomD = west || east ? roomDepth : south ? baseDepth + galleyGap + baseDepth : 120
  const vertical = island.rotationDeg === 90 || island.rotationDeg === 270
  const boxW = vertical ? island.depthIn : island.widthIn
  const boxH = vertical ? island.widthIn : island.depthIn
  return {
    ...island,
    xIn: Math.max(36, (roomW - boxW) / 2),
    yIn: Math.max(48, (roomD - boxH) / 2 + 12),
  }
}

function syncOppositeWalls(walls: Wall[], wallId: string, lengthIn: number): Wall[] {
  if (!hasFourCardinalWalls(walls)) return walls
  const edited = walls.find((wall) => wall.id === wallId)
  if (!edited) return walls
  if (edited.role === 'north' || edited.role === 'south') {
    return walls.map((wall) => (wall.role === 'north' || wall.role === 'south' ? { ...wall, lengthIn } : wall))
  }
  if (edited.role === 'east' || edited.role === 'west') {
    return walls.map((wall) => (wall.role === 'east' || wall.role === 'west' ? { ...wall, lengthIn } : wall))
  }
  return walls
}

export function createLayoutFromPreset(preset: RoomPresetId, name?: string): Layout {
  const seeds = seedsForPreset(preset)
  const room: RoomSettings = { ...DEFAULT_ROOM, ...seeds.room }
  const walls = seeds.walls.map(wallFromSeed)
  const island = seeds.island ? defaultIsland() : null
  const geo = layoutWallGeometry(walls, island)
  return applyDefaultWallFillers({
    version: 1,
    id: newId('layout'),
    name: name ?? ROOM_PRESETS.find((p) => p.id === preset)?.label ?? 'Layout',
    finish: 'Shaker White',
    preset,
    room,
    walls: geo.walls,
    island: geo.island?.enabled ? centerIslandInRoom(geo.walls, geo.island) : geo.island,
  })
}

export function applyUpperHeight(layout: Layout, upperHeightIn: UpperHeight): Layout {
  return {
    ...layout,
    room: { ...layout.room, upperHeightIn },
  }
}

export function renameWall(layout: Layout, wallId: string, name: string): Layout {
  return {
    ...layout,
    preset: 'custom',
    walls: layout.walls.map((w) => (w.id === wallId ? { ...w, name } : w)),
  }
}

export function setWallLength(layout: Layout, wallId: string, lengthIn: number): Layout {
  const walls = syncOppositeWalls(
    layout.walls.map((w) => (w.id === wallId ? { ...w, lengthIn } : w)),
    wallId,
    lengthIn,
  )
  const geo = layoutWallGeometry(walls, layout.island, { preserveFreePoses: Boolean(layout.polygon) })
  return { ...layout, walls: geo.walls, island: geo.island }
}

export function addCustomWall(layout: Layout, name = `Wall ${String.fromCharCode(65 + layout.walls.length)}`): Layout {
  const wall = wallFromSeed({ name, lengthIn: 96, role: 'free' })
  const walls = [...layout.walls, wall]
  const geo = layoutWallGeometry(walls, layout.island)
  const next = { ...layout, preset: 'custom' as const, walls: geo.walls, island: geo.island }
  delete next.polygon
  return next
}

export function removeWall(layout: Layout, wallId: string): Layout {
  if (layout.walls.length <= 1) return layout
  const walls = layout.walls.filter((w) => w.id !== wallId)
  const geo = layoutWallGeometry(walls, layout.island)
  const next = { ...layout, preset: 'custom' as const, walls: geo.walls, island: geo.island }
  delete next.polygon
  return next
}

export function setLayoutPolygon(layout: Layout, vertices: PlanVertex[]): Layout {
  return applyPolygonToLayout(layout, vertices)
}

export function addPolygonCorner(layout: Layout): Layout {
  const vertices = layout.polygon
  if (!vertices || vertices.length >= 12) return layout
  const last = vertices[vertices.length - 1]
  const first = vertices[0]
  const mid = { x: (last.x + first.x) / 2, y: (last.y + first.y) / 2 }
  return applyPolygonToLayout(layout, [...vertices, mid])
}

export function removePolygonCorner(layout: Layout, index: number): Layout {
  const vertices = layout.polygon
  if (!vertices || vertices.length <= 3) return layout
  return applyPolygonToLayout(layout, vertices.filter((_, i) => i !== index))
}

export function updatePolygonCorner(layout: Layout, index: number, patch: Partial<PlanVertex>): Layout {
  const vertices = layout.polygon
  if (!vertices || !vertices[index]) return layout
  return applyPolygonToLayout(
    layout,
    vertices.map((vertex, i) => (i === index ? { ...vertex, ...patch } : vertex)),
  )
}

export function setIslandSize(layout: Layout, widthIn: number, depthIn: number): Layout {
  if (!layout.island) return layout
  return { ...layout, island: { ...layout.island, widthIn, depthIn } }
}

export function setIslandPosition(layout: Layout, xIn: number, yIn: number): Layout {
  if (!layout.island) return layout
  return {
    ...layout,
    island: {
      ...layout.island,
      xIn: Math.max(0, xIn),
      yIn: Math.max(0, yIn),
    },
  }
}

export function rotateIsland(layout: Layout, nextDeg?: IslandRotation): Layout {
  if (!layout.island) return layout
  const current = layout.island.rotationDeg === 90 || layout.island.rotationDeg === 180 || layout.island.rotationDeg === 270
    ? layout.island.rotationDeg
    : 0
  const rotationDeg = nextDeg ?? ((((current + 90) % 360) as IslandRotation))
  if (rotationDeg !== 0 && rotationDeg !== 90 && rotationDeg !== 180 && rotationDeg !== 270) return layout
  const vertical = current === 90 || current === 270
  const boxW = vertical ? layout.island.depthIn : layout.island.widthIn
  const boxH = vertical ? layout.island.widthIn : layout.island.depthIn
  const cx = layout.island.xIn + boxW / 2
  const cy = layout.island.yIn + boxH / 2
  const rotated = { ...layout.island, rotationDeg }
  const nextVertical = rotationDeg === 90 || rotationDeg === 270
  const nextBox = {
    w: nextVertical ? rotated.depthIn : rotated.widthIn,
    h: nextVertical ? rotated.widthIn : rotated.depthIn,
  }
  return {
    ...layout,
    island: {
      ...rotated,
      xIn: Math.max(0, cx - nextBox.w / 2),
      yIn: Math.max(0, cy - nextBox.h / 2),
    },
  }
}

export function toggleIsland(layout: Layout, enabled: boolean): Layout {
  const creatingDefault = enabled && !layout.island
  const island = enabled ? { ...(layout.island ?? defaultIsland()), enabled: true } : layout.island ? { ...layout.island, enabled: false } : null
  const geo = layoutWallGeometry(layout.walls, island)
  return {
    ...layout,
    island: creatingDefault && geo.island?.enabled ? centerIslandInRoom(geo.walls, geo.island) : geo.island,
  }
}

export function upperBottomIn(room: RoomSettings): number {
  return room.counterHeightIn + room.backsplashGapIn
}

export function upperTopIn(room: RoomSettings): number {
  return Math.min(room.ceilingHeightIn, upperBottomIn(room) + room.upperHeightIn)
}
