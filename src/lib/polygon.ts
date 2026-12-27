import { newId } from './ids'
import type { Layout, Opening, PlanVertex, PlacedItem, Wall } from './types'

export const MIN_POLYGON_VERTICES = 3
export const MAX_POLYGON_VERTICES = 12
export const MIN_POLYGON_WALL_IN = 3
export const POLYGON_CLOSE_TOLERANCE_IN = 0.51
export const POLYGON_EDGE_MATCH_TOLERANCE_IN = 1e-3
export const POLYGON_SELF_INTERSECT_MESSAGE =
  'Walls cannot cross each other — adjust the corner coordinates so the outline does not self-intersect.'

export const POLYGON_STARTERS: { id: string; label: string; vertices: PlanVertex[] }[] = [
  {
    id: 'rectangle',
    label: 'Rectangle',
    vertices: [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 96 },
      { x: 0, y: 96 },
    ],
  },
  {
    id: 'l-cut',
    label: 'L-Cut',
    vertices: [
      { x: 0, y: 0 },
      { x: 144, y: 0 },
      { x: 144, y: 72 },
      { x: 72, y: 72 },
      { x: 72, y: 120 },
      { x: 0, y: 120 },
    ],
  },
  {
    id: 'angled-corner',
    label: 'Angled Corner',
    vertices: [
      { x: 0, y: 0 },
      { x: 108, y: 0 },
      { x: 108, y: 60 },
      { x: 84, y: 84 },
      { x: 0, y: 84 },
      { x: 0, y: 36 },
    ],
  },
]

export function snapPolygonCoord(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(value * 8) / 8
}

export function snapPolygonVertices(vertices: PlanVertex[]): PlanVertex[] {
  return vertices.map((vertex) => ({ x: snapPolygonCoord(vertex.x), y: snapPolygonCoord(vertex.y) }))
}

export function polygonSignedArea(vertices: PlanVertex[]): number {
  let area = 0
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i]
    const b = vertices[(i + 1) % vertices.length]
    area += a.x * b.y - b.x * a.y
  }
  return area / 2
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by)
}

function wallEnd(wall: Pick<Wall, 'originX' | 'originY' | 'dirX' | 'dirY' | 'lengthIn'>): PlanVertex {
  return {
    x: wall.originX + wall.dirX * wall.lengthIn,
    y: wall.originY + wall.dirY * wall.lengthIn,
  }
}

export function dropClosingVertex(vertices: PlanVertex[]): PlanVertex[] {
  if (vertices.length < 2) return vertices
  const first = vertices[0]
  const last = vertices[vertices.length - 1]
  if (dist(first.x, first.y, last.x, last.y) <= 0.01) return vertices.slice(0, -1)
  return vertices
}

export function polygonValidationError(vertices: PlanVertex[]): string | null {
  const loop = dropClosingVertex(vertices)
  if (loop.length < MIN_POLYGON_VERTICES) return 'A polygon room needs at least 3 corners'
  if (loop.length > MAX_POLYGON_VERTICES) return `A polygon room cannot include more than ${MAX_POLYGON_VERTICES} corners`
  if (loop.some((vertex) => !Number.isFinite(vertex.x) || !Number.isFinite(vertex.y))) {
    return 'Polygon corners must be finite inch coordinates'
  }
  for (let i = 0; i < loop.length; i++) {
    for (let j = i + 1; j < loop.length; j++) {
      if (dist(loop[i].x, loop[i].y, loop[j].x, loop[j].y) <= POLYGON_EDGE_MATCH_TOLERANCE_IN) {
        return 'Polygon corners must be unique — two corners cannot occupy the same point'
      }
    }
  }
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]
    const b = loop[(i + 1) % loop.length]
    if (dist(a.x, a.y, b.x, b.y) < MIN_POLYGON_WALL_IN - 0.001) {
      return 'Polygon walls must be at least 3 inches and cannot collapse to a point'
    }
  }
  if (Math.abs(polygonSignedArea(loop)) < 1) return 'Polygon corners cannot be collinear or collapse to zero area'
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]
    const b = loop[(i + 1) % loop.length]
    const c = loop[(i + 2) % loop.length]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(cross) < 0.05 && dist(a.x, a.y, c.x, c.y) + 0.05 < dist(a.x, a.y, b.x, b.y) + dist(b.x, b.y, c.x, c.y)) {
      return 'Polygon corners cannot be collinear'
    }
  }
  if (polygonSelfIntersects(loop)) return POLYGON_SELF_INTERSECT_MESSAGE
  return null
}

function orient(a: PlanVertex, b: PlanVertex, c: PlanVertex): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

function pointOnSegment(a: PlanVertex, b: PlanVertex, p: PlanVertex, eps: number): boolean {
  if (Math.abs(orient(a, b, p)) > eps) return false
  return (
    p.x >= Math.min(a.x, b.x) - eps &&
    p.x <= Math.max(a.x, b.x) + eps &&
    p.y >= Math.min(a.y, b.y) - eps &&
    p.y <= Math.max(a.y, b.y) + eps
  )
}

