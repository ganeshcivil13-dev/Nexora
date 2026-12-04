import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify'
import type { AuthService } from './authService.js'
import type { AuthenticatedStaff, StaffRole } from './types.js'

declare module 'fastify' {
  interface FastifyRequest {
    authStaff: AuthenticatedStaff | null
  }
}

export function getBearerToken(request: FastifyRequest): string | null {
  const authorization = request.headers.authorization
  if (!authorization) return null
  const match = /^Bearer ([A-Za-z0-9_-]{40,128})$/.exec(authorization)
  return match?.[1] ?? null
}

export function requireAuth(authService: AuthService): preHandlerHookHandler {
  return async (request, reply) => {
    await authenticateRequest(request, reply, authService)
  }
}

export function requireRoles(
  authService: AuthService,
  allowedRoles: readonly StaffRole[]
): preHandlerHookHandler {
  return async (request, reply) => {
    if (!await authenticateRequest(request, reply, authService)) return
    if (!request.authStaff || !allowedRoles.includes(request.authStaff.role)) {
      return reply.code(403).send({ error: 'Forbidden' })
    }
  }
}

async function authenticateRequest(
  request: FastifyRequest,
  reply: FastifyReply,
  authService: AuthService
): Promise<boolean> {
  const token = getBearerToken(request)
  if (!token) {
    unauthorized(reply)
    return false
  }

  const staff = await authService.verify(token)
  if (!staff) {
    unauthorized(reply)
    return false
  }
  request.authStaff = staff
  return true
}

function unauthorized(reply: FastifyReply) {
  return reply.code(401).send({ error: 'Authentication required' })
}
