import { colorFor, initials } from '../lib/util'

export default function Avatar({ name, size = 44, seed }) {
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
