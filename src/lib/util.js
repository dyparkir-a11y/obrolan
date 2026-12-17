const COLORS = ['#0B6E6E', '#B5483A', '#5B5BD6', '#B7791F', '#2F7D4F', '#8E4A9E', '#2B6CB0']

export function colorFor(s = '') {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return COLORS[h % COLORS.length]
}

export function initials(n = '') {
  return n.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'
}

export function clock(iso) {
  return new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
}

function isSameDay(a, b) { return a.toDateString() === b.toDateString() }

export function timeLabel(iso) {
  const d = new Date(iso), n = new Date()
  if (isSameDay(d, n)) return clock(iso)
  const y = new Date(n); y.setDate(n.getDate() - 1)
  if (isSameDay(d, y)) return 'Kemarin'
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })
}

export function dayLabel(iso) {
  const d = new Date(iso), n = new Date()
  if (isSameDay(d, n)) return 'Hari ini'
  const y = new Date(n); y.setDate(n.getDate() - 1)
  if (isSameDay(d, y)) return 'Kemarin'
  return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export function sameDay(a, b) { return isSameDay(new Date(a), new Date(b)) }

export function titleOf(c, me) {
  if (c.is_group) return c.name
  const o = (c.members || []).find((m) => m.id !== me)
  return o?.name || o?.username || 'Pengguna'
}

export function peerOf(c, me) {
  return c.is_group ? null : (c.members || []).find((m) => m.id !== me) || null
}

export function contactOf(m) {
  if (!m) return ''
  return m.username ? '@' + m.username : ''
}

// 0812..., 812..., 62812..., +62812... -> +62812...
export function toE164(v = '') {
  let d = v.replace(/\D/g, '')
  if (d.startsWith('0')) d = '62' + d.slice(1)
  else if (d.startsWith('8')) d = '62' + d
  return '+' + d
}
