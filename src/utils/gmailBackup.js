export const SORT_OPTIONS = [
  { value: 'sent_at', label: 'Date' },
  { value: 'from', label: 'From' },
  { value: 'subject', label: 'Subject' },
  { value: 'size', label: 'Size' },
]

export const PER_PAGE_OPTIONS = [25, 50, 100]

export function defaultFilters() {
  return {
    subject: '',
    from: '',
    to: '',
    body: '',
    label_id: '',
    date_start: '',
    date_end: '',
    unread: '',
    has_attachments: '',
  }
}

/** Midnight at the start of a YYYY-MM-DD day in this browser's time zone, as an exact instant. */
function localDayStart(ymd, addDays = 0) {
  const [year, month, day] = ymd.split('-').map(Number)
  return new Date(year, month - 1, day + addDays).toISOString()
}

/** Query params for the list endpoint: blank filters are left out, dates become exact instants. */
export function filterParams(filters) {
  const { date_start: start, date_end: end, ...rest } = filters
  const params = Object.fromEntries(
    Object.entries(rest)
      .map(([key, value]) => [key, String(value).trim()])
      .filter(([, value]) => value !== '')
  )
  if (start) params.sent_from = localDayStart(start)
  if (end) params.sent_before = localDayStart(end, 1)
  return params
}

export function formatDateTime(iso) {
  if (!iso) return 'No date'
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function formatSize(bytes) {
  if (bytes == null) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Value for <input type="datetime-local">, in this browser's time zone. */
export function toDateTimeLocal(iso) {
  const date = iso ? new Date(iso) : new Date()
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

/**
 * The email's HTML as a full document for a sandboxed iframe. The policy blocks everything the
 * email could load by itself; remote images stay off until asked for, since loading them tells
 * the sender that the email was opened.
 */
export function buildHtmlDocument(html, allowRemote) {
  const remote = allowRemote ? ' https: http:' : ''
  const policy = [
    "default-src 'none'",
    `img-src data:${remote}`,
    `style-src 'unsafe-inline'${remote}`,
    `font-src data:${remote}`,
  ].join('; ')
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    '<meta name="referrer" content="no-referrer">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<base target="_blank">' +
    '<style>body{font-family:sans-serif;overflow-wrap:anywhere}img{max-width:100%}</style>' +
    `</head><body>${html}</body></html>`
  )
}

export function hasRemoteContent(html) {
  return /(?:src|srcset|background|href)\s*=\s*["']?\s*(?:https?:)?\/\/[^"'>\s]+/i.test(
    // Ordinary links load nothing by themselves.
    html.replace(/<a\s[^>]*>/gi, '')
  ) || /url\(\s*["']?\s*(?:https?:)?\/\//i.test(html)
}

const LEADING_HEADERS = ['from', 'to', 'cc', 'bcc', 'subject', 'date']

/** Headers, then the source of each body. The import didn't keep the original MIME file. */
export function buildRawEmail(message) {
  const rank = (name) => {
    const index = LEADING_HEADERS.indexOf(name.toLowerCase())
    return index === -1 ? LEADING_HEADERS.length : index
  }
  const headers = Object.entries(message.headers || {})
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .flatMap(([name, values]) => [].concat(values).map((value) => `${name}: ${value}`))

  const sections = [headers.join('\n')]
  if (message.body_text) sections.push(`----- text/plain -----\n\n${message.body_text}`)
  if (message.body_html) sections.push(`----- text/html -----\n\n${message.body_html}`)
  return sections.filter(Boolean).join('\n\n')
}

export function apiError(err, fallback) {
  const data = err.response?.data
  return Object.values(data?.errors || {})[0]?.[0] || data?.message || fallback
}
