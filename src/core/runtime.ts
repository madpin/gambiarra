/**
 * The feature runtime: the one place that decides what runs.
 *
 * The contract: a disabled feature has NO listeners, NO alarms, NO timers, NO
 * content scripts, NO menus and NO open ports. Its code is parsed when the
 * worker starts, but nothing of it can ever wake the worker again.
 *
 * How that works with MV3 service workers (see docs/DESIGN.md, verified by
 * spikes/wake and test/e2e/idle.test.ts):
 *
 *  1. Chrome only delivers the event that woke a worker to listeners that were
 *     registered in the worker's first synchronous turn, but settings are
 *     async. So every feature registers its listeners synchronously (`listen`).
 *  2. Handlers wait for the settings before doing anything, so the waking event
 *     is handled correctly (or ignored when its feature is off).
 *  3. As soon as the settings are known, the listeners of disabled features are
 *     removed again. Chrome remembers the listener set of the *last* run, so a
 *     feature that was trimmed cannot wake the worker next time.
 *  4. Turning a feature on at runtime re-adds its listeners (and runs
 *     `activate` for side effects that need an async setup, e.g. alarms).
 *     Turning it off removes them (and runs `deactivate`).
 */
import {
  type FeatureId,
  type FeatureSettings,
  defaultSettings,
} from './settings'
import { SETTINGS_KEY, loadSettings } from './store'
import { normalizeSettings } from './settings'

type Listener<A extends unknown[]> = (...args: A) => void
export interface ChromeEvent<A extends unknown[]> {
  addListener(callback: Listener<A>, filter?: never): void
  removeListener(callback: Listener<A>): void
}

export interface FeatureApi<K extends FeatureId> {
  /** The feature's current settings (only meaningful once enabled) */
  settings(): FeatureSettings[K]
  /**
   * Subscribe to a browser event. Call this synchronously from `listen`.
   * The handler only runs while the feature is enabled, and the subscription
   * only exists while it is enabled.
   */
  on<A extends unknown[]>(event: ChromeEvent<A>, handler: (...args: A) => unknown): void
  /** The same, with the event's own filter (a `webNavigation` URL filter), so that only matching events wake the worker */
  on<A extends unknown[], F>(event: { addListener(callback: Listener<A>, filter: F): void; removeListener(callback: Listener<A>): void }, handler: (...args: A) => unknown, filter: F): void
  /**
   * Listen only until the settings are known (then never again in this worker's life). For features that add their
   * own listeners later, with a filter built from the settings: such a listener is remembered by Chrome and wakes the
   * worker, but is not there yet when the waking event is delivered. A wider one here receives that event instead.
   */
  onWake<A extends unknown[], F>(event: { addListener(callback: Listener<A>, filter?: F): void; removeListener(callback: Listener<A>): void }, handler: (...args: A) => unknown, filter?: F): void
  /** Handle messages `{ type: '<feature>:<name>' }` sent by the UI */
  onMessage(name: string, handler: (payload: unknown) => unknown): void
}

export interface Feature<K extends FeatureId = FeatureId> {
  id: K
  /** Synchronously wire event handlers with `api.on` */
  listen(api: FeatureApi<K>): void
  /** Set up side effects that exist only while enabled (idempotent: runs on every worker start) */
  activate?(api: FeatureApi<K>): void | Promise<void>
  /** Runs once per worker start, after `activate`, for features that are on (not on a mere switch-on) */
  boot?(api: FeatureApi<K>): void | Promise<void>
  /** One-shot work for the moment the user switches the feature on (never on a mere worker restart) */
  turnedOn?(api: FeatureApi<K>): void | Promise<void>
  /** Tear down everything `activate` created (runs when the user turns the feature off) */
  deactivate?(api: FeatureApi<K>): void | Promise<void>
  /** Called when settings of an enabled feature change */
  changed?(api: FeatureApi<K>): void | Promise<void>
}

/** Events without a filter must not be given an `undefined` one (some Chrome events reject the extra argument) */
const subscribe = (event: ChromeEvent<never[]>, callback: Listener<never[]>, filter: unknown) =>
  filter === undefined ? event.addListener(callback) : event.addListener(callback, filter as never)

type Subscription = { event: ChromeEvent<never[]>; callback: Listener<never[]>; filter?: unknown; wakeOnly?: boolean }

class Host<K extends FeatureId> {
  readonly subscriptions: Subscription[] = []
  readonly messages = new Map<string, (payload: unknown) => unknown>()
  attached = true
  readonly api: FeatureApi<K>

