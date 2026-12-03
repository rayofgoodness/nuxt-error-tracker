import { SourceMapGenerator } from 'source-map-js'
import { describe, expect, it } from 'vitest'
import { SourcemapsService } from './sourcemaps.service'
import { cleanSource, parseFrame } from './stack-frames'

// Minimal in-memory stand-in for the knex calls SourcemapsService.symbolicate
// makes: where({...}) / whereIn(col, vals) filters, then select().
function fakeDb(rows: Record<string, any>[]) {
  const db: any = () => {
    let out = rows
    const b: any = {
      where(obj: Record<string, unknown>) {
        out = out.filter((r) =>
          Object.entries(obj).every(([k, v]) => r[k] === v),
        )
        return b
      },
      whereIn(col: string, vals: unknown[]) {
        out = out.filter((r) => vals.includes(r[col]))
        return b
      },
      select: async () => out,
    }
    return b
  }
  return db
}

// Map for a one-line bundle: column 10 → src/App.vue:42:5 `handleSave`,
// column 50 → src/store/user.ts:7:3 (no name).
function makeMap() {
  const gen = new SourceMapGenerator({ file: 'index-abc123.js' })
  gen.addMapping({
    generated: { line: 1, column: 9 },
    original: { line: 42, column: 4 },
    source: '../../src/App.vue',
    name: 'handleSave',
  })
  gen.addMapping({
    generated: { line: 1, column: 49 },
    original: { line: 7, column: 2 },
    source: '../../src/store/user.ts',
  })
  return gen.toString()
}

describe('parseFrame', () => {
  it('parses V8 frames with and without a function name', () => {
    expect(
      parseFrame(
        '    at Proxy.save (https://crm.x/assets/index-abc123.js?v=1:1:10)',
      ),
    ).toMatchObject({
      indent: '    ',
      fn: 'Proxy.save',
      file: 'index-abc123.js',
      line: 1,
      column: 10,
    })
    expect(parseFrame('    at https://crm.x/assets/a.js:3:4')).toMatchObject({
      fn: '',
      file: 'a.js',
      line: 3,
      column: 4,
    })
  })

  it('parses Firefox/Safari frames', () => {
    expect(parseFrame('save@https://crm.x/assets/a.js:1:50')).toMatchObject({
      fn: 'save',
      file: 'a.js',
      line: 1,
      column: 50,
    })
  })

  it('ignores lines without a location', () => {
    expect(parseFrame('TypeError: x is undefined')).toBeNull()
    expect(parseFrame('    at <anonymous>')).toBeNull()
  })

  it('cleans bundler source prefixes', () => {
    expect(cleanSource('../../src/App.vue')).toBe('src/App.vue')
    expect(cleanSource('webpack:///src/a.ts')).toBe('src/a.ts')
  })
})

describe('SourcemapsService.symbolicate', () => {
  const stack = [
    'TypeError: boom',
    '    at e (https://crm.x/assets/index-abc123.js:1:10)',
    '    at https://crm.x/assets/index-abc123.js:1:50',
    '    at https://crm.x/assets/vendor-zzz.js:1:1',
  ].join('\n')

  it('rewrites frames using the first candidate release that has maps', async () => {
    const db = fakeDb([
      {
        id: 1,
        project_id: 7,
        release: '2.0.0',
        file: 'index-abc123.js',
        content: '{}',
      },
      {
        id: 2,
        project_id: 7,
        release: '1.0.0',
        file: 'index-abc123.js',
        content: makeMap(),
      },
    ])
    const svc = new SourcemapsService(db)
    const res = await svc.symbolicate(7, stack, ['0.9.0', '1.0.0', '2.0.0'])

    expect(res?.release).toBe('1.0.0')
    expect(res?.total).toBe(3)
    expect(res?.resolved).toBe(2)
    expect(res?.stack.split('\n')).toEqual([
      'TypeError: boom',
      '    at handleSave (src/App.vue:42:5)',
      '    at src/store/user.ts:7:3',
      // No map for the vendor chunk — line stays as captured.
      '    at https://crm.x/assets/vendor-zzz.js:1:1',
    ])
  })

  it('returns null when no map matches or no release is known', async () => {
    const db = fakeDb([
      {
        id: 1,
        project_id: 7,
        release: '1.0.0',
        file: 'other.js',
        content: makeMap(),
      },
    ])
    const svc = new SourcemapsService(db)
    expect(await svc.symbolicate(7, stack, ['1.0.0'])).toBeNull()
    expect(await svc.symbolicate(7, stack, [])).toBeNull()
    // Other project's maps are never used.
    expect(await svc.symbolicate(8, stack, ['1.0.0'])).toBeNull()
  })
})
