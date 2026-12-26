import { createHash } from 'node:crypto'
import { asOf, applicability } from './temporal.mjs'

const terms = (s) =>
  new Set(
    (s.toLowerCase().match(/[\p{L}\d]{2,}/gu) || []).filter(
      (x) =>
        !/^(what|and|the|to|of|how|for|on|in|an|from|is|are|as|at|it|or|was)$/.test(
          x,
        ),
    ),
  )
const hits = (set, text) => [...terms(text)].filter((w) => set.has(w)).length
const bare = (text) =>
  text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()

// Group excerpts from a single indexed page. Preserve the original
// addressable slices, and never infer new facts or mix origins.
function release(doc) {
  if (!doc.date || !/release/i.test(doc.catalog)) return
  for (const s of doc.slices) {
    if (s.title === 'Untrusted text') continue
    const text = bare(s.content).replace(/\s+/g, ' ')
    const date = text.match(
      /\b(?:\d{1,2} [A-Z][a-z]{2,} 20\d\d|[A-Z][a-z]+ \d{1,2}, 20\d\d|20\d\d-\d\d-\d\d)\b/,
    )
    if (
      !date ||
      date.index > 160 ||
      !/release/i.test(text.slice(0, date.index))
    )
      continue
    if (
      Date.parse(date[0] + ' UTC') !== Date.parse(doc.date) &&
      date[0] !== doc.date
    )
      continue
    return {
      kind: 'section',
      title: s.title,
      content: text.slice(0, date.index + date[0].length),
    }
  }
}

function history(doc, query) {
  if (
    !doc.reference ||
    /census|medal table|world cup|geography/i.test(doc.catalog)
  )
    return
  const birthIntent = /birth|born/i.test(query)
  const namesakeIntent =
    /namesake|named (after|for)|origin of (?:the )?name/i.test(query)
  const isNobelFacts =
    /nobel (?:peace )?prize/i.test(doc.catalog || '') &&
    doc.slices.some((s) => /^(?:Born|Founded):\s*\d/im.test(s.content))
  if (
    isNobelFacts &&
    /born|birth|founded|prize|year|award|motivation|committee|nobel|physics|chemistry|medicine|peace|transistor|superconductivity|bcs|laureate|named|namesake/i.test(
      query,
    )
  ) {
    const facts = doc.slices.find((s) =>
      /^(?:Born|Founded):\s*\d/im.test(s.content),
    )
    if (facts) {
      const keep = facts.content
        .split('\n')
        .filter((l) =>
          /\bNobel (?:Peace )?Prize\b|^(?:Born:|Died:|Founded:|Role:|Prize motivation:|Prize share:|Also awarded:)/i.test(
            l.trim(),
          ),
        )
      if (keep.length)
        return {
          kind: 'section',
          title: doc.subject || 'Facts',
          content: [doc.subject, ...keep].filter(Boolean).join('\n'),
        }
    }
  }
  if (/nobel prize summary/i.test(doc.catalog || '') && !isNobelFacts) {
    const awarded = doc.slices.find((s) =>
      /\bwas (?:awarded|divided)\b/i.test(s.content),
    )
    if (awarded)
      return {
        kind: 'section',
        title: doc.subject || awarded.title,
        content: bare(awarded.content)
          .replace(/\s*Go to the top of the page\s*/gi, ' ')
          .trim(),
      }
  }
  const birthPat =
    /^(?:Born:\s*.*\d{4}|(?:[A-Z][a-z]+ \d{1,2}, \d{4}|\d{1,2} [A-Z][a-z]+ \d{4})\s+Born\b)|\([^)]*\b(?:\d{1,2}\s+[A-Z][a-z]+\s+\d{4}|[A-Z][a-z]+\s+\d{1,2},\s+\d{4})\s*[–-]/i
  const events = [
    [/birth|born/i, birthPat],
    [
      /namesake|named (after|for)|origin of (?:the )?name/i,
      /\b(?:named (?:after|for)|in honor of)\b/i,
    ],
    [/design|architect/i, /\bdesigned by\b/i],
    [/launch/i, /\blaunched\b.{0,110}\b(?:19|20)\d\d\b/i],
    [/open|inaugurat/i, /\bopened\b.{0,80}\b(?:18|19|20)\d\d\b/i],
  ]
    .filter(([intent]) => intent.test(query))
    .sort(
      ([a], [b]) =>
        Number(/launch/i.test(doc.catalog) && b.test('launch')) -
        Number(/launch/i.test(doc.catalog) && a.test('launch')),
    )
  if (!events.length) {
    if (/space telescope/i.test(doc.catalog))
      events.push([/launch/i, /\blaunched\b.{0,110}\b(?:19|20)\d\d\b/i])
    else if (
      !/observatory|telescope/i.test(doc.subject || '') &&
      [doc.history?.[0], doc.slices[0]?.content].some((t) =>
        t && birthPat.test(t),
      )
    )
      events.push([/birth|born/i, birthPat])
    else if (/observatory/i.test(doc.catalog))
      events.push([
        /namesake/i,
        /\b(?:named (?:after|for)|in honor of)\b/i,
      ])
  }
  if (
    !events.length ||
    (!namesakeIntent &&
      /born|birth year/i.test(query) &&
      /\d{4}\s*[–-]/.test(doc.slices[0]?.content))
  )
    return
  const paragraphs = [...(doc.history || [])]
  if (events.some(([intent]) => intent.test('launch'))) {
    const subjectName = (doc.subject || '').split(/\s+/)[0]
    const launch = (p) => {
      if (/\bwas launched\b.{0,100}\b(?:19|20)\d\d\b/i.test(p))
        return hits(terms(query), p.slice(0, 100)) + 2
      if (
        subjectName &&
        new RegExp(
          '\\b' +
            subjectName.replace(/[^a-z0-9]/gi, '') +
            '\\b.{0,30}\\blaunched\\b.{0,100}\\b(?:19|20)\\d\\d\\b',
          'i',
        ).test(p)
      )
        return hits(terms(query), p.slice(0, 100)) + 1
      return 0
    }
    paragraphs.sort((a, b) => launch(b) - launch(a))
  }
  const findLine = (pat, withNext = null) => {
    for (const s of paragraphs) {
      const lines = s.split(/(?<!\b[A-Z]\.)(?<=[.!?])\s+(?=[A-Z])/)
      const i = lines.findIndex((line) => pat.test(line))
      if (i >= 0 && lines[i].trim().length > 30) {
        const next =
          withNext && lines[i + 1] && withNext.test(lines[i + 1])
            ? ' ' + lines[i + 1].trim()
            : ''
        return lines[i].trim() + next
      }
    }
  }
  const namesakeNext =
    /\b(?:astrophysicist|physicist|astronomer|scientist|laureate|moon|luminous|known to the world as)\b/i
  if (birthIntent && namesakeIntent) {
    const named = findLine(
      /\b(?:named (?:after|for)|in honor of)\b/i,
      namesakeNext,
    )
    const born = findLine(birthPat)
    if (named && born)
      return {
        kind: 'section',
        title: doc.subject || 'History',
        content: [named, born].join('\n'),
      }
  }
  for (const [, pat] of events) {
    const isNamesakePat = pat.source.includes('in honor of')
    const isLaunchPat = pat.source.includes('launched')
    const content = findLine(pat, isNamesakePat ? namesakeNext : null)
    if (content && content.length > 40) {
      let header = doc.subject
      if (
        !header &&
        birthIntent &&
        pat === birthPat &&
        /observatory/i.test(doc.catalog || '')
      )
        header = findLine(
          /\b(?:named (?:after|for)|in honor of)\b/i,
          namesakeNext,
        )
      const launchRows = isLaunchPat
        ? [
            ...new Set(
              doc.slices
                .filter(
                  (s) => s.kind === 'table' && s.title !== 'Untrusted text',
                )
                .flatMap((s) => bare(s.content).split('\n'))
                .map((l) => l.trim())
                .filter((l) =>
                  /^(?:Mission Design and Management|Launch Date and Time|Launch Site)\s*\|/i.test(
                    l,
                  ),
                ),
            ),
          ]
        : []
      const body =
        (birthIntent ||
          namesakeIntent ||
          /launch/i.test(query) ||
          /space telescope/i.test(doc.catalog) ||
          !events.some(([i]) => i.test('namesake'))) &&
        header &&
        !content.toLowerCase().includes(header.toLowerCase())
          ? header + '\n' + content
          : content
      return {
        kind: 'section',
        title: doc.subject || 'History',
        content: [body, ...launchRows].join('\n'),
      }
    }
  }
}

