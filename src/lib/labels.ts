function shortenLabel(text: string, boxWidthIn: number): string {
  if (text.startsWith('F ') && boxWidthIn < 12) return text.slice(2)
  if (boxWidthIn < 8 && text.length > 4) return text.slice(-4)
  return text
}

/** Fit a cabinet label inside a plan/elevation box without spilling into the wall. */
export function fitBoxLabel(text: string, boxWidthIn: number): { text: string; fontSize: number } {
  const compact = shortenLabel(text, boxWidthIn)
  const chars = Math.max(compact.length, 1)
  const narrow = boxWidthIn <= 12
  const usable = Math.max(1.2, boxWidthIn - (narrow ? 2.4 : 0.8))
  const fontSize = Math.min(narrow ? 3.15 : 4.2, Math.max(1.05, usable / (chars * 0.62)))
  return { text: compact, fontSize }
}

export function labelFitsBox(text: string, boxWidthIn: number): boolean {
  const fitted = fitBoxLabel(text, boxWidthIn)
  return fitted.fontSize * fitted.text.length * 0.62 <= boxWidthIn + 0.05
}
