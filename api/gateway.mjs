// Forward only the staff API. Never pass Vercel's other cookies to Render.
const actions = new Set([
  'login',
  'logout',
  'state',
  'students',
  'teachers',
  'concerns',
  'reply',
  'assignments',
  'attendance',
])
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  const { RENDER_API_ORIGIN: origin, GATEWAY_SECRET: secret } = process.env
  if (
    !secret ||
    secret.length < 32 ||
    !/^https:\/\/[a-z0-9.-]+$/.test(origin || '')
  )
    return res.status(503).json({ error: 'Service configuration pending.' })
  const action = req.query.action
  if (
    req.method !== 'POST' ||
    !actions.has(action) ||
    req.headers['x-nexus'] !== '1' ||
    req.headers['content-type'] !== 'application/json' ||
    req.headers.origin !== 'https://' + req.headers.host
  )
    return res.status(403).json({ error: 'Invalid request.' })
  const body = JSON.stringify(req.body ?? {})
  if (body.length > 65536)
    return res.status(413).json({ error: 'Request too large.' })
  const cookie =
    req.headers.cookie?.match(/(?:^|; *)(edu=[a-f0-9]{64})(?:;|$)/)?.[1] || ''
  try {
    const upstream = await fetch(origin + '/' + action, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(50000),
      headers: {
        'content-type': 'application/json',
        'x-nexus': '1',
        'x-gateway': secret,
        cookie,
      },
      body,
    })
    const data = await upstream.json()
    const session = upstream.headers.get('set-cookie')
    if (session?.startsWith('edu=')) res.setHeader('Set-Cookie', session)
    return res.status(upstream.status).json(data)
  } catch {
    return res
      .status(503)
      .json({ error: 'Service unavailable. Refresh before retrying a change.' })
  }
}
