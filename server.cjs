const http = require('node:http')
const crypto = require('node:crypto')
const scrypt = require('node:util').promisify(crypto.scrypt)
const html = require('node:fs').readFileSync(
  __dirname + '/frontend/public/index.html',
)
const env = process.env,
  uid = () => crypto.randomUUID()
const day = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(
    new Date(),
  )
const hash = (x) => crypto.createHash('sha256').update(x).digest('hex')
const fail = (status, message) => {
  throw Object.assign(Error(message), { status })
}
function str(x, n = 80) {
  if (typeof x !== 'string' || !x.trim() || x.length > n || x.includes('\0'))
    fail(400, 'Check required fields and length.')
  return x.trim()
}
function email(x) {
  x = str(x, 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)) fail(400, 'Enter a valid email.')
  return x
}
function validDate(x) {
  if (
    typeof x !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(x) ||
    !Number.isFinite(Date.parse(x)) ||
    new Date(x).toISOString().slice(0, 10) !== x
  )
    fail(400, 'Invalid date.')
  return x
}
async function digest(password, salt = crypto.randomBytes(16).toString('hex')) {
  if (
    typeof password !== 'string' ||
    password.trim().length < 12 ||
    password.length > 128
  )
    fail(400, 'Use a password of 12–128 characters.')
  return salt + ':' + (await scrypt(password, salt, 64)).toString('hex')
}
async function state(sql, u) {
  const group = u.group_id
  const teachers = await sql(
    'SELECT s.id,s.name,s.email,g.label AS g FROM edu_staff s JOIN edu_group g ON g.id=s.group_id' +
      (group ? ' WHERE g.id=?' : '') +
      ' ORDER BY s.name,s.id',
    ...(group ? [group] : []),
  )
  const index = (id) => teachers.findIndex((t) => t.id === id)
  const scoped = (query, alias) =>
    sql(
      query + (group ? ' WHERE ' + alias + '.group_id=?' : ''),
      ...(group ? [group] : []),
    )
  const students = await scoped(
    'SELECT s.id,s.name,CAST(s.roll AS TEXT) AS roll,g.label AS g FROM edu_student s JOIN edu_group g ON g.id=s.group_id',
    's',
  )
  const attendance = {}
  for (const m of await scoped(
    'SELECT a.student,CAST(a.day AS TEXT) AS day,a.status FROM edu_attendance a JOIN edu_student s ON a.student=s.id',
    's',
  )) {
    ;(attendance[m.day] ??= {})[m.student] = m.status
  }
  const tasks = await scoped(
    'SELECT t.id,t.title,t.note,t.teacher,CAST(t.due AS TEXT) AS due,g.label AS g FROM edu_task t JOIN edu_group g ON t.group_id=g.id',
    't',
  )
  const issues = await sql(
    'SELECT id,student,title,note,teacher,reply,CAST(day AS TEXT) AS date FROM edu_concern' +
      (group ? ' WHERE teacher=?' : '') +
      ' ORDER BY created DESC',
    ...(group ? [u.id] : []),
  )
  for (const item of [...tasks, ...issues]) item.by = index(item.teacher)
  return {
    mode: env.SCHOOL_MODE === 'coaching' ? 1 : 0,
    institution: env.SCHOOL_NAME || 'Py Nexus',
    name: u.name,
    role: index(u.id),
    teachers,
    groups: [...new Set(teachers.map((t) => t.g))],
    students,
    attendance,
    tasks,
    issues,
  }
}
async function change(sql, u, path, b) {
  if (u.kind === 'principal') {
    if (path === '/teachers') {
      const label = str(b.g),
        key = label.toLowerCase()
      await sql(
        'INSERT INTO edu_group VALUES(?,?,?) ON CONFLICT(normalized) DO NOTHING',
        uid(),
        label,
        key,
      )
      const [g] = await sql('SELECT id FROM edu_group WHERE normalized=?', key)
      await sql(
        "INSERT INTO edu_staff VALUES(?,?,?,?,?,'teacher')",
        uid(),
        str(b.name),
        email(b.email),
        await digest(b.password),
        g.id,
      )
      return
    }
    if (path === '/reply') {
      const rows = await sql(
        'UPDATE edu_concern SET reply=?,resolved_by=? WHERE id=? AND reply IS NULL RETURNING id',
        str(b.note, 900),
        u.id,
        str(b.id),
      )
      if (!rows.length)
        fail(409, 'This concern is missing or already resolved.')
      return
    }
    fail(403, 'Student records are read-only.')
  }
  const g = u.group_id
  if (path === '/students') {
    if (!/^[0-9]{1,8}$/.test(str(b.roll)) || +b.roll < 1)
      fail(400, 'Use a positive roll number.')
    await sql(
      'INSERT INTO edu_student VALUES(?,?,?,?,?)',
      'ST-' + crypto.randomBytes(6).toString('hex').toUpperCase(),
      str(b.name),
      +b.roll,
      g,
      u.id,
    )
  } else if (path === '/assignments') {
    if (validDate(b.due) < day()) fail(400, 'Due date has passed.')
    await sql(
      'INSERT INTO edu_task VALUES(?,?,?,?,?,?,?)',
      uid(),
      g,
      u.id,
      str(b.title),
      str(b.note, 900),
      b.due,
      Date.now(),
    )
  } else if (path === '/concerns') {
    const [s] = await sql(
      'SELECT id FROM edu_student WHERE id=? AND group_id=?',
      str(b.student),
      g,
    )
    if (!s) fail(403, 'Student outside your group.')
    await sql(
      'INSERT INTO edu_concern(id,student,teacher,title,note,day,created) VALUES(?,?,?,?,?,?,?)',
      uid(),
      s.id,
      u.id,
      str(b.title),
      str(b.note, 900),
      day(),
      Date.now(),
    )
  } else if (path === '/attendance') {
    if (validDate(b.date) > day() || !b.marks || typeof b.marks !== 'object')
      fail(400, 'Check attendance date and marks.')
    const roster = await sql('SELECT id FROM edu_student WHERE group_id=?', g)
    if (b.previous) {
      const existing = await sql(
        'SELECT a.student,a.status FROM edu_attendance a JOIN edu_student s ON a.student=s.id WHERE s.group_id=? AND a.day=?',
        g,
        b.date,
      )
      const current = Object.fromEntries(
        existing.map((x) => [x.student, x.status]),
      )
      if (roster.some((s) => current[s.id] !== b.previous[s.id]))
        fail(
          409,
          'Another teacher updated attendance. Refresh and review before saving.',
        )
    }
    if (!roster.length || Object.keys(b.marks).length !== roster.length)
      fail(409, 'Refresh the roster and mark every student.')
    for (const { id } of roster) {
      const mark = b.marks[id]
      if (!['Present', 'Absent'].includes(mark))
        fail(400, 'Invalid attendance record.')
      await sql(
        'INSERT INTO edu_attendance VALUES(?,?,?,?) ON CONFLICT(student,day) DO UPDATE SET status=excluded.status,teacher=excluded.teacher',
        id,
        b.date,
        mark,
        u.id,
      )
    }
  } else fail(403, 'Action unavailable to teachers.')
}
// Only the hosting administrator can supply these values. No public reset route.
async function recoverPrincipal(tx) {
  const request = env.SCHOOL_HEAD_RESET_ID?.trim()
  if (!request) return
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(request)) {
    console.warn('Principal reset skipped. Use an 8–80 character request ID.')
    return
  }
  const [used] = await tx((sql) =>
    sql('SELECT 1 FROM edu_head_reset WHERE request_id=?', request),
  )
  if (used) return
  const [head] = await tx((sql) =>
    sql("SELECT id,email FROM edu_staff WHERE kind='principal'"),
  )
  if (!head || env.SCHOOL_HEAD_EMAIL?.trim().toLowerCase() !== head.email) {
    console.warn('Principal reset skipped. Check SCHOOL_HEAD_EMAIL.')
    return
  }
  let next
  try {
    next = await digest(env.SCHOOL_HEAD_PASSWORD)
  } catch (e) {
    if (e.status !== 400) throw e
    console.warn(
      'Principal reset skipped. Use a password of 12–128 characters.',
    )
    return
  }
  const applied = await tx(async (sql) => {
    const claimed = await sql(
      'INSERT INTO edu_head_reset VALUES(?,?,?) ON CONFLICT(request_id) DO NOTHING RETURNING request_id',
      request,
      head.id,
      Date.now(),
    )
    if (!claimed.length) return false
    const changed = await sql(
      "UPDATE edu_staff SET digest=? WHERE id=? AND kind='principal' AND email=? RETURNING id",
      next,
      head.id,
      head.email,
    )
    if (!changed.length) throw Error('Principal changed during recovery')
    await sql('DELETE FROM edu_session WHERE staff=?', head.id)
    return true
  })
  if (applied)
    console.log(
      'Principal password reset completed. Previous sessions revoked.',
    )
}

