/**
 * Runs before the page paints (a plain script in <head>, because the module scripts are deferred and an extension
 * page may not have inline ones): reads the cached appearance and applies it, so there is no flash of the wrong theme.
 */
import { applyAppearance, cachedAppearance } from './appearance'

applyAppearance(cachedAppearance())
