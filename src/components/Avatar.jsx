import { useEffect, useState } from 'react'
import { colorFor, initials } from '../lib/util'
import { avatarUrl } from '../lib/avatar'

// `photo` = path foto profil (opsional). Bila gagal dimuat, tampil inisial.
export default function Avatar({ name, size = 44, seed, photo }) {
  const [bad, setBad] = useState(false)
  useEffect(() => setBad(false), [photo])
  const src = photo && !bad ? avatarUrl(photo) : null
  if (src) {
    return (
      <img
        src={src} alt="" aria-hidden="true" onError={() => setBad(true)}
        className="shrink-0 rounded-full object-cover bg-mist select-none"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <div
      className="shrink-0 rounded-full grid place-items-center text-white font-semibold select-none"
      style={{ width: size, height: size, background: colorFor(seed || name), fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {initials(name)}
    </div>
  )
}
