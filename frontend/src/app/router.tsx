
import { Navigate, Route, Routes } from 'react-router'
import { lazy } from 'react'
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage.tsx'
import { ActionCenter } from '@/features/automation/ActionCenter.tsx'
import { AutomationPage } from '@/features/automation/AutomationPage.tsx'
import { ExcelEmailCampaignPage } from '@/features/automation/ExcelEmailCampaignPage.tsx'
import { AutomationOAuthCallback } from '@/features/automation/OAuthCallback.tsx'
import { MarketingPreparationPage } from '@/features/automation/MarketingPreparationPage.tsx'
import { CrmPage } from '@/features/crm/CrmPage.tsx'
import { DashboardPage } from '@/features/dashboard/DashboardPage.tsx'
import { FinancePage } from '@/features/finance/FinancePage.tsx'
import { OperationsPage } from '@/features/operations/OperationsPage.tsx'
import { ReportsPage } from '@/features/reports/ReportsPage.tsx'
import { SalesPage } from '@/features/sales/SalesPage.tsx'
import { SettingsPage } from '@/features/settings/SettingsPage.tsx'
import { LoginPage } from '@/features/auth/LoginPage.tsx'
import { RegisterPage } from '@/features/auth/RegisterPage.tsx'
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage.tsx'
import { OrganizationOnboardingPage } from '@/features/onboarding/OrganizationOnboardingPage.tsx'
import { WorkspaceSelectionPage } from '@/features/onboarding/WorkspaceSelectionPage.tsx'
import { AppShell } from '@/layouts/AppShell.tsx'
import { AuthLayout } from '@/layouts/AuthLayout.tsx'
import { NotFoundPage } from '@/pages/NotFoundPage.tsx'
import { LiveLoginPage } from '@/features/auth/live/LiveLoginPage.tsx'
import { LiveRegisterPage } from '@/features/auth/live/LiveRegisterPage.tsx'
import { LiveWorkspacePage } from '@/features/auth/live/LiveWorkspacePage.tsx'
import { RequireLiveSession } from '@/features/auth/live/SessionProvider.tsx'
import { RequireModuleAccess } from '@/features/auth/live/RequireModuleAccess.tsx'
import { RecordsPage } from '@/features/records/RecordsPage.tsx'
import { SalesBookingsPage, SalesLeadsPage, SalesWorkspacePage } from '@/features/sales/workspace/SalesWorkspacePage.tsx'
import { SalesLayout } from '@/features/sales/SalesLayout.tsx'
import { DemoWorkflowProvider } from '@/features/sales/workflow/DemoWorkflowProvider.tsx'
import { AccountsQueuePage } from '@/features/finance/AccountsQueuePage.tsx'
import { CustomerDetailPage } from '@/features/records/CustomerDetailPage.tsx'
import { LiveRoleWorkspacePage } from '@/features/auth/live/LiveRoleWorkspacePage.tsx'
import { LiveAccessPage } from '@/features/auth/live/LiveAccessPage.tsx'
import '@/styles/workspaces.css'

const BookingCreatePage = lazy(() => import('@/features/sales/workspace/BookingCreatePage.tsx').then((module) => ({ default: module.BookingCreatePage })))
const ProspectDetailPage = lazy(() => import('@/features/sales/prospects/ProspectDetailPage.tsx').then((module) => ({ default: module.ProspectDetailPage })))
const ConversionPage = lazy(() => import('@/features/sales/prospects/ConversionPage.tsx').then((module) => ({ default: module.ConversionPage })))
const SalesCustomerPage = lazy(() => import('@/features/sales/prospects/SalesCustomerPage.tsx').then((module) => ({ default: module.SalesCustomerPage })))

