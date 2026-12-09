import { expect, describe, it } from 'vitest'
import { generateMatcherRegex } from '../matcher-regex'

it('handles no-wildcard domain pattern', () => {
  const regex = generateMatcherRegex('example.com')

  expect(regex.test('http://example.com/')).toBe(true)
  expect(regex.test('https://example.com/')).toBe(true)

  expect(regex.test('ftp://example.com/')).toBe(false)
  expect(regex.test('file:///example.com/')).toBe(false)
  expect(regex.test('https://www.example.com/')).toBe(false)
  expect(regex.test('http://invalid.com/')).toBe(false)
})

it('handles no-wildcard scheme + host', () => {
  const regex = generateMatcherRegex('https://example.com')

  expect(regex.test('https://example.com/')).toBe(true)

  expect(regex.test('http://example.com/')).toBe(false)
  expect(regex.test('ftp://example.com/')).toBe(false)
  expect(regex.test('ws://example.com/')).toBe(false)
  expect(regex.test('https://www.example.com/')).toBe(false)
  expect(regex.test('http://invalid.com/')).toBe(false)
})

it('handles no-wildcard scheme + host + root path', () => {
  const regex = generateMatcherRegex('https://example.com/')

  expect(regex.test('https://example.com/')).toBe(true)

  expect(regex.test('http://example.com/')).toBe(false)
  expect(regex.test('ftp://example.com/')).toBe(false)
  expect(regex.test('ws://example.com/')).toBe(false)
  expect(regex.test('https://www.example.com/')).toBe(false)
  expect(regex.test('http://invalid.com/')).toBe(false)
})

it('handles match-all pattern', () => {
  const regex = generateMatcherRegex('*')

  expect(regex.test('')).toBe(true)
  expect(regex.test('chrome://settings')).toBe(true)
  expect(regex.test('file:///')).toBe(true)
  expect(regex.test('data:text/plain;charset=utf8,')).toBe(true)

  expect(regex.test('http://example.com/')).toBe(true)
  expect(regex.test('https://example.com/')).toBe(true)
  expect(regex.test('https://example.com:8080/')).toBe(true)
  expect(regex.test('https://subdomain.example.com/')).toBe(true)
  expect(regex.test('https://example.com:8080/')).toBe(true)
  expect(regex.test('https://example.com/path')).toBe(true)
  expect(regex.test('ftp://example.com/')).toBe(true)
})

it('handles scheme wildcard', () => {
  const regex = generateMatcherRegex('*://example.com')

  expect(regex.test('http://example.com/')).toBe(true)
  expect(regex.test('https://example.com/')).toBe(true)
  expect(regex.test('https://example.com/with/path/')).toBe(true)

  expect(regex.test('ftp://example.com/')).toBe(false)
  expect(regex.test('http://invalid.com/')).toBe(false)
  expect(regex.test('https://invalid.com/')).toBe(false)
})

describe('handles host wildcards', () => {
  it('subdomain wildcard', () => {
    const regex = generateMatcherRegex('*.example.com')

    expect(regex.test('http://example.com/')).toBe(true)
    expect(regex.test('https://example.com/')).toBe(true)
    expect(regex.test('https://example.com/with/path/')).toBe(true)

    expect(regex.test('ftp://example.com/')).toBe(false)
    expect(regex.test('http://invalid.com/')).toBe(false)
    expect(regex.test('https://invalid.com/')).toBe(false)
  })

  it('domain wildcard', () => {
    const regex = generateMatcherRegex('*.com')

    expect(regex.test('http://example.com/')).toBe(true)
    expect(regex.test('https://example.com/')).toBe(true)
    expect(regex.test('https://example.com/with/path/')).toBe(true)

    expect(regex.test('ftp://example.com/')).toBe(false)
    expect(regex.test('http://example.de/')).toBe(false)
    expect(regex.test('https://example.de/')).toBe(false)
  })
})

it('handles path wildcard', () => {
  const regex = generateMatcherRegex('example.com/foo/*')

  expect(regex.test('https://example.com/foo/')).toBe(true)
  expect(regex.test('https://example.com/foo/bar/baz')).toBe(true)

  expect(regex.test('http://example.com/bar/')).toBe(false)
  expect(regex.test('ftp://example.com/bar/')).toBe(false)
  expect(regex.test('http://invalid.com/foo/')).toBe(false)
  expect(regex.test('https://invalid.com/foo/')).toBe(false)
})

