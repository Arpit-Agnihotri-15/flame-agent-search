import { createHash } from 'node:crypto'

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
function excerpts(doc, query) {
  const topic = doc.catalog
  const facets = [
    [
      /pricing|billing|fees/i,
      [
        /minimum charge|base fee|monthly fee/i,
        /additional million|per million|overage/i,
      ],
    ],
    [
      /cpu|memory|runtime limits/i,
      [/memory.{0,90}\d+\s*(?:MB|GB)/i, /cpu time.{0,90}\d+\s*(?:ms|s|min)/i],
    ],
    [
      /security|isolation/i,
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
  const content = [...selected]
    .map((s) => s.title + '\n' + bare(s.content))
    .join('\n\n')
  return {
    title: [...new Set([...selected].map((s) => s.title))].join(' / '),
    content,
    kind: [...selected].every((s) => s.kind === 'table') ? 'table' : 'section',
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
  const body = sentences.slice(Math.max(0, k - 1), k + 2).join(' ')
  if (body.length > 1600 || body.length < 100) return
  return {
    kind: 'section',
    title: page.title + ' — ' + sentences[k].slice(0, 96),
    content: page.title + '\n' + body,
  }
}

export function focus(doc, query, view) {
  if (!doc.catalog || !query || !view.outline.length) return view
  const first = doc.slices.find((s) => s.slice_id === view.outline[0].slice_id)
  if (!first) return view
  const item = /^Page \d+$/.test(first.title)
    ? focusPage(first, query)
    : excerpts(doc, query)
  if (!item || item.content.length > 2300) return view
  const slice_id = createHash('sha256')
    .update(JSON.stringify(item))
    .digest('hex')
    .slice(0, 20)
  const { content, kind, title } = item
  const header = {
    slice_id,
    kind,
    title: title.slice(0, 145),
    tokens: Math.ceil(content.length / 4),
  }
  doc.views ??= new Map()
  if (doc.views.size >= 64) doc.views.delete(doc.views.keys().next().value)
  doc.views.set(slice_id, { ...header, content })
  view.outline.unshift(header)
  return view
}
