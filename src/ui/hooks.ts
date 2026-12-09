import { useEffect, useRef, useState } from 'preact/hooks'
import { type FeatureSettings, defaultSettings } from '../core/settings'
import { groupsFromStorage, loadGroups, loadSettings, saveGroups, saveSettings } from '../core/store'
import type { GroupConfiguration } from '../lib/types'

export type Update = <K extends keyof FeatureSettings>(key: K, patch: Partial<FeatureSettings[K]>) => Promise<void>

/** Settings, live-synced with storage. Writes are immediate (they're a handful of bytes). */
export function useSettings() {
  const [settings, setLocal] = useState<FeatureSettings>(defaultSettings())
  const [ready, setReady] = useState(false)

  useEffect(() => {
    loadSettings().then(s => {
      setLocal(s)
      setReady(true)
    })
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'sync' && changes.settings) loadSettings().then(setLocal)
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])

  const update = <K extends keyof FeatureSettings>(key: K, patch: Partial<FeatureSettings[K]>) => {
    const next = { ...settings, [key]: { ...settings[key], ...patch } }
    setLocal(next)
    return saveSettings(next)
  }
  return { settings, ready, update }
}

/**
 * Group configurations. Edits show up at once; writing to storage is debounced,
 * because browser sync storage allows only a limited number of writes per minute.
 */
export function useGroups() {
  const [groups, setLocal] = useState<GroupConfiguration[]>([])
  const [ready, setReady] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const dirty = useRef(false)

  useEffect(() => {
    loadGroups().then(g => {
      setLocal(g)
      setReady(true)
    })
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'sync' || dirty.current) return
      if (Object.keys(changes).some(k => k === 'groupOrder' || k.startsWith('g:'))) {
        chrome.storage.sync.get(null).then(all => setLocal(groupsFromStorage(all)))
      }
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])

  const set = (next: GroupConfiguration[], { immediate = false } = {}) => {
    setLocal(next)
    dirty.current = true
    clearTimeout(timer.current)
    const write = () =>
      saveGroups(next).finally(() => {
        dirty.current = false
      })
    if (immediate) write()
    else timer.current = setTimeout(write, 500)
  }
  return { groups, ready, set }
}
