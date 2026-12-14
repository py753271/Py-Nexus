const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const password = require('node:crypto').randomBytes(24).toString('hex')
delete process.env.SCHOOL_DATABASE_URL
delete process.env.SCHOOL_ORIGIN
Object.assign(process.env, {
  SCHOOL_SQLITE: ':memory:',
  SCHOOL_HEAD_EMAIL: 'head@example.org',
  SCHOOL_HEAD_PASSWORD: password,
  SCHOOL_NAME: 'Gomti Public School',
  PORT: '0',
  NODE_ENV: 'test',
})
;(async () => {
  const server = await require('./server.cjs')()
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox'],
  })
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 } })
    p.setDefaultTimeout(3000)
    const errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.message)
    })
    const click = async (text) =>
      p.getByRole('button', { name: text, exact: true }).last().click()
    const fill = async (k, v) => p.locator('[name="' + k + '"]').fill(v)
    const login = async (email) => {
      await fill('email', email)
      await fill('password', password)
      await click('Sign in')
      await p.waitForSelector('nav')
    }
    const check = async () => {
      for (const width of [320, 390, 768, 1366]) {
        await p.setViewportSize({ width, height: 844 })
        const wide = await p.evaluate(
          () => document.documentElement.scrollWidth,
        )
        assert(wide <= width, 'overflow ' + wide + ' at ' + width)
      }
    }
    await p.goto('http://127.0.0.1:' + server.address().port)
    await login('head@example.org')
    await click('Teachers')
    await click('Enroll teacher')
    await fill('name', 'Ananya Verma')
    await fill('email', 'teacher@example.org')
    await fill('password', password)
    await fill('g', 'Class 9 A')
    await click('Enroll teacher')
    await p.waitForSelector('dialog', { state: 'hidden' })
    await click('Sign out')
    await login('teacher@example.org')
    await click('Enroll student')
    await fill('name', 'Aditi Sharma')
    await fill('roll', '12')
    await click('Enroll student')
    await p.waitForSelector('tr[data-id]')
    await check()
    await click('Attendance')
    await check()
    await click('Mark all present')
    await click('Save attendance')
    await p.getByText('Saved', { exact: true }).waitFor()
    await click('Assignments')
    await click('New assignment')
    await fill('title', 'Reading')
    await fill('note', 'Page 1')
    await fill('due', '2099-01-01')
    await click('Assign')
    await p.waitForSelector('dialog', { state: 'hidden' })
    await click('Students')
    await p.click('tr[data-id]')
    await p.getByText('1 of 1 days present').waitFor()
    await click('Raise concern')
    await fill('title', 'Request')
    await fill('note', 'Review')
    await click('Send to Principal')
    await p.waitForSelector('dialog', { state: 'hidden' })
    await click('Sign out')
    await login('head@example.org')
    await p.fill('#query', 'Aditi')
    await check()
    await p.setViewportSize({ width: 360, height: 780 })
    if (process.env.SCREENSHOT)
      await p.screenshot({ path: process.env.SCREENSHOT })
    await p.click('nav button:last-child')
    await click('Reply and resolve')
    await fill('note', 'Resolved')
    await click('Reply and resolve')
    await p.waitForSelector('dialog', { state: 'hidden' })
    assert.deepEqual(errors, [])
    console.log('Browser workflows passed')
  } finally {
    await b.close()
    server.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
