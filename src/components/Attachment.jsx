import { useEffect, useState } from 'react'
import { signedUrl, isImage, isAudio, isVideo, sizeLabel } from '../lib/attach'
import VoiceNote from './VoiceNote'

export default function Attachment(props) {
  return isAudio(props.m.attachment_type) ? <VoiceNote m={props.m} mine={props.mine} /> : <FileAttachment {...props} />
}

function FileAttachment({ m, mine, onOpen }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let on = true
    signedUrl(m.attachment_path).then((u) => on && setUrl(u)).catch(() => on && setFailed(true))
    return () => { on = false }
  }, [m.attachment_path])

  if (isVideo(m.attachment_type)) {
    return (
      <div className="w-[240px] max-w-full overflow-hidden rounded-xl bg-black">
        {url ? (
          <video
            src={url + '#t=0.1'} controls playsInline preload="metadata"
            aria-label={m.attachment_name || 'Video'} className="block w-full max-h-80"
          />
        ) : (
          <span className="grid h-[135px] place-items-center text-xs text-white/70">
            {failed ? 'Video tidak bisa dimuat' : 'Memuat…'}
          </span>
        )}
      </div>
    )
  }

  if (isImage(m.attachment_type)) {
    return (
      <button
        type="button"
        onClick={() => url && onOpen(url)}
        aria-label="Buka foto"
        className="block w-[240px] max-w-full min-h-[120px] overflow-hidden rounded-xl bg-black/10"
      >
        {url ? (
          <img src={url} alt={m.attachment_name || 'Foto'} loading="lazy" className="block w-full h-auto max-h-80 object-cover" />
        ) : (
          <span className="grid h-[120px] place-items-center text-xs opacity-70">
            {failed ? 'Foto tidak bisa dimuat' : 'Memuat…'}
          </span>
        )}
      </button>
    )
  }

  return (
    <a
      href={url || undefined}
      target="_blank"
      rel="noopener noreferrer"
      aria-disabled={!url}
      className={`flex min-w-[220px] items-center gap-3 rounded-xl px-3 py-2.5 ${mine ? 'bg-white/15' : 'bg-mist'}`}
    >
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg text-xs font-bold ${mine ? 'bg-white text-sea' : 'bg-sea text-white'}`}>PDF</span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{m.attachment_name}</span>
        <span className={`block text-xs ${mine ? 'text-white/70' : 'text-ink/60'}`}>
          {failed ? 'Tidak bisa dibuka' : `${sizeLabel(m.attachment_size)} · ketuk untuk membuka`}
        </span>
      </span>
    </a>
  )
}
