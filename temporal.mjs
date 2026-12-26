const months =
  'january february march april may june july august september october november december'.split(
    ' ',
  )
const pattern =
  /\b(?:\d{4}-\d\d-\d\d|\d{1,2}\s+[a-z]{3,9}\s+\d{4}|[a-z]{3,9}\s+\d{1,2},?\s+\d{4})\b/gi
function iso(text) {
  if (/^\d{4}-/.test(text)) return text
  const parts = text.toLowerCase().replace(',', '').split(/\s+/)
  const month = parts.find((w) => /^[a-z]/.test(w))
  const number = months.findIndex((m) => m.startsWith(month)) + 1
  if (!number) return null
  return [
    parts[2],
    String(number).padStart(2, '0'),
    (parts[0] === month ? parts[1] : parts[0]).padStart(2, '0'),
  ].join('-')
}
export function asOf(query) {
  const raw = String(query).match(pattern)?.at(-1)
  return raw ? iso(raw) : null
}
export function applicability(text, target) {
  if (!target) return 0
  const dates = [...text.matchAll(pattern)]
    .map((m) => ({
      value: iso(m[0]),
      prefix: text.slice(Math.max(0, m.index - 45), m.index),
    }))
    .filter((d) => d.value)
  let start, end
  for (const { value, prefix } of dates) {
    if (/(?:through|until|expires?|ending|to|–)\s*[:\-]?\s*$/i.test(prefix))
      end = value
    else if (
      /(?:effective(?:\s+(?:from|on|date|as of))?|valid(?:\s+from)?|starting|from|begins?|in force|as of)\s*[:\-]?\s*$/i.test(
        prefix,
      )
    )
      start = value
  }
  if ((start && start > target) || (end && end < target)) return -4
  if (start && end) return 4
  if (start)
    return (
      1 +
      1 /
        (1 + Math.abs(Date.parse(target) - Date.parse(start)) / 86400000 / 180)
    )
  return end ? 0.5 : 0
}
