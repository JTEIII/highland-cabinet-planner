/** Fit a cabinet label inside a plan/elevation box without spilling into the wall. */
export function fitBoxLabel(text: string, boxWidthIn: number): { text: string; fontSize: number } {
  const compact = boxWidthIn < 10 && text.startsWith('F ') ? text.slice(2) : text
  const chars = Math.max(compact.length, 1)
  const fontSize = Math.min(4.2, Math.max(1.8, (boxWidthIn * 0.86) / (chars * 0.62)))
  return { text: compact, fontSize }
}
