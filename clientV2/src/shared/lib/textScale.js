import { rootFontSizePx } from './remToPx.js'

// Numeric mirror of the --text-* tokens in style.css, for code that needs the
// rem value rather than the CSS variable (density grid geometry derives row
// height from the cell font size). typographyConventions.test.js asserts the
// two stay equal and only accepts font sizes drawn from these keys.
export const TEXT_SCALE_REM = {
  sm: 0.85,
  md: 1,
  lg: 1.1,
  xl: 1.25,
  '2xl': 1.5,
  display: 2,
  'display-lg': 3,
  'display-xl': 5,
}

// A --text-* token in px, for canvas text and text measurement. Not rounded:
// row heights round up for pinning, which text metrics must not.
export function textSizePx(token) {
  return TEXT_SCALE_REM[token] * rootFontSizePx()
}
