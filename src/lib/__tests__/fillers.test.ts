import { describe, expect, it } from 'vitest'
import { customFillerSpec, fillerForGap, mapCutDownToStock } from '../fillers'

describe('filler stock mapping', () => {
  it('maps 42 inch upper cut-downs to WF342 / WF642 by default', () => {
    expect(mapCutDownToStock(1.5, 'upper', 42)).toEqual({ stockSku: 'WF342', stockWidthIn: 3 })
    expect(mapCutDownToStock(2.75, 'upper', 42)).toEqual({ stockSku: 'WF342', stockWidthIn: 3 })
    expect(mapCutDownToStock(4, 'upper', 42)).toEqual({ stockSku: 'WF642', stockWidthIn: 6 })
  })

  it('maps lower cut-downs to tall filler stock', () => {
    expect(mapCutDownToStock(1.25, 'lower', 42).stockSku).toBe('TF1.5-96')
    expect(mapCutDownToStock(1.5, 'lower', 42).stockSku).toBe('TF1.5-96')
    expect(mapCutDownToStock(2.75, 'lower', 42).stockSku).toBe('TF3-96')
    expect(mapCutDownToStock(6, 'lower', 42).stockSku).toBe('TF6-96')
  })

  it('records cut width and stock SKU for custom fillers', () => {
    const spec = customFillerSpec(1.5, 'upper', 42)
    expect(spec.custom).toBe(true)
    expect(spec.cutWidthIn).toBe(1.5)
    expect(spec.stockSku).toBe('WF342')
    expect(spec.label).toBe('F 1.5"')
  })

  it('uses exact stock when the gap matches a standard filler', () => {
    expect(fillerForGap(3, 'upper', 42)?.stockSku).toBe('WF342')
    expect(fillerForGap(6, 'upper', 42)?.stockSku).toBe('WF642')
    expect(fillerForGap(1.5, 'lower', 42)?.stockSku).toBe('TF1.5-96')
    expect(fillerForGap(1.25, 'upper', 36)?.stockSku).toBe('WF336')
  })
})
