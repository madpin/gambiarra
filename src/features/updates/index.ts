/**
 * "Tell me about new versions". While on, a daily alarm asks GitHub for the latest release; when it is newer than the
 * version running, a notification says so once, and the settings and popup show it until you update. While off:
 * no alarm, nothing fetched, the stored result removed.
 *
 * It cannot update by itself: the browser only updates extensions from a store, and this one is loaded unpacked.
 * Clicking the notification opens the release page with the download.
 *
 * The notifications permission is optional, asked for when the switch is flipped (src/ui/toggles.ts). Its API only
 * exists once granted, so its click listener is registered when it exists at worker start; in the worker that was
 * running when the permission was granted, a click still opens nothing until the worker restarts (the next check is a
 * day away, so in practice it has).
 */
import type { Feature } from '../../core/runtime'
import { LATEST_RELEASE_API, UPDATE_KEY, type UpdateState, afterCheck, normalizeUpdateState, parseRelease } from '../../lib/updates'

declare const __TEST__: boolean

const ALARM = 'gambiarra:update-check'
const DAY_MINUTES = 24 * 60
const NOTIFICATION = 'gambiarra:update'

const load = async () => normalizeUpdateState((await chrome.storage.local.get(UPDATE_KEY))[UPDATE_KEY])

/** End-to-end tests point the check at their own server */
async function endpoint() {
  if (!__TEST__) return LATEST_RELEASE_API
  const { testReleaseApi } = await chrome.storage.local.get('testReleaseApi')
  return typeof testReleaseApi === 'string' ? testReleaseApi : LATEST_RELEASE_API
}

/** One check: fetch, compare, store, and notify when a version is new to us */
export async function checkForUpdate(): Promise<UpdateState> {
  const previous = await load()
  let found: UpdateState['latest']
  let error: string | undefined
  try {
    const response = await fetch(await endpoint(), { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', credentials: 'omit' })
    if (response.status === 404) error = 'No release published yet'
    else if (!response.ok) error = response.status === 403 || response.status === 429 ? 'GitHub asked to wait (rate limit); trying again tomorrow' : `GitHub answered ${response.status}`
    else {
      found = parseRelease(await response.json())
      if (!found) error = 'The latest release could not be read'
    }
  } catch {
    error = 'Could not reach GitHub (offline?)'
  }
  const { state, notify, update } = afterCheck(previous, found, error, chrome.runtime.getManifest().version, Date.now())
  await chrome.storage.local.set({ [UPDATE_KEY]: state })
  if (notify && update && chrome.notifications) {
    await chrome.notifications.create(NOTIFICATION, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/128.png'),
      title: `Gambiarra ${update.version} is available`,
      message: `You have ${chrome.runtime.getManifest().version}. Click to open the release and download it.`,
      priority: 0,
    }).catch(() => {})
  }
  return state
}

export const updateCheck: Feature<'updateCheck'> = {
  id: 'updateCheck',
  listen({ on, onMessage }) {
    on(chrome.alarms.onAlarm, alarm => {
      if (alarm.name === ALARM) return checkForUpdate()
    })
    if (chrome.notifications) {
      on(chrome.notifications.onClicked, async id => {
        if (id !== NOTIFICATION) return
        const state = await load()
        await chrome.tabs.create({ url: state?.latest?.url ?? 'https://github.com/madpin/gambiarra/releases/latest' })
        await chrome.notifications.clear(NOTIFICATION).catch(() => {})
      })
    }
    // "Check now" on the What's new page
    onMessage('check', () => checkForUpdate())
  },
  async activate() {
    // Creating an alarm that exists restarts its timer: a worker that restarts more often than daily would never see it fire
    if (!(await chrome.alarms.get(ALARM))) await chrome.alarms.create(ALARM, { delayInMinutes: DAY_MINUTES, periodInMinutes: DAY_MINUTES })
  },
  // Right away when switched on, instead of a day later
  async turnedOn() {
    await checkForUpdate()
  },
  async deactivate() {
    await chrome.alarms.clear(ALARM)
    await chrome.storage.local.remove(UPDATE_KEY)
    if (chrome.notifications) await chrome.notifications.clear(NOTIFICATION).catch(() => {})
  },
}
