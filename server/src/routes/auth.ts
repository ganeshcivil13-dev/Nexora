import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { AuthenticationError, AuthService } from '../auth/authService.js'
import { getBearerToken, requireAuth } from '../auth/middleware.js'

const loginSchema = z.object({
  username: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(1024),
})

export function registerAuthRoutes(app: FastifyInstance, authService: AuthService): void {
  app.post('/api/auth/login', async (request, reply) => {
    const body = loginSchema.parse(request.body)
    try {
      const result = await authService.login(body.username, body.password)
      return reply.code(200).send(result)
    } catch (error) {
      if (error instanceof AuthenticationError) {
        return reply.code(error.statusCode).send({ error: error.message })
      }
      throw error
    }
  })

  app.get('/api/auth/session', {
    preHandler: requireAuth(authService),
  }, async (request, reply) => {
    return reply.send({ session: request.authStaff })
  })

  app.post('/api/auth/logout', {
    preHandler: requireAuth(authService),
  }, async (request, reply) => {
    const token = getBearerToken(request)
    if (token) await authService.logout(token)
    return reply.code(204).send()
  })
}
