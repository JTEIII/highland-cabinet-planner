import { itemOccupiesPlanRun } from './geometry'
import { newId } from './ids'
import { createLayoutFromPreset } from './rooms'
import type { Finish, HouseProject, Layout, RoomPresetId } from './types'

export const MAX_PROJECT_ROOMS = 12

export type AddRoomKind = 'kitchen' | 'bath-vanity' | 'laundry' | 'hallway' | 'bar-area' | 'custom'

export const ADD_ROOM_KINDS: { id: AddRoomKind; label: string; preset: RoomPresetId }[] = [
  { id: 'kitchen', label: 'Kitchen', preset: 'single-wall' },
  { id: 'bath-vanity', label: 'Bath Vanity', preset: 'bath-vanity' },
  { id: 'laundry', label: 'Laundry Room', preset: 'laundry' },
  { id: 'hallway', label: 'Hallway', preset: 'hallway' },
  { id: 'bar-area', label: 'Bar Area', preset: 'bar-area' },
  { id: 'custom', label: 'Custom Room', preset: 'custom' },
]

export function defaultRoomName(kind: AddRoomKind): string {
  return ADD_ROOM_KINDS.find((row) => row.id === kind)?.label ?? 'Room'
}

export function uniqueRoomName(project: HouseProject, base: string): string {
  const trimmed = base.trim() || 'Room'
  const names = new Set(project.rooms.map((room) => room.name))
  if (!names.has(trimmed)) return trimmed
  let n = 2
  while (names.has(`${trimmed} ${n}`)) n += 1
  return `${trimmed} ${n}`
}

export function activeRoom(project: HouseProject): Layout {
  return project.rooms.find((room) => room.id === project.activeRoomId) ?? project.rooms[0]
}

export function createProject(name = 'New House Project', finish: Finish = 'Shaker White'): HouseProject {
  const room = createLayoutFromPreset('single-wall', 'Kitchen')
  room.finish = finish
  return {
    version: 2,
    id: newId('project'),
    name,
    defaultFinish: finish,
    rooms: [room],
    activeRoomId: room.id,
  }
}

export function migrateLayoutToProject(layout: Layout, projectName?: string): HouseProject {
  return {
    version: 2,
    id: newId('project'),
    name: projectName ?? layout.name ?? 'New House Project',
    defaultFinish: layout.finish,
    rooms: [layout],
    activeRoomId: layout.id,
  }
}

export function addRoomToProject(
  project: HouseProject,
  kind: AddRoomKind,
  name?: string,
  finish: Finish = project.defaultFinish,
): HouseProject {
  if (project.rooms.length >= MAX_PROJECT_ROOMS) return project
  const preset = ADD_ROOM_KINDS.find((row) => row.id === kind)?.preset ?? 'custom'
  const room = createLayoutFromPreset(preset, uniqueRoomName(project, name?.trim() || defaultRoomName(kind)))
  room.finish = finish
  return {
    ...project,
    rooms: [...project.rooms, room],
    activeRoomId: room.id,
  }
}

export function renameRoomInProject(project: HouseProject, roomId: string, name: string): HouseProject {
  return {
    ...project,
    rooms: project.rooms.map((room) => (room.id === roomId ? { ...room, name } : room)),
  }
}

export function removeRoomFromProject(project: HouseProject, roomId: string): HouseProject {
  if (project.rooms.length <= 1) return project
  const rooms = project.rooms.filter((room) => room.id !== roomId)
  if (rooms.length === project.rooms.length) return project
  const activeRoomId = project.activeRoomId === roomId ? rooms[0].id : project.activeRoomId
  return { ...project, rooms, activeRoomId }
}

export function updateActiveRoom(project: HouseProject, layout: Layout): HouseProject {
  const roomId = project.rooms.some((room) => room.id === project.activeRoomId) ? project.activeRoomId : project.rooms[0]?.id
  return {
    ...project,
    rooms: project.rooms.map((room) => (room.id === roomId ? layout : room)),
    activeRoomId: layout.id === roomId ? project.activeRoomId : layout.id,
  }
}

/** Replace only the active room, keeping its id, name, finish, upper finish, and trim. */
export function replaceActiveRoomLayout(project: HouseProject, next: Layout): HouseProject {
  const current = activeRoom(project)
  const replacement: Layout = {
    ...next,
    id: current.id,
    name: current.name,
    finish: current.finish,
    ...(current.upperFinish && current.upperFinish !== current.finish ? { upperFinish: current.upperFinish } : {}),
    ...(current.trim && current.trim.length > 0 ? { trim: current.trim } : {}),
  }
  return {
    ...project,
    rooms: project.rooms.map((room) => (room.id === current.id ? replacement : room)),
    activeRoomId: current.id,
  }
}

export function setActiveRoom(project: HouseProject, roomId: string): HouseProject {
  if (!project.rooms.some((room) => room.id === roomId)) return project
  return { ...project, activeRoomId: roomId }
}

export function renameProject(project: HouseProject, name: string): HouseProject {
  return { ...project, name }
}

export function setProjectFinish(project: HouseProject, finish: Finish): HouseProject {
  return { ...project, defaultFinish: finish }
}

export function setRoomFinish(project: HouseProject, roomId: string, finish: Finish): HouseProject {
  return {
    ...project,
    rooms: project.rooms.map((room) => {
      if (room.id !== roomId) return room
      const next = { ...room, finish }
      if (next.upperFinish === finish) delete next.upperFinish
      return next
    }),
  }
}

export function setRoomUpperFinish(project: HouseProject, roomId: string, upperFinish: Finish | null): HouseProject {
  return {
    ...project,
    rooms: project.rooms.map((room) => {
      if (room.id !== roomId) return room
      const next = { ...room }
      if (!upperFinish || upperFinish === room.finish) delete next.upperFinish
      else next.upperFinish = upperFinish
      return next
    }),
  }
}

export function projectHasWork(project: HouseProject): boolean {
  return project.rooms.some((room) => room.walls.some((wall) => wall.items.length > 0 || wall.openings.length > 0) || Boolean(room.island?.items.length) || Boolean(room.trim?.length) || Boolean(room.upperFinish && room.upperFinish !== room.finish))
}

export function roomHasUpperItems(layout: Layout): boolean {
  return layout.walls.some((wall) => wall.items.some((item) => itemOccupiesPlanRun(item, 'upper')))
}

export function roomCabinetCount(layout: Layout): number {
  const wallCount = layout.walls.reduce((sum, wall) => sum + wall.items.length, 0)
  return wallCount + (layout.island?.enabled ? layout.island.items.length : 0)
}
