import { moduleRoutes } from '../config/routes.ts'

export function navigationContext(pathname: string, search = '') {
  const path = pathname.replace(/^\/live(?=\/|$)/, '')
  if (path === '/excel-email-campaign') return { title: 'Excel email campaign', parent: null }
  const module = moduleRoutes.find((route) => path === route.path || path.startsWith(route.path + '/'))
  if (!module) return { title: 'Organization access', parent: null }
  const parent = { label: module.path === '/finance' ? 'Accounts' : module.label, to: '/live' + module.path }
  if (path.startsWith('/sales/prospects')) return { title: path.endsWith('/convert') ? 'Customer conversion' : path === '/sales/prospects' ? 'Prospect Master' : 'Prospect details', parent }
  if (path === '/sales/leads') return { title: 'Prospect Master', parent }
  if (path.startsWith('/sales/bookings')) return { title: path.endsWith('/new') ? 'Create booking' : 'Bookings & payments', parent }
  if (path.startsWith('/sales/customers')) return { title: path === '/sales/customers' ? 'Customers' : 'Customer details', parent }
  if (path.startsWith('/crm/')) return { title: 'Customer details', parent: { label: 'Customers', to: '/live/crm' } }
  if (path === '/finance') {
    const view = new URLSearchParams(search).get('view')
    return { title: view === 'invoices' ? 'Invoices' : view === 'receivables' ? 'Receivables & history' : 'Payment reviews', parent }
  }
  return { title: parent.label, parent: null }
}
