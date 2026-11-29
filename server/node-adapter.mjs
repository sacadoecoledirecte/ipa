// Conversion entre le serveur HTTP de Node et les Request/Response standard du relais.

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {string} origin
 * @returns {Promise<Request>}
 */
export async function toWebRequest(req, origin) {
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x))
    else if (v !== undefined) headers.set(k, v)
  }
  let body
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const chunks = []
    for await (const c of req) chunks.push(c)
    body = Buffer.concat(chunks)
  }
  return new Request(new URL(req.url ?? '/', origin), { method: req.method, headers, body })
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {Response} response
 */
export async function sendWebResponse(res, response) {
  res.statusCode = response.status
  response.headers.forEach((v, k) => res.setHeader(k, v))
  if (response.body) {
    const reader = response.body.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      res.write(value)
    }
  }
  res.end()
}
