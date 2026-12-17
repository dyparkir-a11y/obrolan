const EMOJIS = [
  '😀', '😂', '🥹', '😍', '😎', '🤔', '😅', '😭',
  '🙏', '👍', '👏', '🔥', '❤️', '🎉', '✅', '⚡',
  '🔋', '🛵', '🔧', '👌', '🙌', '😴', '🤝', '💯',
]

export default function EmojiPicker({ onPick }) {
  return (
    <div
      role="group"
      aria-label="Pilih emoji"
      className="bg-white border-t border-line px-3 py-2 grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-0.5"
    >
      {EMOJIS.map((e) => (
        <button
          key={e}
          type="button"
          onClick={() => onPick(e)}
          aria-label={`Sisipkan ${e}`}
          className="h-11 rounded-lg text-2xl leading-none hover:bg-mist"
        >
          {e}
        </button>
      ))}
    </div>
  )
}
