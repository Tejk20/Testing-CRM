import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'

export type TableColumn<Row> = {
  id: string
  label: string
  align?: 'left' | 'right'
  render: (row: Row) => ReactNode
  onSort?: () => void
  sortDirection?: 'ascending' | 'descending'
}

type DataTableProps<Row> = {
  caption: string
  rows: readonly Row[]
  columns: readonly TableColumn<Row>[]
  rowKey: (row: Row) => string
}

export function DataTable<Row>({ caption, rows, columns, rowKey }: DataTableProps<Row>) {
  return (
    <div role="region" aria-label={caption} tabIndex={0} className="overflow-x-auto rounded-md border border-line">
      <table className="w-full min-w-[660px] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-line bg-canvas">
          <tr>
            {columns.map((column) => {
              const Icon = column.sortDirection === 'ascending' ? ArrowUp : column.sortDirection === 'descending' ? ArrowDown : ArrowUpDown
              return (
                <th key={column.id} scope="col" aria-sort={column.sortDirection} className={`px-4 py-3 text-xs font-medium text-muted ${column.align === 'right' ? 'text-right' : 'text-left'}`}>
                  {column.onSort ? (
                    <button type="button" onClick={column.onSort} className={`inline-flex items-center gap-1.5 rounded py-1 text-left hover:text-ink ${column.align === 'right' ? 'justify-end' : ''}`}>
                      {column.label}<Icon size={13} aria-hidden="true" />
                    </button>
                  ) : column.label}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={rowKey(row)} className="hover:bg-canvas/60">
              {columns.map((column) => (
                <td key={column.id} className={`whitespace-nowrap px-4 py-3.5 tabular-nums ${column.align === 'right' ? 'text-right' : 'text-left'}`}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
