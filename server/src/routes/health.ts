import type { FastifyInstance } from 'fastify'
import { checkDatabaseConnection } from '../db/pool.js'

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get('/api/health', async (_request, reply) => {
    return reply.code(200).send({
      status: 'ok',
      service: 'nexora-local-api',
    })
  })

  app.get('/api/health/database', async (_request, reply) => {
    const result = await checkDatabaseConnection()
    if (!result.ok) {
      return reply.code(503).send({
        status: 'unavailable',
        database: 'disconnected',
      })
    }

    return reply.code(200).send({
      status: 'ok',
      database: 'connected',
    })
  })
}
