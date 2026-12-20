import { describe, expect, it } from 'vitest'
import { addInches, formatInches, parseInches, snapInches, subInches } from '../inches'

describe('inch math', () => {
  it('parses decimals, mixed fractions, and bare fractions', () => {
    expect(parseInches('120.5')).toBe(120.5)
    expect(parseInches('120 1/2')).toBe(120.5)
    expect(parseInches('120-1/2')).toBe(120.5)
    expect(parseInches('1/2')).toBe(0.5)
    expect(parseInches('96"')).toBe(96)
    expect(parseInches('1 1/4')).toBe(1.25)
    expect(parseInches('2.75')).toBe(2.75)
    expect(parseInches('nope')).toBeNull()
  })

  it('snaps to 32nds and keeps filler math exact', () => {
    expect(snapInches(1.5)).toBe(1.5)
    expect(addInches(118.5, 1.5)).toBe(120)
    expect(subInches(120, 118.5)).toBe(1.5)
    expect(formatInches(1.5)).toBe('1.5"')
    expect(formatInches(120)).toBe('120"')
  })
})
