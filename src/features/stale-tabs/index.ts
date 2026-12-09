/**
 * Unused tabs: tabs you have not looked at for a number of days are saved to a session and closed.
 *
 * By default nothing happens by itself: the popup lists the tabs that qualify and you press the button. With
 * "close them automatically" a daily alarm does it; the alarm exists only while that is on.
 */
import type { Feature, FeatureApi } from '../../core/runtime'
import { sweepStaleTabs } from '../shared/tab-ops'

const ALARM = 'gambiarra:stale-sweep'
const DAY_MINUTES = 24 * 60

async function syncAlarm(api: FeatureApi<'staleTabs'>) {
  const wanted = api.settings().autoClose
  const existing = await chrome.alarms.get(ALARM)
  // Creating an alarm that exists restarts its timer: a worker that restarts more often than daily would never see it fire
  if (wanted && !existing) await chrome.alarms.create(ALARM, { delayInMinutes: 60, periodInMinutes: DAY_MINUTES })
  else if (!wanted && existing) await chrome.alarms.clear(ALARM)
}

export const staleTabs: Feature<'staleTabs'> = {
  id: 'staleTabs',
  listen({ on, onMessage, settings }) {
    on(chrome.alarms.onAlarm, async alarm => {
      if (alarm.name !== ALARM || !settings().autoClose) return
      await sweepStaleTabs(settings())
    })
    onMessage('sweep', () => sweepStaleTabs(settings()))
  },
  activate: syncAlarm,
  changed: syncAlarm,
  async deactivate() {
    await chrome.alarms.clear(ALARM)
  },
}
