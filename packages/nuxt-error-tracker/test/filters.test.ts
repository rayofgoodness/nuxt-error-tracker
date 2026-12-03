import { describe, expect, test } from 'bun:test'
import {
  compilePatterns,
  DEFAULT_IGNORE_URLS,
  isAbortLike,
  isExtensionError,
  shouldCapture,
  shouldReportFetchFailure,
  shouldReportHttpError,
} from '../src/runtime/filters'

const defaults = compilePatterns(DEFAULT_IGNORE_URLS)
const online = (url: string, error: unknown, signal?: AbortSignal) =>
  shouldReportFetchFailure({
    url,
    error,
    signal,
    online: true,
    ignoreUrls: defaults,
  })

// The three noise groups seen in production for casy-client, verbatim shapes.
describe('production noise is dropped', () => {
  test('Nuxt dedupe cancel (custom reason, aborted signal)', () => {
    const ctrl = new AbortController()
    const reason = new Error('AsyncData request cancelled by deduplication')
    ctrl.abort(reason)
    expect(
      online('https://casy.beauty/api/v1/plans', reason, ctrl.signal),
    ).toBe(false)
  })

  test('blocked Google Analytics beacon', () => {
    const url =
      'https://www.google-analytics.com/g/collect?v=2&tid=G-QRC8FP0619&_p=1796062811969'
    expect(online(url, new TypeError('Load failed'))).toBe(false)
  })

  test('Nuxt build-manifest poll', () => {
    const url = '/_nuxt/builds/latest.json?1796066844105'
    expect(online(url, new TypeError('Failed to fetch'))).toBe(false)
  })
})

describe('real failures still reported', () => {
  test('own API network failure while online', () => {
    expect(
      online(
        'https://casy.beauty/api/v1/plans',
        new TypeError('Failed to fetch'),
      ),
    ).toBe(true)
  })

  test('5xx on own API', () => {
    expect(
      shouldReportHttpError('https://casy.beauty/api/v1/orders', defaults),
    ).toBe(true)
  })

  test('5xx on an ignored URL is dropped', () => {
    expect(
      shouldReportHttpError(
        'https://www.googletagmanager.com/gtm.js',
        defaults,
      ),
    ).toBe(false)
  })
})

test('offline failures are not reported', () => {
  expect(
    shouldReportFetchFailure({
      url: 'https://casy.beauty/api/v1/plans',
      error: new TypeError('Failed to fetch'),
      online: false,
      ignoreUrls: defaults,
    }),
  ).toBe(false)
})

test('isAbortLike: AbortError name without a signal', () => {
  const e = new Error('The user aborted a request.')
  e.name = 'AbortError'
  expect(isAbortLike(e)).toBe(true)
  expect(isAbortLike(new TypeError('Failed to fetch'))).toBe(false)
})

describe('compilePatterns', () => {
  test('substring is literal, /regex/flags is a regex', () => {
    const [lit, re] = compilePatterns(['a.b', '/^ResizeObserver loop/i'])
    expect(lit.test('xa.by')).toBe(true)
    expect(lit.test('axb')).toBe(false)
    expect(re.test('resizeobserver loop limit exceeded')).toBe(true)
  })

  test('accepts a comma-separated env string and skips blanks', () => {
    expect(compilePatterns(' foo , ,bar ').length).toBe(2)
    expect(compilePatterns(undefined)).toEqual([])
  })

  test('invalid regex falls back to a literal match', () => {
    const [p] = compilePatterns(['/(unclosed/'])
    expect(p.test('x/(unclosed/y')).toBe(true)
  })
})

describe('shouldCapture', () => {
  const ignore = compilePatterns(['ResizeObserver loop'])

  test('drops ignored messages and Script error.', () => {
    expect(
      shouldCapture(
        'ResizeObserver loop completed with undelivered notifications.',
        '',
        ignore,
      ),
    ).toBe(false)
    expect(shouldCapture('Script error.', '', ignore)).toBe(false)
  })

  test('drops errors whose every frame is an extension', () => {
    const stack =
      'TypeError: x\n    at f (chrome-extension://abcdef/content.js:1:20)'
    expect(isExtensionError(stack)).toBe(true)
    expect(shouldCapture('TypeError: x', stack, [])).toBe(false)
  })

  test('keeps app errors, even with one extension frame in the middle', () => {
    const stack = [
      'TypeError: x',
      '    at f (chrome-extension://abcdef/content.js:1:20)',
      '    at g (https://casy.beauty/_nuxt/DOnAIMij.js:5:5433)',
    ].join('\n')
    expect(shouldCapture('TypeError: x', stack, [])).toBe(true)
    expect(
      shouldCapture('Hydration completed but contains mismatches.', '', ignore),
    ).toBe(true)
  })
})
