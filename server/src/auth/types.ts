export type StaffRole = 'owner' | 'cashier' | 'waiter' | 'kitchen'

export type AuthenticatedStaff = {
  staffId: string
  hotelId: string
  name: string
  username: string
  role: StaffRole
  sessionId: string
  expiresAt: string
}

export type StaffCredentialRecord = {
  staffId: string
  hotelId: string
  name: string
  username: string
  passwordHash: string
  roleName: string
}

export type SessionRecord = AuthenticatedStaff

export type CreatedSession = {
  sessionId: string
  expiresAt: string
}

export type NewAuthSession = {
  staffId: string
  hotelId: string
  tokenHash: string
  expiresAt: Date
}

export interface AuthStore {
  findActiveStaffByUsername(username: string): Promise<StaffCredentialRecord[]>
  createSession(session: NewAuthSession): Promise<CreatedSession>
  findActiveSession(tokenHash: string): Promise<SessionRecord | null>
  revokeSession(tokenHash: string): Promise<void>
}
