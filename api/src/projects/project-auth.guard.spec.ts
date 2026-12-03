import { HttpException } from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import { ProjectAuthGuard } from './project-auth.guard'

const project = {
  id: 12,
  allowed_origins: [],
  rate_limit_per_minute: 600,
}

function ctx(headers: Record<string, string> = { 'x-public-key': 'pk_test' }) {
  const request: any = { headers, query: {} }
  return {
    request,
    context: { switchToHttp: () => ({ getRequest: () => request }) } as any,
  }
}

function guard(redis: any) {
  const projects: any = { findByPublicKey: vi.fn(async () => project) }
  return new ProjectAuthGuard(projects, redis)
}

describe('ProjectAuthGuard rate limit', () => {
  it('fails open when Redis is down, so ingest keeps working', async () => {
    const redis = {
      incr: vi.fn(async () => {
        throw new Error(
          "Stream isn't writeable and enableOfflineQueue options is false",
        )
      }),
      expire: vi.fn(),
    }
    const { context, request } = ctx()
    await expect(guard(redis).canActivate(context)).resolves.toBe(true)
    expect(request.project).toBe(project)
  })

  it('still rejects over the limit when Redis is up', async () => {
    const redis = { incr: vi.fn(async () => 601), expire: vi.fn() }
    const { context } = ctx()
    await expect(guard(redis).canActivate(context)).rejects.toBeInstanceOf(
      HttpException,
    )
  })

  it('sets the window TTL on the first hit only', async () => {
    const redis = { incr: vi.fn(async () => 1), expire: vi.fn(async () => 1) }
    const { context } = ctx()
    await guard(redis).canActivate(context)
    expect(redis.expire).toHaveBeenCalledWith(
      expect.stringMatching(/^rl:12:\d+$/),
      90,
    )
  })
})
