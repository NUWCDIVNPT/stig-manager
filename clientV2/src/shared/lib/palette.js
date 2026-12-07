// Stable, well-separated series colors. Named entries are for a fixed line
// whose color is chosen once (an inventory counter); colorMapFor() hands out
// the same set by position when N distinct lines need distinct hues (one line
// per STIG: the first 12 visible lines never share a color).
export const SERIES_COLORS = {
  blue: '#3b82f6',
  emerald: '#10b981',
  amber: '#eab308',
  red: '#ef4444',
  violet: '#8b5cf6',
  cyan: '#06b6d4',
  orange: '#f97316',
  teal: '#14b8a6',
  purple: '#a855f7',
  green: '#22c55e',
  rose: '#f43f5e',
  sky: '#0ea5e9',
}

const PALETTE = Object.values(SERIES_COLORS)

// Position-based colors for an ordered list of keys: { key -> color }. Keys
// beyond the palette wrap around.
export function colorMapFor(keys) {
  return new Map(keys.map((k, i) => [k, PALETTE[i % PALETTE.length]]))
}
