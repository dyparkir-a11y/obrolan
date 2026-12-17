import { useEffect } from 'react'

export default function Lightbox({ url, onClose }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  return (
    <div role="dialog" aria-label="Foto" onClick={onClose} className="fixed inset-0 z-40 grid place-items-center bg-ink/95 p-4">
      <button
        onClick={onClose}
        className="absolute right-3 top-3 min-h-11 rounded-full bg-white px-4 text-sm font-semibold text-ink"
        style={{ top: 'max(env(safe-area-inset-top), 0.75rem)' }}
      >
        Tutup
      </button>
      <img src={url} alt="Foto" onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-lg object-contain" />
    </div>
  )
}
