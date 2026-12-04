import { buildApp } from './app.js'
import { env } from './config/env.js'
import { pool } from './db/pool.js'

const app = buildApp()

async function start(): Promise<void> {
  try {
    await app.listen({ host: env.HOST, port: env.PORT })
  } catch (error) {
    app.log.error(error)
    await pool.end()
    process.exit(1)
  }
}

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  app.log.info(`${signal} received`)
  await app.close()
  await pool.end()
  process.exit(0)
}

process.once('SIGINT', () => void shutdown('SIGINT'))
process.once('SIGTERM', () => void shutdown('SIGTERM'))

void start()
