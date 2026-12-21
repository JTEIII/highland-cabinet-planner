import { searchCatalog } from './catalog'
import { parseInches } from './inches'
import type { CatalogItem, UpperHeight } from './types'

export type TrayTab = 'Base' | 'Wall' | 'Tall' | 'Vanity' | 'Bath Fixtures' | 'Fillers'

function isWallTrayItem(item: CatalogItem): boolean {
  return item.pickerTab === 'Wall' || item.pickerTab === 'Fridge Wall' || (item.pickerTab === 'Corner' && item.placement === 'upper')
}

/** Default Wall/Uppers tray: selected height, matching corners, plus bridge and fridge uppers. */
export function matchesDefaultWallHeight(item: CatalogItem, upperHeightIn: UpperHeight): boolean {
  if (item.pickerTab === 'Fridge Wall' || item.category === 'Wall - Refrigerator') return true
  if (item.heightIn != null && item.heightIn < 30) return true
  if (item.heightIn == null) return true
  return item.heightIn === upperHeightIn
}

export function filterTrayItems(
  query: string,
  tab: TrayTab,
  widthFilter: string,
  upperHeightIn: UpperHeight,
  allWallHeights = false,
): CatalogItem[] {
  const width = parseInches(widthFilter)
  return searchCatalog(query, 'All').filter((item) => {
    if (item.placement === 'none' || item.isAppliance) return false
    if (tab === 'Base' && !(item.pickerTab === 'Base' || item.pickerTab === 'Drawer Base' || item.pickerTab === 'Sink Base' || (item.pickerTab === 'Corner' && item.placement !== 'upper'))) return false
    if (tab === 'Wall' && !isWallTrayItem(item)) return false
    if (tab === 'Wall' && !allWallHeights && !matchesDefaultWallHeight(item, upperHeightIn)) return false
    if (tab === 'Tall' && item.pickerTab !== 'Tall') return false
    if (tab === 'Vanity' && item.pickerTab !== 'Vanity') return false
    if (tab === 'Bath Fixtures' && item.pickerTab !== 'Bath Fixtures') return false
    if (tab === 'Fillers' && item.pickerTab !== 'Fillers & Panels') return false
    if (width != null && item.widthIn !== width) return false
    return true
  })
}
