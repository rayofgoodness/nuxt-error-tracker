// Stack-line parsing for symbolication. Handles the V8 shape
// (`at fn (url:line:col)` / `at url:line:col`) and the Firefox/Safari shape
// (`fn@url:line:col`). Lines that don't carry a location are left untouched.

export interface StackFrame {
  /** Leading whitespace of the original line, kept when rewriting. */
  indent: string
  fn: string
  url: string
  /** Basename of the URL path (no query/hash) — the key maps are stored by. */
  file: string
  line: number
  column: number
}

const LOCATION = /((?:[a-z][\w+.-]*:\/\/|\/)[^\s()]*?):(\d+):(\d+)\)?\s*$/i

export function parseFrame(raw: string): StackFrame | null {
  const loc = LOCATION.exec(raw)
  if (!loc) return null
  const indent = /^\s*/.exec(raw)?.[0] ?? ''
  const head = raw.slice(0, loc.index).trim()

  let url = loc[1]
  let fn = ''
  if (head.startsWith('at ')) {
    fn = head
      .slice(3)
      .replace(/\s*\($/, '')
      .trim()
  } else if (head === 'at') {
    fn = ''
  } else {
    // Firefox/Safari: `fn@url` — the regex may have swallowed `fn@` into url
    // when the head is empty, so split on the last '@' before the scheme.
    const at = url.lastIndexOf('@')
    if (at > 0 && !url.slice(0, at).includes('/')) {
      fn = url.slice(0, at)
      url = url.slice(at + 1)
    } else {
      fn = head.replace(/@$/, '')
    }
  }

  const path = url.split(/[?#]/)[0]
  const file = path.slice(path.lastIndexOf('/') + 1)
  if (!file) return null
  return {
    indent,
    fn,
    url,
    file,
    line: Number(loc[2]),
    column: Number(loc[3]),
  }
}

/** Strip bundler prefixes so `../../src/x.vue` / `webpack:///src/x.vue` read as `src/x.vue`. */
export function cleanSource(source: string): string {
  return source
    .replace(/^webpack:\/\/\/?/, '')
    .replace(/^(\.\.?\/)+/, '')
    .replace(/^\/+/, '')
}
