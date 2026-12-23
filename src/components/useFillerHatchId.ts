import { useId } from 'react'

export function useFillerHatchId(): string {
  return `filler-hatch-${useId().replace(/:/g, '')}`
}
