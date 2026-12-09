/** "What's new": the repository's CHANGELOG.md, bundled into the page, so the user reads what changed without leaving the browser. */
import changelog from '../../CHANGELOG.md?raw'
import { publishedReleases } from '../lib/changelog'
import type { FeatureSettings } from '../core/settings'
import { Inline, PageHeader, Section } from './kit'
import type { Toggle } from './toggles'
import { UpdateSettings } from './updates'

const releases = publishedReleases(changelog)

export function ChangelogApp({ version, settings, toggle }: { version: string; settings: FeatureSettings; toggle: Toggle }) {
  return (
    <>
      <PageHeader icon="history" title="What's new" summary={<>You have version <b>{version}</b>. Newest first.</>} />
      <UpdateSettings settings={settings} toggle={toggle} />
      {releases.map((release, i) => (
        <Section key={release.version} id={`changelog-${release.version}`} defaultOpen={i === 0} title={`Version ${release.version}`} description={<>{release.date}{release.version === version && ' · installed'}</>}>
          <div class="release">
            {release.intro.map(line => <p key={line} class="muted"><Inline text={line} /></p>)}
            {release.sections.map(section => (
              <div key={section.title} class="release-section">
                <h3>{section.title}</h3>
                {section.title.toLowerCase().startsWith('upgrading') ? (
                  <ol>{section.items.map(item => <li key={item}><Inline text={item} /></li>)}</ol>
                ) : (
                  <ul>{section.items.map(item => <li key={item}><Inline text={item} /></li>)}</ul>
                )}
              </div>
            ))}
          </div>
        </Section>
      ))}
    </>
  )
}
