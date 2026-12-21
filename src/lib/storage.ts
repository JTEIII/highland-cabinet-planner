import { migrateLayoutToProject } from './project'
import type { HouseProject, Layout, SavedLayoutIndex } from './types'
import { MAX_SHARE_TEXT_CHARS, validateProject } from './validateLayout'

const INDEX_KEY = 'highland-layout-index-v1'
const LAYOUT_PREFIX = 'highland-layout-v1:'
const ACTIVE_KEY = 'highland-layout-active-v1'
const PRELINK_BACKUP_KEY = 'highland-layout-prelink-backup-v1'
const PROJECT_INDEX_KEY = 'highland-project-index-v2'
const PROJECT_PREFIX = 'highland-project-v2:'
const PROJECT_ACTIVE_KEY = 'highland-project-active-v2'
const PROJECT_BACKUP_KEY = 'highland-project-prelink-backup-v2'

export function layoutHasWork(layout: Layout): boolean {
  return layout.walls.some((wall) => wall.items.length > 0 || wall.openings.length > 0)
    || Boolean(layout.island?.items.length)
    || Boolean(layout.trim?.length)
    || Boolean(layout.upperFinish && layout.upperFinish !== layout.finish)
}

export function projectHasWork(project: HouseProject): boolean {
  return project.rooms.some((room) => layoutHasWork(room))
}

function canUseStorage(): boolean {
  return typeof localStorage !== 'undefined'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function clampText(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return value.length > MAX_SHARE_TEXT_CHARS ? value.slice(0, MAX_SHARE_TEXT_CHARS) : value
}

function clampItems(items: unknown): unknown {
  if (!Array.isArray(items)) return items
  return items.map((item) => {
    if (!isRecord(item)) return item
    return { ...item, id: clampText(item.id), label: clampText(item.label) }
  })
}

function clampLayoutText(raw: unknown): unknown {
  if (!isRecord(raw)) return raw
  const walls = Array.isArray(raw.walls)
    ? raw.walls.map((wall) => {
        if (!isRecord(wall)) return wall
        return {
          ...wall,
          id: clampText(wall.id),
          name: clampText(wall.name),
          items: clampItems(wall.items),
        }
      })
    : raw.walls
  const island = isRecord(raw.island)
    ? { ...raw.island, name: clampText(raw.island.name), items: clampItems(raw.island.items) }
    : raw.island
  const trim = Array.isArray(raw.trim)
    ? raw.trim.map((item) => {
        if (!isRecord(item)) return item
        return { ...item, id: clampText(item.id), note: clampText(item.note) }
      })
    : raw.trim
  return {
    ...raw,
    id: clampText(raw.id),
    name: clampText(raw.name),
    walls,
    island,
    trim,
  }
}

/** Truncate local/saved names so a stored project still loads after the 120-char share-link cap. */
export function clampSavedProjectText(raw: unknown): unknown {
  if (!isRecord(raw)) return raw
  if (raw.version === 2 && Array.isArray(raw.rooms)) {
    return {
      ...raw,
      id: clampText(raw.id),
      name: clampText(raw.name),
      rooms: raw.rooms.map(clampLayoutText),
    }
  }
  return clampLayoutText(raw)
}

function parseProject(raw: string): HouseProject | null {
  try {
    const parsed = clampSavedProjectText(JSON.parse(raw) as unknown)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed as { version?: number }).version === 2) {
      const checked = validateProject(parsed)
      return checked.ok ? checked.project : null
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed as { version?: number }).version === 1 && Array.isArray((parsed as Layout).walls)) {
      return migrateLayoutToProject(parsed as Layout)
    }
    return null
  } catch {
    return null
  }
}

