import test from 'node:test'
import assert from 'node:assert/strict'
import handler from './frontend/api/gateway.js'
test('gateway restricts routes, origin and session cookies', async (t) => {
  process.env.GATEWAY_SECRET = 'x'.repeat(32)
  process.env.RENDER_API_ORIGIN = 'https://example.org'
  const cookie = 'edu=' + 'a'.repeat(64)
  const headers = {
    origin: 'https://portal.example.org',
    host: 'portal.example.org',
    'content-type': 'application/json',
    'x-nexus': '1',
    cookie: 'other=private; ' + cookie,
  }
  const req = { method: 'POST', headers, query: { action: 'state' }, body: {} }
  const res = {
    setHeader(k, v) {
      this[k] = v
    },
    status(code) {
      this.code = code
      return this
    },
    json(body) {
      this.body = body
    },
  }
  const f = t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response('{}', {
        headers: { 'Set-Cookie': cookie + '; HttpOnly; Secure' },
      }),
  )
  await handler({ ...req, query: { action: 'other' } }, res)
  assert.equal(res.code, 403)
  await handler(
    { ...req, headers: { ...headers, origin: 'https://another.example.org' } },
    res,
  )
  assert.equal(res.code, 403)
  assert.equal(f.mock.callCount(), 0)
  await handler(req, res)
  assert.equal(res.code, 200)
  const [url, options] = f.mock.calls[0].arguments
  assert.equal(url, 'https://example.org/state')
  assert.equal(options.headers.cookie, cookie)
  assert.equal(res['Set-Cookie'], cookie + '; HttpOnly; Secure')
})
