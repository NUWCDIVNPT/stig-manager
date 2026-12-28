import { describe, expect, it } from 'vitest'
import { sourceFileContents } from '../../testUtils/sourceFiles.js'

// A var() naming a missing token fails silently, so check that each one is set
// somewhere in src/. PrimeVue generates the --p-* tokens at runtime.

const files = sourceFileContents(['.vue', '.css', '.js'])

// Set in CSS or a style object (`--x:`, `'--x':`) or by setProperty('--x', ...).
const DEFINITION = /(--[\w-]+)['"]?\s*:|setProperty\(\s*['"](--[\w-]+)/g
// The lookahead skips names built in a template literal (`--text-${size}`).
const USE = /var\(\s*(--(?!p-)[\w-]+)(?![\w-]|\$\{)/g

describe('css token conventions', () => {
  it('uses only custom properties that are defined', () => {
    const defined = new Set(files.flatMap(f => [...f.src.matchAll(DEFINITION)].map(m => m[1] ?? m[2])))
    const offenders = files.flatMap(f => [...f.src.matchAll(USE)]
      .filter(m => !defined.has(m[1]))
      .map(m => `${f.path}:${f.src.slice(0, m.index).split('\n').length} ${m[1]}`))
    expect(offenders).toEqual([])
  })
})
