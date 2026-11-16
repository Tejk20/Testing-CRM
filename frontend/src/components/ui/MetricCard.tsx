type MetricCardProps = {
  label: string
  value: string
  description: string
}

export function MetricCard({ label, value, description }: MetricCardProps) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-paper p-5">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-3">
        <span className="block break-words text-2xl font-semibold tracking-tight text-ink tabular-nums">{value}</span>
        <span className="mt-2 block text-xs leading-5 text-muted">{description}</span>
      </dd>
    </div>
  )
}
