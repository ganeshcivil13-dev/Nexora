import type { Pool } from 'pg'
import type { AuthStore, CreatedSession, NewAuthSession, SessionRecord, StaffCredentialRecord, StaffRole } from './types.js'

function normalizeRole(roleName: string): StaffRole | null {
  if (roleName === 'owner' || roleName === 'waiter' || roleName === 'kitchen') return roleName
  if (roleName === 'cashier' || roleName === 'billing') return 'cashier'
  return null
}

export class PostgresAuthStore implements AuthStore {
  constructor(private readonly pool: Pool) {}

  async findActiveStaffByUsername(username: string): Promise<StaffCredentialRecord[]> {
    const result = await this.pool.query<{
      staff_id: string
      hotel_id: string
      name: string
      username: string
      password_hash: string
      role_name: string
    }>(
      `SELECT s.id AS staff_id, s.hotel_id, s.name, s.username, s.password_hash,
              r.name AS role_name
       FROM staff s
       JOIN roles r ON r.id = s.role_id
       JOIN hotels h ON h.id = s.hotel_id
       WHERE s.username = $1
         AND s.active = true
         AND h.active = true
       ORDER BY s.id`,
      [username]
    )

    return result.rows.map((row) => ({
      staffId: row.staff_id,
      hotelId: row.hotel_id,
      name: row.name,
      username: row.username,
      passwordHash: row.password_hash,
      roleName: row.role_name,
    }))
  }

  async createSession(session: NewAuthSession): Promise<CreatedSession> {
    const result = await this.pool.query<{
      session_id: string
      staff_id: string
      hotel_id: string
      expires_at: Date
    }>(
      `INSERT INTO auth_sessions (staff_id, hotel_id, token_hash, expires_at)
       SELECT s.id, s.hotel_id, $3, $4
       FROM staff s
       JOIN hotels h ON h.id = s.hotel_id
       WHERE s.id = $1 AND s.hotel_id = $2
         AND s.active = true AND h.active = true
       RETURNING id AS session_id, staff_id, hotel_id, expires_at`,
      [
        session.staffId,
        session.hotelId,
        session.tokenHash,
        session.expiresAt,
      ]
    )
    if (!result.rows[0]) throw new Error('Staff account is no longer active')

    return {
      sessionId: result.rows[0].session_id,
      expiresAt: result.rows[0].expires_at.toISOString(),
    }
  }

  async findActiveSession(tokenHash: string): Promise<SessionRecord | null> {
    const result = await this.pool.query<{
      session_id: string
      staff_id: string
      hotel_id: string
      name: string
      username: string
      role_name: string
      expires_at: Date
    }>(
      `SELECT a.id AS session_id, s.id AS staff_id, s.hotel_id, s.name, s.username,
              r.name AS role_name, a.expires_at
       FROM auth_sessions a
       JOIN staff s ON s.id = a.staff_id AND s.hotel_id = a.hotel_id
       JOIN roles r ON r.id = s.role_id
       JOIN hotels h ON h.id = s.hotel_id
       WHERE a.token_hash = $1
         AND a.revoked_at IS NULL
         AND a.expires_at > now()
         AND s.active = true
         AND h.active = true
       LIMIT 1`,
      [tokenHash]
    )
    const row = result.rows[0]
    if (!row) return null
    const role = normalizeRole(row.role_name)
    if (!role) return null

    await this.pool.query(
      'UPDATE auth_sessions SET last_seen_at = now() WHERE id = $1',
      [row.session_id]
    )
    return {
      staffId: row.staff_id,
      hotelId: row.hotel_id,
      name: row.name,
      username: row.username,
      role,
      sessionId: row.session_id,
      expiresAt: row.expires_at.toISOString(),
    }
  }

  async revokeSession(tokenHash: string): Promise<void> {
    await this.pool.query(
      'UPDATE auth_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
      [tokenHash]
    )
  }
}
