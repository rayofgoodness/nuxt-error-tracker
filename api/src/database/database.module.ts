import { Global, Logger, Module } from '@nestjs/common'
import IORedis from 'ioredis'
import knex from 'knex'

export const KNEX = 'KNEX'
export const REDIS = 'REDIS'

/**
 * App Redis client (project cache, rate limit, sessions) — fail-fast on
 * purpose. With the ioredis defaults (or `maxRetriesPerRequest: null`) every
 * command made while Redis is down parks in the offline queue until it comes
 * back, so ingest, login and /account hang and pile up connections. Here a
 * command fails at once instead and each caller degrades: project lookup falls
 * back to Postgres, the rate limit fails open, login answers 503.
 * BullMQ does NOT use this client — it opens its own connection
 * (BullModule.forRoot) and needs `maxRetriesPerRequest: null` there.
 */
export function createAppRedis(url: string): IORedis {
  const logger = new Logger('Redis')
  const client = new IORedis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    // A half-open socket (host frozen, TCP not closed) must not stall requests.
    commandTimeout: 1000,
    // Reconnect forever, backing off to 5 s between attempts.
    retryStrategy: (times) => Math.min(times * 200, 5000),
  })
  // Without a listener ioredis prints "Unhandled error event" on every retry.
  // Log only the transitions, not each failed attempt.
  let down = false
  client.on('error', (err) => {
    if (down) return
    down = true
    // ECONNREFUSED arrives as an AggregateError with an empty message.
    const reason =
      err.message || (err as NodeJS.ErrnoException).code || err.name
    logger.error(`unavailable: ${reason} — degrading until it is back`)
  })
  client.on('ready', () => {
    if (down) logger.log('reconnected')
    down = false
  })
  return client
}

@Global()
@Module({
  providers: [
    {
      provide: KNEX,
      useFactory: () =>
        knex({
          client: 'pg',
          connection: process.env.DATABASE_URL,
          pool: { min: 2, max: 10 },
        }),
    },
    {
      provide: REDIS,
      useFactory: () =>
        createAppRedis(process.env.REDIS_URL ?? 'redis://localhost:6379'),
    },
  ],
  exports: [KNEX, REDIS],
})
export class DatabaseModule {}
