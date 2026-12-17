import { supabase } from './supabase'

export const BUCKET = 'attachments'
export const MAX_BYTES = 10 * 1024 * 1024
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024
export const MAX_FILES = 10
const MAX_SIDE = 1600

export const isImage = (t = '') => t.startsWith('image/')
export const isVideo = (t = '') => t.startsWith('video/')
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']
const videoTypeOf = (f) => {
  if (VIDEO_TYPES.includes(f.type)) return f.type
  if (/\.mov$/i.test(f.name)) return 'video/quicktime'
  if (/\.mp4$|\.m4v$/i.test(f.name)) return 'video/mp4'
  if (/\.webm$/i.test(f.name)) return 'video/webm'
  return ''
}

export function sizeLabel(n = 0) {
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB'
  return (n / 1024 / 1024).toFixed(1) + ' MB'
}

const safeName = (n) => n.replace(/[^\w.\-]+/g, '_').slice(-80) || 'berkas'

// Foto diperkecil (maks. 1600 px, JPEG) agar hemat kuota dan penyimpanan.
async function shrink(file) {
  let bmp
  try {
    bmp = await createImageBitmap(file)
  } catch {
    throw new Error('Format foto ini tidak didukung. Coba foto JPG atau PNG.')
  }
  const r = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * r))
  const h = Math.max(1, Math.round(bmp.height * r))
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close?.()
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82))
  if (!blob) throw new Error('Foto gagal diproses.')
  return blob
}

// Mengembalikan { blob, name, type, size } yang siap diunggah, atau melempar pesan galat.
export async function prepare(file) {
  const type = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : '')

  const vt = videoTypeOf(file)
  if (vt) {
    if (file.size > MAX_VIDEO_BYTES) {
      throw new Error(`Video terlalu besar (${sizeLabel(file.size)}). Maksimal 50 MB. Pilih video yang lebih pendek.`)
    }
    return { blob: file, name: file.name, type: vt, size: file.size }
  }
  if (type === 'application/pdf') {
    if (file.size > MAX_BYTES) throw new Error('PDF terlalu besar. Maksimal 10 MB.')
    return { blob: file, name: file.name, type, size: file.size }
  }
  if (type === 'image/gif') {
    if (file.size > MAX_BYTES) throw new Error('Gambar terlalu besar. Maksimal 10 MB.')
    return { blob: file, name: file.name, type, size: file.size }
  }
  if (isImage(type)) {
    const blob = await shrink(file)
    if (blob.size > MAX_BYTES) throw new Error('Foto terlalu besar. Maksimal 10 MB.')
    return { blob, name: file.name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', size: blob.size }
  }
  throw new Error('Hanya foto, video, atau PDF yang bisa dikirim.')
}

export async function upload(convId, item) {
  const path = `${convId}/${crypto.randomUUID()}-${safeName(item.name)}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, item.blob, {
    contentType: item.type,
    upsert: false,
  })
  if (error) throw error
  return path
}

const cache = new Map()

export async function signedUrl(path) {
  const hit = cache.get(path)
  if (hit && hit.exp > Date.now() + 60_000) return hit.url
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600)
  if (error) throw error
  cache.set(path, { url: data.signedUrl, exp: Date.now() + 3600 * 1000 })
  return data.signedUrl
}

export const isAudio = (t = '') => t.startsWith('audio/')
