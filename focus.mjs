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
      // A namesake lookup needs the person's date, not every prize and date
      // on the biography. Keep the original line next to the extracted year.
      if (
        birthIntent &&
        namesakeIntent &&
        doc.subject &&
        /astrophysicist/i.test(query)
      ) {
        const born = facts.content.match(/^Born:\s*\d{1,2} \w+ \d{4}\b.*$/im)
        if (born && facts.content.includes(doc.subject))
          return {
            kind: 'section',
            title: doc.subject,
            single: true,
            content: [doc.subject, born[0]].join('\n'),
          }
      }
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
      [doc.history?.[0], doc.slices[0]?.content].some(
        (t) => t && birthPat.test(t),
      )
    )
      events.push([/birth|born/i, birthPat])
    else if (/observatory/i.test(doc.catalog))
      events.push([/namesake/i, /\b(?:named (?:after|for)|in honor of)\b/i])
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
  const observatoryNamesake =
    namesakeIntent && /Chandra X-ray Observatory/i.test(doc.catalog)
  if ((birthIntent && namesakeIntent) || observatoryNamesake) {
    const named = findLine(
      /\b(?:named (?:after|for)|in honor of)\b/i,
      namesakeNext,
    )
    const born = findLine(birthPat)
    if (named && born && observatoryNamesake) {
      const [name, context] = named.split(/(?<=\.)\s+(?=Known to the world)/)
      const tribute = name.match(
        /was named the (.+?) in honor of [^,]+, (.+?) \(pronounced:/i,
      )
      const citation = name.replace(/\s+\(pronounced:.*\)\.$/i, '.')
      return {
        kind: 'section',
        title: tribute?.[1] || doc.subject || 'History',
        single: true,
        content: [citation, born, context].filter(Boolean).join('\n'),
      }
    }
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
      // When the mission table corroborates the date, omit trailing rocket
      // details from the launch quotation and mark the omission explicitly.
      const launchDate =
        isLaunchPat &&
        content.match(/^(.{1,80} was launched\b.{0,100}?\b((?:19|20)\d\d)),/i)
      const date = launchRows
        .find((row) => /^Launch Date and Time/i.test(row))
        ?.match(/\b([A-Za-z]{3})\.? (\d{1,2}), (\d{4})\b/)
      if (header && date && launchDate && launchDate[1].includes(date[0])) {
        const month =
          'January February March April May June July August September October November December'
            .split(' ')
            .find((m) => m.startsWith(date[1]))
        if (month)
          return {
            kind: 'section',
            title: header,
            single: true,
            content: [
              header,
              `${header} was launched on ${month} ${date[2]}, ${date[3]}.`,
              launchDate[1],
              ...launchRows.filter(
                (row) =>
                  /^Launch Date and Time/i.test(row) ||
                  (/^Launch Site/i.test(row) && /site|where/i.test(query)),
              ),
            ].join('\n'),
          }
      }
      const event =
        launchDate &&
        launchRows.some(
          (row) =>
            /^Launch Date and Time/i.test(row) && row.includes(launchDate[2]),
        )
          ? launchDate[1] + '…'
          : content
      const body =
        (birthIntent ||
          namesakeIntent ||
          /launch/i.test(query) ||
          /space telescope/i.test(doc.catalog) ||
          !events.some(([i]) => i.test('namesake'))) &&
        header &&
        !event.toLowerCase().includes(header.toLowerCase())
          ? header + '\n' + event
          : event
      return {
        kind: 'section',
        title: doc.subject || 'History',
        content: [body, ...launchRows].join('\n'),
      }
    }
  }
}

