/**
 * A fixed public key for the extension, so that its id never changes (whatever folder it is loaded from)
 * and the native messaging host manifest can name it in allowed_origins. Only the public half exists:
 * nothing is ever signed with it. Changing it changes the id, and every user's settings with it.
 */
import { createHash } from 'node:crypto'

export const PUBLIC_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAzSw2ae7mbKC37XSyYr40MVOCSLR55frZ+gvYjw0llbrf/4SggvY8HmAv9vVzLph79e8aDxPAHAULx7VgP8muJY/qNQhtFwmv360mAr4P5BOsxnoOxh00pPmz49jkqWxuGNxYc0/xXUCSuGA6r9he4CIAsqgG1RVn6VI1S6JucwKLsS79QVzYoPy3YnGaFGd/RHAbMOZNtxrnt16TY1M+hvruG3GzLIPe8icJb+2YOf6HYyxM+RoAOrC72crHI9CBplON5wToz1fIduooAumg1nHyRfoP4GGqxO+LIFXWC8YbuDkzoBJSAKisVptZGmIxZZSfGVOSu3bM7jujDJNuAwIDAQAB'
/** The native messaging host's name, as the extension and the host manifest both spell it */
export const HOST_NAME = 'dev.madpin.gambiarra'
/** The backup helper's name (bridge/backup-host.mjs), a host of its own; src/lib/backup.ts spells it too */
export const BACKUP_HOST_NAME = 'dev.madpin.gambiarra.backup'

/** Chrome derives the id from the key: the first 16 bytes of its SHA-256, each nibble written as a letter a-p */
export const extensionId = (key = PUBLIC_KEY) =>
  [...createHash('sha256').update(Buffer.from(key, 'base64')).digest().subarray(0, 16)]
    .map(b => String.fromCharCode(97 + (b >> 4)) + String.fromCharCode(97 + (b & 15)))
    .join('')

export const EXTENSION_ID = extensionId()
