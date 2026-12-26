import { createServer } from 'node:http'
import { createEngine } from './engine.mjs'
import { readFileSync } from 'node:fs'

const index = process.env.SEARCH_INDEX
  ? JSON.parse(readFileSync(process.env.SEARCH_INDEX, 'utf8'))
  : []
const run = createEngine({ index })
const port = Number(process.env.PORT || 8787)
const server = createServer(async (req, res) => {
  const send = (data) => {
    if (res.writableEnded) return
    res.writeHead(200, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    })
    res.end(JSON.stringify(data))
  }
  const fail = (code) =>
    send({ error: { code, message: 'Request could not be completed.' } })
  if (
    req.method !== 'POST' ||
    req.headers.origin ||
    !['localhost', '127.0.0.1'].includes(req.headers.host?.split(':')[0]) ||
    !req.headers['content-type']?.startsWith('application/json')
  )
    return fail('blocked')
  const signal = AbortSignal.timeout(17500)
  const timeout = () => fail('internal')
  signal.addEventListener('abort', timeout)
  try {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      if ((size += chunk.length) > 131072) return fail('unsupported')
      chunks.push(chunk)
    }
    send(
      await run(req.url, JSON.parse(Buffer.concat(chunks).toString()), signal),
    )
  } catch (e) {
    fail(
      e.message === 'login_required'
        ? 'blocked'
        : ['blocked', 'not_found', 'unsupported'].includes(e.message)
          ? e.message
          : e instanceof SyntaxError || e instanceof TypeError
            ? 'unsupported'
            : 'internal',
    )
  } finally {
    signal.removeEventListener('abort', timeout)
  }
})
server.listen(port, '127.0.0.1', () =>
  console.log('Listening on 127.0.0.1:' + port),
)
