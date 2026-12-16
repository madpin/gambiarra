import { overlayTab } from '../command-center'

/** While the command center is drawn over a tab, that tab shows one of Gambiarra's own pages (in a frame): off limits too */
export async function refuseOverlay(tabId: number | undefined) {
  if (tabId !== undefined && tabId === (await overlayTab())) throw new Error('Refused: Gambiarra\'s command center is open over that page; try again once the user closed it')
}
