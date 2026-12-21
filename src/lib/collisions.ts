import { getSku } from './catalog'
import { formatInches } from './inches'
import {
  computeWalkways,
  cornerEndForItem,
  cornerReserveOnWall,
  hoodClearance,
  itemOccupiesRun,
  itemVerticalSpan,
  openingVerticalSpan,
  overlaps,
  verticalOverlap,
} from './geometry'
import type { Layout, LayoutWarning, PlacedItem, Wall } from './types'

function warn(
  severity: LayoutWarning['severity'],
  message: string,
  wallId?: string,
  itemId?: string,
): LayoutWarning {
  return { id: `${severity}-${wallId ?? 'room'}-${itemId ?? message}`, severity, wallId, itemId, message }
}

function runItems(wall: Wall, run: 'lower' | 'upper'): PlacedItem[] {
  return wall.items.filter((item) => itemOccupiesRun(item, run))
}

export function collectWarnings(layout: Layout): LayoutWarning[] {
  const warnings: LayoutWarning[] = []

  for (const wall of layout.walls) {
    for (const run of ['lower', 'upper'] as const) {
      const items = runItems(wall, run)
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          if (overlaps(items[i], items[j])) {
            warnings.push(
              warn(
                'error',
                `${wall.name}: ${items[i].sku} overlaps ${items[j].sku} on the ${run} run`,
                wall.id,
                items[i].id,
              ),
            )
          }
        }
        const item = items[i]
        if (item.offsetIn < -0.01 || item.offsetIn + item.widthIn > wall.lengthIn + 0.01) {
          warnings.push(warn('error', `${wall.name}: ${item.sku} extends past the wall ends`, wall.id, item.id))
        }
      }

      const reserve = cornerReserveOnWall(layout, wall, run)
      for (const item of items) {
        const sku = getSku(item.sku)
        if (sku?.isCorner) continue
        if (reserve.startIn > 0 && item.offsetIn < reserve.startIn - 0.01) {
          warnings.push(
            warn(
              'error',
              `${wall.name}: ${item.sku} hits the ${formatInches(reserve.startIn)} corner reserve at the start`,
              wall.id,
              item.id,
            ),
          )
        }
        if (reserve.endIn > 0 && item.offsetIn + item.widthIn > wall.lengthIn - reserve.endIn + 0.01) {
          warnings.push(
            warn(
              'error',
              `${wall.name}: ${item.sku} hits the ${formatInches(reserve.endIn)} corner reserve at the end`,
              wall.id,
              item.id,
            ),
          )
        }
      }
    }

    const talls = wall.items.filter((item) => {
      const sku = getSku(item.sku)
      return sku?.placement === 'both' || item.sku === 'FRIDGE36' || item.sku.startsWith('REP')
    })
    for (const tall of talls) {
      for (const other of wall.items) {
        if (other.id === tall.id) continue
        if (!overlaps(tall, other)) continue
        const tallSpan = itemVerticalSpan(tall, layout.room)
        const otherSpan = itemVerticalSpan(other, layout.room)
        if (!verticalOverlap(tallSpan.bottom, tallSpan.top, otherSpan.bottom, otherSpan.top)) continue
        warnings.push(
          warn('error', `${wall.name}: tall ${tall.sku} collides with ${other.sku}`, wall.id, tall.id),
        )
      }
    }

    for (const opening of wall.openings) {
      const openingSpan = openingVerticalSpan(opening)
      for (const item of wall.items) {
        if (!overlaps(item, opening)) continue
        const cab = itemVerticalSpan(item, layout.room)
        if (!verticalOverlap(cab.bottom, cab.top, openingSpan.bottom, openingSpan.top)) continue
        const noun = opening.kind === 'door' ? 'door' : 'window'
        warnings.push(
          warn(
            'error',
            `${wall.name}: ${item.sku} hits ${noun} at ${formatInches(opening.offsetIn)}`,
            wall.id,
            item.id,
          ),
        )
      }
    }

    const hood = hoodClearance(wall, layout.room)
    if (hood && hood.clearanceIn < hood.requiredIn) {
      warnings.push(
        warn(
          'warn',
          `${wall.name}: ${hood.hood.sku} clearance is ${formatInches(hood.clearanceIn)} (need ${formatInches(hood.requiredIn)} above range)`,
          wall.id,
          hood.hood.id,
        ),
      )
    } else if (wall.items.some((i) => i.sku === 'RANGE30') && !hood) {
      warnings.push(warn('info', `${wall.name}: range has no OTR microwave or hood above it`, wall.id))
    }

    for (const item of wall.items) {
      const sku = getSku(item.sku)
      if (!sku?.isCorner) continue
      const end = cornerEndForItem(wall, item)
      if (!end) {
        warnings.push(warn('warn', `${wall.name}: corner ${item.sku} should sit at a wall end`, wall.id, item.id))
      }
    }
  }

  if (layout.island?.enabled) {
    const island = layout.island
    for (let i = 0; i < island.items.length; i++) {
      const item = island.items[i]
      if (item.offsetIn < -0.01 || item.offsetIn + item.widthIn > island.widthIn + 0.01) {
        warnings.push(warn('error', `Island: ${item.sku} extends past the island end`, 'island', item.id))
      }
      for (let j = i + 1; j < island.items.length; j++) {
        if (overlaps(item, island.items[j])) {
          warnings.push(warn('error', `Island: ${item.sku} overlaps ${island.items[j].sku}`, 'island', item.id))
        }
      }
    }
  }

  const bath = layout.preset === 'bath-vanity'
  for (const walk of computeWalkways(layout)) {
    if (walk.status === 'tight') {
      warnings.push(warn('error', `${walk.label} walkway is ${formatInches(walk.clearanceIn)} (${bath ? 'tight under 21"' : 'tight under 36"'})`))
    } else if (walk.status === 'standard-tight') {
      warnings.push(warn('warn', `${walk.label} walkway is ${formatInches(walk.clearanceIn)} (${bath ? 'standard bathroom clearance is 24"' : 'standard work aisle is 42"'})`))
    }
  }

  return warnings
}