export function listSavedLayouts(): SavedLayoutIndex[] {
  if (!canUseStorage()) return []
  try {
    const projectRaw = localStorage.getItem(PROJECT_INDEX_KEY)
    if (projectRaw) {
      const parsed = JSON.parse(projectRaw) as SavedLayoutIndex[]
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
    const raw = localStorage.getItem(INDEX_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedLayoutIndex[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeIndex(index: SavedLayoutIndex[]): void {
  localStorage.setItem(PROJECT_INDEX_KEY, JSON.stringify(index))
}

export function autosaveProject(project: HouseProject): void {
  if (!canUseStorage()) return
  const saved = clampSavedProjectText(project) as HouseProject
  localStorage.setItem(PROJECT_PREFIX + saved.id, JSON.stringify(saved))
  localStorage.setItem(PROJECT_ACTIVE_KEY, saved.id)
}

export function autosaveLayout(layout: Layout): void {
  autosaveProject(migrateLayoutToProject(layout))
}

export function saveProject(project: HouseProject): void {
  if (!canUseStorage()) return
  const saved = clampSavedProjectText(project) as HouseProject
  autosaveProject(saved)
  const index = listSavedLayouts().filter((row) => row.id !== saved.id)
  index.unshift({ id: saved.id, name: saved.name, updatedAt: new Date().toISOString() })
  writeIndex(index)
}

export function saveLayout(layout: Layout): void {
  saveProject(migrateLayoutToProject(layout))
}

export function loadProject(id: string): HouseProject | null {
  if (!canUseStorage()) return null
  const projectRaw = localStorage.getItem(PROJECT_PREFIX + id)
  if (projectRaw) return parseProject(projectRaw)
  const layoutRaw = localStorage.getItem(LAYOUT_PREFIX + id)
  if (!layoutRaw) return null
  return parseProject(layoutRaw)
}

export function loadLayout(id: string): Layout | null {
  const project = loadProject(id)
  if (project) return project.rooms.find((room) => room.id === project.activeRoomId) ?? project.rooms[0] ?? null
  if (!canUseStorage()) return null
  try {
    const raw = localStorage.getItem(LAYOUT_PREFIX + id)
    if (!raw) return null
    return JSON.parse(raw) as Layout
  } catch {
    return null
  }
}

export function loadActiveProject(): HouseProject | null {
  if (!canUseStorage()) return null
  const projectId = localStorage.getItem(PROJECT_ACTIVE_KEY)
  if (projectId) {
    const project = loadProject(projectId)
    if (project) return project
  }
  const layoutId = localStorage.getItem(ACTIVE_KEY)
  if (!layoutId) return null
  const raw = localStorage.getItem(LAYOUT_PREFIX + layoutId)
  if (!raw) return null
  return parseProject(raw)
}

export function loadActiveLayout(): Layout | null {
  const project = loadActiveProject()
  if (!project) return null
  return project.rooms.find((room) => room.id === project.activeRoomId) ?? project.rooms[0] ?? null
}

export function deleteSavedLayout(id: string): void {
  if (!canUseStorage()) return
  localStorage.removeItem(PROJECT_PREFIX + id)
  localStorage.removeItem(LAYOUT_PREFIX + id)
  writeIndex(listSavedLayouts().filter((row) => row.id !== id))
  if (localStorage.getItem(PROJECT_ACTIVE_KEY) === id) localStorage.removeItem(PROJECT_ACTIVE_KEY)
  if (localStorage.getItem(ACTIVE_KEY) === id) localStorage.removeItem(ACTIVE_KEY)
}

export function exportProjectJson(project: HouseProject): string {
  return JSON.stringify(project, null, 2)
}

export function exportLayoutJson(layout: Layout): string {
  return JSON.stringify(layout, null, 2)
}

export function importProjectJson(raw: string): HouseProject {
  const parsed = clampSavedProjectText(JSON.parse(raw) as unknown)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed as { version?: number }).version === 2) {
    const checked = validateProject(parsed)
    if (!checked.ok) throw new Error('Not a Highland layout file')
    return checked.project
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed as { version?: number }).version === 1 && Array.isArray((parsed as Layout).walls)) {
    return migrateLayoutToProject(parsed as Layout)
  }
  throw new Error('Not a Highland layout file')
}

export function importLayoutJson(raw: string): Layout {
  const project = importProjectJson(raw)
  return project.rooms.find((room) => room.id === project.activeRoomId) ?? project.rooms[0]
}

export function loadPreLinkBackupProject(): HouseProject | null {
  if (!canUseStorage()) return null
  const projectRaw = localStorage.getItem(PROJECT_BACKUP_KEY)
  if (projectRaw) return parseProject(projectRaw)
  try {
    const raw = localStorage.getItem(PRELINK_BACKUP_KEY)
    if (!raw) return null
    return parseProject(raw)
  } catch {
    return null
  }
}

export function loadPreLinkBackup(): Layout | null {
  const project = loadPreLinkBackupProject()
  if (!project) return null
  return project.rooms.find((room) => room.id === project.activeRoomId) ?? project.rooms[0] ?? null
}

export function savePreLinkBackupProject(project: HouseProject): void {
  if (!canUseStorage()) return
  localStorage.setItem(PROJECT_BACKUP_KEY, JSON.stringify(clampSavedProjectText(project)))
}

export function savePreLinkBackup(layout: Layout): void {
  savePreLinkBackupProject(migrateLayoutToProject(layout))
}

export function clearPreLinkBackup(): void {
  if (!canUseStorage()) return
  localStorage.removeItem(PROJECT_BACKUP_KEY)
  localStorage.removeItem(PRELINK_BACKUP_KEY)
}

/** Keep the first pre-link backup so reloading the same share URL cannot replace earlier local work. */
export function rememberPreLinkBackupProject(current: HouseProject): HouseProject | null {
  const existing = loadPreLinkBackupProject()
  if (existing) return existing
  if (!projectHasWork(current)) return null
  savePreLinkBackupProject(current)
  return current
}

export function rememberPreLinkBackup(current: Layout): Layout | null {
  const existing = loadPreLinkBackup()
  if (existing) return existing
  if (!layoutHasWork(current)) return null
  savePreLinkBackup(current)
  return current
}

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
