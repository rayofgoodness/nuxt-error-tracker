import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthService } from './auth.service'

const ADMIN = { id: 1, email: 'admin@example.com', role: 'admin' }
const OLENA = { id: 7, email: 'olena@example.com', role: 'user' }

// knex stand-in for the user lookup: db('users').leftJoin().where({...}).first()
function fakeDb(users: Array<typeof ADMIN>) {
  const db: any = () => {
    let where: Record<string, unknown> = {}
    const b: any = {
      leftJoin: () => b,
      where: (w: Record<string, unknown>) => {
        where = w
        return b
      },
      first: async () =>
        users.find(
          (u) => u.email === where['users.email'] || u.id === where['users.id'],
        ),
    }
    return b
  }
  return db
}

function req(opts: {
  ip: string
  headers?: Record<string, string>
  cookie?: string
}): any {
  return {
    socket: { remoteAddress: opts.ip },
    headers: {
      ...(opts.headers ?? {}),
      ...(opts.cookie ? { cookie: `sid=${opts.cookie}` } : {}),
    },
  }
}

function service(sessions: Record<string, string> = {}) {
  const redis: any = {
    get: vi.fn(
      async (k: string) => sessions[k.replace('session:', '')] ?? null,
    ),
  }
  return new AuthService(fakeDb([ADMIN, OLENA]), redis)
}

describe('AuthService.userFromRequest (SSO header)', () => {
  afterEach(() => {
    delete process.env.SSO_HEADER
  })

  it('trusts the header only on loopback when SSO_HEADER is set', async () => {
    process.env.SSO_HEADER = 'X-Auth-User'
    const user = await service().userFromRequest(
      req({ ip: '127.0.0.1', headers: { 'x-auth-user': 'Olena@Example.com' } }),
    )
    expect(user).toEqual(OLENA)
  })

  it('ignores the header from a non-loopback peer', async () => {
    process.env.SSO_HEADER = 'x-auth-user'
    const user = await service().userFromRequest(
      req({
        ip: '203.0.113.9',
        headers: { 'x-auth-user': 'admin@example.com' },
      }),
    )
    expect(user).toBeNull()
  })

  it('ignores the header entirely when SSO_HEADER is unset', async () => {
    const user = await service().userFromRequest(
      req({ ip: '127.0.0.1', headers: { 'x-auth-user': 'admin@example.com' } }),
    )
    expect(user).toBeNull()
  })

  it('never creates accounts: unknown email falls back to the session cookie', async () => {
    process.env.SSO_HEADER = 'x-auth-user'
    const svc = service({ tok123: '7' })
    const unknownNoCookie = await svc.userFromRequest(
      req({ ip: '::1', headers: { 'x-auth-user': 'stranger@example.com' } }),
    )
    expect(unknownNoCookie).toBeNull()
    const withCookie = await svc.userFromRequest(
      req({
        ip: '::1',
        headers: { 'x-auth-user': 'stranger@example.com' },
        cookie: 'tok123',
      }),
    )
    expect(withCookie).toEqual(OLENA)
  })
})
