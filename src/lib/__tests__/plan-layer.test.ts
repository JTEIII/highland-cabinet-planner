import { describe, expect, it } from 'vitest'
import {
  ghostVisibleOnPlanLayer,
  planGhostRunsForItem,
  planGhostRunsForSku,
  planLayerItems,
  planLayerShowsIsland,
  planLayerShowsWalkways,
} from '../geometry'
import { placeSku, placeSkuOnIsland } from '../layout'
import { createLayoutFromPreset, toggleIsland } from '../rooms'

function kitchenWithRuns() {
  let layout = createLayoutFromPreset('single-wall', 'Layer kitchen')
  const wallId = layout.walls[0].id
  layout = placeSku(layout, wallId, 'B30', 'lower', 0)
  layout = placeSku(layout, wallId, 'SB36', 'lower', 30)
  layout = placeSku(layout, wallId, 'PC3096', 'lower', 66)
  layout = placeSku(layout, wallId, 'FRIDGE36', 'lower', 96)
  layout = placeSku(layout, wallId, 'W3042', 'upper', 0)
  layout = placeSku(layout, wallId, 'WF342', 'upper', 30)
  layout = placeSku(layout, wallId, 'OTR30', 'upper', 36)
  layout = toggleIsland(layout, true)
  layout = placeSkuOnIsland(layout, 'B24', 0)
  return layout
}

describe('top-down plan layers', () => {
  it('keeps base, tall, fridge, and island items on the lower plan and omits wall uppers', () => {
    const layout = kitchenWithRuns()
    const wallItems = planLayerItems(layout.walls[0].items, 'lower')
    const skus = wallItems.map((item) => item.sku)
    expect(skus).toEqual(expect.arrayContaining(['B30', 'SB36', 'PC3096', 'FRIDGE36']))
    expect(skus).not.toContain('W3042')
    expect(skus).not.toContain('WF342')
    expect(skus).not.toContain('OTR30')
    expect(planLayerShowsIsland('lower')).toBe(true)
    expect(planLayerShowsWalkways('lower')).toBe(true)
    expect(layout.island?.items.map((item) => item.sku)).toContain('B24')
  })

  it('keeps wall uppers and tall blockers on the upper plan and omits base-only and island items', () => {
    const layout = kitchenWithRuns()
    const wallItems = planLayerItems(layout.walls[0].items, 'upper')
    const skus = wallItems.map((item) => item.sku)
    expect(skus).toEqual(expect.arrayContaining(['W3042', 'WF342', 'OTR30', 'PC3096', 'FRIDGE36']))
    expect(skus).not.toContain('B30')
    expect(skus).not.toContain('SB36')
    expect(planLayerShowsIsland('upper')).toBe(false)
    expect(planLayerShowsWalkways('upper')).toBe(false)
    expect(planLayerItems(layout.island?.items ?? [], 'upper')).toHaveLength(0)
  })

  it('shows drag ghosts only on the matching plan layer', () => {
    const layout = kitchenWithRuns()
    const base = layout.walls[0].items.find((item) => item.sku === 'B30')!
    const upper = layout.walls[0].items.find((item) => item.sku === 'W3042')!
    const tall = layout.walls[0].items.find((item) => item.sku === 'PC3096')!
    const island = layout.island!.items[0]

    expect(ghostVisibleOnPlanLayer({ wallId: layout.walls[0].id, ...planGhostRunsForItem(base) }, 'lower')).toBe(true)
    expect(ghostVisibleOnPlanLayer({ wallId: layout.walls[0].id, ...planGhostRunsForItem(base) }, 'upper')).toBe(false)
    expect(ghostVisibleOnPlanLayer({ wallId: layout.walls[0].id, ...planGhostRunsForItem(upper) }, 'lower')).toBe(false)
    expect(ghostVisibleOnPlanLayer({ wallId: layout.walls[0].id, ...planGhostRunsForItem(upper) }, 'upper')).toBe(true)
    expect(ghostVisibleOnPlanLayer({ wallId: layout.walls[0].id, ...planGhostRunsForItem(tall) }, 'lower')).toBe(true)
    expect(ghostVisibleOnPlanLayer({ wallId: layout.walls[0].id, ...planGhostRunsForItem(tall) }, 'upper')).toBe(true)
    expect(ghostVisibleOnPlanLayer({ wallId: 'island', ...planGhostRunsForItem(island) }, 'lower')).toBe(true)
    expect(ghostVisibleOnPlanLayer({ wallId: 'island', ...planGhostRunsForItem(island) }, 'upper')).toBe(false)
    expect(planGhostRunsForSku('W3042', 'upper')).toEqual({ lower: false, upper: true })
    expect(planGhostRunsForSku('B30', 'lower')).toEqual({ lower: true, upper: false })
    expect(planGhostRunsForSku('PC3096', 'lower')).toEqual({ lower: true, upper: true })
  })
})
