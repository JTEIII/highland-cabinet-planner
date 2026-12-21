import type { Layout, SavedLayoutIndex } from './types'

const INDEX_KEY = 'highland-layout-index-v1'
const LAYOUT_PREFIX = 'highland-layout-v1:'
const ACTIVE_KEY = 'highland-layout-active-v1'
const PRELINK_BACKUP_KEY = 'highland-layout-prelink-backup-v1'

export function layoutHasWork(layout: Layout): boolean {
  return layout.walls.some((wall) => wall.items.length > 0 || wall.openings.length > 0) || Boolean(layout.island?.items.length)
}

function canUseStorage(): boolean {
  return typeof localStorage !== 'undefined'
}

export function listSavedLayouts(): SavedLayoutIndex[] {
  if (!canUseStorage()) return []
  try {
    const raw = localStorage.getItem(INDEX_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedLayoutIndex[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeIndex(index: SavedLayoutIndex[]): void {
  localStorage.setItem(INDEX_KEY, JSON.stringify(index))
}

export function autosaveLayout(layout: Layout): void {
  if (!canUseStorage()) return
  localStorage.setItem(LAYOUT_PREFIX + layout.id, JSON.stringify(layout))
  localStorage.setItem(ACTIVE_KEY, layout.id)
}

export function saveLayout(layout: Layout): void {
  if (!canUseStorage()) return
  autosaveLayout(layout)
  const index = listSavedLayouts().filter((row) => row.id !== layout.id)
  index.unshift({ id: layout.id, name: layout.name, updatedAt: new Date().toISOString() })
  writeIndex(index)
}

export function loadLayout(id: string): Layout | null {
  if (!canUseStorage()) return null
  try {
    const raw = localStorage.getItem(LAYOUT_PREFIX + id)
    if (!raw) return null
    return JSON.parse(raw) as Layout
  } catch {
    return null
  }
}

export function loadActiveLayout(): Layout | null {
  if (!canUseStorage()) return null
  const id = localStorage.getItem(ACTIVE_KEY)
  if (!id) return null
  return loadLayout(id)
}

export function deleteSavedLayout(id: string): void {
  if (!canUseStorage()) return
  localStorage.removeItem(LAYOUT_PREFIX + id)
  writeIndex(listSavedLayouts().filter((row) => row.id !== id))
  if (localStorage.getItem(ACTIVE_KEY) === id) localStorage.removeItem(ACTIVE_KEY)
}

export function exportLayoutJson(layout: Layout): string {
  return JSON.stringify(layout, null, 2)
}

export function importLayoutJson(raw: string): Layout {
  const parsed = JSON.parse(raw) as Layout
  if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.walls)) {
    throw new Error('Not a Highland layout file')
  }
  return parsed
}

export function loadPreLinkBackup(): Layout | null {
  if (!canUseStorage()) return null
  try {
    const raw = localStorage.getItem(PRELINK_BACKUP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Layout
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.walls)) return null
    return parsed
  } catch {
    return null
  }
}

export function savePreLinkBackup(layout: Layout): void {
  if (!canUseStorage()) return
  localStorage.setItem(PRELINK_BACKUP_KEY, JSON.stringify(layout))
}

export function clearPreLinkBackup(): void {
  if (!canUseStorage()) return
  localStorage.removeItem(PRELINK_BACKUP_KEY)
}

/** Keep the first pre-link backup so reloading the same share URL cannot replace earlier local work. */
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