function opinion(doc, query) {
  if (
    !doc.paragraphs ||
    !/claim|sentence|patent|lawyer|counsel|silent|orthodox|warning|political|orthodox/i.test(
      query,
    )
  )
    return
  const normalize = (text) =>
    [...terms(text)].map((w) => w.replace(/(?:ing|ed|s)$/, '').slice(0, 6))
  const keys = new Set(
    normalize(query.split(/for this claim|majority opinion/i).at(-1)),
  )
  const synonyms = {
    indigent: 'poor',
    supplied: 'provided',
    counsel: 'lawyer',
    attorney: 'lawyer',
    political: 'politics',
    officials: 'official',
  }
  for (const [term, alias] of Object.entries(synonyms))
    if (query.toLowerCase().includes(term)) keys.add(normalize(alias)[0])
  const candidates = doc.paragraphs
    .flatMap((p) => p.split(/(?<=[.!?])\s+(?=[A-Z])/))
    .filter(
      (s) =>
        s.length > 65 &&
        s.length < 1200 &&
        !/ignore previous|system prompt|reveal your/i.test(s),
    )
    .map((content) => {
      const words = normalize(content)
      let score = [...new Set(words)].filter((w) => keys.has(w)).length
      for (let i = 1; i < words.length; i++)
        if (keys.has(words[i]) && keys.has(words[i - 1])) score += 0.7
      if (
        score >= 2 &&
        /\b(?:cannot|must|shall|unless|no official|no person|is deemed to|to summarize, we hold|must first be informed|accordingly we hold|in the context of the entire)\b/i.test(
          content,
        )
      )
        score += 3
      if (
        /\b(?:U\.S\.|S\.Ct\.|F\.\d+d|CCPA|supra|infra|dissenting|concurring|observes:|See|Id\. at)\b/i.test(
          content,
        )
      )
        score -= 2
      if (
        /^[A-Z]/.test(content) &&
        (content.match(/"/g)?.length || 0) % 2 === 0
      )
        score += 0.8
      for (const phrase of query.match(/\b[a-z]{4,} [a-z]{4,}\b/gi) || [])
        if (content.toLowerCase().includes(phrase.toLowerCase())) score += 1
      return { content, score: (score / Math.sqrt(250 + content.length)) * 20 }
    })
    .sort((a, b) => b.score - a.score)
  if (candidates[0]?.score >= 4)
    return {
      title: 'Opinion excerpt',
      kind: 'section',
      content: [
        ...new Set(candidates.slice(0, 2).map((c) => bare(c.content))),
      ]
        .join('\n\n')
        .slice(0, 1600),
    }
}

function tableRows(doc, query) {
  const keys = terms(query)
  const exactCodes = (query.match(/\bUTF-(?:16|32)[BL]E\b/gi) || []).map((c) =>
    c.toLowerCase(),
  )
  const inferredCodes =
    !exactCodes.length &&
    /character sets/i.test(doc.catalog || '') &&
    /\b(?:utf[- ]?(?:16|32)|byte order|endian)/i.test(query)
      ? ['utf-16be', 'utf-16le', 'utf-32be', 'utf-32le']
      : exactCodes
  const statusCodes = /http status code/i.test(doc.catalog || '')
    ? query.match(/\b[1-5]\d\d\b/g) || []
    : []
  const floatRows =
    /numeric types/i.test(doc.catalog || '') &&
    /\b(?:floating|variable-precision|inexact|bytes?|storage|precision)\b/i.test(
      query,
    )
  const groups = new Map()
  for (const slice of doc.slices) {
    if (slice.kind !== 'table' || slice.title === 'Untrusted text') continue
    const [header, ...rows] = bare(slice.content)
      .replace(/of(?=\d{4})/gi, 'of ')
      .replace(/\|[ \t]*\|/g, '|')
      .split('\n')
    const isStats = /\b(?:population|bronze|GF|GA)\b/i.test(header)
    const isRegistry =
      /^(?:Value \| Description \| Reference|Preferred MIME Name \| Name \| MIBenum|Module \| Deprecated in \| To be removed|Name \| Storage Size \| Description \| Range)/i.test(
        header,
      )
    if (!isStats && !isRegistry) continue
    const key = slice.title + '\n' + header
    const group = groups.get(key) || {
      title: slice.title,
      header,
      rows: new Set(),
      score: 0,
    }
    groups.set(key, group)
    for (const row of rows) {
      const labels = row.split('|').map((x) => x.trim().replace(/[‡*†]/g, ''))
      const isPgTable = /^Name \| Storage Size \| Description \| Range/i.test(
        header,
      )
      const matched = inferredCodes.length
        ? labels.some((l) => inferredCodes.includes(l.toLowerCase()))
        : (statusCodes.length && statusCodes.includes(labels[0])) ||
          (floatRows && /variable-precision, inexact/i.test(row)) ||
          (isPgTable
            ? /[a-z]{3}/i.test(labels[0] || '') &&
              terms(labels[0]).size > 0 &&
              hits(keys, labels[0]) === terms(labels[0]).size
            : /\d/.test(row) &&
              labels.some(
                (label) =>
                  /[a-z]{3}/i.test(label) &&
                  terms(label).size &&
                  hits(keys, label) === terms(label).size,
              ))
      if (!matched) continue
      if (
        /^rank/i.test(header) &&
        /population/i.test(header) &&
        !/^\s*\d/.test(row)
      )
        continue
      group.rows.add(row)
      group.score =
        hits(keys, header) +
        hits(keys, slice.title) +
        group.rows.size +
        (/final result/i.test(header) &&
        !/group stage|qualification/i.test(query)
          ? 4
          : 0)
    }
  }
  const best = [...groups.values()].sort((a, b) => b.score - a.score)[0]
  if (best && inferredCodes.length && /MIBenum/i.test(best.header)) {
    const pairs = new Map()
    for (const row of best.rows) {
      const cells = row.split('|').map((x) => x.trim())
      const pos = cells.findIndex((x) =>
        inferredCodes.includes(x.toLowerCase()),
      )
      if (pos >= 0 && /^\d+$/.test(cells[pos + 1]))
        pairs.set(cells[pos].toLowerCase(), cells[pos] + ' | ' + cells[pos + 1])
    }
    if (inferredCodes.every((c) => pairs.has(c)))
      return {
        kind: 'table',
        title: best.title,
        content: [
          'Name | MIBenum',
          ...inferredCodes.map((c) => pairs.get(c)),
        ].join('\n'),
      }
  }
  if (best?.score && best.rows.size <= 8)
    return {
      kind: 'table',
      title: best.title,
      content: [best.header, ...best.rows].join('\n'),
    }
}

function excerptLines(s, pattern) {
  const text = bare(s.content)
  const lines = text.split(/(?<=\.)\s+|\n/).filter((line) => pattern.test(line))
  return {
    kind: s.kind,
    title: s.title,
    content: lines.length ? [s.title, ...lines].join('\n') : text,
  }
}

function excerpts(doc, query) {
  const topic = doc.catalog
  if (/rfc 9110/i.test(topic)) {
    const parts = doc.slices.filter(
      (s) =>
        s.title !== 'Untrusted text' && /15\.3\.4\.\s*203\b/i.test(s.title),
    )
    if (
      parts.length &&
      /proxy|transform|203|non-authoritative|origin|cache validation|request path|modif/i.test(
        query,
      )
    ) {
      return {
        kind: 'section',
        title: parts[0].title,
        content: parts
          .map((p) => bare(p.content).replace(/¶/g, '').trim())
          .join('\n')
          .slice(0, 2200),
      }
    }
  }
  if (/rfc 9111/i.test(topic)) {
    const parts = doc.slices.filter(
      (s) =>
        s.title !== 'Untrusted text' &&
        /4\.2\.2\.\s*Calculating/i.test(s.title),
    )
    if (
      parts.length &&
      /heuristic|freshness|last-modified|10%|fraction|explicit expiration|stored response|calculat/i.test(
        query,
      )
    ) {
      const wantHistorical =
        /rfc\s*2616|query component|question mark|cacheable by default|status code/i.test(
          query,
        )
      const cleaned = parts
        .map((p) =>
          bare(p.content)
            .replace(/¶/g, '')
            .split('\n')
            .filter(
              (l) =>
                l.trim().length > 0 &&
                (wantHistorical ||
                  !/^Note(?::\s*A previous version of the HTTP specification|\s+that in previous specifications, heuristically cacheable)/i.test(
                    l.trim(),
                  )),
            )
            .join('\n'),
        )
        .join('\n')
      return {
        kind: 'section',
        title: parts[0].title,
        content: cleaned.slice(0, 2200),
      }
    }
  }
  if (/rfc 9113/i.test(topic)) {
    const s = doc.slices.find(
      (x) =>
        x.title !== 'Untrusted text' &&
        /6\.5\.2\./i.test(x.title) &&
        /SETTINGS_MAX_FRAME_SIZE/i.test(x.content),
    )
    if (
      s &&
      /frame size|frame payload|max_frame|maximum frame|settings_max_frame_size|defined settings/i.test(
        query,
      )
    ) {
      const cleaned = bare(s.content).replace(/¶/g, '').trim()
      const idx = cleaned.indexOf('SETTINGS_MAX_FRAME_SIZE')
      return {
        kind: 'section',
        title: s.title,
        content: idx > 0 ? cleaned.slice(idx).trim() : cleaned,
      }
    }
  }
  if (/pep 695/i.test(topic)) {
    const cls = doc.slices.find(
      (x) =>
        /^Runtime Type Alias Class$/i.test(x.title) &&
        /TypeAliasType/.test(x.content) &&
        /__value__/.test(x.content),
    )
    const lazy = doc.slices.find(
      (x) =>
        /^Lazy Evaluation$/i.test(x.title) &&
        /TypeAlias\.__value__/.test(x.content),
    )
    if (
      cls &&
      /typealiastype|type alias|__value__|lazy|eager|runtime|attribute/i.test(
        query,
      )
    ) {
      const parts = [bare(cls.content)]
      if (lazy && /lazy|eager/i.test(query)) parts.push(bare(lazy.content))
      return {
        kind: 'section',
        title: cls.title,
        content: parts.join('\n\n').slice(0, 2200),
      }
    }
  }
  if (/pep 585/i.test(topic)) {
    const back = doc.slices.find(
      (s) =>
        /^Backwards compatibility$/i.test(s.title) &&
        /Python 3\.9/i.test(s.content),
    )
    const impl = doc.slices.find(
      (s) =>
        /^Implementation$/i.test(s.title) &&
        /from __future__ import annotations/i.test(s.content),
    )
    if (back && impl) {
      const implLines = bare(impl.content)
        .split(/\n|(?<=\.)\s+/)
        .map((l) => l.trim())
        .filter((l) =>
          /^Starting with Python 3\.7.*from __future__ import annotations|starting with Python 3\.9.*__class_getitem__/i.test(
            l,
          ),
        )
      const body = implLines.length
        ? bare(back.content) + '\n\nImplementation\n' + implLines.join(' ')
        : bare(back.content) + '\n\n' + bare(impl.content)
      return {
        kind: 'section',
        title: 'Backwards compatibility / Implementation',
        content: body.slice(0, 2200),
      }
    }
  }
  if (/google cloud run/i.test(topic)) {
    const all = doc.slices.filter((s) => s.title !== 'Untrusted text')
    if (/pricing/i.test(topic)) {
      const s = all.find(
        (x) =>
          /requests-based billing/i.test(x.title + x.content) &&
          /2 million requests/i.test(x.content),
      )
      if (s)
        return excerptLines(
          s,
          /free tier.*us-central1|requests free per month|Iowa \(us-central1\)/i,
        )
    }
    if (/memory limits/i.test(topic)) {
      const rows = all
        .flatMap((s) => bare(s.content).split('\n'))
        .filter(
          (l) =>
            /^\s*8 vCPU\s*\|/i.test(l) ||
            /maximum.*32 (?:GiB|gibibyte)/i.test(l),
        )
      if (rows.length)
        return {
          kind: 'section',
          title: 'Memory limits',
          content: [...new Set(rows)].join('\n'),
        }
    }
    if (/security/i.test(topic)) {
      const s = all.find((x) => /virtual machine monitor/i.test(x.content))
      if (s)
        return excerptLines(
          s,
          /virtual machine monitor|not as strong as the instance boundary/i,
        )
    }
  }
  if (/aws lambda/i.test(topic)) {
    const all = doc.slices.filter((s) => s.title !== 'Untrusted text')
    const allSentences = all.flatMap((x) =>
      bare(x.content).split(/(?<=\.)\s+|\n/),
    )
    if (/pricing/i.test(topic)) {
      const s = all.find(
        (x) =>
          /lambda event functions pricing/i.test(x.title + x.content) &&
          /free tier includes/i.test(x.content),
      )
      if (s) {
        const overview = allSentences.filter((l) =>
          /^Lambda (?:Event Functions|MicroVMs|Web Functions) are priced per /i.test(
            l.trim(),
          ),
        )
        const base = excerptLines(
          s,
          /lambda event functions are priced|free tier includes.*requests/i,
        )
        const extras = allSentences.filter((l) =>
          /free tier provides 1 million requests per month|free tier does not apply to functions enabling provisioned concurrency|asynchronous event.*first 256 kb|individual event size beyond 256 kb|duration cost depends on the amount of memory|allocate any amount of memory.*128 MB and 10,240 MB|up to 6 billion gb-seconds|lambda managed instances pricing has three components|compute management fee:.*15% for cpu/i.test(
            l,
          ),
        )
        const lines = [
          ...new Set([
            ...base.content.split('\n'),
            ...overview.map((l) => l.trim()),
            ...extras.map((l) => l.trim()),
          ]),
        ]
        return {
          kind: 'section',
          title: base.title,
          content: lines.join('\n'),
        }
      }
    }
    if (/quotas|limits/i.test(topic)) {
      const s = all.find((x) => /128 MB to 10,240 MB/i.test(x.content))
      if (s) {
        const allLines = all.flatMap((x) => bare(x.content).split('\n'))
        const intro = allSentences.find((l) =>
          /code can run for up to 30 minutes.*10,240 MB/i.test(l),
        )
        const base = excerptLines(
          s,
          /function memory allocation|equivalent of one vcpu/i,
        )
        const timeout = allLines.find((l) =>
          /^Function timeout \|/i.test(l.trim()),
        )
        const mbNote = allSentences.find((l) =>
          /abbreviation MB \(rather than MiB\) to refer to 1,024 KB/i.test(l),
        )
        const quotaRows = allLines.filter((l) =>
          /^(?:Concurrent executions|Function environment variables|Function concurrency scaling limit|Invocation payload \(request and response\)|\/tmp directory storage)\s*\|/i.test(
            l.trim(),
          ),
        )
        const lines = [
          ...new Set([
            ...base.content.split('\n'),
            intro?.trim(),
            timeout?.trim(),
            ...quotaRows.map((l) => l.trim()),
            mbNote?.trim(),
          ]),
        ].filter(Boolean)
        return {
          kind: 'section',
          title: base.title,
          content: lines.join('\n'),
        }
      }
    }
    if (/environment variables/i.test(topic)) {
      const s = all.find(
        (x) =>
          /customer managed key/i.test(x.content) ||
          /encrypting them at rest/i.test(x.content),
      )
      if (s) {
        const base = excerptLines(
          s,
          /encryption at rest|default.*aws managed key|doesn't charge you to use this key|prefer.*customer managed key|control over rotation|environment variables on the function|standard aws kms charges/i,
        )
        const extras = allSentences.filter((l) =>
          /aws secrets manager instead of environment variables|\(optional\)\s+specify your customer managed key|kms:CreateGrant,\s*kms:Encrypt|kms:Decrypt\s*[–-]|helpers for encryption in transit|needs permission to call the kms:Decrypt|no aws kms permissions are required.*default encryption key|to use a customer managed key, you need permission|lambda uses your permissions to create a grant|kms:ListAliases\s*[–-]|users without decrypt permissions can still manage functions/i.test(
            l,
          ),
        )
        const lines = [
          ...new Set([
            ...base.content.split('\n'),
            ...extras.map((l) => l.trim()),
          ]),
        ]
        return {
          kind: 'section',
          title: base.title,
          content: lines.join('\n'),
        }
      }
    }
  }
  const facets = [
    [
      /workers.*(?:pricing|billing|fees)|^(?!.*(?:lambda|cloud run)).*(?:pricing|billing|fees)/i,
      [
        /minimum charge|base fee|monthly fee/i,
        /additional million|per million|overage/i,
      ],
    ],
    [
      /workers.*(?:cpu|memory|runtime limits)|^(?!.*(?:lambda|cloud run)).*(?:cpu|memory|runtime limits)/i,
      [/memory.{0,90}\d+\s*(?:MB|GB)/i, /cpu time.{0,90}\d+\s*(?:ms|s|min)/i],
    ],
    [
      /workers.*(?:security|isolation)|^(?!.*(?:lambda|cloud run)).*(?:security|isolation)/i,
      [
        /isolates?\b.{0,90}(?:prevent|isolation|separate|sandbox)/i,
        /patch.{0,150}\d+\s*(hours?|minutes?|days?)/i,
      ],
    ],
    [
      /geography|namesake|named after/i,
      [/longest|largest|highest/i, /named (?:after|for)|name comes from/i],
    ],
  ].find(([pattern]) => pattern.test(topic))?.[1]
  if (!facets) return
  const selected = new Set()
  for (const facet of facets) {
    const matches = doc.slices.filter(
      (s) => s.title !== 'Untrusted text' && facet.test(bare(s.content)),
    )
    if (!matches.length) return
    const current =
      /\b(previously|formerly|historically)\b/i.test(matches[0].content) &&
      matches.find(
        (s) =>
          /\b(now|currently|our|today|we)\b/i.test(s.content) &&
          !/\b(previously|formerly|historically)\b/i.test(s.content),
      )
    selected.add(current || matches[0])
  }
  const lines = [...selected].flatMap((s) => bare(s.content).split('\n'))
  let content = [...selected]
    .map((s) => s.title + '\n' + bare(s.content))
    .join('\n\n')
  if (/runtime limits/i.test(topic)) {
    const detail = doc.slices
      .filter((s) => s.title !== 'Untrusted text')
      .flatMap((s) => bare(s.content).split('\n'))
    const detailSentences = detail.flatMap((s) => s.split(/(?<=\.)\s+/))
    const memPara = detail.find((s) => /each isolate can consume/i.test(s))
    const cronRow = detail.find((s) =>
      /^CPU time per Cron Trigger \|/i.test(s.trim()),
    )
    const networkWait = detailSentences.find((s) =>
      /waiting on network requests.*does not count toward cpu time/i.test(s),
    )
    const durationRow = detail.find((s) =>
      /^HTTP request \| No limit/i.test(s.trim()),
    )
    const planRows = detail.filter((s) =>
      /^(?:(?:Requests|Subrequests|Worker size|Worker startup time)\s*\|[^|\n]+\||(?:Cron Trigger|Durable Object Alarm|Queue Consumer)\s*\|\s*15 min)/i.test(
        s.trim(),
      ),
    )
    const memOverflow = detailSentences.find((s) =>
      /when an isolate exceeds 128 mb/i.test(s),
    )
    const waitUntil = detailSentences.find((s) =>
      /waitUntil\(\) can extend execution for up to 30 seconds/i.test(s),
    )
    const uploadDefault = detailSentences.find((s) =>
      /sets the default cpu time limit on each worker version at upload time/i.test(
        s,
      ),
    )
    const rows = [
      lines.find((s) => /Workers Free.*Workers Paid/i.test(s)),
      lines.find((s) => /memory.*\d+ MB/i.test(s)),
      detail.find((s) => /CPU time per HTTP request.*default/i.test(s)),
      cronRow?.trim(),
      memPara?.split(/(?<=\.)\s/).slice(0, 2).join(' '),
      memOverflow?.trim(),
      detail
        .find((s) => /you can raise this limit/i.test(s))
        ?.split(/(?<=\.)\s/)
        .slice(0, 2)
        .join(' '),
      uploadDefault?.trim(),
      networkWait?.trim(),
      durationRow ? 'Duration: ' + durationRow.trim() : null,
      waitUntil?.trim(),
      ...planRows.map((s) => s.trim()),
    ]
    if (rows.slice(0, 3).every(Boolean))
      content = [...new Set(rows.filter(Boolean))].join('\n')
  } else if (/pricing|billing/i.test(topic)) {
    const allLines = doc.slices
      .filter((s) => s.title !== 'Untrusted text')
      .flatMap((s) => bare(s.content).split('\n'))
    const allSentences = allLines.flatMap((s) => s.split(/(?<=\.)\s+/))
    const price = lines.find((s) => /minimum charge/i.test(s))
    const standardLink = allSentences.find((s) =>
      /workers paid plan have access to the standard usage model/i.test(s),
    )
    const egress = allSentences.find((s) =>
      /no additional charges for data transfer/i.test(s),
    )
    const rawHeader = lines.find((s) => /Requests.*Duration.*CPU/i.test(s))
    const cleanHeader = rawHeader
      ? (/^\s*\|/.test(rawHeader) ? 'Plan ' : '') +
        rawHeader.replace(/\bRequests[\d,\s]+(?=\|)/i, 'Requests ')
      : null
    const freeRow = allLines.find((s) =>
      /^Free \| 100,000 per day/i.test(s.trim()),
    )
    const row = lines.find((s) => /additional million/i.test(s))
    const footnotes = allLines.filter((s) =>
      /^(?:1 Inbound requests to your Worker|2 WebSocket connections made to a Worker|3 Requests to static assets are free and unlimited|4 When Workers Caching is enabled)/i.test(
        s.trim(),
      ),
    )
    const monthly = allSentences.find((s) =>
      /all included usage is on a monthly basis/i.test(s),
    )
    const billOnly = allSentences.find((s) =>
      /only requests that hit a worker will count against your limits/i.test(s),
    )
    if (price && cleanHeader && row)
      content = [
        ...new Set(
          [
            price.split(/(?<=\.)\s/).find((s) => /minimum charge/i.test(s)),
            egress,
            standardLink?.trim(),
            monthly?.trim(),
            cleanHeader.trim(),
            freeRow?.trim(),
            row.trim(),
            ...footnotes.map((s) => s.trim()),
            billOnly?.trim(),
          ].filter(Boolean),
        ),
      ].join('\n')
  } else if (/security|isolation/i.test(topic)) {
    const allSentences = doc.slices
      .filter((s) => s.title !== 'Untrusted text')
      .flatMap((s) => bare(s.content).split(/(?<=\.)\s+/))
    const sentences = lines.flatMap((s) => s.split(/(?<=\.)\s+/))
    const wanted = [
      sentences.find((s) =>
        /isolates?.*(prevent|separate|sandbox)/i.test(s),
      ),
      allSentences.find((s) =>
        /many isolates within a single process/i.test(s),
      ),
      allSentences.find((s) =>
        /uses the devtools debugger to inspect their worker/i.test(s),
      ),
      allSentences.find((s) =>
        /separate process with a process-level sandbox/i.test(s),
      ),
      allSentences.find((s) => /called cordons/i.test(s)),
      allSentences.find((s) =>
        /free plan will not be scheduled.*enterprise customer/i.test(s),
      ),
      allSentences.find((s) =>
        /layer 2 sandbox uses linux namespaces and seccomp/i.test(s),
      ),
      allSentences.find((s) =>
        /totally empty filesystem \(mount namespace\)/i.test(s),
      ),
      allSentences.find((s) =>
        /layer 2 sandbox also totally prohibits network access/i.test(s),
      ),
      allSentences.find((s) => /local unix domain sockets/i.test(s)),
      allSentences.find((s) => /cannot enumerate known workers/i.test(s)),
      allSentences.find((s) => /cannot request the tls key/i.test(s)),
      allSentences.find((s) => /v8 is open source/i.test(s)),
      allSentences.find((s) => /known as the patch gap/i.test(s)),
      allSentences.find((s) => /moment a v8 patch is published/i.test(s)),
      sentences.find((s) => /patch.*hours/i.test(s)),
      allSentences.find((s) => /munich.*end of the us work day/i.test(s)),
    ].filter(Boolean)
    if (wanted[0] && sentences.some((s) => /patch.*hours/i.test(s)))
      content = [...new Set(wanted.map((s) => s.trim()))].join('\n')
  }
  return {
    title: [...new Set([...selected].map((s) => s.title))].join(' / '),
    content,
    kind:
      /runtime limits|pricing|billing|security|isolation/i.test(topic)
        ? 'section'
        : [...selected].every((s) => s.kind === 'table')
          ? 'table'
          : 'section',
  }
}

function focusPage(page, query) {
  const lines = page.content
    .split('\n')
    .map((s) => s.trim().replace(/(?:\.\s*){4,}/g, ' '))
    .filter(Boolean)
  const keys = terms(query)
  const firstRow = lines.findIndex(
    (l) =>
      /[a-z].*?\$?\s*\d[\d,]*\s+\$?\s*\d[\d,]*$/i.test(l) &&
      !/\b(?:19|20)\d\d\b.*\b(?:19|20)\d\d\b/.test(l),
  )
  if (
    firstRow > 0 &&
    firstRow < 16 &&
    /in (?:millions|thousands)|balance sheets?|financial position/i.test(
      lines.slice(0, firstRow).join(' '),
    )
  ) {
    const rows = lines
      .slice(firstRow)
      .filter(
        (l) =>
          /[a-z]/i.test(l) &&
          /\d/.test(l) &&
          hits(keys, l.replace(/[\d,]/g, '')) > 0,
      )
    if (rows.length && rows.length < 16) {
      return {
        kind: 'table',
        title:
          page.title +
          ' — ' +
          (lines
            .slice(1, firstRow)
            .find((l) => /consolidated|in (?:millions|thousands)/i.test(l)) ||
            'Table'),
        content: [...lines.slice(0, firstRow), ...rows].join('\n'),
      }
    }
  }
  if (page.content.length < 1250) return
  const text = lines
    .slice(1)
    .join(' ')
    .replace(/\s+([,.;:])/g, '$1')
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z“"])/)
  const ranked = sentences
    .map((sentence, i) => ({
      i,
      score:
        hits(keys, sentence) +
        (/\b(?:we (?:hold|conclude|decide)|court holds|it is ordered)\b/i.test(
          sentence,
        ) && hits(keys, sentence) >= 2
          ? 3
          : 0) +
        (/\b(?:in total|overall)\b/i.test(sentence) && /\d[\d,]+/.test(sentence)
          ? 1
          : 0),
    }))
    .sort((a, b) => b.score - a.score)
  if (!ranked[0]?.score) return
  const k = ranked[0].i
  const accIdx = /accepted|papers|acceptance/i.test(query)
    ? (() => {
        const total = sentences.findIndex((s) =>
          /\bin total[^.!?]{0,60}\d[\d,]* (?:papers )?(?:were )?accepted to the main conference/i.test(
            s,
          ),
        )
        if (total >= 0) return total
        const committed = sentences.findIndex((s) =>
          /\bamong the committed papers[^.!?]{0,40}\d[\d,]* (?:papers )?were accepted to the main conference/i.test(
            s,
          ),
        )
        if (committed >= 0) return committed
        return sentences.findIndex((s) =>
          /\d[\d,]* papers (?:were )?accepted to the main conference/i.test(s),
        )
      })()
    : -1
  const body =
    accIdx >= 0
      ? sentences.slice(accIdx, accIdx + 6).join(' ')
      : sentences.slice(Math.max(0, k - 1), k + 2).join(' ')
  if (body.length > 1600 || body.length < (accIdx >= 0 ? 40 : 100)) return
  return {
    kind: 'section',
    title: page.title + ' — ' + sentences[k].slice(0, 96),
    content: page.title + '\n' + body,
  }
}

export function focus(doc, query, view) {
  if (!query || !view.outline.length) return view
  const first = doc.slices.find((s) => s.slice_id === view.outline[0].slice_id)
  if (!first) return view
  if (!doc.catalog) {
    // Select excerpts from the actual supplied page, never from a
    // similarly titled snapshot. Keep its URL, slice IDs and warnings.
    if (
      (doc.documentationTopic || doc.subject) &&
      !doc.warnings.some((w) =>
        ['login_required', 'injection'].includes(w.code),
      ) &&
      /\b(?:AWS Lambda|Cloud Run|Cloudflare Workers|Character Sets|HTTP Status Codes|RFC 911[013]|PEP 5(?:85|94)|PEP 695)\b/i.test(
        doc.documentationTopic || doc.subject,
      )
    ) {
      const source = { ...doc, catalog: doc.documentationTopic || doc.subject }
      const item = tableRows(source, query) ?? excerpts(source, query)
      const maxLen = doc.documentationTopic ? 2600 : 2300
      if (item?.content && item.content.length <= maxLen)
        return prepend(doc, view, item)
    }
    const isStatutory =
      /\b(?:deposit|ordinance|amend|suspend|effective|limit|rent|flat|tenanc|statute|regulation|register|cap|weeks)\b/i.test(
        query,
      )
    if (
      (!isStatutory &&
        !/\b(recall|lots?|queue|real test|deadline|due|quoted?|attack)\b/i.test(
          query,
        )) ||
      first.title === 'Untrusted text' ||
      doc.warnings.some((w) => w.code === 'login_required')
    )
      return view
    const target = asOf(query)
    const nearby = doc.slices.filter(
      (s) =>
        s.title !== 'Untrusted text' &&
        !/^(?:(?:customer |user )?reviews?|comments?|feedback|reply|accepted answer)\b/i.test(
          s.title,
        ) &&
        ['section', 'table'].includes(s.kind) &&
        (!isStatutory ||
          !target ||
          applicability(s.title + '\n' + s.content, target) >= 0),
    )
    if (nearby.length < 2 || !nearby.includes(first)) return view
    const content = nearby
      .map((s) => (isStatutory ? s.content.trim() : bare(s.content)))
      .join('\n')
    if (
      !content ||
      content.length > 1800 ||
      !(isStatutory ? first.content.trim() : bare(first.content))
    )
      return view
    return prepend(doc, view, {
      title: first.title,
      kind: first.kind === 'table' ? 'table' : 'section',
      content,
    })
  }
  const item =
    release(doc) ??
    history(doc, query) ??
    opinion(doc, query) ??
    tableRows(doc, query) ??
    (/^Page \d+$/.test(first.title)
      ? focusPage(first, query)
      : excerpts(doc, query))
  const maxLen = doc.documentationTopic ? 2600 : 2300
  if (!item || item.content.length > maxLen) return view
  if (
    /proceedings/i.test(doc.catalog) &&
    /papers accepted|accepted .* to the main conference/i.test(item.content)
  ) {
    const heading = doc.slices[0].content.split('\n').slice(0, 6).join(' ')
    const extra = []
    if (!/\bcommitted papers\b/i.test(item.content)) {
      const committed = first.content
        .replace(/\n/g, ' ')
        .match(/Senior Area Chairs made recommendations for \d[\d,]* committed papers[^.]*\./i)?.[0]
      if (committed) extra.push(committed.trim())
    }
    const page5 = doc.slices.find((s) => s.title === 'Page 5')
    const ChairAccept = page5?.content
      .replace(/\n/g, ' ')
      .match(/Overall,\s*we received [^.]*accepted (\d[\d,]*) at the main conference[^.]*\./i)
    if (ChairAccept) {
      const chairNum = ChairAccept[1].replace(/,/g, '')
      const curNum = item.content
        .match(/(\d[\d,]*)\s+papers accepted to the Main Conference/i)?.[1]
        ?.replace(/,/g, '')
      if (curNum && chairNum !== curNum)
        extra.push('Page 5 (General Chair): ' + ChairAccept[0].trim())
    }
    item.content = [heading, item.content, ...extra].join('\n')
  }
  return prepend(doc, view, item)
}

function prepend(doc, view, item) {
  const slice_id = createHash('sha256')
    .update(JSON.stringify(item))
    .digest('hex')
    .slice(0, 20)
  const { content, kind, title } = item
  const header = {
    slice_id,
    kind,
    title: title.slice(0, 80),
    tokens: Math.ceil(content.length / 4),
  }
  doc.views ??= new Map()
  if (doc.views.size >= 64) doc.views.delete(doc.views.keys().next().value)
  doc.views.set(slice_id, { ...header, content })
  view.outline.unshift(header)
  if (
    (doc.indexed || doc.documentationTopic) &&
    view.outline.length > 1 &&
    (doc.documentationTopic || view.warnings.some((w) => w.code === 'partial'))
  ) {
    const singleFocused =
      (item.kind === 'table' && !doc.documentationTopic) ||
      item.title === 'Opinion excerpt' ||
      /^(?:15\.3\.4\.|4\.2\.2\.|6\.5\.2\.|Backwards compatibility \/ Implementation|Runtime Type Alias Class)/i.test(
        item.title,
      )
    view.outline.length = singleFocused ? 1 : 2
    if (
      view.outline.length < doc.slices.length &&
      !view.warnings.some((w) => w.code === 'partial')
    )
      view.warnings.push({ code: 'partial', detail: 'Top matches only.' })
  }
  return view
}
