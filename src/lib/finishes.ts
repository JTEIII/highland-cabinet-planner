import { DOOR_STYLES, type Finish, type Layout, type RunKind } from './types'

export function finishCode(finish: Finish): string {
  return DOOR_STYLES.find((style) => style.finish === finish)?.code ?? finish
}

export function upperFinishOf(layout: Pick<Layout, 'finish' | 'upperFinish'>): Finish {
  return layout.upperFinish && layout.upperFinish !== layout.finish ? layout.upperFinish : layout.finish
}

export function finishForRun(layout: Layout, run: RunKind, island = false): Finish {
  if (island || run !== 'upper') return layout.finish
  return upperFinishOf(layout)
}

export function isTwoTone(layout: Pick<Layout, 'finish' | 'upperFinish'>): boolean {
  return upperFinishOf(layout) !== layout.finish
}
