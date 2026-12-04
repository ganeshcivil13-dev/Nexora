import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { pool } from '../db/pool.js'

const directory = path.resolve(process.cwd(), 'migrations')

async function migrate(): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)

    const applied = await client.query<{ name: string }>('SELECT name FROM schema_migrations')
    const appliedNames = new Set(applied.rows.map((row) => row.name))
    const files = (await readdir(directory))
      .filter((file) => file.endsWith('.sql'))
      .sort()

    let count = 0
    for (const file of files) {
      if (appliedNames.has(file)) continue
      const sql = await readFile(path.join(directory, file), 'utf8')
      await client.query(sql)
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
      count += 1
    }

    await client.query('COMMIT')
    process.stdout.write(`Database migrations completed: ${count} applied\n`)
  } catch (error) {
    await client.query('ROLLBACK')
    process.stderr.write('Database migration failed\n')
    throw error
  } finally {
    client.release()
  }
}

migrate()
  .then(() => pool.end())
  .catch(async () => {
    await pool.end()
    process.exitCode = 1
  })
