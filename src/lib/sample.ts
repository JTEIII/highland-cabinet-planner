import { newId } from './ids'
import { createLayoutFromPreset, layoutWallGeometry } from './rooms'
import type { Layout, Opening, PlacedItem, Wall } from './types'

function item(partial: Omit<PlacedItem, 'id'>): PlacedItem {
  return { ...partial, id: newId('item') }
}

function opening(partial: Omit<Opening, 'id'>): Opening {
  return { ...partial, id: newId('open') }
}

/** Fictional demo kitchen. No customer or job-site data. */
export function createSampleLShape(): Layout {
  const base = createLayoutFromPreset('l-shape', 'Sample L-Shape Kitchen')
  const wallA = base.walls.find((w) => w.role === 'north')
  const wallB = base.walls.find((w) => w.role === 'west')
  if (!wallA || !wallB) return base

  const a: Wall = {
    ...wallA,
    name: 'Wall A',
    lengthIn: 168,
    items: [
      item({ sku: 'BLS36', run: 'lower', offsetIn: 0, widthIn: 36, heightIn: 34.5, depthIn: 24 }),
      item({ sku: 'B24', run: 'lower', offsetIn: 36, widthIn: 24, heightIn: 34.5, depthIn: 24 }),
      item({ sku: 'RANGE30', run: 'lower', offsetIn: 60, widthIn: 30, heightIn: 36, depthIn: 26 }),
      item({ sku: 'B18', run: 'lower', offsetIn: 90, widthIn: 18, heightIn: 34.5, depthIn: 24 }),
      item({ sku: '3DB24', run: 'lower', offsetIn: 108, widthIn: 24, heightIn: 34.5, depthIn: 24 }),
      item({ sku: 'B30', run: 'lower', offsetIn: 132, widthIn: 30, heightIn: 34.5, depthIn: 24 }),
      item({
        sku: 'TF6-96',
        run: 'lower',
        offsetIn: 162,
        widthIn: 6,
        heightIn: 96,
        depthIn: 0.75,
        stockSku: 'TF6-96',
        cutWidthIn: 6,
        label: 'F 6"',
      }),
      item({ sku: 'WDC2442', run: 'upper', offsetIn: 0, widthIn: 24, heightIn: 42, depthIn: 12 }),
      item({ sku: 'W1242', run: 'upper', offsetIn: 24, widthIn: 12, heightIn: 42, depthIn: 12 }),
      item({ sku: 'W2442', run: 'upper', offsetIn: 36, widthIn: 24, heightIn: 42, depthIn: 12 }),
      item({ sku: 'OTR30', run: 'upper', offsetIn: 60, widthIn: 30, heightIn: 17, depthIn: 16 }),
      item({ sku: 'W1842', run: 'upper', offsetIn: 90, widthIn: 18, heightIn: 42, depthIn: 12 }),
      item({ sku: 'W2442', run: 'upper', offsetIn: 108, widthIn: 24, heightIn: 42, depthIn: 12 }),
      item({ sku: 'W3042', run: 'upper', offsetIn: 132, widthIn: 30, heightIn: 42, depthIn: 12 }),
      item({
        sku: 'WF642',
        run: 'upper',
        offsetIn: 162,
        widthIn: 6,
        heightIn: 42,
        depthIn: 0.75,
        stockSku: 'WF642',
        cutWidthIn: 6,
        label: 'F 6"',
      }),
    ],
    openings: [],
  }

  const b: Wall = {
    ...wallB,
    name: 'Wall B',
    lengthIn: 150,
    items: [
      item({ sku: 'SB36', run: 'lower', offsetIn: 36, widthIn: 36, heightIn: 34.5, depthIn: 24 }),
      item({ sku: '3DB24', run: 'lower', offsetIn: 72, widthIn: 24, heightIn: 34.5, depthIn: 24 }),
      item({ sku: 'B18', run: 'lower', offsetIn: 96, widthIn: 18, heightIn: 34.5, depthIn: 24 }),
      item({ sku: 'DW24', run: 'lower', offsetIn: 114, widthIn: 24, heightIn: 34.5, depthIn: 24 }),
      item({ sku: 'B12', run: 'lower', offsetIn: 138, widthIn: 12, heightIn: 34.5, depthIn: 24 }),
      item({ sku: 'W3042', run: 'upper', offsetIn: 24, widthIn: 30, heightIn: 42, depthIn: 12 }),
      item({
        sku: 'CUT-WF342',
        run: 'upper',
        offsetIn: 54,
        widthIn: 1.5,
        heightIn: 42,
        depthIn: 0.75,
        stockSku: 'WF342',
        cutWidthIn: 1.5,
        label: 'F 1.5"',
      }),
      item({ sku: 'W2442', run: 'upper', offsetIn: 96, widthIn: 24, heightIn: 42, depthIn: 12 }),
      item({ sku: 'W2442', run: 'upper', offsetIn: 120, widthIn: 24, heightIn: 42, depthIn: 12 }),
      item({
        sku: 'WF642',
        run: 'upper',
        offsetIn: 144,
        widthIn: 6,
        heightIn: 42,
        depthIn: 0.75,
        stockSku: 'WF642',
        cutWidthIn: 6,
        label: 'F 6"',
      }),
    ],
    openings: [
      opening({ kind: 'window', offsetIn: 57, widthIn: 30, heightIn: 36, sillIn: 42 }),
    ],
  }

  const walls = base.walls.map((w) => (w.id === wallA.id ? { ...a, id: wallA.id } : w.id === wallB.id ? { ...b, id: wallB.id } : w))
  const geo = layoutWallGeometry(walls, null)
  return {
    ...base,
    name: 'Sample L-Shape Kitchen',
    finish: 'Shaker White',
    room: { ...base.room, upperHeightIn: 42, ceilingHeightIn: 96, counterHeightIn: 36, backsplashGapIn: 18 },
    walls: geo.walls,
    island: null,
  }
}