function segmentsIntersect(a: PlanVertex, b: PlanVertex, c: PlanVertex, d: PlanVertex): boolean {
  const scale = Math.max(1, dist(a.x, a.y, b.x, b.y), dist(c.x, c.y, d.x, d.y))
  const eps = 1e-6 * scale
  const o1 = orient(a, b, c)
  const o2 = orient(a, b, d)
  const o3 = orient(c, d, a)
  const o4 = orient(c, d, b)
  const crosses =
    ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
  if (crosses) return true
  if (Math.abs(o1) <= eps && pointOnSegment(a, b, c, eps)) return true
  if (Math.abs(o2) <= eps && pointOnSegment(a, b, d, eps)) return true
  if (Math.abs(o3) <= eps && pointOnSegment(c, d, a, eps)) return true
  if (Math.abs(o4) <= eps && pointOnSegment(c, d, b, eps)) return true
  return false
}

function edgesAreAdjacent(i: number, j: number, count: number): boolean {
  return i === j || (i + 1) % count === j || (j + 1) % count === i
}

/** True when any non-adjacent walls cross, touch, or overlap. */
export function polygonSelfIntersects(vertices: PlanVertex[]): boolean {
  const loop = dropClosingVertex(vertices)
  const count = loop.length
  if (count < 4) return false
  for (let i = 0; i < count; i++) {
    const a = loop[i]
    const b = loop[(i + 1) % count]
    for (let j = i + 1; j < count; j++) {
      if (edgesAreAdjacent(i, j, count)) continue
      const c = loop[j]
      const d = loop[(j + 1) % count]
      if (segmentsIntersect(a, b, c, d)) return true
    }
  }
  return false
}

export function wallsFormClosedLoop(walls: Wall[]): boolean {
  if (walls.length < MIN_POLYGON_VERTICES) return false
  if (!walls.every((wall) => wall.role === 'free')) return false
  for (let i = 0; i < walls.length; i++) {
    const end = wallEnd(walls[i])
    const next = walls[(i + 1) % walls.length]
    if (dist(end.x, end.y, next.originX, next.originY) > POLYGON_CLOSE_TOLERANCE_IN) return false
  }
  return true
}

export function polygonFromWalls(walls: Wall[]): PlanVertex[] | null {
  if (!wallsFormClosedLoop(walls)) return null
  return walls.map((wall) => ({ x: wall.originX, y: wall.originY }))
}

export function layoutPolygonVertices(layout: Layout): PlanVertex[] | null {
  if (layout.polygon && layout.polygon.length >= MIN_POLYGON_VERTICES) return layout.polygon
  return polygonFromWalls(layout.walls)
}

function clampItem(wallLength: number, item: PlacedItem): PlacedItem | null {
  if (item.widthIn > wallLength + 0.01) return null
  const maxOffset = Math.max(0, wallLength - item.widthIn)
  return { ...item, offsetIn: Math.min(Math.max(0, item.offsetIn), maxOffset) }
}

function clampOpeningToWall(wallLength: number, opening: Opening): Opening | null {
  if (opening.widthIn > wallLength + 0.01) return null
  const maxOffset = Math.max(0, wallLength - opening.widthIn)
  return { ...opening, offsetIn: Math.min(Math.max(0, opening.offsetIn), maxOffset) }
}

function wallLetter(index: number): string {
  return `Wall ${String.fromCharCode(65 + (index % 26))}`
}

function nearPoint(a: PlanVertex, b: PlanVertex, tolerance = POLYGON_EDGE_MATCH_TOLERANCE_IN): boolean {
  return dist(a.x, a.y, b.x, b.y) <= tolerance
}

function wallStartPoint(wall: Wall): PlanVertex {
  return { x: wall.originX, y: wall.originY }
}

interface PolygonEdge {
  start: PlanVertex
  end: PlanVertex
  lengthIn: number
  dirX: number
  dirY: number
  inwardX: number
  inwardY: number
}

function polygonEdges(loop: PlanVertex[]): PolygonEdge[] {
  const area = polygonSignedArea(loop)
  const inwardLeft = area >= 0
  return loop.map((origin, index) => {
    const next = loop[(index + 1) % loop.length]
    const dx = next.x - origin.x
    const dy = next.y - origin.y
    const lengthIn = Math.hypot(dx, dy)
    const dirX = lengthIn > 1e-9 ? dx / lengthIn || 0 : 1
    const dirY = lengthIn > 1e-9 ? dy / lengthIn || 0 : 0
    return {
      start: origin,
      end: next,
      lengthIn,
      dirX,
      dirY,
      inwardX: (inwardLeft ? -dirY : dirY) || 0,
      inwardY: (inwardLeft ? dirX : -dirX) || 0,
    }
  })
}

