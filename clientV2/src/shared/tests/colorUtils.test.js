import { beforeAll, describe, expect, it } from 'vitest'
import { contrastTextColor, labelChipStyle, resolveColor, toRgb, withAlpha } from '../lib/colorUtils.js'

describe('labelChipStyle', () => {
  it('uses the label colour with dark text on a light colour', () => {
    expect(labelChipStyle('e0a800')).toEqual({ backgroundColor: '#e0a800', color: 'var(--color-text-dark)' })
  })

  it('uses the theme text colour on a dark colour', () => {
    expect(labelChipStyle('#1565c0')).toEqual({ backgroundColor: '#1565c0', color: 'var(--color-text-primary)' })
  })

  it('falls back to the theme label colour when the label has no colour', () => {
    expect(labelChipStyle(null)).toEqual({ backgroundColor: 'var(--color-label-default-bg)', color: 'var(--color-text-dark)' })
  })
})

// The theme vars are a mix of hex and hsl(); every helper must read both.
describe('toRgb / withAlpha / contrastTextColor across color formats', () => {
  const root = document.documentElement
  beforeAll(() => {
    root.style.setProperty('--test-hsl', 'hsl(204, 91%, 45%)')
    root.style.setProperty('--test-hex', '#1565c0')
    root.style.setProperty('--test-light-hsl', 'hsl(0, 0%, 95%)')
  })

  it('parses hex, rgb() and hsl() to the same [r, g, b] shape', () => {
    expect(toRgb('#1565c0')).toEqual([21, 101, 192])
    expect(toRgb('rgb(21, 101, 192)')).toEqual([21, 101, 192])
    expect(toRgb('hsl(204, 91%, 45%)')).toEqual([10, 136, 219])
    expect(toRgb('hsl(204 91% 45%)')).toEqual([10, 136, 219])
    expect(toRgb('not-a-color')).toBe(null)
    expect(toRgb(null)).toBe(null)
  })

  it('resolves var() references to their computed value, for hex and hsl vars alike', () => {
    expect(resolveColor('var(--test-hsl)')).toBe('hsl(204, 91%, 45%)')
    expect(resolveColor('var(--test-hex)')).toBe('#1565c0')
    expect(resolveColor('#abcdef')).toBe('#abcdef')
    expect(toRgb('var(--test-hsl)')).toEqual([10, 136, 219])
    expect(toRgb('var(--test-hex)')).toEqual([21, 101, 192])
  })

  it('withAlpha produces rgba() for hex, hsl() and var() inputs and passes unparseable input through', () => {
    expect(withAlpha('#1565c0', 0.25)).toBe('rgba(21, 101, 192, 0.25)')
    expect(withAlpha('hsl(204, 91%, 45%)', 0.5)).toBe('rgba(10, 136, 219, 0.5)')
    expect(withAlpha('var(--test-hsl)', 0.5)).toBe('rgba(10, 136, 219, 0.5)')
    expect(withAlpha('var(--test-hex)', 0.1)).toBe('rgba(21, 101, 192, 0.1)')
    expect(withAlpha('var(--test-undefined)', 0.5)).toBe('var(--test-undefined)')
  })

  it('contrastTextColor reads luminance from hsl() as well as hex', () => {
    expect(contrastTextColor('hsl(204, 91%, 45%)')).toBe('#ffffff')
    expect(contrastTextColor('var(--test-light-hsl)')).toBe('#000000')
    expect(contrastTextColor('#e0a800')).toBe('#000000')
    expect(contrastTextColor('garbage', '#000000', '#ffffff')).toBe('#ffffff')
  })
})