it('handles simple scheme', () => {
  const regex = generateMatcherRegex('file:///foo/*')

  expect(regex.test('file:///foo/')).toBe(true)
  expect(regex.test('file:///foo/bar.txt')).toBe(true)

  expect(regex.test('file:///bar/baz')).toBe(false)
  expect(regex.test('https://example.com/foo/')).toBe(false)
  expect(regex.test('https://example.com/foo/bar/baz')).toBe(false)
  expect(regex.test('http://example.com/bar/')).toBe(false)
  expect(regex.test('ftp://example.com/bar/')).toBe(false)
  expect(regex.test('http://invalid.com/foo/')).toBe(false)
  expect(regex.test('https://invalid.com/foo/')).toBe(false)
})

it('allows for regular expressions', () => {
  const regex = generateMatcherRegex('/^fo.?/i')

  expect(regex.test('foo')).toBe(true)
  expect(regex.test('Foo')).toBe(true)
  expect(regex.test('fo')).toBe(true)

  expect(regex.test('iFoo')).toBe(false)
  expect(regex.test('ufo')).toBe(false)
})

it('fails on invalid regular expressions', () => {
  expect(() => generateMatcherRegex('/(unclosed parens/')).toThrow()
  expect(() => generateMatcherRegex('/unfinished')).toThrow()
})

describe('handles wildcards inside hosts (e.g. local network addresses)', () => {
  it('trailing wildcard on an IPv4 prefix', () => {
    const regex = generateMatcherRegex('192.*')

    expect(regex.test('http://192.168.1.1/')).toBe(true)
    expect(regex.test('https://192.168.0.20:8443/admin')).toBe(true)
    expect(regex.test('http://192.0.2.1')).toBe(true)

    expect(regex.test('http://1192.168.1.1/')).toBe(false)
    expect(regex.test('http://10.0.0.1/')).toBe(false)
    expect(regex.test('https://example.com/?ip=192.168.1.1')).toBe(false)
    expect(regex.test('https://example.com/192.168.1.1')).toBe(false)
    expect(regex.test('ftp://192.168.1.1/')).toBe(false)
  })

  it('longer IPv4 prefix', () => {
    const regex = generateMatcherRegex('192.168.*')

    expect(regex.test('http://192.168.1.1/')).toBe(true)
    expect(regex.test('http://192.169.1.1/')).toBe(false)
  })

  it('wildcard in the middle of a host', () => {
    const regex = generateMatcherRegex('10.*.*.1')

    expect(regex.test('http://10.0.0.1/')).toBe(true)
    expect(regex.test('http://10.20.30.1/')).toBe(true)
    expect(regex.test('http://10.20.30.2/')).toBe(false)
  })

  it('wildcard host with fixed port', () => {
    const regex = generateMatcherRegex('10.*:8080')

    expect(regex.test('http://10.0.0.5:8080/')).toBe(true)
    expect(regex.test('http://10.0.0.5:9090/')).toBe(false)
    expect(regex.test('http://10.0.0.5/')).toBe(false)
  })

  it('wildcard host with path', () => {
    const regex = generateMatcherRegex('192.168.1.*/admin/*')

    expect(regex.test('http://192.168.1.1/admin/')).toBe(true)
    expect(regex.test('http://192.168.1.254/admin/users')).toBe(true)
    expect(regex.test('http://192.168.1.1/public/')).toBe(false)
  })

  it('wildcard inside a named host', () => {
    const regex = generateMatcherRegex('dev-*.example.com')

    expect(regex.test('https://dev-api.example.com/')).toBe(true)
    expect(regex.test('https://prod-api.example.com/')).toBe(false)
    expect(regex.test('https://dev-api.example.com.evil.org/')).toBe(false)
  })

  it('subdomain wildcard combined with inner wildcard', () => {
    const regex = generateMatcherRegex('*.corp-*.internal')

    expect(regex.test('https://wiki.corp-eu.internal/')).toBe(true)
    expect(regex.test('https://corp-us.internal/')).toBe(true)
    expect(regex.test('https://wiki.corp.internal/')).toBe(false)
  })
})
