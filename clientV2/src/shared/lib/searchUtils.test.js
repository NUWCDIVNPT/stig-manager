import { describe, expect, it } from 'vitest'
import { escapeHtml } from './htmlUtils.js'
import { fieldMatches, highlightText } from './searchUtils.js'

describe('escapeHtml', () => {
  it('should escape &, <, >, "', () => {
    expect(escapeHtml('a & b < c > d "e"')).toBe('a &amp; b &lt; c &gt; d &quot;e&quot;')
  })

  it('should return empty string for empty input', () => {
    expect(escapeHtml('')).toBe('')
  })

  it('should pass through clean strings unchanged', () => {
    expect(escapeHtml('hello world')).toBe('hello world')
  })
})

describe('highlightText', () => {
  it('should wrap matched text in <mark> tags', () => {
    expect(highlightText('hello world', 'world')).toBe(
      'hello <mark class="search-highlight">world</mark>',
    )
  })

  it('should be case-insensitive', () => {
    expect(highlightText('Hello World', 'hello')).toBe(
      '<mark class="search-highlight">Hello</mark> World',
    )
  })

  it('should highlight multiple occurrences', () => {
    expect(highlightText('foo bar foo', 'foo')).toBe(
      '<mark class="search-highlight">foo</mark> bar <mark class="search-highlight">foo</mark>',
    )
  })

  it('should escape HTML in input before highlighting', () => {
    expect(highlightText('<script>alert("xss")</script>', 'alert')).toBe(
      '&lt;script&gt;<mark class="search-highlight">alert</mark>(&quot;xss&quot;)&lt;/script&gt;',
    )
  })

  it('should return empty string for null/undefined text', () => {
    expect(highlightText(null, 'term')).toBe('')
    expect(highlightText(undefined, 'term')).toBe('')
  })

  it('should return escaped text when no term provided', () => {
    expect(highlightText('a & b', '')).toBe('a &amp; b')
    expect(highlightText('hello', null)).toBe('hello')
  })

  it('should handle regex special characters in search term', () => {
    expect(highlightText('value (test)', '(test)')).toBe(
      'value <mark class="search-highlight">(test)</mark>',
    )
    expect(highlightText('file.txt', '.')).toContain('<mark class="search-highlight">.</mark>')
  })

  it.each([
    ['Users & Groups', 'p', 'Users &amp; Grou[p]s'],
    ['Users & Groups', '&', 'Users [&amp;] Groups'],
    ['Users & Groups', 's & g', 'User[s &amp; G]roups'],
    ['Sample & Test', 'amp', 'S[amp]le &amp; Test'],
    ['Set "audit" to on', 't', 'Se[t] &quot;audi[t]&quot; [t]o on'],
    ['timeout <= 900', 't', '[t]imeou[t] &lt;= 900'],
  ])('should highlight %j searched for %j without breaking entities', (text, term, expected) => {
    const marked = expected.replaceAll('[', '<mark class="search-highlight">').replaceAll(']', '</mark>')
    expect(highlightText(text, term)).toBe(marked)
  })
})

describe('fieldMatches', () => {
  it('should match case-insensitively', () => {
    expect(fieldMatches('Hello World', 'hello')).toBe(true)
    expect(fieldMatches('Hello World', 'world')).toBe(true)
  })

  it('should return false for non-matching values', () => {
    expect(fieldMatches('hello', 'xyz')).toBe(false)
  })

  it('should return false for null/empty value or term', () => {
    expect(fieldMatches(null, 'term')).toBe(false)
    expect(fieldMatches('value', '')).toBe(false)
    expect(fieldMatches('', 'term')).toBe(false)
    expect(fieldMatches(null, null)).toBe(false)
  })
})
