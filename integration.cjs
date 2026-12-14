const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const password = require('node:crypto').randomBytes(20).toString('hex')
test('School and coaching portal workflows', async (t) => {
  const dir = fs.mkdtempSync(
    require('node:path').join(require('node:os').tmpdir(), 'nexus-'),
  )
  delete process.env.SCHOOL_DATABASE_URL
  if (process.env.NEXUS_TEST_PG) {
    const pg = new (require('pg').Client)(process.env.NEXUS_TEST_PG)
    await pg.connect()
    const name =
      'test_' + require('node:crypto').randomBytes(10).toString('hex')
    await pg.query('CREATE SCHEMA ' + name)
    const url = new URL(process.env.NEXUS_TEST_PG)
    url.searchParams.set('options', '-c search_path=' + name)
    process.env.SCHOOL_DATABASE_URL = url.toString()
    t.after(async () => {
      await pg.query('DROP SCHEMA ' + name + ' CASCADE')
      await pg.end()
    })
  }
  delete process.env.SCHOOL_HEAD_RESET_ID
  delete process.env.SCHOOL_ORIGIN
  Object.assign(process.env, {
    SCHOOL_SQLITE: dir + '/test.db',
    PORT: '0',
    NODE_ENV: 'test',
    SCHOOL_HEAD_EMAIL: 'principal@example.org',
    SCHOOL_HEAD_PASSWORD: password,
    SCHOOL_MODE: 'school',
  })
  const start = require('./server.cjs')
  let server
  async function boot() {
    server = await start()
    if (!server.listening)
      await require('node:events').once(server, 'listening')
  }
  await boot()
  t.after(() => {
    server.close()
    fs.rmSync(dir, { force: true, recursive: true })
  })
  function client() {
    let cookie = ''
    return async (path, b = {}, status = 200) => {
      const r = await fetch(
        'http://127.0.0.1:' + server.address().port + '/' + path,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Nexus': '1',
            cookie,
          },
          body: JSON.stringify(b),
        },
      )
      const data = await r.json()
      assert.equal(r.status, status, path + ' ' + (data.error || ''))
      if (r.headers.has('set-cookie'))
        cookie = r.headers.get('set-cookie').split(';')[0]
      assert(!JSON.stringify(data).includes(password))
      return data
    }
  }
  const head = client(),
    a = client(),
    b = client()
  assert.equal(
    (await fetch('http://127.0.0.1:' + server.address().port + '/health'))
      .status,
    200,
  )
  await head('state', {}, 401)
  await head('login', { email: process.env.SCHOOL_HEAD_EMAIL, password })
  for (const [c, g] of [
    [a, 'A'],
    [b, 'B'],
  ]) {
    const email = g + '@example.org'
    await head('teachers', { email, name: g, g, password })
    await c('login', { email, password })
    await c('students', { name: 'First ' + g, roll: '1', g: 'wrong' })
  }
  await head('students', { name: 'Denied', roll: '9' }, 403)
  await a('teachers', {}, 403)
  await a('students', { name: 'Duplicate', roll: '01' }, 409)
  const s = await a('state')
  assert.equal(s.students.length, 1)
  assert.equal(s.students[0].g, 'A')
  const id = s.students[0].id
  const issue = { student: id, title: 'Request', note: 'Please review' }
  await b('concerns', issue, 403)
  await b('attendance', { date: '2025-01-01', marks: { [id]: 'Absent' } }, 400)
  await a('concerns', issue)
  await a('assignments', { title: 'Read', note: 'Page 1', due: '2099-01-01' })
  assert.equal((await b('state')).tasks.length, 0)
  await a('students', { name: 'Second', roll: '2' })
  const marks = Object.fromEntries(
    (await a('state')).students.map((x) => [x.id, 'Present']),
  )
  const date = '2025-01-01'
  await a('attendance', { date, marks })
  await a(
    'attendance',
    { date, marks: { [id]: 'Absent', bad: 'Present' } },
    400,
  )
  assert.equal((await head('state')).attendance[date][id], 'Present')
  marks[id] = 'Absent'
  await a('attendance', { date, marks })
  await a('attendance', { date, marks, previous: {} }, 409)
  const all = await head('state')
  assert.equal(all.attendance[date][id], 'Absent')
  assert.equal(all.students.length, 3)
  const reply = { id: all.issues[0].id, note: 'Done' }
  await a('reply', reply, 403)
  await head('reply', reply)
  await head('reply', reply, 409)
  assert.equal((await a('state')).issues[0].reply, 'Done')
  assert.equal((await b('state')).issues.length, 0)
  await b('logout')
  await b('state', {}, 401)
  await new Promise((resolve) => server.close(resolve))
  await boot()
  assert.equal((await head('state')).students.length, 3)
  const restart = async () => {
    await new Promise((resolve) => server.close(resolve))
    await boot()
  }
  process.env.SCHOOL_HEAD_RESET_ID = 'rotation-001'
  process.env.SCHOOL_HEAD_PASSWORD = 'short'
  await restart()
  assert.equal((await head('state')).students.length, 3)
  const replacement = require('node:crypto').randomBytes(24).toString('hex')
  process.env.SCHOOL_HEAD_PASSWORD = replacement
  process.env.SCHOOL_HEAD_EMAIL = 'unknown@example.org'
  await restart()
  assert.equal((await head('state')).students.length, 3)
  const email = 'principal@example.org'
  process.env.SCHOOL_HEAD_EMAIL = email
  await restart()
  await head('state', {}, 401)
  await head('login', { email, password }, 401)
  await head('login', { email, password: replacement })
  assert.equal((await head('state')).students.length, 3)
  assert.equal((await a('state')).issues[0].reply, 'Done')
  process.env.SCHOOL_HEAD_PASSWORD = password
  await restart()
  assert.equal((await head('state')).students.length, 3)
  await client()('login', { email, password }, 401)
  delete process.env.SCHOOL_HEAD_RESET_ID
  delete process.env.SCHOOL_DATABASE_URL
  process.env.SCHOOL_SQLITE = dir + '/coaching.db'
  process.env.SCHOOL_MODE = 'coaching'
  await new Promise((resolve) => server.close(resolve))
  await boot()
  assert.equal(
    (await fetch('http://127.0.0.1:' + server.address().port + '/health'))
      .status,
    200,
  )
  await head('state', {}, 401)
  await head('login', { email: process.env.SCHOOL_HEAD_EMAIL, password })
  assert.equal((await head('state')).mode, 1)
  assert.equal((await head('state')).students.length, 0)
})