  constructor(
    readonly feature: Feature<K>,
    private readonly runtime: Runtime,
  ) {
    this.api = {
      settings: () => runtime.current[feature.id],
      on: (event: ChromeEvent<never[]>, handler: (...args: never[]) => unknown, filter?: unknown) => {
        const callback = (...args: never[]) => runtime.run(feature.id, () => handler(...args))
        this.subscriptions.push({ event, callback, filter })
        subscribe(event, callback, filter)
      },
      onWake: (event: ChromeEvent<never[]>, handler: (...args: never[]) => unknown, filter?: unknown) => {
        const callback = (...args: never[]) => runtime.run(feature.id, () => handler(...args))
        this.subscriptions.push({ event, callback, filter, wakeOnly: true })
        subscribe(event, callback, filter)
      },
      onMessage: (name, handler) => {
        this.messages.set(`${feature.id}:${name}`, handler)
      },
    } as FeatureApi<K>
  }

  attach() {
    if (this.attached) return
    this.attached = true
    for (const { event, callback, filter, wakeOnly } of this.subscriptions) if (!wakeOnly) subscribe(event, callback, filter)
  }

  /** The settings are known: the listeners that only waited for the waking event go */
  settled() {
    for (const { event, callback, wakeOnly } of this.subscriptions) if (wakeOnly) event.removeListener(callback)
  }

  detach() {
    if (!this.attached) return
    this.attached = false
    for (const { event, callback } of this.subscriptions) event.removeListener(callback)
  }
}

export class Runtime {
  current: FeatureSettings = defaultSettings()
  private loaded = false
  private readonly hosts: Host<FeatureId>[]
  /** Resolves when the settings were read and disabled features were trimmed */
  readonly ready: Promise<void>

  constructor(features: Feature<never>[]) {
    // Step 1: every listener is registered here, synchronously
    this.hosts = features.map(f => new Host(f as unknown as Feature<FeatureId>, this))
    for (const host of this.hosts) host.feature.listen(host.api)

    // Messages from the UI. Only fires when one of our own pages sends something.
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      const handler = this.hosts
        .filter(h => this.loaded ? this.current[h.feature.id].enabled : true)
        .map(h => h.messages.get(String(message?.type)))
        .find(Boolean)
      if (!handler) return false
      this.ready
        .then(() => handler(message.payload))
        .then(result => sendResponse({ ok: true, result }))
        .catch(error => sendResponse({ ok: false, error: String(error) }))
      return true
    })

    // Step 3: trim, then bring side effects in line with the settings
    this.ready = loadSettings().then(async settings => {
      this.current = settings
      this.loaded = true
      for (const host of this.hosts) {
        host.settled()
        if (settings[host.feature.id].enabled) {
          await this.activate(host)
          await this.guard(host, () => host.feature.boot?.(host.api))
        } else host.detach()
      }
    })
    this.ready.catch(error => console.error('gambiarra: could not start', error))

    // Step 4: react to the user flipping switches
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync' || !(SETTINGS_KEY in changes)) return
      this.onSettingsChanged(changes[SETTINGS_KEY].oldValue, changes[SETTINGS_KEY].newValue)
        .catch(error => console.error('gambiarra: applying settings failed', error))
    })
  }

  private async activate(host: Host<FeatureId>) {
    host.attach()
    await this.guard(host, () => host.feature.activate?.(host.api))
  }

  private async onSettingsChanged(oldRaw: unknown, newRaw: unknown) {
    await this.ready
    const before = normalizeSettings(oldRaw)
    this.current = normalizeSettings(newRaw)
    for (const host of this.hosts) {
      const id = host.feature.id
      const wasOn = before[id].enabled
      const isOn = this.current[id].enabled
      if (isOn && !wasOn) {
        await this.activate(host)
        await this.guard(host, () => host.feature.turnedOn?.(host.api))
      }
      else if (!isOn && wasOn) {
        host.detach()
        await this.guard(host, () => host.feature.deactivate?.(host.api))
      } else if (isOn && JSON.stringify(before[id]) !== JSON.stringify(this.current[id])) {
        await this.guard(host, () => host.feature.changed?.(host.api))
      }
    }
  }

  /** Run a handler once settings are known, if (and only if) its feature is on */
  run(id: FeatureId, handler: () => unknown) {
    const go = () => {
      if (!this.current[id].enabled) return
      try {
        Promise.resolve(handler()).catch(reportError)
      } catch (error) {
        reportError(error)
      }
    }
    if (this.loaded) go()
    else this.ready.then(go)
  }

  private async guard(host: Host<FeatureId>, fn: () => unknown) {
    try {
      await fn()
    } catch (error) {
      console.error(`gambiarra: feature "${host.feature.id}" failed`, error)
    }
  }
}

/** Targets that vanish while we handle their events are expected, not errors */
export function reportError(error: unknown) {
  if (/No (tab|group|window) with id|Tabs cannot be edited right now/.test(String(error))) {
    console.debug('gambiarra: target is gone', error)
    return
  }
  console.error('gambiarra:', error)
}
