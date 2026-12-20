import { useState } from 'react'
import { formatInches, parseInches } from '../lib/inches'

interface Props {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  live?: boolean
}

export function InchField({ label, value, onChange, min, max, live = false }: Props) {
  const formatted = formatInches(value, { suffix: false })
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? formatted

  const commit = () => {
    const parsed = parseInches(text)
    setDraft(null)
    if (parsed == null) return
    let next = parsed
    if (min != null) next = Math.max(min, next)
    if (max != null) next = Math.min(max, next)
    onChange(next)
  }

  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={text}
        inputMode="decimal"
        onChange={(e) => {
          const nextText = e.target.value
          setDraft(nextText)
          if (!live) return
          const parsed = parseInches(nextText)
          if (parsed == null) return
          let next = parsed
          if (min != null) next = Math.max(min, next)
          if (max != null) next = Math.min(max, next)
          onChange(next)
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
    </label>
  )
}
