/** Rock-solid inch math using 32nds of an inch as integer units. */

export const UNITS_PER_INCH = 32

export function snapInches(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(value * UNITS_PER_INCH) / UNITS_PER_INCH
}

export function inchesEqual(a: number, b: number): boolean {
  return snapInches(a) === snapInches(b)
}

export function addInches(...values: number[]): number {
  return snapInches(values.reduce((sum, n) => sum + n, 0))
}

export function subInches(a: number, b: number): number {
  return snapInches(a - b)
}

export function mulInches(a: number, b: number): number {
  return snapInches(a * b)
}

const FRACTION_RE = /^([+-]?\d+)\s*\/\s*(\d+)$/
const MIXED_RE = /^([+-]?\d+)[\s-]+(\d+)\s*\/\s*(\d+)$/
const DECIMAL_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/

/**
 * Parse contractor inch input:
 * `120`, `120.5`, `120 1/2`, `120-1/2`, `1/2`, `96"`, `  34.5 in `
 */
export function parseInches(raw: string): number | null {
  if (typeof raw !== 'string') return null
  let text = raw.trim().toLowerCase()
  if (!text) return null
  text = text.replace(/["”]/g, '').replace(/\bin(ch(es)?)?\b/g, '').trim()
  text = text.replace(/,/g, '')
  if (!text) return null

  const mixed = text.match(MIXED_RE)
  if (mixed) {
    const whole = Number(mixed[1])
    const num = Number(mixed[2])
    const den = Number(mixed[3])
    if (!den) return null
    const sign = whole < 0 ? -1 : 1
    return snapInches(whole + sign * (num / den))
  }

  const frac = text.match(FRACTION_RE)
  if (frac) {
    const num = Number(frac[1])
    const den = Number(frac[2])
    if (!den) return null
    return snapInches(num / den)
  }

  if (DECIMAL_RE.test(text)) {
    const n = Number(text)
    if (!Number.isFinite(n)) return null
    return snapInches(n)
  }

  return null
}

export function formatInches(value: number, opts?: { suffix?: boolean; maxDecimals?: number }): string {
  const suffix = opts?.suffix ?? true
  const maxDecimals = opts?.maxDecimals ?? 3
  const snapped = snapInches(value)
  const sign = snapped < 0 ? '-' : ''
  const abs = Math.abs(snapped)
  let body: string
  if (Number.isInteger(abs)) {
    body = String(abs)
  } else {
    body = abs.toFixed(maxDecimals).replace(/\.?0+$/, '')
  }
  return `${sign}${body}${suffix ? '"' : ''}`
}

export function formatFeetInches(value: number): string {
  const snapped = snapInches(value)
  const sign = snapped < 0 ? '-' : ''
  const abs = Math.abs(snapped)
  const feet = Math.floor(abs / 12)
  const inches = snapInches(abs - feet * 12)
  if (feet === 0) return `${sign}${formatInches(inches)}`
  return `${sign}${feet}'-${formatInches(inches)}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
