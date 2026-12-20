import { describe, expect, it } from 'vitest'
import { CATALOG_RECORDS } from '../catalog-data'
import { CATALOG_SKU_COUNT, HIGHLAND_CATALOG, getSku, searchCatalog } from '../catalog'

describe('Highland catalog integrity', () => {
  it('bundles all 205 public SKUs with unique codes and no prices', () => {
    expect(CATALOG_RECORDS).toHaveLength(CATALOG_SKU_COUNT)
    expect(HIGHLAND_CATALOG).toHaveLength(205)
    expect(new Set(HIGHLAND_CATALOG.map((s) => s.code)).size).toBe(205)
    const blob = JSON.stringify(CATALOG_RECORDS)
    expect(blob.toLowerCase()).not.toContain('price')
    expect(getSku('BLS36')?.widthIn).toBe(36)
    expect(getSku('WF342')?.heightIn).toBe(42)
    expect(getSku('WF642')?.widthIn).toBe(6)
    expect(getSku('BBC36')?.isCorner).toBe(true)
    expect(getSku('WDC2442')?.cornerAlongAdjacentIn).toBe(24)
  })

  it('searches by SKU and keyword and filters picker tabs', () => {
    expect(searchCatalog('BLS', 'Corner').some((s) => s.code === 'BLS33')).toBe(true)
    expect(searchCatalog('lazy', 'All').some((s) => s.code === 'BLS36')).toBe(true)
    expect(searchCatalog('', 'Fillers & Panels').some((s) => s.code === 'TF1.5-96')).toBe(true)
    expect(searchCatalog('RANGE30', 'Appliances')).toHaveLength(1)
  })
})
