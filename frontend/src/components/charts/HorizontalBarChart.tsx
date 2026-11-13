type BarDatum = { id: string; label: string; value: number | null }

type HorizontalBarChartProps = {
  label: string
  data: readonly BarDatum[]
  formatValue: (value: number | null) => string
  tone?: 'accent' | 'positive'
  unitLabel?: string
  valueLabel?: string
  chronological?: boolean
}

/** Semantic labels carry the values; decorative bars share one linear scale. */
export function HorizontalBarChart({ label, data, formatValue, tone = 'accent', unitLabel = 'INR', valueLabel = 'Amounts', chronological = false }: HorizontalBarChartProps) {
  const knownValues = data.flatMap((row) => row.value !== null && Number.isFinite(row.value) ? [row.value] : [])
  const minimum = Math.min(0, ...knownValues)
  const maximum = Math.max(0, ...knownValues)
  const range = maximum - minimum || 1
  const zero = (-minimum / range) * 100
  const ordered = chronological ? [...data] : [...data].sort((a, b) => {
    if (a.value === null) return b.value === null ? 0 : 1
    if (b.value === null) return -1
    return b.value - a.value
  })

  return (
    <figure aria-label={label}>
      <ul className="space-y-4">
        {ordered.map((row) => {
          const value = row.value !== null && Number.isFinite(row.value) ? row.value : null
          const width = value === null ? 0 : Math.abs(value) / range * 100
          const left = value !== null && value < 0 ? zero - width : zero
          return (
            <li key={row.id}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3 text-xs">
                <span className="text-ink-soft">{row.label}</span>
                <span className="shrink-0 font-medium text-ink tabular-nums">{formatValue(value)}</span>
              </div>
              <div aria-hidden="true" className="relative h-4 overflow-hidden rounded-sm bg-canvas">
                <div style={{ left: `${left}%`, width: `${width}%` }} className={`absolute inset-y-0 rounded-sm ${tone === 'positive' ? 'bg-positive' : 'bg-accent'}`} />
                {minimum < 0 && <span style={{ left: `${zero}%` }} className="absolute inset-y-0 border-l border-muted/40" />}
              </div>
            </li>
          )
        })}
      </ul>
      <figcaption className="mt-4 text-xs leading-5 text-muted">{valueLabel} in {unitLabel}. Bars share a linear scale within this chart.</figcaption>
    </figure>
  )
}