/**
 * Keep prior wall contents on the same physical edge.
 * Exact endpoint matches win. A moved corner keeps the two resized walls.
 * A removed corner leaves the merged chord empty instead of shifting later walls.
 * A split edge keeps the original wall on the half that still starts at the old corner.
 */
function matchPriorWalls(edges: PolygonEdge[], existingWalls: Wall[]): Array<Wall | undefined> {
  const assigned: Array<Wall | undefined> = edges.map(() => undefined)
  const used = new Set<string>()

  edges.forEach((edge, edgeIndex) => {
    const exact = existingWalls.find(
      (wall) => !used.has(wall.id) && nearPoint(edge.start, wallStartPoint(wall)) && nearPoint(edge.end, wallEnd(wall)),
    )
    if (!exact) return
    assigned[edgeIndex] = exact
    used.add(exact.id)
  })

  const unmatchedEdges = edges
    .map((edge, edgeIndex) => ({ edge, edgeIndex }))
    .filter((row) => !assigned[row.edgeIndex])
  const unmatchedWalls = existingWalls.filter((wall) => !used.has(wall.id))

  for (const { edge, edgeIndex } of unmatchedEdges) {
    const candidates = unmatchedWalls.filter((wall) => {
      if (used.has(wall.id)) return false
      const startMatch = nearPoint(edge.start, wallStartPoint(wall))
      const endMatch = nearPoint(edge.end, wallEnd(wall))
      return (startMatch && !endMatch) || (endMatch && !startMatch)
    })
    if (candidates.length !== 1) continue
    const wall = candidates[0]
    const claimedBy = unmatchedEdges.filter((row) => {
      if (assigned[row.edgeIndex]) return false
      const startMatch = nearPoint(row.edge.start, wallStartPoint(wall))
      const endMatch = nearPoint(row.edge.end, wallEnd(wall))
      return (startMatch && !endMatch) || (endMatch && !startMatch)
    })
    const startHalf = claimedBy.find((row) => nearPoint(row.edge.start, wallStartPoint(wall)))
    const chosen = startHalf ?? claimedBy[0]
    if (!chosen || chosen.edgeIndex !== edgeIndex) continue
    assigned[edgeIndex] = wall
    used.add(wall.id)
  }

  return assigned
}

function uniqueWallName(index: number, usedNames: Set<string>): string {
  const base = wallLetter(index)
  if (!usedNames.has(base)) return base
  let n = 2
  while (usedNames.has(`${base} ${n}`)) n += 1
  return `${base} ${n}`
}

/** Build inward-facing free walls from an ordered closed loop of plan vertices. */
export function wallsFromPolygon(vertices: PlanVertex[], existingWalls: Wall[] = []): Wall[] {
  const loop = snapPolygonVertices(dropClosingVertex(vertices))
  const edges = polygonEdges(loop)
  const matched = matchPriorWalls(edges, existingWalls)
  const usedNames = new Set<string>()
  return edges.map((edge, index) => {
    const previous = matched[index]
    const items = (previous?.items ?? []).map((item) => clampItem(edge.lengthIn, item)).filter((item): item is PlacedItem => Boolean(item))
    const openings = (previous?.openings ?? [])
      .map((opening) => clampOpeningToWall(edge.lengthIn, opening))
      .filter((opening): opening is Opening => Boolean(opening))
    const name = previous?.name?.trim() || uniqueWallName(index, usedNames)
    usedNames.add(name)
    return {
      id: previous?.id ?? newId('wall'),
      name,
      lengthIn: edge.lengthIn,
      role: 'free',
      originX: edge.start.x,
      originY: edge.start.y,
      dirX: edge.dirX,
      dirY: edge.dirY,
      inwardX: edge.inwardX,
      inwardY: edge.inwardY,
      items,
      openings,
    }
  })
}

export function applyPolygonToLayout(layout: Layout, vertices: PlanVertex[]): Layout {
  const loop = snapPolygonVertices(dropClosingVertex(vertices))
  const error = polygonValidationError(loop)
  if (error) return layout
  return {
    ...layout,
    preset: 'custom',
    polygon: loop,
    walls: wallsFromPolygon(loop, layout.walls),
  }
}

export function pointInPolygon(point: PlanVertex, vertices: PlanVertex[]): boolean {
  let inside = false
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[i]
    const b = vertices[j]
    const intersects = a.y > point.y !== b.y > point.y
      && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y + 0.0) + a.x
    if (intersects) inside = !inside
  }
  return inside
}

export function wallPoseNeedsShare(wall: Wall, layout: Layout): boolean {
  if (layout.polygon && layout.polygon.length >= MIN_POLYGON_VERTICES) return true
  if (wallsFormClosedLoop(layout.walls)) return true
  const axisAligned = Math.abs(wall.dirX) < 1e-6 || Math.abs(wall.dirY) < 1e-6
  return !axisAligned
}
