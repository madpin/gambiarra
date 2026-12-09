import { expect, it } from 'vitest'

import { matcherPattern } from '../helpers'

it('validates match patterns', () => {
  const regex = new RegExp(matcherPattern)

  expect(regex.test('*')).toBe(true)
  expect(regex.test('*.example.com')).toBe(true)
  expect(regex.test('*.example.com:8080')).toBe(true)
  expect(regex.test('*.example.com:8080/')).toBe(true)
  expect(regex.test('example.com')).toBe(true)
  expect(regex.test('example.com:8080')).toBe(true)
  expect(regex.test('example.com:8080/')).toBe(true)
  expect(regex.test('example.com/path')).toBe(true)
  expect(regex.test('example.com/path/to/file')).toBe(true)
  expect(regex.test('example.com/path/to/file?query=value')).toBe(true)
  expect(regex.test('example.com/*')).toBe(true)
  expect(regex.test('http://example.com')).toBe(true)
  expect(regex.test('https://example.com')).toBe(true)
  expect(regex.test('*://example.com')).toBe(true)
  expect(regex.test('ftp://example.com')).toBe(true)
  expect(regex.test('file://*')).toBe(true)
  expect(regex.test('[::1]')).toBe(true)
  expect(regex.test('chrome-extension://*')).toBe(true)
  expect(regex.test('user:password@host')).toBe(true)

  expect(regex.test('*://')).toBe(false)
  expect(regex.test(':')).toBe(false)
  expect(regex.test('/')).toBe(false)
  expect(regex.test('example.com:*')).toBe(false)
  expect(regex.test('http://example.com:invalid-port')).toBe(false)
  expect(regex.test('example.com:invalid-port')).toBe(false)
})

it('accepts wildcards inside hosts', () => {
  const regex = new RegExp(matcherPattern)

  expect(regex.test('192.*')).toBe(true)
  expect(regex.test('192.168.*')).toBe(true)
  expect(regex.test('10.*:8080')).toBe(true)
  expect(regex.test('192.168.1.*/admin/*')).toBe(true)
  expect(regex.test('http://192.168.*')).toBe(true)
})
