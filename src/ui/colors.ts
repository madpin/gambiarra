import { readableOn } from '../lib/contrast'

/** Approximations of the browser's tab group colors */
export const colorHex: Record<string, string> = {
  grey: '#80868b', blue: '#1a73e8', red: '#d93025', yellow: '#f9ab00', green: '#188038',
  pink: '#d01884', purple: '#9334e6', cyan: '#007b83', orange: '#e8710a',
}

/** Text color that reads on each group color (white on blue, dark on yellow and grey) */
export const colorOn: Record<string, string> = Object.fromEntries(Object.entries(colorHex).map(([name, hex]) => [name, readableOn(hex)]))
