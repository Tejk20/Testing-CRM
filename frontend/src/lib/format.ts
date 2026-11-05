export function formatCurrency(value: number | null, currency = 'INR', decimals = 0): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)
}

export function formatNumber(value: number | null): string {
  return value === null || !Number.isFinite(value)
    ? '—'
    : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(value)
}

/** Input is percentage points: 9.6 means 9.6%, not 960%. */
export function formatPercent(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : `${value.toFixed(1)}%`
}
