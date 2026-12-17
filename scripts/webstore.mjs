/** Checks, uploads and submits Gambiarra packages through the Chrome Web Store API. */
import { sign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const tokenUrl = 'https://oauth2.googleapis.com/token'
const scope = 'https://www.googleapis.com/auth/chromewebstore'
const api = 'https://chromewebstore.googleapis.com'
const usage = 'Usage: node scripts/webstore.mjs status | upload <zip> | publish [--staged]'
const itemStates = ['PENDING_REVIEW', 'STAGED', 'PUBLISHED', 'PUBLISHED_TO_TESTERS', 'REJECTED', 'CANCELLED']
const uploadStates = ['SUCCEEDED', 'IN_PROGRESS', 'FAILED', 'NOT_FOUND', 'UPLOAD_STATE_UNSPECIFIED']

export function parseArgs(args) {
  const [command, arg] = args
  if (command === 'status' && args.length === 1) return { command }
  if (command === 'upload' && args.length === 2 && arg && !arg.startsWith('-')) return { command, zip: arg }
  if (command === 'publish' && (args.length === 1 || (args.length === 2 && arg === '--staged'))) {
    return { command, publishType: arg ? 'STAGED_PUBLISH' : 'DEFAULT_PUBLISH' }
  }
  throw new Error(usage)
}

export function buildJwt(account, now = Math.floor(Date.now() / 1000)) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const header = encode({ alg: 'RS256', typ: 'JWT' })
  const claims = encode({ iss: account.client_email, scope, aud: tokenUrl, iat: now, exp: now + 3600 })
  const input = `${header}.${claims}`
  const signature = sign('RSA-SHA256', Buffer.from(input), account.private_key)
  return `${input}.${signature.toString('base64url')}`
}

function versions(revision) {
  const values = revision?.distributionChannels?.map(channel => channel.crxVersion) ?? []
  return [...new Set(values.filter(value => typeof value === 'string' && /^\d{1,5}(\.\d{1,5}){0,3}$/.test(value)))].join(', ')
}

function stateName(state) {
  return itemStates.includes(state) ? state : 'unknown state'
}

export function summarizeStatus(status) {
  const revision = entry => entry ? `${versions(entry) || 'version unavailable'} (${stateName(entry.state)})` : 'none'
  const { lastAsyncUploadState } = status
  const upload = lastAsyncUploadState === undefined ? 'none in the last 24 hours' :
    uploadStates.includes(lastAsyncUploadState) ? lastAsyncUploadState : 'unknown state'
  return `Published: ${revision(status.publishedItemRevisionStatus)}\nSubmitted: ${revision(status.submittedItemRevisionStatus)}\nLast upload: ${upload}`
}

async function serviceAccount(env) {
  if (!env.CWS_SERVICE_ACCOUNT && !env.CWS_SERVICE_ACCOUNT_FILE) {
    throw new Error('Set CWS_SERVICE_ACCOUNT or CWS_SERVICE_ACCOUNT_FILE to a service account JSON key')
  }
  try {
    const account = JSON.parse(env.CWS_SERVICE_ACCOUNT || await readFile(env.CWS_SERVICE_ACCOUNT_FILE, 'utf8'))
    if (!/^[\w.+-]+@[\w.-]+\.iam\.gserviceaccount\.com$/.test(account?.client_email) ||
        typeof account.private_key !== 'string') throw new Error()
    return account
  } catch {
    throw new Error('Could not read a valid service account JSON key from CWS_SERVICE_ACCOUNT or CWS_SERVICE_ACCOUNT_FILE')
  }
}

async function request(url, options, operation, email) {
  let response
  try {
    response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(60_000) })
  } catch {
    throw new Error(`${operation} request failed or timed out`)
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(`${operation} failed (HTTP ${response.status}). Add ${email} under Account in the Chrome Web Store Developer Dashboard and check that the API is enabled.`)
  }
  const data = await response.json().catch(() => undefined)
  if (!response.ok) {
    // Google error messages can include request details, so only emit fixed diagnostics.
    const message = data?.error?.message
    if (operation === 'Upload' && typeof message === 'string' &&
        /version.*(?:higher|greater|already|increase|too low|newer|lower|same)/i.test(message)) {
      throw new Error('Upload rejected. The manifest version must be higher than the version already uploaded to the Web Store.')
    }
    const hint = operation === 'OAuth token exchange' ? ' Check the service account key.' :
      ' Check the item in the Chrome Web Store Developer Dashboard.'
    throw new Error(`${operation} failed (HTTP ${response.status}).${hint}`)
  }
  if (!data || typeof data !== 'object') throw new Error(`${operation} returned an invalid response`)
  return data
}

export async function run(args, env = process.env) {
  const { command, zip, publishType } = parseArgs(args)
  const account = await serviceAccount(env)
  let assertion
  try {
    assertion = buildJwt(account)
  } catch {
    throw new Error('Could not sign the OAuth assertion with the service account private key')
  }
  const token = await request(tokenUrl, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  }, 'OAuth token exchange', account.client_email)
  if (typeof token.access_token !== 'string' || !token.access_token) {
    throw new Error('OAuth token exchange returned no access token')
  }

  const publisher = env.CWS_PUBLISHER_ID || 'd81fc7f2-7b39-4d66-a7f4-949d53720b2a'
  const item = env.CWS_ITEM_ID || 'ipliikfnffocnlcjkjhjkodbmejofahn'
  const resource = `/v2/publishers/${encodeURIComponent(publisher)}/items/${encodeURIComponent(item)}`
  const call = (path, operation, options = {}) => request(api + path, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${token.access_token}` },
  }, operation, account.client_email)
  const status = () => call(`${resource}:fetchStatus`, 'Fetch status')

  if (command === 'status') return summarizeStatus(await status())
  if (command === 'publish') {
    const result = await call(`${resource}:publish`, 'Publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publishType }),
    })
    if (!['PENDING_REVIEW', 'STAGED', 'PUBLISHED', 'PUBLISHED_TO_TESTERS'].includes(result.state)) {
      throw new Error(`Publish returned ${stateName(result.state)}. Check the Chrome Web Store Developer Dashboard.`)
    }
    return `Publish request accepted (${publishType}, ${result.state})`
  }

  const before = await status()
  const submission = before.submittedItemRevisionStatus
  if (submission?.state === 'PENDING_REVIEW') {
    throw new Error(`Upload stopped because version ${versions(submission) || 'unknown'} is pending review. Wait for the current review to finish.`)
  }
  if (submission?.state === 'STAGED') {
    throw new Error('Upload stopped because a previous submission is staged. Resolve it in the Chrome Web Store Developer Dashboard first.')
  }
  if (before.lastAsyncUploadState === 'IN_PROGRESS') {
    throw new Error('Upload stopped because a previous upload is still processing. Check webstore-status before retrying.')
  }
  const body = await readFile(zip).catch(() => { throw new Error('Could not read the upload zip') })
  const result = await call(`/upload${resource}:upload`, 'Upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/zip' },
    body,
  })
  let state = result.uploadState
  for (let poll = 0; state === 'IN_PROGRESS' && poll < 60; poll++) {
    await delay(5000)
    state = (await status()).lastAsyncUploadState
  }
  if (state === 'IN_PROGRESS') throw new Error('Upload is still processing after five minutes. Check webstore-status before retrying.')
  if (state !== 'SUCCEEDED') {
    throw new Error('Upload did not succeed. Check the package and its manifest version in the Chrome Web Store Developer Dashboard.')
  }
  return 'Upload succeeded'
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(await run(process.argv.slice(2)))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
