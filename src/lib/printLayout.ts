import { planBounds } from './geometry'
import type { Layout, Wall } from './types'

export type PrintPageOrientation = 'portrait' | 'landscape'

/** Tall rooms print the overhead plan on a portrait page so the drawing can fill the sheet. */
export function planPrintOrientation(layout: Layout): PrintPageOrientation {
  const bounds = planBounds(layout)
  return bounds.h > bounds.w * 1.15 ? 'portrait' : 'landscape'
}

/** Empty walls have no cabinets, appliances, fillers, or openings to draw. */
export function wallElevationHasContent(wall: Wall): boolean {
  return wall.items.length > 0 || wall.openings.length > 0
}

export function printElevationWalls(walls: Wall[], skipEmpty: boolean): Wall[] {
  return skipEmpty ? walls.filter(wallElevationHasContent) : walls
}
