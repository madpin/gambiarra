/**
 * Injected into a page, on demand, by the bridge's page readers (content, images, snapshot, data and page APIs). It only
 * defines one function; the tool then calls it. Nothing runs by itself and nothing stays after the tab closes.
 */
import { type ContentOptions, extractContent } from './content'
import { type DataOptions, extractData } from './data'
import { type ImageOptions, extractImages } from './images'
import { type PageApiOptions, runPageApiWhenReady } from './page-api'
import { type SnapshotOptions, snapshotPage } from './snapshot'

export type ExtractKind = 'content' | 'images' | 'snapshot' | 'data' | 'api'

declare global {
  // eslint-disable-next-line no-var
  var __gambiarraExtract: ((what: ExtractKind, options: ContentOptions & ImageOptions & SnapshotOptions & DataOptions & PageApiOptions) => unknown) | undefined
}

globalThis.__gambiarraExtract = (what, options) => {
  if (what === 'images') return extractImages(document, options)
  if (what === 'snapshot') return snapshotPage(document, options)
  if (what === 'data') return extractData(document, options)
  if (what === 'api') {
    if (!options.definition) throw new Error('no page API definition')
    return runPageApiWhenReady(document, options.definition)
  }
  return extractContent(document, options)
}
