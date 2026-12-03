// Noise filters for captured errors. Pure functions (no Nuxt imports) so they
// can be unit-tested and reasoned about apart from the plugin.
//
// What counts as noise is grounded in real production data: requests the app
// itself cancelled, third-party trackers blocked by ad-blockers, Nuxt's own
// build-manifest poll failing while offline or mid-deploy, and errors thrown
// from browser extensions. None of these is a bug the app's team can fix.

/**
 * URLs whose fetch failures are never reported (breadcrumbs are still kept).
 * Analytics/ad endpoints are routinely blocked by content blockers; Nuxt's
 * `/_nuxt/builds/` manifest poll fails whenever the network blips.
 */
export const DEFAULT_IGNORE_URLS: readonly string[] = [
  '/_nuxt/builds/',
  'google-analytics.com',
  'analytics.google.com',
  'googletagmanager.com',
  'doubleclick.net',
  'googlesyndication.com',
  'connect.facebook.net',
  'facebook.com/tr',
  'mc.yandex.',
  'hotjar.com',
  'clarity.ms',
]

const EXTENSION_FRAME =
  /(chrome|moz|safari(-web)?|ms-browser)-extension:\/\/|webkit-masked-url:/

/**
 * A pattern is a substring, or a regex written as `/source/flags`. Strings only,
 * because module options travel through runtimeConfig (must be serializable).
 * An invalid regex degrades to a substring match instead of throwing.
 */
export function compilePatterns(patterns: unknown): RegExp[] {
  // Runtime env overrides (NUXT_PUBLIC_ERROR_TRACKER_IGNORE_*) arrive as a
  // comma-separated string, bypassing the module's normalization.
  const list = Array.isArray(patterns)
    ? patterns
    : typeof patterns === 'string'
      ? patterns.split(',')
      : []
  const out: RegExp[] = []
  for (const raw of list) {
    const p = typeof raw === 'string' ? raw.trim() : ''
    if (!p) continue
    const m = /^\/(.+)\/([gimsuy]*)$/.exec(p)
    if (m) {
      try {
        out.push(new RegExp(m[1], m[2].replace('g', '')))
        continue
      } catch {
        // fall through to a literal match
      }
    }
    out.push(new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
  return out
}

export const matchesAny = (value: string, patterns: RegExp[]): boolean =>
  patterns.some((re) => re.test(value))

/**
 * True when a fetch rejected because it was deliberately cancelled — by the
 * app's own AbortController, or by Nuxt (useFetch/useAsyncData cancel a stale
 * request on dedupe/refresh). The signal is the reliable check: Nuxt rejects
 * with a custom reason ("AsyncData request cancelled by deduplication") whose
 * name is not `AbortError`.
 */
export function isAbortLike(
  err: unknown,
  signal?: AbortSignal | null,
): boolean {
  if (signal?.aborted) return true
  const name = (err as { name?: unknown } | null)?.name
  return name === 'AbortError'
}

/** True when every stack frame comes from a browser extension, not the app. */
export function isExtensionError(stack: string): boolean {
  const frames = stack.split('\n').filter((l) => /:\d+:\d+\)?\s*$/.test(l))
  return frames.length > 0 && frames.every((l) => EXTENSION_FRAME.test(l))
}

export interface FetchFailureContext {
  url: string
  error: unknown
  signal?: AbortSignal | null
  /** `navigator.onLine` at failure time; `false` means the device is offline. */
  online: boolean
  ignoreUrls: RegExp[]
}

/**
 * Whether a rejected fetch (network failure) is worth reporting. HTTP 5xx
 * responses go through `shouldReportHttpError` instead.
 */
export function shouldReportFetchFailure(ctx: FetchFailureContext): boolean {
  if (isAbortLike(ctx.error, ctx.signal)) return false
  // Offline is the user's network, not the app — the device flag already
  // tells the story, and a report sent now would only queue up anyway.
  if (ctx.online === false) return false
  return !matchesAny(ctx.url, ctx.ignoreUrls)
}

export function shouldReportHttpError(
  url: string,
  ignoreUrls: RegExp[],
): boolean {
  return !matchesAny(url, ignoreUrls)
}

/** Final gate in capture(): message patterns and extension-originated errors. */
export function shouldCapture(
  message: string,
  stack: string,
  ignoreErrors: RegExp[],
): boolean {
  if (message === 'Script error.') return false
  if (stack && isExtensionError(stack)) return false
  return !matchesAny(message, ignoreErrors)
}
