import { BadRequestException, Inject, Injectable } from '@nestjs/common'
import type { Knex } from 'knex'
import { SourceMapConsumer } from 'source-map-js'
import { KNEX } from '../database/database.module'
import { cleanSource, parseFrame } from './stack-frames'

/** How many most-recent releases' maps a project keeps; older ones are pruned on upload. */
export const KEEP_RELEASES = 10
/** Parsed consumers kept in memory, keyed by row id (re-upload = new id). */
const CACHE_SIZE = 50

export interface Symbolicated {
  stack: string
  release: string
  resolved: number
  total: number
}

export interface SourcemapRelease {
  release: string
  files: number
  size: number
  uploaded_at: string
}

@Injectable()
export class SourcemapsService {
  private readonly cache = new Map<number, SourceMapConsumer>()

  constructor(@Inject(KNEX) private readonly db: Knex) {}

  /** Store (or replace) one map, then prune releases beyond KEEP_RELEASES. */
  async store(
    projectId: number,
    release: string,
    file: string,
    content: string,
  ): Promise<{ release: string; file: string; size: number }> {
    let parsed: { version?: unknown; mappings?: unknown }
    try {
      parsed = JSON.parse(content)
    } catch {
      throw new BadRequestException('Body is not valid JSON')
    }
    if (parsed?.version !== 3 || typeof parsed.mappings !== 'string') {
      throw new BadRequestException('Not a v3 source map')
    }

    const key = file.replace(/\.map$/, '')
    const size = Buffer.byteLength(content)
    await this.db.transaction(async (trx) => {
      // Delete + insert (not upsert) so the row id changes and any instance's
      // cached consumer for the old content is never reused.
      await trx('sourcemaps')
        .where({ project_id: projectId, release, file: key })
        .del()
      await trx('sourcemaps').insert({
        project_id: projectId,
        release,
        file: key,
        content,
        size,
      })
    })
    await this.prune(projectId)
    return { release, file: key, size }
  }

  async listReleases(projectId: number): Promise<SourcemapRelease[]> {
    const rows = await this.db('sourcemaps')
      .where({ project_id: projectId })
      .groupBy('release')
      .orderBy('uploaded_at', 'desc')
      .select(
        'release',
        this.db.raw('count(*)::int as files'),
        this.db.raw('sum(size)::bigint as size'),
        this.db.raw('max(created_at) as uploaded_at'),
      )
    return rows.map((r: any) => ({ ...r, size: Number(r.size) }))
  }

  async deleteRelease(projectId: number, release: string): Promise<number> {
    return this.db('sourcemaps').where({ project_id: projectId, release }).del()
  }

  private async prune(projectId: number): Promise<void> {
    const stale = await this.db('sourcemaps')
      .where({ project_id: projectId })
      .groupBy('release')
      .orderByRaw('max(created_at) desc')
      .offset(KEEP_RELEASES)
      .select('release')
    if (!stale.length) return
    await this.db('sourcemaps')
      .where({ project_id: projectId })
      .whereIn(
        'release',
        stale.map((r) => r.release),
      )
      .del()
  }

  /**
   * Symbolicate an error group's stack. The group keeps the stack of its first
   * occurrence, so releases are tried oldest-first. Never throws — a broken map
   * or DB hiccup must not take the error detail view down with it.
   */
  async forError(error: {
    id: number
    project_id: number
    stack: string
  }): Promise<Symbolicated | null> {
    try {
      const rows = await this.db('error_occurrences')
        .where({ error_id: error.id })
        .whereNot('app_version', '')
        .groupBy('app_version')
        .orderByRaw('min(occurred_at) asc')
        .limit(20)
        .select('app_version')
      return await this.symbolicate(
        error.project_id,
        error.stack,
        rows.map((r) => r.app_version as string),
      )
    } catch {
      return null
    }
  }

  /**
   * Rewrite a minified stack using the maps of the first candidate release
   * that has any of the stack's files. `releases` should be ordered by
   * preference — the release the stack was first captured in comes first.
   * Returns null when no map matches (nothing to show beyond the raw stack).
   */
  async symbolicate(
    projectId: number,
    stack: string,
    releases: string[],
  ): Promise<Symbolicated | null> {
    const candidates = releases.filter(Boolean)
    if (!stack || !candidates.length) return null

    const lines = stack.split('\n')
    const frames = lines.map(parseFrame)
    const files = [...new Set(frames.flatMap((f) => (f ? [f.file] : [])))]
    if (!files.length) return null

    const rows: { id: number; release: string; file: string }[] = await this.db(
      'sourcemaps',
    )
      .where({ project_id: projectId })
      .whereIn('release', candidates)
      .whereIn('file', files)
      .select('id', 'release', 'file')
    if (!rows.length) return null

    const release = candidates.find((r) => rows.some((m) => m.release === r))
    if (!release) return null
    const ids = new Map(
      rows.filter((r) => r.release === release).map((r) => [r.file, r.id]),
    )
    const consumers = await this.consumers([...ids.values()])

    let resolved = 0
    const total = frames.filter(Boolean).length
    const out = lines.map((raw, i) => {
      const f = frames[i]
      const id = f && ids.get(f.file)
      const consumer = id ? consumers.get(id) : undefined
      if (!f || !consumer) return raw
      const pos = consumer.originalPositionFor({
        line: f.line,
        column: Math.max(f.column - 1, 0),
      })
      if (!pos.source || pos.line == null) return raw
      resolved++
      const fn = pos.name || f.fn
      const loc = `${cleanSource(pos.source)}:${pos.line}:${(pos.column ?? 0) + 1}`
      return fn ? `${f.indent}at ${fn} (${loc})` : `${f.indent}at ${loc}`
    })

    return { stack: out.join('\n'), release, resolved, total }
  }

  private async consumers(
    ids: number[],
  ): Promise<Map<number, SourceMapConsumer>> {
    const result = new Map<number, SourceMapConsumer>()
    const missing: number[] = []
    for (const id of ids) {
      const hit = this.cache.get(id)
      if (hit) {
        // Re-insert to mark as most recently used.
        this.cache.delete(id)
        this.cache.set(id, hit)
        result.set(id, hit)
      } else missing.push(id)
    }
    if (missing.length) {
      const rows = await this.db('sourcemaps')
        .whereIn('id', missing)
        .select('id', 'content')
      for (const row of rows) {
        try {
          const consumer = new SourceMapConsumer(JSON.parse(row.content))
          result.set(row.id, consumer)
          this.cache.set(row.id, consumer)
        } catch {
          // Corrupt map — skip it, frames stay minified.
        }
      }
      while (this.cache.size > CACHE_SIZE) {
        const oldest = this.cache.keys().next().value as number
        this.cache.delete(oldest)
      }
    }
    return result
  }
}
