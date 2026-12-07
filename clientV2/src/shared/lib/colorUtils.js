export function normalizeColor(color, defaultColor = '#cccccc') {
  if (!color) {
    return defaultColor
  }
  return color.startsWith('#') ? color : `#${color}`
}

// Resolve a CSS variable reference (e.g., "var(--color-text-dim)") to its
// computed value. Chart.js canvas does not understand var(), so any color
// expressed as a CSS variable must be resolved at chart-render time. Cached by
// the reference (like toRgb below): the theme is fixed for the life of the
// page, and the chart builders ask for the same handful of vars on every
// dataset rebuild.
const resolvedCache = new Map()
export function resolveColor(colorVar) {
  if (!colorVar || !colorVar.startsWith('var(')) {
    return colorVar
  }
  const varName = colorVar.match(/var\(([^)]+)\)/)?.[1]
  if (!varName) {
    return colorVar
  }
  if (!resolvedCache.has(colorVar)) {
    resolvedCache.set(colorVar, getComputedStyle(document.documentElement).getPropertyValue(varName).trim())
  }
  return resolvedCache.get(colorVar)
}

// [r, g, b] for any CSS color (hex, rgb(), hsl(), named, or a var() reference),
// or null when it cannot be parsed. Normalizes through CSSStyleDeclaration,
// which reads every color back as rgb()/rgba(), so no color syntax is parsed by
// hand. Cached by the raw string: the app uses a few dozen distinct colors and
// the theme is fixed for the life of the page.
const rgbCache = new Map()
let scratch
export function toRgb(cssColor) {
  if (!cssColor || typeof cssColor !== 'string') {
    return null
  }
  if (rgbCache.has(cssColor)) {
    return rgbCache.get(cssColor)
  }
  let rgb = null
  if (typeof document !== 'undefined') {
    scratch ??= document.createElement('span')
    scratch.style.color = ''
    scratch.style.color = resolveColor(cssColor)
    const m = scratch.style.color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    if (m) {
      rgb = [Number(m[1]), Number(m[2]), Number(m[3])]
    }
  }
  rgbCache.set(cssColor, rgb)
  return rgb
}

// `cssColor` at `alpha` opacity as rgba(), for canvas fills. Any format toRgb
// accepts (hex, hsl() theme vars, ...); unparseable input is returned as is.
export function withAlpha(cssColor, alpha) {
  const rgb = toRgb(cssColor)
  return rgb ? `rgba(${rgb.join(', ')}, ${alpha})` : cssColor
}

// Text color that reads on a fill of `cssColor` (any format toRgb accepts).
// Unparseable input gets the light color: the caller is putting text on a fill
// it chose, and the app palette is dark-leaning.
export function contrastTextColor(cssColor, darkColor = '#000000', lightColor = '#ffffff') {
  const rgb = toRgb(cssColor)
  if (!rgb) {
    return lightColor
  }
  const [r, g, b] = rgb
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.5 ? darkColor : lightColor
}

// contrastTextColor for API label colors, which arrive as bare hex digits.
export function getContrastColor(hexColor, darkColor = '#000000', lightColor = '#ffffff') {
  if (!hexColor) {
    return darkColor
  }
  return contrastTextColor(normalizeColor(hexColor), darkColor, lightColor)
}

// Inline style for a label chip: the label colour, with readable text on top.
// A label without a colour gets the theme's neutral label chip colour.
export function labelChipStyle(color) {
  return {
    backgroundColor: normalizeColor(color, 'var(--color-label-default-bg)'),
    color: getContrastColor(color, 'var(--color-text-dark)', 'var(--color-text-primary)'),
  }
}
