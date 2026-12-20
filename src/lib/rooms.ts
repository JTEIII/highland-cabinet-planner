import { newId } from './ids'
import type { Island, Layout, RoomPresetId, RoomSettings, UpperHeight, Wall, WallRole } from './types'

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
        walls: [{ name: 'Vanity Wall', lengthIn: 72, role: 'north' }],
        island: false,
        room: { upperHeightIn: 30 },
      }
  }
}

function setPose(wall: Wall, originX: number, originY: number, dirX: number, dirY: number, inwardX: number, inwardY: number): Wall {
  return { ...wall, originX, originY, dirX, dirY, inwardX, inwardY }
}

/** Place walls in plan inches. North wall sits at the top; cabinets face into the room. */
export function layoutWallGeometry(walls: Wall[], island: Island | null): { walls: Wall[]; island: Island | null } {
  const byRole = (role: WallRole) => walls.find((w) => w.role === role)
  const north = byRole('north')
  const west = byRole('west')
  const east = byRole('east')
  const south = byRole('south')
  const free = walls.filter((w) => w.role === 'free')

  const roomDepth = Math.max(west?.lengthIn ?? 0, east?.lengthIn ?? 0, 96)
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
    const posed = setPose(wall, 0, cursorY, 1, 0, 0, 1)
    cursorY += 48
    return posed
  })

  void free

  let nextIsland = island
  if (island?.enabled) {
    const roomW = north?.lengthIn ?? south?.lengthIn ?? 144
    const roomD = west || east ? roomDepth : south ? baseDepth + galleyGap + baseDepth : 120
    nextIsland = {
      ...island,
      xIn: Math.max(36, (roomW - island.widthIn) / 2),
      yIn: Math.max(48, (roomD - island.depthIn) / 2 + 12),
    }
  }

  return { walls: withFree, island: nextIsland }
}

export function createLayoutFromPreset(preset: RoomPresetId, name?: string): Layout {
  const seeds = seedsForPreset(preset)
  const room: RoomSettings = { ...DEFAULT_ROOM, ...seeds.room }
  const walls = seeds.walls.map(wallFromSeed)
  const island = seeds.island ? defaultIsland() : null
  const geo = layoutWallGeometry(walls, island)
  return {
    version: 1,
    id: newId('layout'),
    name: name ?? ROOM_PRESETS.find((p) => p.id === preset)?.label ?? 'Layout',
    finish: 'Shaker White',
    preset,
    room,
    walls: geo.walls,
    island: geo.island,
  }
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
  const walls = layout.walls.map((w) => (w.id === wallId ? { ...w, lengthIn } : w))
  const geo = layoutWallGeometry(walls, layout.island)
  return { ...layout, walls: geo.walls, island: geo.island }
}

export function addCustomWall(layout: Layout, name = `Wall ${String.fromCharCode(65 + layout.walls.length)}`): Layout {
  const wall = wallFromSeed({ name, lengthIn: 96, role: 'free' })
  const walls = [...layout.walls, wall]
  const geo = layoutWallGeometry(walls, layout.island)
  return { ...layout, preset: 'custom', walls: geo.walls, island: geo.island }
}

export function removeWall(layout: Layout, wallId: string): Layout {
  if (layout.walls.length <= 1) return layout
  const walls = layout.walls.filter((w) => w.id !== wallId)
  const geo = layoutWallGeometry(walls, layout.island)
  return { ...layout, preset: 'custom', walls: geo.walls, island: geo.island }
}

export function setIslandSize(layout: Layout, widthIn: number, depthIn: number): Layout {
  if (!layout.island) return layout
  const island = { ...layout.island, widthIn, depthIn }
  const geo = layoutWallGeometry(layout.walls, island)
  return { ...layout, island: geo.island }
}

export function toggleIsland(layout: Layout, enabled: boolean): Layout {
  const island = enabled ? { ...(layout.island ?? defaultIsland()), enabled: true } : layout.island ? { ...layout.island, enabled: false } : null
  const geo = layoutWallGeometry(layout.walls, island)
  return { ...layout, island: geo.island }
}

export function upperBottomIn(room: RoomSettings): number {
  return room.counterHeightIn + room.backsplashGapIn
}

export function upperTopIn(room: RoomSettings): number {
  return Math.min(room.ceilingHeightIn, upperBottomIn(room) + room.upperHeightIn)
}
