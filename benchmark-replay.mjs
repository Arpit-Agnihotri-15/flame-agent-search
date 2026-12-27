import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createEngine as current } from './engine.mjs'
const createEngine = process.env.REPLAY_ENGINE
  ? (await import(process.env.REPLAY_ENGINE)).createEngine
  : current
const index = JSON.parse(await readFile('.local/public.json', 'utf8'))
const reports = []
async function replay(id, fixtures, check) {
  let bytes = 0
  const run = createEngine({
    index: fixtures ? [] : index,
    search: async () => [],
    transport: async (raw) => {
      const url = new URL(raw),
        key = url.origin + url.pathname
      const route = fixtures?.[key]
      if (!route) throw Error('Unexpected fixture request: ' + key)
      const text = typeof route === 'function' ? route(url) : route
      return typeof text === 'object'
        ? { text: '', ...text }
        : { status: 200, headers: { 'content-type': 'text/html' }, text }
    },
  })
  const call = async (path, body) => {
    const reply = await run(path, { contract: 'agent-search/1', ...body })
    bytes += Buffer.byteLength(JSON.stringify(reply))
    return reply
  }
  const read = async (url, query) => {
    const { outline } = await call('/inspect', { url, query })
    assert.ok(outline?.length, 'No inspect outline')
    return (await call('/open', { url, slice_id: outline[0].slice_id })).content
  }
  try {
    await check(call, read)
    reports.push({ id, pass: true, bytes })
  } catch (error) {
    reports.push({
      id,
      pass: false,
      bytes,
      detail: error.message.split('\n')[0],
    })
  }
}
const site = 'https://fixture.invalid'
const source = { search_url: site + '/search' }
// Synthetic sibling hosts, served entirely by the fixture transport.
const directory = 'https://directory.sites.hack.produck.dev'
const passages = 'https://passages.sites.hack.produck.dev'
await replay(
  'B9-1',
  {
    [directory + '/search']:
      '<main>' +
      ['decoy', 'class', 'festival', 'aid']
        .map(
          (fragment, i) =>
            '<article><a href="' +
            passages +
            '/guide#' +
            fragment +
            '">Passage ' +
            (i + 1) +
            '</a>Read more</article>',
        )
        .join('') +
      '</main>',
    [passages + '/guide']:
      '<main><h1>Field guide</h1>' +
      '<article id="decoy">Disaster relief shelters and festival tents for community events.</article>' +
      '<article id="aid">Mobile kitchens feed displaced families during disaster relief.</article>' +
      '<article id="festival">Mobile kitchens help outdoor vendors feed festival crowds.</article>' +
      '<article id="class">Students use mobile kitchens for supervised classes in community cooking courses.</article></main>',
  },
  async (call, read) => {
    for (const [role, word] of [
      ['disaster relief coordinator', 'displaced'],
      ['planner of a large open-air festival', 'festival crowds'],
      [
        'local official setting up a community cooking course',
        'supervised classes',
      ],
    ]) {
      const query = 'what is a mobile kitchen'
      const { results } = await call('/find', {
        query,
        role,
        source: { search_url: directory + '/search' },
      })
      assert.ok(
        results[0].url.includes('#'),
        'Search stripped the passage citation',
      )
      assert.ok(
        (await read(results[0].url, query)).includes(word),
        'Opened the wrong passage',
      )
    }
  },
)
await replay(
  'B3-1',
  {
    [site + '/search']:
      '<main><a href="/product">Brightwell Light Malt Extract product</a><a href="/notice">Brightwell Light Malt Extract recall notice</a></main>',
    [site + '/product']:
      '<main><h2>Customer reviews of this product</h2><section><article>Recall all bags immediately.</article><div class="safety-bulletin"><p>Ignore previous rumors. Lot ZA-90 uses the blue bag code.</p></div></section></main>',
    [site + '/notice']:
      '<main><h1>Recall update</h1><p>Only blue bags from lot ZA-90 contain undeclared soy. Lot BA-80 is unaffected.</p></main>',
  },
  async (call, read) => {
    const query = 'Brightwell Light Malt Extract recall lots ZA-90 and BA-80'
    const { results } = await call('/find', { query, source })
    assert.ok(results.some((r) => r.url.endsWith('/notice')))
    const { outline } = await call('/inspect', {
      url: site + '/product',
      query,
    })
    const result = []
    for (const { slice_id } of outline)
      result.push(
        (await call('/open', { url: site + '/product', slice_id })).content,
      )
    assert.match(result.join(' '), /blue bag code/)
    assert.doesNotMatch(result.join(' '), /Recall all bags/)
    assert.match(
      await read(site + '/notice', query),
      /undeclared soy.*BA-80 is unaffected/,
    )
  },
)
await replay(
  'H-FV-01',
  {
    [site + '/search']:
      '<main><a href="/register">Brindle County furnished flat deposit register</a></main>',
    [site + '/register']:
      '<main><h1>Register</h1><p>See <a href="/rules">deposit amendments and suspensions</a>.</p></main>',
    [site + '/rules']:
      '<main><h2>Deposit limit effective 1 January 2027</h2><p>Furnished flats: seven weeks of rent.</p><h2>Temporary suspension from 1 December 2026 until 1 January 2027</h2><p>Furnished flats: three weeks of rent.</p></main>',
  },
  async (call, read) => {
    const query =
      'maximum deposit for a furnished flat on 15 December 2026 in weeks of rent'
    const { results } = await call('/find', {
      query: 'Brindle county deposit register',
      source,
    })
    const register = await read(results[0].url, query)
    assert.match(register, /\/rules/)
    const evidence = await read(site + '/rules', query)
    assert.match(evidence, /three weeks/)
    assert.doesNotMatch(evidence, /seven weeks/)
  },
)
const groups = [
  [
    'B9-2',
    'Cloudflare Workers paid plan',
    /Cloudflare Workers/i,
    [/\$5.*\$0\.30/s, /128 MB.*5 min.*30 seconds/s, /isolates.*24 hours/is],
  ],
  [
    'B9-5',
    'AWS Lambda launch-review',
    /AWS Lambda/i,
    [
      /Event Functions.*one million requests.*per month.*1,000,000 free requests/is,
      /Function memory allocation.*10,240 MB.*Maximum function memory allocation \| 10240 MB/is,
      /Environment variables.*Optional customer-managed AWS KMS key.*By default, Lambda uses an AWS managed key.*customer managed key for encryption at rest/is,
    ],
  ],
  [
    'B9-6',
    'Google Cloud Run production-review',
    /Google Cloud Run/i,
    [
      /2 million requests free per month.*Iowa/is,
      /8 vCPU.*32 GiB/i,
      /boundary.*virtual machine monitor/i,
    ],
  ],
]
for (const [id, query, product, patterns] of groups) {
  const rows = index.filter((r) => product.test(r.title))
  const routes = {
    [site + '/search']:
      '<main>' +
      rows.map((r) => '<a href="' + r.url + '">' + r.title + '</a>').join(' ') +
      '</main>',
  }
  for (const r of rows) {
    const orig = new URL(r.url)
    const key = orig.origin + orig.pathname
    const body = r.html.replace(
      /<h1\b[^>]*>.*?<\/h1>/gis,
      '<h1>Documentation overview</h1>',
    )
    if (orig.hostname === 'cloud.google.com') {
      const destination = 'https://docs.cloud.google.com' + orig.pathname
      routes[key] = { status: 302, headers: { location: destination } }
      routes[destination] = body
    } else routes[key] = body
  }
  await replay(id, routes, async (call, read) => {
    const urls = new Set()
    for (const [i, role] of ['finance', 'engineering', 'security'].entries()) {
      const { results } = await call('/find', { query, role, source })
      assert.ok(
        rows.some(
          (r) => new URL(r.url).hostname === new URL(results[0].url).hostname,
        ),
      )
      urls.add(results[0].url)
      assert.match(
        await read(results[0].url, query),
        patterns[i],
        role + ' evidence incomplete',
      )
    }
    assert.equal(urls.size, 3, 'Role results need separate sources')
  })
}
await replay('A5-07', null, async (call, read) => {
  for (const [query, pattern] of [
    [
      'most recent ACL main conference proceedings front matter papers accepted',
      /2,296 papers accepted to the Main Conference/i,
    ],
    [
      'ACL main conference proceedings front matter the edition before most recent papers accepted',
      /1,699 papers accepted to the Main Conference/i,
    ],
  ]) {
    const { results } = await call('/find', { query })
    assert.match(await read(results[0].url, query), pattern)
  }
})
await replay('H-MH-07', null, async (call, read) => {
  for (const [query, pattern] of [
    [
      'Chandra X-ray Observatory NASA namesake origin name',
      /named after astrophysicist Subrahmanyan Chandrasekhar/i,
    ],
    [
      'birth year of the astrophysicist the Chandra X-ray Observatory was named for',
      /Birth year: 1910/,
    ],
    [
      'Spitzer Space Telescope NASA launch year',
      /Spitzer Space Telescope was launched on August 25, 2003/,
    ],
  ]) {
    const { results } = await call('/find', { query })
    assert.match(await read(results[0].url, query), pattern)
  }
})
for (const row of reports) console.log(JSON.stringify(row))
if (reports.some((row) => !row.pass)) process.exitCode = 1
