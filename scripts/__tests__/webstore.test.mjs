import { generateKeyPairSync, verify } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildJwt, parseArgs, run, summarizeStatus } from '../webstore.mjs'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const account = {
  client_email: 'test@example.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
}
const env = { CWS_SERVICE_ACCOUNT: JSON.stringify(account) }
const revision = (state, ...versions) => ({
  state,
  distributionChannels: versions.map(crxVersion => ({ crxVersion })),
})

afterEach(() => vi.unstubAllGlobals())

describe('Web Store CLI', () => {
  it('signs the service account claims with RS256', () => {
    const jwt = buildJwt(account, 1000)
    const [header, claims, signature] = jwt.split('.')
    const decode = part => JSON.parse(Buffer.from(part, 'base64url'))
    expect(jwt).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/)
    expect(decode(header)).toEqual({ alg: 'RS256', typ: 'JWT' })
    expect(decode(claims)).toEqual({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/chromewebstore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1000,
      exp: 4600,
    })
    expect(verify('RSA-SHA256', Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, 'base64url'))).toBe(true)
  })

  it('parses each supported command', () => {
    expect(parseArgs(['status'])).toEqual({ command: 'status' })
    expect(parseArgs(['upload', 'extension.zip'])).toEqual({ command: 'upload', zip: 'extension.zip' })
    expect(parseArgs(['publish'])).toEqual({ command: 'publish', publishType: 'DEFAULT_PUBLISH' })
    expect(parseArgs(['publish', '--staged'])).toEqual({ command: 'publish', publishType: 'STAGED_PUBLISH' })
  })

  it.each([[], ['unknown'], ['status', 'extra'], ['upload'], ['upload', '--staged'],
    ['publish', '--unknown'], ['publish', '--staged', 'extra']])('rejects invalid arguments %j', (...args) => {
    expect(() => parseArgs(args)).toThrow('Usage:')
  })

  it('summarizes the versions and states across channels', () => {
    expect(summarizeStatus({
      publishedItemRevisionStatus: revision('PUBLISHED', '0.16.0', '0.16.1', '0.16.1'),
      submittedItemRevisionStatus: revision('PENDING_REVIEW', '0.16.2'),
      lastAsyncUploadState: 'SUCCEEDED',
    })).toBe('Published: 0.16.0, 0.16.1 (PUBLISHED)\nSubmitted: 0.16.2 (PENDING_REVIEW)\nLast upload: SUCCEEDED')
    expect(summarizeStatus({})).toBe('Published: none\nSubmitted: none\nLast upload: none in the last 24 hours')
  })

  it.each(['IN_PROGRESS', 'FAILED', 'NOT_FOUND', 'UPLOAD_STATE_UNSPECIFIED'])(
    'reports the %s upload state', state => {
      expect(summarizeStatus({ lastAsyncUploadState: state }).split('\n').at(-1)).toBe(`Last upload: ${state}`)
    },
  )

  it('keeps unexpected upload states out of the summary', () => {
    expect(summarizeStatus({ lastAsyncUploadState: 'unexpected response text' }).split('\n').at(-1))
      .toBe('Last upload: unknown state')
  })

  it('stops before uploading when a submission is pending review', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'test-token' }))
      .mockResolvedValueOnce(Response.json({
        submittedItemRevisionStatus: revision('PENDING_REVIEW', '0.16.1'),
      }))
    vi.stubGlobal('fetch', fetch)

    await expect(run(['upload', 'unused.zip'], env)).rejects.toThrow('version 0.16.1 is pending review')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1][0]).toMatch(/:fetchStatus$/)
  })

  it('explains a version rejection without printing the server message', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'test-token' }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({
        error: { message: 'Version must be higher. test-token' },
      }, { status: 400 }))
    vi.stubGlobal('fetch', fetch)

    await expect(run(['upload', import.meta.filename], env)).rejects.toThrow(
      'Upload rejected. The manifest version must be higher than the version already uploaded to the Web Store.',
    )
    expect(fetch.mock.calls[2][0]).toMatch(/\/upload\/v2\/.*:upload$/)
  })

  it('submits a staged release without requesting a review bypass', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'test-token' }))
      .mockResolvedValueOnce(Response.json({ state: 'PENDING_REVIEW' }))
    vi.stubGlobal('fetch', fetch)

    await expect(run(['publish', '--staged'], env)).resolves.toBe(
      'Publish request accepted (STAGED_PUBLISH, PENDING_REVIEW)',
    )
    const [url, options] = fetch.mock.calls[1]
    expect(url).toMatch(/:publish$/)
    expect(JSON.parse(options.body)).toEqual({ publishType: 'STAGED_PUBLISH' })
  })

  it('gives dashboard setup instructions without exposing the API error body', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'test-token' }))
      .mockResolvedValueOnce(Response.json({ error: { message: 'test-token' } }, { status: 403 }))
    vi.stubGlobal('fetch', fetch)

    await expect(run(['status'], env)).rejects.toThrow(
      /^Fetch status failed \(HTTP 403\)\. Add test@example\.iam\.gserviceaccount\.com under Account in the Chrome Web Store Developer Dashboard and check that the API is enabled\.$/,
    )
  })
})
