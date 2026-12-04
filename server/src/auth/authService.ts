import { createHash, randomBytes } from 'node:crypto'
import { hashPassword, verifyPassword } from './passwords.js'
import type { AuthStore, AuthenticatedStaff, StaffRole } from './types.js'

const SESSION_DURATION_MS = 8 * 60 * 60 * 1000

export class AuthenticationError extends Error {
  constructor(
    message = 'Invalid username or password',
    readonly statusCode: 401 | 403 = 401
  ) {
    super(message)
    this.name = 'AuthenticationError'
  }
}

export type LoginResult = {
  token: string
  session: AuthenticatedStaff
}

export class AuthService {
  constructor(private readonly store: AuthStore) {}

  async login(usernameInput: string, password: string): Promise<LoginResult> {
    const username = usernameInput.trim()
    const candidates = await this.store.findActiveStaffByUsername(username)
    if (candidates.length !== 1) {
      await hashPassword(password.padEnd(10, '\0'))
      throw new AuthenticationError()
    }

    const staff = candidates[0]
    if (!await verifyPassword(password, staff.passwordHash)) {
      throw new AuthenticationError()
    }
    const role = normalizeStaffRole(staff.roleName)
    if (!role) throw new AuthenticationError()

    const token = randomBytes(32).toString('base64url')
    const tokenHash = hashToken(token)
    const expiresAt = new Date(Date.now() + SESSION_DURATION_MS)
    const created = await this.store.createSession({
      staffId: staff.staffId,
      hotelId: staff.hotelId,
      tokenHash,
      expiresAt,
    })

    return {
      token,
      session: {
        staffId: staff.staffId,
        hotelId: staff.hotelId,
        name: staff.name,
        username: staff.username,
        role,
        sessionId: created.sessionId,
        expiresAt: created.expiresAt,
      },
    }
  }

  async verify(token: string): Promise<AuthenticatedStaff | null> {
    if (!token || token.length > 128) return null
    return this.store.findActiveSession(hashToken(token))
  }

  async logout(token: string): Promise<void> {
    if (!token || token.length > 128) return
    await this.store.revokeSession(hashToken(token))
  }
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function isStaffRole(role: string): role is StaffRole {
  return role === 'owner' || role === 'cashier' || role === 'waiter' || role === 'kitchen'
}

function normalizeStaffRole(roleName: string): StaffRole | null {
  if (roleName === 'billing') return 'cashier'
  return isStaffRole(roleName) ? roleName : null
}
