import assert from 'node:assert/strict'
import Fastify from 'fastify'
import test from 'node:test'
import { AuthService, AuthenticationError } from '../src/auth/authService.js'
import { requireRoles } from '../src/auth/middleware.js'
import { hashPassword, verifyPassword } from '../src/auth/passwords.js'
import type { AuthStore, AuthenticatedStaff, NewAuthSession, SessionRecord, StaffCredentialRecord } from '../src/auth/types.js'
import { buildApp } from '../src/app.js'

const staffId = '8be1e6e1-b4df-4f4d-8512-761581c0322c'
const hotelId = '09317bf5-6d10-44ae-ab6d-19bfe3148edc'

class MemoryAuthStore implements AuthStore {
  staff: StaffCredentialRecord[] = []
  sessions = new Map<string, SessionRecord>()

  async findActiveStaffByUsername(username: string): Promise<StaffCredentialRecord[]> {
    return this.staff.filter((record) => record.username === username)
  }

  async createSession(session: NewAuthSession) {
    const record: SessionRecord = {
      staffId: session.staffId,
      hotelId: session.hotelId,
      name: 'Test Waiter',
      username: 'waiter.one',
      role: 'waiter',
      sessionId: '51e15be1-ed38-4c8f-afc2-7f28ecc8e97b',
      expiresAt: session.expiresAt.toISOString(),
    }
    this.sessions.set(session.tokenHash, record)
    return { sessionId: record.sessionId, expiresAt: record.expiresAt }
  }

  async findActiveSession(tokenHash: string): Promise<SessionRecord | null> {
    return this.sessions.get(tokenHash) ?? null
  }

  async revokeSession(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash)
  }
}

async function setupAuth() {
  const store = new MemoryAuthStore()
  store.staff.push({
    staffId,
    hotelId,
    name: 'Test Waiter',
    username: 'waiter.one',
    passwordHash: await hashPassword('Correct Horse 72!'),
    roleName: 'waiter',
  })
  return { store, service: new AuthService(store) }
}

test('password hashes are salted and verify without exposing the original password', async () => {
  const firstHash = await hashPassword('Correct Horse 72!')
  const secondHash = await hashPassword('Correct Horse 72!')

  assert.notEqual(firstHash, secondHash)
  assert.equal(firstHash.includes('Correct Horse 72!'), false)
  assert.equal(await verifyPassword('Correct Horse 72!', firstHash), true)
  assert.equal(await verifyPassword('wrong password', firstHash), false)
  assert.equal(await verifyPassword('Correct Horse 72!', 'legacy-plaintext'), false)
})

test('login returns a bearer token and server-derived staff identity', async () => {
  const { service } = await setupAuth()
  const result = await service.login('waiter.one', 'Correct Horse 72!')

  assert.ok(result.token.length >= 40)
  assert.deepEqual(result.session, {
    staffId,
    hotelId,
    name: 'Test Waiter',
    username: 'waiter.one',
    role: 'waiter',
    sessionId: '51e15be1-ed38-4c8f-afc2-7f28ecc8e97b',
    expiresAt: result.session.expiresAt,
  })
  assert.equal(JSON.stringify(result).includes('passwordHash'), false)
})

test('invalid credentials and ambiguous usernames are rejected generically', async () => {
  const { store, service } = await setupAuth()
  await assert.rejects(
    service.login('waiter.one', 'incorrect password'),
    (error: unknown) => error instanceof AuthenticationError && error.statusCode === 401
  )

  store.staff.push({ ...store.staff[0], staffId: 'another-staff-id', hotelId: 'another-hotel-id' })
  await assert.rejects(
    service.login('waiter.one', 'Correct Horse 72!'),
    (error: unknown) => error instanceof AuthenticationError && error.message === 'Invalid username or password'
  )
})

test('logout revokes the database-backed session', async () => {
  const { service } = await setupAuth()
  const result = await service.login('waiter.one', 'Correct Horse 72!')
  assert.ok(await service.verify(result.token))

  await service.logout(result.token)
  assert.equal(await service.verify(result.token), null)
})

test('auth routes reject unauthenticated access and expose only verified session data', async () => {
  const { service } = await setupAuth()
  const app = buildApp({ authService: service })
  const anonymous = await app.inject({ method: 'GET', url: '/api/auth/session' })
  assert.equal(anonymous.statusCode, 401)

  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'waiter.one', password: 'Correct Horse 72!' },
  })
  assert.equal(login.statusCode, 200)
  const token = login.json().token as string
  assert.equal(login.json().session.hotelId, hotelId)
  assert.equal(JSON.stringify(login.json()).includes('passwordHash'), false)

  const verified = await app.inject({
    method: 'GET',
    url: '/api/auth/session',
    headers: { authorization: `Bearer ${token}` },
  })
  assert.equal(verified.statusCode, 200)
  assert.equal(verified.json().session.role, 'waiter')

  const logout = await app.inject({
    method: 'POST',
    url: '/api/auth/logout',
    headers: { authorization: `Bearer ${token}` },
  })
  assert.equal(logout.statusCode, 204)
  const afterLogout = await app.inject({
    method: 'GET',
    url: '/api/auth/session',
    headers: { authorization: `Bearer ${token}` },
  })
  assert.equal(afterLogout.statusCode, 401)
  await app.close()
})

test('role middleware denies authenticated staff without the required role', async () => {
  const { service } = await setupAuth()
  const login = await service.login('waiter.one', 'Correct Horse 72!')
  const app = Fastify({ logger: false })
  app.decorateRequest('authStaff', null as AuthenticatedStaff | null)
  app.get('/owner-only', { preHandler: requireRoles(service, ['owner']) }, async () => ({ ok: true }))

  const forbidden = await app.inject({
    method: 'GET',
    url: '/owner-only',
    headers: { authorization: `Bearer ${login.token}` },
  })
  assert.equal(forbidden.statusCode, 403)
  await app.close()
})
