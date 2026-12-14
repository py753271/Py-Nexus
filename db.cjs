const schema = require('node:fs').readFileSync(
  __dirname + '/schema.sql',
  'utf8',
)
module.exports = async function connect(env) {
  if (env.SCHOOL_DATABASE_URL) {
    const pool = new (require('pg').Pool)({
      connectionString: env.SCHOOL_DATABASE_URL,
      max: 5,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
    })
    pool.on('error', (e) => console.error('Database connection error', e.code))
    await pool.query(schema)
    const run = async (work) => {
      const c = await pool.connect()
      try {
        await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ')
        const result = await work(async (sql, ...args) => {
          let i = 0
          return (
            await c.query(
              sql.replaceAll('?', () => '$' + ++i),
              args,
            )
          ).rows
        })
        await c.query('COMMIT')
        return result
      } catch (e) {
        await c.query('ROLLBACK')
        throw e
      } finally {
        c.release()
      }
    }
    run.close = () => pool.end()
    return run
  }
  if (!env.SCHOOL_SQLITE || env.NODE_ENV === 'production')
    throw Error('Set SCHOOL_DATABASE_URL or a local SCHOOL_SQLITE path')
  const db = new (require('node:sqlite').DatabaseSync)(env.SCHOOL_SQLITE)
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;' + schema)
  let tail = Promise.resolve()
  const run = (work) => {
    const next = tail.then(async () => {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = await work((sql, ...params) =>
          db.prepare(sql).all(...params),
        )
        db.exec('COMMIT')
        return result
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    })
    tail = next.catch(() => {})
    return next
  }
  run.close = () => db.close()
  return run
}