export function AppRoutes() {
  return (
    <Routes>
      <Route path="automation/oauth/callback" element={<AutomationOAuthCallback />} />
      {/* Django authentication */}
      <Route path="connect" element={<AuthLayout live />}>
        <Route
          index
          element={<Navigate to="/connect/login" replace />}
        />
        <Route path="login" element={<LiveLoginPage />} />
        <Route path="register" element={<LiveRegisterPage />} />
      </Route>

      {/* Protected live application */}
      <Route element={<RequireLiveSession />}>
        <Route path="live" element={<DemoWorkflowProvider><AppShell /></DemoWorkflowProvider>}>
          <Route
            index
            element={<Navigate to="/live/dashboard" replace />}
          />
          <Route path="access" element={<LiveAccessPage />} />
          <Route path="excel-email-campaign" element={<ExcelEmailCampaignPage />} />
          <Route path="marketing-performance" element={<MarketingPreparationPage />} />

          <Route
            path="dashboard"
            element={<LiveWorkspacePage />}
          />

          <Route
            path="crm"
            element={
              <RequireModuleAccess module="/crm">
                <RecordsPage
                  key="customers"
                  kind="customers"
                />
              </RequireModuleAccess>
            }
          />

          <Route path="crm/:customerId" element={<RequireModuleAccess module="/crm"><CustomerDetailPage /></RequireModuleAccess>} />
          <Route path="sales" element={<RequireModuleAccess module="/sales"><SalesLayout /></RequireModuleAccess>}>
            <Route index element={<SalesWorkspacePage />} />
            <Route path="leads" element={<RequireModuleAccess module="/sales" permission={{ resource: 'leads', action: 'read' }}><SalesLeadsPage /></RequireModuleAccess>} />
            <Route path="prospects" element={<RequireModuleAccess module="/sales" permission={{ resource: 'leads', action: 'read' }}><SalesLeadsPage /></RequireModuleAccess>} />
            <Route path="prospects/:prospectId" element={<RequireModuleAccess module="/sales" permission={{ resource: 'leads', action: 'read' }}><ProspectDetailPage /></RequireModuleAccess>} />
            <Route path="prospects/:prospectId/convert" element={<RequireModuleAccess module="/sales" permission={{ resource: 'leads', action: 'read' }}><ConversionPage /></RequireModuleAccess>} />
            <Route path="bookings" element={<SalesBookingsPage />} />
            <Route path="bookings/new" element={<BookingCreatePage />} />
            <Route path="customers" element={<RequireModuleAccess module="/crm"><RecordsPage kind="customers" customerBase="/live/sales/customers" /></RequireModuleAccess>} />
            <Route path="customers/:customerId" element={<RequireModuleAccess module="/crm"><SalesCustomerPage /></RequireModuleAccess>} />
          </Route>

          <Route
            path="finance"
            element={
              <RequireModuleAccess module="/finance">
                <AccountsQueuePage />
              </RequireModuleAccess>
            }
          />

          <Route
            path="operations"
            element={
              <RequireModuleAccess module="/operations">
                <LiveRoleWorkspacePage kind="operations" />
              </RequireModuleAccess>
            }
          />

          <Route
            path="analytics"
            element={
              <RequireModuleAccess module="/analytics">
                <div className="space-y-6"><ActionCenter collapsible section="analytics" /><AnalyticsPage /></div>
              </RequireModuleAccess>
            }
          />

          <Route
            path="reports"
            element={
              <RequireModuleAccess module="/reports">
                <div className="space-y-6"><ActionCenter collapsible section="reports" /><ReportsPage /></div>
              </RequireModuleAccess>
            }
          />

          <Route
            path="automation"
            element={
              <RequireModuleAccess module="/automation">
                <AutomationPage />
              </RequireModuleAccess>
            }
          />

          <Route
            path="settings"
            element={
              <RequireModuleAccess module="/settings">
                <LiveRoleWorkspacePage kind="administration" />
              </RequireModuleAccess>
            }
          />

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      {/* Existing demo authentication */}
      <Route element={<AuthLayout />}>
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route
          path="forgot-password"
          element={<ForgotPasswordPage />}
        />
        <Route
          path="onboarding"
          element={<OrganizationOnboardingPage />}
        />
        <Route
          path="workspaces"
          element={<WorkspaceSelectionPage />}
        />
      </Route>

      {/* Existing demo application */}
      <Route element={<AppShell />}>
        <Route
          index
          element={<Navigate to="/connect/login" replace />}
        />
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
