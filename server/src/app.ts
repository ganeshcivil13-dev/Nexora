import cors from '@fastify/cors'
import Fastify from 'fastify'
import type { FastifyError } from 'fastify'
import { ZodError } from 'zod'
import { corsOrigins } from './config/env.js'
import { AuthService } from './auth/authService.js'
import { PostgresAuthStore } from './auth/postgresAuthStore.js'
import { pool } from './db/pool.js'
import { PostgresDiningStore } from './dining/postgresDiningStore.js'
import type { DiningStore } from './dining/types.js'
import { WaiterNotificationHub } from './dining/notificationHub.js'
import { registerDiningRoutes } from './routes/dining.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerHealthRoutes } from './routes/health.js'
import { registerMenuRoutes } from './routes/menu.js'

export function buildApp(options: {
  authService?: AuthService
  diningStore?: DiningStore
  notificationHub?: WaiterNotificationHub
} = {}) {
  const app = Fastify({
    logger: true,
  })
  app.decorateRequest('authStaff', null)

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    app.log.error({ err: error }, 'Request failed')
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: 'Invalid request data',
      })
    }
    return reply.code(error.statusCode && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500).send({
      error: 'An unexpected server error occurred',
    })
  })

  app.register(cors, {
    origin: corsOrigins,
  })

  const authService = options.authService ?? new AuthService(new PostgresAuthStore(pool))
  const notificationHub = options.notificationHub ?? new WaiterNotificationHub()
  registerHealthRoutes(app)
  registerAuthRoutes(app, authService)
  registerDiningRoutes(
    app,
    authService,
    options.diningStore ?? new PostgresDiningStore(pool, notificationHub),
    notificationHub
  )
  registerMenuRoutes(app)

  return app
}
