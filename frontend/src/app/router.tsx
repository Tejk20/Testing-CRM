import { Navigate, Route, Routes } from 'react-router'
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage.tsx'
import { AutomationPage } from '@/features/automation/AutomationPage.tsx'
import { CrmPage } from '@/features/crm/CrmPage.tsx'
import { DashboardPage } from '@/features/dashboard/DashboardPage.tsx'
import { FinancePage } from '@/features/finance/FinancePage.tsx'
import { OperationsPage } from '@/features/operations/OperationsPage.tsx'
import { ReportsPage } from '@/features/reports/ReportsPage.tsx'
import { SalesPage } from '@/features/sales/SalesPage.tsx'
import { SettingsPage } from '@/features/settings/SettingsPage.tsx'
import { AppShell } from '@/layouts/AppShell.tsx'
import { NotFoundPage } from '@/pages/NotFoundPage.tsx'

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="crm" element={<CrmPage />} />
        <Route path="sales" element={<SalesPage />} />
        <Route path="finance" element={<FinancePage />} />
        <Route path="operations" element={<OperationsPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="automation" element={<AutomationPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