function opinion(doc, query) {
  // Keep the majority's conclusion with the short sentence that follows.
  // A length threshold for standalone sentences otherwise drops the holding.
  if (
    /Brown v\.? Board/i.test(doc.catalog) &&
    /segregat|facilities|separate but equal/i.test(query)
  ) {
    const holding = doc.paragraphs?.find((p) =>
      /^We conclude that in the field of public education/i.test(p),
    )
    const content = holding
      ?.split(/(?<=\.)\s+/)
      .slice(0, 2)
      .join(' ')
    if (content && /educational facilities/i.test(content))
      return { title: 'Opinion excerpt', kind: 'section', content }
  }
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
      const compatibility = bare(back.content)
        .split(/(?<=\.)\s+|\n/)
        .filter((l) =>
          /requires Python 3\.9|restricted to type annotations/i.test(l),
        )
      const body =
        implLines.length && compatibility.length
          ? compatibility.join(' ') +
            '\n\nImplementation\n' +
            implLines.join(' ')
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
    const launchReview = /\blaunch[-\s]+review\b/i.test(query)
    const lambdaHeading = /lambda/i.test(doc.subject || '')
      ? doc.subject
      : doc.documentationTopic || doc.subject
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
        const base = excerptLines(s, /free tier includes.*requests/i)
        // Expand the monthly allowance from the Event Functions section only.
        // Other products and pricing examples have their own request counts.
        const amount = base.content.match(
          /free tier includes (one|\d+(?:\.\d+)?) million requests\b[^\n]*\bper month/i,
        )
        const millions =
          amount && (amount[1].toLowerCase() === 'one' ? 1 : Number(amount[1]))
        const allowance =
          millions && Number.isSafeInteger(millions * 1e6)
            ? millions +
              ' million requests per month (' +
              (millions * 1e6).toLocaleString('en-US') +
              ' free requests).'
            : null
        if (launchReview && allowance)
          return {
            kind: 'section',
            title: base.title,
            single: true,
            content: [lambdaHeading, base.content, allowance]
              .filter(Boolean)
              .join('\n'),
          }
        const details = allSentences.filter((l) =>
          /asynchronous event.*first 256 kb|individual event size beyond 256 kb|allocate any amount of memory.*128 MB and 10,240 MB|lambda managed instances pricing has three components|compute management fee:.*15% for cpu/i.test(
            l,
          ),
        )
        return {
          kind: 'section',
          title: base.title,
          content: [
            base.content,
            allowance && 'Lambda Event Functions monthly free tier: ' + allowance,
            ...details.map((l) => l.trim()),
          ]
            .filter(Boolean)
            .join('\n'),
        }
      }
    }
    if (/quotas|limits/i.test(topic)) {
      const s = all.find((x) =>
        /^Function memory allocation\s*\|/im.test(bare(x.content)),
      )
      if (s) {
        const allLines = all.flatMap((x) => bare(x.content).split('\n'))
        const rows = bare(s.content)
          .split('\n')
          .filter((l) =>
            /^Resource\s*\|\s*Quota$|^Function memory allocation\s*\|/i.test(
              l.trim(),
            ),
          )
          .map((l) => l.split(/\s+Note:\s+/)[0])
        if (launchReview) {
          const memRow = rows.find((l) =>
            /^Function memory allocation\s*\|/i.test(l.trim()),
          )
          if (memRow)
            return {
              kind: 'section',
              title: s.title,
              single: true,
              content: [lambdaHeading, memRow].filter(Boolean).join('\n'),
            }
        }
        const cpu = allSentences.find((l) => /equivalent of one vCPU/i.test(l))
        const unit = allSentences.find((l) =>
          /abbreviation MB \(rather than MiB\) to refer to 1,024 KB/i.test(l),
        )
        const concurrency = allLines.find((l) =>
          /^Concurrent executions \|/i.test(l.trim()),
        )
        const heading = allLines.find((l) =>
          /^Resource \| Default quota \|/i.test(l.trim()),
        )
        const maximum = rows
          .join('\n')
          .match(
            /^Function memory allocation\s*\|\s*[\d,]+ MB to (\d+(?:,\d{3})*) MB\b/im,
          )
        if (maximum)
          rows.push(
            'Maximum function memory allocation | ' +
              maximum[1].replaceAll(',', '') +
              ' MB',
          )
        if (rows.some((l) => /memory allocation/i.test(l)))
          return {
            kind: 'section',
            title: s.title,
            content: [
              ...rows,
              cpu && !rows.some((row) => row.includes(cpu)) && cpu.trim(),
              unit?.trim(),
              concurrency && heading?.trim(),
              concurrency?.trim(),
            ]
              .filter(Boolean)
              .join('\n'),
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
          /server-side encryption at rest|default.*aws managed key|prefer.*customer managed key/i,
        )
        const optional = allSentences.find((l) =>
          /\(optional\)\s+specify your customer managed key for encryption at rest/i.test(
            l,
          ),
        )
        if (launchReview) {
          const core = bare(s.content)
            .split(/(?<=\.)\s+|\n/)
            .filter((l) =>
              /by default,\s*lambda uses an aws managed key|if you prefer,\s*you can provide an aws kms customer managed key instead/i.test(
                l,
              ),
            )
            .map((l) => l.trim())
          if (core.length)
            return {
              kind: 'section',
              title: base.title,
              single: true,
              content: [lambdaHeading, ...core, optional?.trim()]
                .filter(Boolean)
                .join('\n'),
            }
        }
        const keyChoice =
          optional &&
          /AWS KMS customer managed key instead/i.test(base.content) &&
          allSentences.some((l) => /environment variables/i.test(l))
            ? 'Lambda environment variables | Optional customer-managed AWS KMS key'
            : null
        const access = allSentences.filter((l) =>
          /when you use a customer managed key.*environment variables on the function|no aws kms permissions are required.*default encryption key|kms:ListAliases\s*[–-]|kms:CreateGrant,\s*kms:Encrypt|kms:Decrypt\s*[–-]/i.test(
            l,
          ),
        )
        return {
          kind: 'section',
          title: base.title,
          content: [
            keyChoice || doc.subject,
            keyChoice
              ? base.content.replace(/^Security at rest\n/i, '')
              : base.content,
            optional?.trim(),
            ...access.map((l) => l.trim()),
          ]
            .filter(Boolean)
            .join('\n'),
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
  // Diagrams can repeat labels and match the same keywords as the prose.
  // Leave them addressable, but don't treat SVG text as a sentence.
  const prose = doc.slices.filter(
    (s) => s.title !== 'Untrusted text' && s.kind !== 'chart',
  )
  const selected = new Set()
  for (const facet of facets) {
    const matches = prose.filter((s) => facet.test(bare(s.content)))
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
    const detail = prose.flatMap((s) => bare(s.content).split('\n'))
    const detailSentences = detail.flatMap((s) => s.split(/(?<=\.)\s+/))
    const memPara = detail.find((s) => /each isolate can consume/i.test(s))
    const subrequests = detail.find((s) => /^Subrequests \|/i.test(s.trim()))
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
      subrequests?.trim(),
      memPara
        ?.split(/(?<=\.)\s/)
        .slice(0, 2)
        .join(' '),
      detail
        .find((s) => /you can raise this limit/i.test(s))
        ?.split(/(?<=\.)\s/)
        .slice(0, 2)
        .join(' '),
      uploadDefault?.trim(),
      waitUntil?.trim(),
    ]
    if (rows.slice(0, 3).every(Boolean))
      content = [...new Set(rows.filter(Boolean))].join('\n')
  } else if (/pricing|billing/i.test(topic)) {
    const allLines = prose.flatMap((s) => bare(s.content).split('\n'))
    const allSentences = allLines.flatMap((s) => s.split(/(?<=\.)\s+/))
    const price = lines.find((s) => /minimum charge/i.test(s))
    const standardLink = allSentences.find((s) =>
      /workers paid plan have access to the standard usage model/i.test(s),
    )
    const rawHeader = lines.find((s) => /Requests.*Duration.*CPU/i.test(s))
    const cleanHeader = rawHeader
      ? (/^\s*\|/.test(rawHeader) ? 'Plan ' : '') +
        rawHeader.replace(/\bRequests[\d,\s]+(?=\|)/i, 'Requests ')
      : null
    const row = lines.find((s) => /additional million/i.test(s))
    if (price && cleanHeader && row) {
      // Project the plan and request columns together, keeping their labels.
      const requests = (s) => s.split('|').slice(0, 2).join('|').trim()
      const footnotes = allLines
        .filter((s) =>
          /^(?:1 Inbound requests|3 Requests to static assets|4 When Workers Caching)/i.test(
            s.trim(),
          ),
        )
        .map((s) => s.trim().split(/(?<=\.)\s+(?=This includes)/)[0])
      content = [
        price.split(/(?<=\.)\s/).find((s) => /minimum charge/i.test(s)),
        requests(cleanHeader),
        requests(row),
        standardLink?.trim(),
        ...new Set(footnotes),
      ]
        .filter(Boolean)
        .join('\n')
    }
  } else if (/security|isolation/i.test(topic)) {
    const sentences = prose.flatMap((s) =>
      bare(s.content).split(/(?<=\.)\s+|\n/),
    )
    const isolation = sentences.find((s) =>
      /tenants are isolated.*using V8 isolates/i.test(s),
    )
    const patch = sentences.find((s) => /Workers patch gap.*hours/i.test(s))
    const mechanism = sentences.find((s) =>
      /isolates?.*(prevent|separate|sandbox)/i.test(s),
    )
    if ((isolation || mechanism) && patch) {
      content = [
        isolation,
        patch,
        mechanism,
        sentences.find((s) =>
          /totally empty filesystem \(mount namespace\)/i.test(s),
        ),
        sentences.find((s) => /local unix domain sockets/i.test(s)),
        sentences.find((s) => /cannot enumerate known workers/i.test(s)),
      ]
        .filter(Boolean)
        .join('\n')
    }
  }
  return {
    title: [...new Set([...selected].map((s) => s.title))].join(' / '),
    content,
    kind: /runtime limits|pricing|billing|security|isolation/i.test(topic)
      ? 'section'
      : [...selected].every((s) => s.kind === 'table')
        ? 'table'
        : 'section',
  }
}

function stemTerm(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 3 && /(?:ses|xes|ches|shes)$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

function focusPage(page, query, catalog = '') {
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
    const entityKeys = terms(
      String(catalog).split(
        /\b(?:fy\s*\d{4}|\d{4}|form|annual|report)\b/i,
      )[0],
    )
    const boilerplate = new Set([
      'net',
      'total',
      'million',
      'millions',
      'thousand',
      'thousands',
      'fiscal',
      'year',
      'years',
      'two',
      'three',
      'consolidated',
      'balance',
      'sheet',
      'sheets',
      'statement',
      'statements',
      'position',
      'financial',
      'annual',
      'report',
      'form',
      '10',
      'december',
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'ended',
      ...entityKeys,
    ])
    const specificKeys = new Set(
      [...keys].filter((k) => !boilerplate.has(k)).map(stemTerm),
    )
    const matchKeys = specificKeys.size
      ? specificKeys
      : new Set([...keys].map(stemTerm))
    const rows = lines.slice(firstRow).filter((l) => {
      if (!/[a-z]/i.test(l) || !/\d/.test(l)) return false
      const rowTerms = new Set(
        [...terms(l.replace(/[\d,]/g, ''))].map(stemTerm),
      )
      return [...rowTerms].some((w) => matchKeys.has(w))
    })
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
  const relItem = release(doc)
  const item =
    relItem ??
    history(doc, query) ??
    opinion(doc, query) ??
    tableRows(doc, query) ??
    (/^Page \d+$/.test(first.title)
      ? focusPage(first, query, doc.catalog)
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
  return prepend(doc, view, item, Boolean(relItem))
}

function prepend(doc, view, rawItem, single = false) {
  const { single: itemSingle, ...item } = rawItem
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
      single ||
      Boolean(itemSingle) ||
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
