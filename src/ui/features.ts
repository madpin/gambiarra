import type { FeatureId } from '../core/settings'
import type { IconName } from './icons'
import type { AppId } from './route'

/** The single list of features: the home page, the welcome tour and the apps all read it */
export const features: { id: FeatureId; app: AppId | 'gambiarra'; title: string; summary: string; example: string; href: string }[] = [
  { id: 'autoGroup', app: 'groups', title: 'Auto-group tabs', summary: 'Tabs go into colored tab groups by URL pattern.', example: 'Open github.com and it lands in your blue “Work” group, in the right window.', href: '#groups' },
  { id: 'groupsFirst', app: 'groups', title: 'Groups before single tabs', summary: 'Keeps tab groups in front of ungrouped tabs.', example: 'Your groups stay on the left; loose tabs stay on the right. Pinned tabs never move.', href: '#groups/behavior' },
  { id: 'collapse', app: 'groups', title: 'Collapse groups', summary: 'Folds away the groups you are not using.', example: 'After two idle minutes “News” folds itself. The group you are in never does.', href: '#groups/behavior' },
  { id: 'tabSort', app: 'groups', title: 'Sort tabs in groups', summary: 'Keeps the tabs of a group in order.', example: 'Sort the “Docs” group by title so you can find things.', href: '#groups/behavior' },
  { id: 'tabCount', app: 'groups', title: 'Tab count', summary: 'Shows how many tabs a group holds.', example: 'The group title becomes “News (3)”.', href: '#groups/behavior' },
  { id: 'groupShare', app: 'groups', title: 'Share tab groups', summary: 'Send a tab group to one person or several, by email or a link; open the groups others send.', example: 'Share “Trip to Lisbon” with two friends: they get the list of links, and with Gambiarra one click opens it as the same group.', href: '#groups/share' },
  { id: 'duplicates', app: 'tabs', title: 'Duplicate tabs', summary: 'Finds tabs showing the same page and closes the extras.', example: 'The popup says “4 duplicate tabs”. One press, and the copies are gone; the one you were using stays.', href: '#tabs/tidy' },
  { id: 'staleTabs', app: 'tabs', title: 'Unused tabs', summary: 'Puts tabs you have not used for weeks away into a session.', example: 'Forty tabs untouched for two weeks go into “Unused tabs, 4 Dec”. Nothing is lost: open it again if you miss one.', href: '#tabs/tidy' },
  { id: 'sessions', app: 'tabs', title: 'Sessions', summary: 'Save a window under a name and open it again later.', example: 'Save “Taxes” before lunch, close everything, and open it again tomorrow with the same tabs and groups.', href: '#tabs/sessions' },
  { id: 'tabRules', app: 'tabs', title: 'Tab rules', summary: 'When a page of a site opens: pin it, mute it, or give it its own window.', example: 'Open Gmail and it is pinned; open a YouTube video and it starts muted; Figma files gather in one window of their own.', href: '#tabs/rules' },
  { id: 'autoClose', app: 'tabs', title: 'Auto-close pages', summary: 'Closes pages that did their job.', example: 'The “Launching Zoom…” tab closes by itself ten seconds after it opened the app.', href: '#tabs/rules' },
  { id: 'commandCenter', app: 'search', title: 'Command center', summary: 'A search box on a shortcut: tools, open tabs, bookmarks and history, fuzzy.', example: 'Press its shortcut, type “gthb iss”, and the GitHub issues tab you had open is in front again.', href: '#search' },
  { id: 'addressBar', app: 'search', title: 'Address bar search', summary: 'Type g and a space in the address bar: your open tabs, bookmarks and history as you type.', example: 'Type “g gthb iss” in the address bar and Enter: you are back on the GitHub issues tab you had open.', href: '#search' },
  { id: 'share', app: 'actions', title: 'Share page shortcut', summary: 'A keyboard shortcut copies a clean link to the page.', example: 'No utm_ or fbclid junk in the link you paste to a friend.', href: '#actions' },
  { id: 'gestures', app: 'actions', title: 'Compass gestures', summary: 'Double-click an empty spot and flick the mouse to act.', example: 'Double-click, move left: back. Move up: scroll to top. Eight directions, each yours to set.', href: '#actions' },
  { id: 'bookmarks', app: 'bookmarks', title: 'Bookmarks organizer', summary: 'Finds duplicate bookmarks, empty folders and links that are gone, and sorts loose bookmarks into folders by your groups.', example: '“12 duplicate bookmarks, 4 empty folders, 9 links that are gone.” Remove them in one press, and put any back from the list of removed ones.', href: '#bookmarks' },
  { id: 'updateCheck', app: 'gambiarra', title: 'Tell me about new versions', summary: 'A notification when a newer version of Gambiarra is out.', example: 'Version 0.9.0 is released: a notification says so, and the settings show a Download button until you install it.', href: '#changelog' },
  { id: 'backup', app: 'import', title: 'Automatic backup', summary: 'Once a day, a copy of everything outside the browser: removing Gambiarra erases its data, the copy stays.', example: 'You removed Gambiarra by mistake. Install it again, and the tour offers to restore your groups, settings and sessions from the copy.', href: '#import' },
  { id: 'bridge', app: 'assistants', title: 'Browser bridge', summary: 'Lets Claude Code, Codex and similar tools work with your browser.', example: 'Ask “summarize the article in my active tab”, and it reads it, without ads.', href: '#assistants' },
]

export const apps: { id: AppId; icon: IconName; title: string; summary: string }[] = [
  { id: 'groups', icon: 'layers', title: 'Tab groups', summary: 'Sort tabs into colored groups by site, keep groups in front, sorted and counted, and fold away the ones you are not using.' },
  { id: 'tabs', icon: 'tabs', title: 'Tabs', summary: 'Close duplicate and unused tabs, save windows as sessions, and set what a site’s pages do when they open.' },
  { id: 'search', icon: 'search', title: 'Search', summary: 'One box on a shortcut, and the address bar, for your open tabs, bookmarks and history (and Gambiarra’s tools).' },
  { id: 'actions', icon: 'sliders', title: 'Page actions', summary: 'Act on the page you are on: copy a clean link with a shortcut, or double-click and flick the mouse.' },
  { id: 'bookmarks', icon: 'bookmark', title: 'Bookmarks', summary: 'Tidy your bookmarks: duplicates, empty folders, dead links, folders by your groups.' },
  { id: 'assistants', icon: 'bot', title: 'Assistants', summary: 'Let code assistants read pages and work with your tabs, within limits you set.' },
  { id: 'import', icon: 'download', title: 'Import & export', summary: 'Bring your groups from Auto-Group Tabs or a file, or take a backup.' },
]

/** Not an app with a page of its own: features about Gambiarra itself, set on the What's new page */
export const extension = { id: 'gambiarra' as const, title: 'Updates' }
