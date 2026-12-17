import { supabase } from './supabase'

export const AVATAR_BUCKET = 'avatars'

export function avatarUrl(path) {
  if (!path) return null
  return supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl
}

// Potong persegi dari tengah, perkecil ke 320 px, simpan sebagai JPEG.
export async function squareJpeg(file) {
  if (!file.type.startsWith('image/')) throw new Error('Pilih file gambar (JPG atau PNG).')
  let bmp
  try { bmp = await createImageBitmap(file) } catch { throw new Error('Format foto ini tidak didukung. Coba JPG atau PNG.') }
  const side = Math.min(bmp.width, bmp.height)
  const sx = (bmp.width - side) / 2, sy = (bmp.height - side) / 2
  const out = Math.min(320, side)
  const c = document.createElement('canvas')
  c.width = c.height = out
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out, out)
  ctx.drawImage(bmp, sx, sy, side, side, 0, 0, out, out)
  bmp.close?.()
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))
  if (!blob) throw new Error('Foto gagal diproses.')
  return blob
}

// Unggah foto baru; mengembalikan path-nya. Foto lama dihapus oleh pemanggil setelah profil tersimpan.
export async function uploadAvatar(me, blob) {
  const path = `${me}/${Date.now()}.jpg`
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}

export const removeAvatar = (path) => path && supabase.storage.from(AVATAR_BUCKET).remove([path])
