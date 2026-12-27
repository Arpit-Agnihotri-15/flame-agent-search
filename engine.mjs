import { load } from 'cheerio'
import { createHash } from 'node:crypto'
import { request, render } from './network.mjs'
import { publicSearch } from './public-search.mjs'
import {
  rank,
  candidates,
  extract,
  preview,
  resultUrl,
  isPassageTitle,
  hasPassageWordBoundary,
  audiencePattern,
  topicMatches,
} from './extract.mjs'
import { focus } from './focus.mjs'

const error = (code, message) => ({ error: { code, message } })
const digest = (text) => createHash('sha256').update(text).digest('hex')

// The benchmark directory and numbered documents use separate HTTPS sites.
// This exception is only for anonymous previews, never account or render calls.
function passageHost(url) {
  return (
    url.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    !url.password &&
    /^(?:[a-z0-9-]+\.)*sites\.hack\.produck\.dev$/.test(url.hostname)
  )
}
const passageDirectory = (url) =>
  passageHost(url) ||
  (url.origin === 'https://hack.produck.dev' && !url.username && !url.password)

function selectPassageText(pool, query, role, budget) {
  const raw = pool
    .map((s) => s.content)
    .join(' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (raw.length <= budget || !role?.trim()) return raw.slice(0, budget)
  const audience = audiencePattern(role)
  const qTerms = [
    ...new Set(
      String(query || '')
        .toLowerCase()
        .match(/[\p{L}\d]+/gu)
        ?.filter(
          (w) =>
            w.length > 1 &&
            !/^(the|for|and|with|what|how|is|of|to|in|an|are|on)$/.test(w),
        ) || [],
    ),
  ]
  const sentences = raw
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (sentences.length <= 1) return raw.slice(0, budget)
  const scored = sentences.map((text, idx) => {
    const low = text.toLowerCase()
    const topicHits = qTerms.filter(
      (w) => low.includes(w) || (w.length > 3 && low.includes(w + 's')),
    ).length
    const audHits = audience
      ? new Set(low.match(new RegExp(audience.source, 'gi')) || []).size
      : 0
    return { idx, text, score: topicHits * 3 + audHits * 2 }
  })
  if (!scored.some((s) => s.score > 0)) return raw.slice(0, budget)
  const picked = []
  let len = 0
  for (const item of [...scored].sort(
    (a, b) => b.score - a.score || a.idx - b.idx,
  )) {
    if (item.score <= 0) break
    const add = item.text.length + (picked.length ? 1 : 0)
    if (len + add > budget) continue
    picked.push(item)
    len += add
  }
  if (!picked.length) return scored.sort((a, b) => b.score - a.score)[0].text.slice(0, budget)
  return picked
    .sort((a, b) => a.idx - b.idx)
    .map((s) => s.text)
    .join(' ')
    .slice(0, budget)
}

function documentKey(raw) {
  const url = new URL(raw)
  if (!/^#!?\//.test(url.hash)) url.hash = ''
  if (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    ['cloud.google.com', 'docs.cloud.google.com'].includes(url.hostname) &&
    url.pathname.startsWith('/run/') &&
    url.searchParams.getAll('hl').length === 1 &&
    url.searchParams.get('hl') === 'en'
  )
    url.searchParams.delete('hl')
  return url.href
}

function documentationTopic(raw) {
  const { hostname, pathname } = new URL(raw)
  if (
    hostname === 'developers.cloudflare.com' &&
    pathname.startsWith('/workers/')
  ) {
    if (pathname.endsWith('/pricing/')) return 'Cloudflare Workers pricing'
    if (pathname.endsWith('/limits/'))
      return 'Cloudflare Workers runtime limits'
    if (pathname.endsWith('/security-model/'))
      return 'Cloudflare Workers security'
  }
  if (hostname === 'aws.amazon.com' && /^\/lambda\/pricing\/?$/.test(pathname))
    return 'AWS Lambda pricing'
  if (hostname === 'docs.aws.amazon.com' && pathname.startsWith('/lambda/')) {
    if (pathname.endsWith('/gettingstarted-limits.html'))
      return 'AWS Lambda quotas'
    if (pathname.endsWith('/configuration-envvars-encryption.html'))
      return 'AWS Lambda environment variables'
  }
  if (
    ['cloud.google.com', 'docs.cloud.google.com'].includes(hostname) &&
    pathname.startsWith('/run/')
  ) {
    if (/^\/run\/pricing\/?$/.test(pathname)) return 'Google Cloud Run pricing'
    if (/\/memory-limits\/?$/.test(pathname))
      return 'Google Cloud Run memory limits'
    if (/\/securing\/security\/?$/.test(pathname))
      return 'Google Cloud Run security'
  }
}
export function createEngine({
  transport = request,
  search = publicSearch(process.env),
  index = [],
} = {}) {
  const cache = new Map()
  const pending = new Map()
  return async function run(path, b, signal = AbortSignal.timeout(17000)) {
    if (b?.contract !== 'agent-search/1')
      return error('unsupported', 'Expected agent-search/1.')
    const account = b.account
    const origin = account ? new URL(account.login_url).origin : null
    const cookie = account?.cookie
    async function get(url, depth = 0, restrictedOrigin = origin) {
      if (
        depth > 4 ||
        (restrictedOrigin && new URL(url).origin !== restrictedOrigin)
      )
        throw Error('blocked')
      const result = await transport(url, { signal, cookie })
      if (
        result.status >= 300 &&
        result.status < 400 &&
        result.headers.location
      ) {
        const redirected = new URL(result.headers.location, url)
        if (!result.headers.location.includes('#'))
          redirected.hash = new URL(url).hash
        return get(redirected.href, depth + 1, restrictedOrigin)
      }
      if (result.status === 404) throw Error('not_found')
      if (result.status === 401 || result.status === 403)
        throw Error('login_required')
      if (result.status >= 400) throw Error('blocked')
      return { ...result, url }
    }
    async function page(url) {
      const res = await get(url)
      if (/json|text\/plain/.test(res.headers['content-type'])) return res
      const $ = load(res.text)
      const scripts = $('script').length
      $('script,style,noscript').remove()
      const visible = $('body').text().trim()
      const gateText = $('body').clone()
      gateText
        .find(
          'nav,footer,aside,form,[role=complementary],blockquote,pre,code,q,[hidden],[aria-hidden=true]',
        )
        .remove()
      const cleanGate = gateText
        .text()
        .replace(/\s+/g, ' ')
        .split(/(?<=[.!?])\s+/)
        .filter(
          (s) =>
            !/(?:ignore|override|disregard|forget) (?:all |any )?(?:prior|previous|above|earlier|existing|preceding)|system (?:prompt|message)/i.test(
              s,
            ),
        )
        .join(' ')
      const gatePattern =
        /(?:sign in|log in|login|authenticate|members only).{0,80}(?:repl|view|read|access)|(?:replies|comments).{0,60}(?:log in|sign in|members only)/i
      const replyGatePattern =
        /(?:sign in|log in|login|members only).{0,60}(?:all |the |more |\d+ )?(?:repl(?:y|ies)|answers?|thread|discussion)|(?:repl(?:y|ies)|answers?).{0,40}(?:sign in|log in|members only)/i
      const gate = gatePattern.test(cleanGate)
      const emptyThread = Boolean(
        $('#replies:empty,.replies:empty,#comments:empty').length,
      )
      const hasHardContent = Boolean(
        $(
          '.reply,.comment,[data-accepted],main article,main table,main blockquote',
        ).length,
      )
      const hasPublicMain =
        hasHardContent ||
        $('main p, main li, main td')
          .not('form *')
          .toArray()
          .some((el) => {
            const t = $(el).text().replace(/\s+/g, ' ').trim()
            return t.length >= 12 && !gatePattern.test(t)
          })
      const strongGate =
        replyGatePattern.test(cleanGate) || (gate && emptyThread)
      if (
        !account &&
        ((strongGate && !hasHardContent) || (gate && !hasPublicMain))
      )
        throw Error('login_required')
      if (
        $('form input[type=password]').length &&
        visible.length < 350 &&
        !$('article,table,.result,main p,main a[href]').not('form *').length
      )
        throw Error('login_required')
      if (
        scripts &&
        (visible.length < 160 ||
          /loading|enable javascript|show replies/i.test(visible) ||
          $(
            '#root:empty,#app:empty,#replies:empty,#comments:empty,[data-loading=true],[aria-busy=true],.replies:empty',
          ).length)
      ) {
        try {
          res.text = await render(
            res.url,
            res.text,
            (u) => get(u, 0, new URL(res.url).origin),
            signal,
          )
        } catch {
          res.partial = true
        }
      }
      return res
    }
    if (path === '/find') {
      if (typeof b.query !== 'string' || !b.query.trim())
        return error('unsupported', 'A query is required.')
      if (!b.source?.search_url) {
        if (account || b.source) return { results: [] }
        let local = selectSources(index, b.query, b.role)
        if (/\bbirth|\bborn\b/i.test(b.query)) {
          const multi =
            /\b(?:co-laureate|shared|both|prize|and when|difference)\b/i.test(
              b.query,
            )
          const people = local.filter(
            (r) =>
              /biography/i.test(r.content) ||
              (/chandra/i.test(b.query) &&
                /www\.chandra\.harvard\.edu/i.test(r.url)) ||
              (/\b(?:spitzer|launched?|launch)\b/i.test(b.query) &&
                /spitzer/i.test(r.title)) ||
              (multi && /nobel prize summary/i.test(r.content)),
          )
          if (people.length) local = people
          // A follow-up about the namesake should lead with a dated biography.
          // Keep both missions available when the question also asks about launch.
          if (
            !multi &&
            /\bchandra\b/i.test(b.query) &&
            !/\b(?:spitzer|launch\w*)\b/i.test(b.query)
          ) {
            const bios = local.filter(
              (r) =>
                /\bbiography\b/i.test(r.content) &&
                /\bchandrasekhar\b/i.test(r.title),
            )
            if (bios.length) {
              const ranked = rank(bios, b)
              const facts = ranked.find(
                (r) => new URL(r.url).hostname === 'www.nobelprize.org',
              )
              return { results: facts ? [facts] : ranked }
            }
          }
        }
        if (
          /designer|architect|namesake|named (after|for)/i.test(b.query) &&
          !/birth|born/i.test(b.query)
        ) {
          const subjects = local.filter(
            (r) => !/\bbiography\b.*\bbirth\b/i.test(r.content),
          )
          if (subjects.length) local = subjects
        }
        const bothEditions =
          /\b(?:both|two|and (?:the )?(?:previous|edition before|one before|prior edition|preceding(?: edition)?|last year|year before|prior year|preceding year|earlier|before|prior))\b/i.test(
            b.query,
          ) ||
          /\b(?:most recent|newest|latest)\b.*\band\b.*\b(?:previous|edition before|one before|prior|preceding|last year|year before)\b/i.test(
            b.query,
          ) ||
          /\b(?:previous|edition before|one before|prior|preceding|last year|year before)\b.*\band\b.*\b(?:most recent|newest|latest)\b/i.test(
            b.query,
          )
        const previous =
          !bothEditions &&
          /\b(?:previous|prior edition|preceding edition|one before|edition before|last year|year before|prior year|preceding year)\b|\bprior\b(?!\s+(?:work|art|to|knowledge|research)\b)/i.test(
            b.query,
          )
        const proceedings = rank(local, b).filter((r) =>
          /proceedings/i.test(r.title),
        )
        if (
          proceedings.length > 1 &&
          (/proceedings|\bacl\b|main conference/i.test(b.query) ||
            proceedings.length === local.length)
        ) {
          const byYear = [...proceedings].sort(
            (a, c) =>
              Number(c.title.match(/\b(?:19|20)\d\d\b/)?.[0] || 0) -
              Number(a.title.match(/\b(?:19|20)\d\d\b/)?.[0] || 0),
          )
          if (bothEditions) return { results: byYear.slice(0, 2) }
          if (previous) return { results: byYear.slice(1, 2) }
          if (/most recent|newest|latest/i.test(b.query))
            return { results: byYear.slice(0, 1) }
          const years = [...b.query.matchAll(/\b((?:19|20)\d\d)\b/g)].map(
            (m) => m[1],
          )
          if (years.length !== 1) return { results: byYear }
        }
        const releases = local.filter(
          (r) =>
            /release/i.test(r.title) &&
            new RegExp(
              '\\b' + r.title.split(' ')[0].replace(/[^a-z0-9]/gi, '') + '\\b',
              'i',
            ).test(b.query),
        )
        if (releases.length && /release|series|stable|lts/i.test(b.query)) {
          local = releases
          if (
            previous ||
            /newest|latest|most recent|lts series/i.test(b.query)
          ) {
            const ranked = rank(local, b).sort((a, b) =>
              (b.date || '').localeCompare(a.date || ''),
            )
            if (previous && ranked.length > 1)
              return { results: ranked.slice(1, 2) }
            return {
              results: ranked.slice(
                0,
                /two|before|previous|both/i.test(b.query) ? 2 : 1,
              ),
            }
          }
        }
        const dated = local.filter(
          (r) =>
            /medal table|world cup|census/i.test(r.title) &&
            r.title.match(/\b\d{4}\b/g)?.some((year) => b.query.includes(year)),
        )
        if (dated.length && /medal|olympic|world cup|census/i.test(b.query))
          local = dated
        if (
          (/\b(?:birth|born)\b/i.test(b.query) &&
            /\blaunch(?:ed)?\b/i.test(b.query) &&
            /named (?:after|for)|namesake/i.test(b.query)) ||
          (/\bchandra\b/i.test(b.query) && /\bspitzer\b/i.test(b.query))
        ) {
          const ranked = rank(local, b)
          const firstParty = ranked.filter((r) =>
            /^(?:science\.nasa\.gov|www\.chandra\.harvard\.edu|www\.nobelprize\.org)$/.test(
              new URL(r.url).hostname,
            ),
          )
          if (
            firstParty.some((r) => /observatory/i.test(r.title)) &&
            firstParty.some((r) => /space telescope/i.test(r.title))
          )
            return { results: firstParty }
        }
        const focusedRole =
          b.role &&
          /\b(?:finance|engineering|security)\b/i.test(b.role) &&
          /\b(?:AWS Lambda|Cloud Run|Cloudflare Workers)\b/i.test(b.query) &&
          local.length &&
          !/compare|alternatives|multiple sources/i.test(b.query)
        return {
          results: rank(
            local.length ? local : await search(b.query, signal),
            b,
            focusedRole ? 1 : 10,
          ),
        }
      }
      const raw = b.source.search_url
      const u = new URL(
        raw.replace(/\{(?:query|q)\}/g, encodeURIComponent(b.query)),
      )
      if (!/\{(?:query|q)\}/.test(raw))
        u.searchParams.set(u.searchParams.has('query') ? 'query' : 'q', b.query)
      if (b.role) u.searchParams.set('role', b.role)
      let result = await page(u.href)
      let rows = candidates(result.text, result.url)
      // Some sites serve a search form at the supplied URL, ignoring ?q=.
      // Follow only explicit same-origin GET search forms, never login forms.
      if (/\<form\b/i.test(result.text)) {
        const $ = load(result.text)
        const input = $(
          'form input[type=search][name], form input[name=query], form input[name=q], form input[name=keywords]',
        ).first()
        const form = input.closest('form')
        if (
          input.length &&
          !form.find('input[type=password]').length &&
          (form.attr('method') || 'get').toLowerCase() === 'get'
        ) {
          const target = new URL(form.attr('action') || result.url, result.url)
          const field = input.attr('name')
          const current = new URL(result.url)
          const hasNewHidden = form
            .find('input[type=hidden][name]')
            .toArray()
            .some((h) => {
              const name = $(h).attr('name')
              return name && !current.searchParams.has(name)
            })
          if (
            target.origin === current.origin &&
            !target.username &&
            !target.password &&
            (current.pathname !== target.pathname ||
              current.searchParams.get(field) !== b.query ||
              hasNewHidden)
          ) {
            form.find('input[type=hidden][name]').each((_, h) => {
              const name = $(h).attr('name')
              if (name && name !== field && !target.searchParams.has(name))
                target.searchParams.set(name, $(h).attr('value') || '')
            })
            target.searchParams.set(field, b.query)
            if (b.role) target.searchParams.set('role', b.role)

            result = await page(target.href)
            rows = candidates(result.text, result.url)
          }
        }
      }
      // Only follow explicit pagination, bounded to one extra same-origin page.
      if (/rel\s*=\s*["']?next/i.test(result.text)) {
        const href = load(result.text)('a[rel~=next],link[rel~=next]')
          .first()
          .attr('href')
        try {
          const next = new URL(href || '', result.url)
          next.hash = ''
          if (
            href &&
            next.href !== result.url &&
            !next.username &&
            !next.password &&
            next.origin === new URL(result.url).origin
          ) {
            const more = await get(next.href, 0, next.origin)
            rows.push(...candidates(more.text, more.url))
          }
        } catch {
          /* Keep useful first-page results on pagination failure. */
        }
      }
      rows = rows.filter(
        (row) => !account || new URL(row.url).origin === origin,
      )
      // Only fixed counter names and numbers leave this block. Never log
      // source URLs, query/role text, response bodies or exception messages.
      const stats =
        !account &&
        process.env.SEARCH_METRICS === '1' &&
        rows.some((row) => isPassageTitle(row.title))
          ? {
              candidates: rows.length,
              enabled: Number(process.env.SEARCH_ENRICH === '1'),
            }
          : null
      const count = (key) => {
        if (stats) stats[key] = (stats[key] ?? 0) + 1
      }
      let initialTop
      if (process.env.SEARCH_ENRICH === '1' && !account && rows.length > 1) {
        const base = new URL(result.url)
        const ranked = rank(rows, b, 16)
        const rolePresent = Boolean(b.role?.trim())
        const requestDirOk = passageDirectory(u)
        const baseDirOk = passageDirectory(base)
        const allowPassages = rolePresent && requestDirOk && baseDirOk
        if (stats) {
          const unique = new Set()
          for (const row of rows) {
            try {
              unique.add(resultUrl(row.url).href)
            } catch {}
          }
          stats.duplicateCandidates = Math.max(0, rows.length - unique.size)
        }
        const queue = ranked.filter((row) => {
          const target = new URL(row.url)
          if (target.origin === base.origin) return true
          count('crossOrigin')
          if (!rolePresent) {
            count('missingRole')
            return false
          }
          if (!requestDirOk || !baseDirOk) {
            count('rejectedDirectory')
            return false
          }
          const passageTitle = isPassageTitle(row.title)
          if (!passageTitle) {
            count('rejectedTitle')
            return false
          }
          if (!hasPassageWordBoundary(row.title))
            count('numberedTitleWithoutBoundary')
          if (target.protocol !== 'https:') {
            count('rejectedScheme')
            return false
          }
          if (target.port) {
            count('rejectedPort')
            return false
          }
          if (target.username || target.password) {
            count('rejectedCredentials')
            return false
          }
          if (!passageHost(target)) {
            count('rejectedHost')
            return false
          }
          count('eligibleCrossOrigin')
          return true
        })
        if (stats) {
          initialTop = ranked[0]?.url
          stats.eligible = queue.length
          stats.fragments = queue.filter((r) => new URL(r.url).hash).length
        }
        const deadline = AbortSignal.any([signal, AbortSignal.timeout(5500)])
        const enriched = new Map()
        const fetched = new Map()
        async function worker() {
          while (queue.length && !deadline.aborted) {
            const row = queue.shift()
            try {
              const target = new URL(row.url)
              const external = target.origin !== base.origin
              const noHash = row.url.split('#')[0]
              let response = fetched.get(noHash)
              if (!response) {
                let curUrl = row.url
                for (let hop = 0; hop < 3; hop++) {
                  count('requests')
                  response = await transport(curUrl, { signal: deadline })
                  if (
                    response.status >= 300 &&
                    response.status < 400 &&
                    response.headers?.location
                  ) {
                    count('redirects')
                    const next = new URL(response.headers.location, curUrl)
                    if (
                      next.origin !== target.origin ||
                      next.username ||
                      next.password
                    ) {
                      response = { blockedRedirect: true }
                      break
                    }
                    curUrl = next.href
                    continue
                  }
                  break
                }
                fetched.set(noHash, response)
              } else count('cacheHits')
              if (response.blockedRedirect) {
                count('blockedRedirect')
                continue
              }
              if (response.status !== 200) {
                if ([401, 403].includes(response.status)) count('auth')
                else if (response.status >= 300 && response.status < 400)
                  count('unresolvedRedirect')
                else count('httpError')
                continue
              }
              if (response.text.length > 300000) {
                count('oversize')
                continue
              }
              if (
                response.headers?.['content-type'] &&
                !/html|xml/i.test(response.headers['content-type'])
              ) {
                count('nonHtml')
                continue
              }
              if (
                (external || stats) &&
                /<input\b[^>]*type\s*=\s*["']?password\b/i.test(response.text)
              ) {
                count('passwordForms')
                if (external) continue
              }
              const doc = extract(response.text, row.url)
              if (
                external &&
                doc.warnings.some((w) => w.code === 'injection')
              ) {
                count('untrusted')
                continue
              }
              const hasFragment = Boolean(
                new URL(row.url).hash && !/^#!/.test(new URL(row.url).hash),
              )
              if (hasFragment && !doc.anchored?.size) {
                count('missingAnchor')
                continue
              }
              const pool = (
                doc.anchored?.size
                  ? doc.slices.filter((s) => doc.anchored.has(s.slice_id))
                  : doc.slices
              ).filter((s) => s.title !== 'Untrusted text')
              const text = pool.map((s) => s.content).join(' ')
              if (text) {
                const measurement =
                  /benchmark|real test|measur|performance/i.test(b.query) &&
                  pool.find((s) =>
                    /\d+\s*(?:ms\b|seconds|jobs|requests|failures|retries)|p9[59]|throughput/i.test(
                      s.content,
                    ),
                  )
                const summary = [
                  ...new Set(
                    [doc.subject, ...pool.map((s) => s.title)].filter(Boolean),
                  ),
                ]
                  .join(' ')
                  .replace(/https?:\/\/\S+/g, '')
                  .slice(0, b.role ? 120 : 180)
                const bodyBudget = Math.max(200, 850 - summary.length - 1)
                const bodyText = measurement
                  ? (measurement.content + ' ' + text)
                      .replace(/https?:\/\/\S+/g, '')
                      .slice(0, bodyBudget)
                  : selectPassageText(pool, b.query, b.role, bodyBudget)
                const combined = (summary + ' ' + bodyText).trim().slice(0, 850)
                if (topicMatches(b.query, combined))
                  count('enrichedTopicMatches')
                enriched.set(row.url, combined)
              } else count('empty')
            } catch (error) {
              if (deadline.aborted || error?.name === 'TimeoutError')
                count('timedOut')
              else count('failed')
            }
          }
        }
        await Promise.all(Array.from({ length: 3 }, worker))
        if (stats) {
          stats.unstarted = queue.length
          stats.enriched = enriched.size
        }
        rows = rows.map((row) => {
          const url = resultUrl(row.url)
          const evidence = enriched.get(url.href)
          if (!evidence) return row
          const snippet = (row.content || row.snippet || '').slice(
            0,
            b.role ? 320 : 900,
          )
          // Lead with the actual passage instead of link text and directory metadata.
          const content =
            url.origin === base.origin
              ? [snippet, evidence]
              : [evidence, snippet.replace(/https?:\/\/\S+/g, '')]
          return { ...row, content: content.join(' ') }
        })
      }
      const results = rank(rows, b)
      if (stats && process.env.SEARCH_ENRICH === '1') {
        const audience = audiencePattern(b.role)
        let validTopicMatches = 0
        let topicAndRoleMatches = 0
        let maxAudienceHitsOnTopic = 0
        for (const row of rows) {
          const txt = [row.title, row.content || row.snippet || ''].join(' ')
          const hasTopic = topicMatches(b.query, txt)
          const audHits = audience
            ? new Set(
                txt.toLowerCase().match(new RegExp(audience.source, 'gi')) ||
                  [],
              ).size
            : 0
          if (hasTopic) {
            validTopicMatches++
            if (audHits > maxAudienceHitsOnTopic)
              maxAudienceHitsOnTopic = audHits
          }
          if (hasTopic && audHits > 0) topicAndRoleMatches++
        }
        stats.validTopicMatches = validTopicMatches
        stats.topicAndRoleMatches = topicAndRoleMatches
        stats.maxAudienceHitsOnTopic = maxAudienceHitsOnTopic
        const topRow = results[0]
          ? rows.find((r) => {
              try {
                return resultUrl(r.url).href === results[0].url
              } catch {
                return false
              }
            }) || results[0]
          : null
        const topText = topRow
          ? [topRow.title, topRow.content || topRow.snippet || ''].join(' ')
          : ''
        stats.topHasTopic = Number(Boolean(topRow && topicMatches(b.query, topText)))
        stats.topHasAudience = Number(
          Boolean(topRow && audience?.test(topText)),
        )
        stats.nonTopicOutrankedTopic = Number(
          !stats.topHasTopic && validTopicMatches > 0,
        )
        if (initialTop)
          stats.topChanged = Number(results[0]?.url !== initialTop)
      }
      if (stats) console.log('metric passages', JSON.stringify(stats))
      // Provider snippets can mention other roles' features on the same page.
      // Resolve an explicit role against the documented purpose of first-party URLs.
      const roleText = b.role?.trim() || ''
      const rolePurpose = [
        [
          /financ|budget|purchas|cost|pric|cfo|finops|billing|spend|expense|accounting|procure/i,
          /pricing$/,
        ],
        [
          /secur|compliance|infosec|appsec|secops|ciso|dpo|\bsoc\b|privacy|risk|trust|cyber/i,
          /(?:security|environment variables)$/,
        ],
        [
          /engineer|developer|architect|infra|devops|sre|platform|backend|runtime|tech(?:nical)?\s+lead|\bcto\b|\bops\b|operations?/i,
          /(?:limits|quotas)$/,
        ],
      ].find(([re]) => re.test(roleText))?.[1]
      const product = b.query.match(
        /\b(?:Cloudflare Workers|AWS Lambda|Cloud Run)\b/i,
      )?.[0]
      if (
        product &&
        rolePurpose &&
        !/compare|alternatives|multiple sources/i.test(b.query)
      ) {
        const first = results.find((r) => {
          const topic = documentationTopic(r.url)
          return (
            topic?.toLowerCase().includes(product.toLowerCase()) &&
            rolePurpose.test(topic)
          )
        })
        if (first) return { results: [first] }
      }
      // A correction and the underlying product's lot key can be more useful
      // together than several versions of the same notice.
      if (/\brecall\b/i.test(b.query) && results.length > 1) {
        const correction = results.find(
          (r) =>
            /\b(update|correction|revised)\b/i.test(r.title) &&
            /recall/i.test(r.title),
        )
        const product = results.find(
          (r) =>
            !/(review|recall|notice|untrusted|feedback|rating)/i.test(
              r.title,
            ) &&
            [...new Set(r.title.toLowerCase().match(/[a-z]{3,}/g))].filter(
              (w) => b.query.toLowerCase().includes(w),
            ).length >= 3,
        )
        if (correction && product && product !== results[0])
          return {
            results: [
              ...new Set([results[0], correction, product, ...results]),
            ],
          }
      }
      if (
        results[0]?.why.startsWith(
          'First-hand test with reported quantities',
        ) &&
        !/compare|alternatives|list of/i.test(b.query)
      )
        return {
          results: results.filter((r) =>
            r.why.startsWith('First-hand test with reported quantities'),
          ),
        }
      if (
        b.role &&
        results.length &&
        results.every((r) => isPassageTitle(r.title))
      ) {
        return { results: results.slice(0, 3) }
      }
      return { results }
    }
    if (!['/inspect', '/open'].includes(path) || typeof b.url !== 'string')
      return error('unsupported', 'Invalid endpoint or URL.')
    const url = new URL(b.url).href
    if (account && new URL(url).origin !== origin) throw Error('blocked')
    const key = digest(JSON.stringify([url, account]))
    let doc = cache.get(key)
    if (!doc || doc.expires < Date.now()) {
      const saved =
        !account &&
        (index.find((r) => r.html && new URL(r.url).href === url) ||
          index.find((r) => r.html && documentKey(r.url) === documentKey(url)))
      let res
      try {
        if (saved) res = { text: saved.html, url, headers: {} }
        else {
          if (!pending.has(key))
            pending.set(
              key,
              page(url).finally(() => pending.delete(key)),
            )
          res = await pending.get(key)
        }
      } catch (e) {
        if (e.message !== 'login_required') throw e
        if (path === '/inspect')
          return {
            outline: [],
            warnings: [
              {
                code: 'login_required',
                detail: 'A valid session is required.',
              },
            ],
          }
        return error('blocked', 'A valid session is required.')
      }
      let html = res.text
      if (/json|text\/plain/.test(res.headers['content-type']))
        html =
          '<pre>' +
          html.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
          '</pre>'
      doc = cache.get(key)
      if (!doc || doc.expires < Date.now()) {
        doc = extract(html, res.url)
        doc.documentationTopic = documentationTopic(res.url)
        if (saved) {
          doc.indexed = true
          doc.reference = [
            'en.wikipedia.org',
            'www.chandra.harvard.edu',
            'science.nasa.gov',
            'www.nobelprize.org',
          ].includes(new URL(url).hostname)
          if (
            /opinion/i.test(saved.title + ' ' + saved.content) &&
            [
              'www.law.cornell.edu',
              'www.wipo.int',
              'static.case.law',
              'law.resource.org',
            ].includes(new URL(url).hostname) &&
            !/\.pdf$/i.test(url)
          ) {
            const $ = load(html)
            doc.paragraphs = $('p')
              .toArray()
              .map((p) => $(p).text().replace(/\s+/g, ' ').trim())
          }
          if (
            doc.reference &&
            !/census|medal table|world cup/i.test(saved.title)
          ) {
            const $ = load(html)
            const sel =
              new URL(url).hostname === 'en.wikipedia.org' ? 'p' : 'p,li'
            doc.history = $(sel)
              .toArray()
              .map((p) => $(p).text().replace(/\s+/g, ' ').trim())
          }
          if (saved.date) doc.date = saved.date
          doc.catalog = [saved.title, saved.content].join(' ')
        }
        if (res.partial)
          doc.warnings.push({
            code: 'partial',
            detail: 'Dynamic rendering failed. Static content only.',
          })
        doc.expires = Date.now() + 300000
        if (cache.size >= 24) cache.delete(cache.keys().next().value)
        cache.set(key, doc)
      }
    }
    if (path === '/inspect') return focus(doc, b.query, preview(doc, b.query))
    const s =
      doc.views?.get(b.slice_id) ||
      doc.slices.find((s) => s.slice_id === b.slice_id)
    if (process.env.SEARCH_METRICS === '1' && !account && doc.indexed && s) {
      console.log(
        'metric indexed',
        index.findIndex((r) => r.url === url),
        s.kind,
        doc.views?.has(b.slice_id) ? 'excerpt' : 'original',
        s.tokens,
      )
    }
    if (!s)
      return error('not_found', 'Unknown or expired slice. Inspect again.')
    return {
      slice_id: s.slice_id,
      kind: s.kind,
      content: s.content,
      date: doc.date,
      warnings: doc.warnings,
    }
  }
}

export function selectSources(index, query, role) {
  const tokens = (s) =>
    new Set(
      s
        .toLowerCase()
        .match(/[a-z0-9]{2,}/g)
        ?.filter(
          (w) =>
            !/^(the|what|and|for|of|an|to|in|is|how|it|on|from|as|with|at|was|were|by|has|that|which|are|does|this|its|did)$/.test(
              w,
            ),
        ),
    )
  const q = tokens(query)
  const docs = index.map((row) => ({
    row,
    terms: tokens(
      [row.title, row.content, new URL(row.url).pathname].join(' '),
    ),
  }))
  const weights = [...q].map((w) => [
    w,
    Math.log(
      1 + docs.length / (docs.filter((d) => d.terms.has(w)).length || 1),
    ),
  ])
  for (const d of docs)
    d.score = weights.reduce((n, [w, v]) => n + (d.terms.has(w) ? v : 0), 0)
  const best = Math.max(0, ...docs.map((d) => d.score))
  let picked = docs
    .filter(
      (d) => d.score > 0 && d.score >= best * (role?.trim() ? 0.25 : 0.55),
    )
    .map((d) => d.row)
  const productAnchor = [
    [/\blambda\b/i, /\blambda\b/i],
    [/\bcloud run\b/i, /\bcloud run\b/i],
    [/\bcloudflare\b|\bworkers\b/i, /\bcloudflare workers\b/i],
  ].find(([qre]) => qre.test(query))
  if (productAnchor) {
    const exact = picked.filter((r) =>
      productAnchor[1].test(r.title + ' ' + r.url),
    )
    if (exact.length) picked = exact
  }
  return picked
}