async function start() {
  const production = env.NODE_ENV === 'production'
  if (production && !(env.GATEWAY_SECRET?.length >= 32))
    throw Error('Set GATEWAY_SECRET')
  const tx = await require('./db.cjs')(env)
  if (
    !(await tx((sql) => sql("SELECT id FROM edu_staff WHERE kind='principal'")))
      .length
  ) {
    const secret = await digest(env.SCHOOL_HEAD_PASSWORD)
    await tx((sql) =>
      sql(
        "INSERT INTO edu_staff VALUES(?,?,?,?,NULL,'principal')",
        uid(),
        str(env.SCHOOL_HEAD_NAME || 'Principal'),
        email(env.SCHOOL_HEAD_EMAIL),
        secret,
      ),
    )
  }
  await recoverPrincipal(tx)
  const attempts = new Map()
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Type', 'application/json')
    const cookie = (token, age) =>
      res.setHeader(
        'Set-Cookie',
        'edu=' +
          token +
          '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
          age +
          (env.NODE_ENV === 'production' ? '; Secure' : ''),
      )
    try {
      if (req.method === 'GET' && req.url === '/health') {
        await tx((sql) => sql('SELECT 1'))
        return res.end('{"status":"ok"}')
      }
      if (production && req.headers['x-gateway'] !== env.GATEWAY_SECRET)
        fail(403, 'Use the staff portal.')
      if (!production && req.method === 'GET' && req.url === '/') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        return res.end(html)
      }
      if (
        req.method !== 'POST' ||
        req.headers['content-type'] !== 'application/json' ||
        req.headers['x-nexus'] !== '1'
      )
        fail(403, 'Invalid request.')
      if (
        req.headers.origin &&
        req.headers.origin !==
          (env.SCHOOL_ORIGIN || 'http://' + req.headers.host)
      )
        fail(403, 'Invalid origin.')
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 65536) fail(413, 'Request too large.')
      }
      let b
      try {
        b = JSON.parse(raw)
      } catch {
        fail(400, 'Invalid JSON.')
      }
      if (!b || typeof b !== 'object') fail(400, 'Expected an object.')
      const path = req.url.startsWith('/api/gateway?action=')
          ? '/' + req.url.slice('/api/gateway?action='.length)
          : req.url,
        token = hash(
          (req.headers.cookie || '').match(
            /(?:^|; *)edu=([a-f0-9]{64})(?:;|$)/,
          )?.[1] || '',
        )
      if (path === '/login') {
        const ip = hash(email(b.email)),
          now = Date.now()
        if (attempts.size > 5000) {
          for (const [key, ts] of attempts)
            if (ts.at(-1) < now - 60000) attempts.delete(key)
          if (attempts.size > 5000) fail(429, 'Please retry later.')
        }
        const recent = (attempts.get(ip) || []).filter((t) => now - t < 60000)
        if (recent.length >= 12) fail(429, 'Wait one minute before retrying.')
        attempts.set(ip, [...recent, now])
        const [u] = await tx((sql) =>
          sql('SELECT * FROM edu_staff WHERE email=?', email(b.email)),
        )
        const test = await digest(b.password, u?.digest.split(':')[0])
        if (
          !u ||
          !crypto.timingSafeEqual(Buffer.from(test), Buffer.from(u.digest))
        )
          fail(401, 'Incorrect email or password.')
        attempts.delete(ip)
        const key = crypto.randomBytes(32).toString('hex')
        await tx(async (sql) => {
          await sql(
            'DELETE FROM edu_session WHERE expires<=? OR token=?',
            now,
            token,
          )
          await sql(
            'INSERT INTO edu_session VALUES(?,?,?)',
            hash(key),
            u.id,
            now + 28800000,
          )
        })
        cookie(key, 28800)
        return res.end('{}')
      }
      if (path === '/logout') {
        await tx((sql) => sql('DELETE FROM edu_session WHERE token=?', token))
        cookie('', 0)
        return res.end('{}')
      }
      const result = await tx(async (sql) => {
        const [u] = await sql(
          'SELECT s.* FROM edu_staff s JOIN edu_session a ON s.id=a.staff WHERE a.token=? AND a.expires>? AND NOT EXISTS (SELECT 1 FROM edu_head_reset r WHERE r.staff=s.id AND r.applied_at>=a.expires-28800000)',
          token,
          Date.now(),
        )
        if (!u) fail(401, 'Please sign in.')
        if (path !== '/state') await change(sql, u, path, b)
        return state(sql, u)
      })
      res.end(JSON.stringify(result))
    } catch (e) {
      const duplicate = e.code === '23505' || [2067, 1555].includes(e.errcode)
      res.statusCode = e.status || (duplicate || e.code === '40001' ? 409 : 500)
      if (res.statusCode === 500) console.error(e.code || e.name)
      res.end(
        JSON.stringify({
          error: e.status
            ? e.message
            : duplicate
              ? 'Email or roll number already exists.'
              : 'Could not save. Refresh and try again.',
        }),
      )
    }
  })
  server.on('close', () => tx.close())
  return server.listen(
    Number(env.PORT || 3100),
    production ? '0.0.0.0' : '127.0.0.1',
  )
}
module.exports = start
if (require.main === module)
  start()
    .then((server) => {
      process.once('SIGTERM', () => server.close())
    })
    .catch((e) => {
      console.error(e.message)
      process.exitCode = 1
    })
