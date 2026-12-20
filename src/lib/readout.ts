import { formatInches } from './inches'
import type { RunMath } from './types'

export function formatRunReadout(runLabel: string, math: RunMath, hostLabel = 'Wall'): string {
  const head = `${runLabel}: ${hostLabel} ${formatInches(math.wallLengthIn)} | Used ${formatInches(math.usedIn)}`
  if (math.over || math.usedIn > math.wallLengthIn) {
    return `${head} | OVER BY ${formatInches(Math.abs(math.remainingIn))}`
  }
  return `${head} | Remaining ${formatInches(math.remainingIn)}`
}
