import { describe, expect, it } from 'vitest'
import { icon } from '../icons.mjs'
import { stripManifestKey } from '../release-zip.mjs'
import { checkPng } from '../store-png.mjs'

describe('the store package', () => {
  it('strips the key without modifying the release manifest', () => {
    const manifest = { version: '1.2.3', key: 'public key', permissions: ['tabs'] }
    expect(stripManifestKey(manifest)).toEqual({ version: '1.2.3', permissions: ['tabs'] })
    expect(manifest.key).toBe('public key')
  })

  it('requires the requested PNG dimensions and color format', () => {
    const png = icon(128)
    expect(() => checkPng(png, 128, 128, { transparent: true })).not.toThrow()
    expect(() => checkPng(png, 440, 280, { transparent: true })).toThrow(/440×280/)
    expect(() => checkPng(png, 128, 128)).toThrow(/24-bit RGB/)
  })
})
