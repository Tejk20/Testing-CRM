import { BrowserRouter } from 'react-router'
import { AppRoutes } from '@/app/router.tsx'
import { SessionProvider } from '@/features/auth/live/SessionProvider.tsx'

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider><AppRoutes /></SessionProvider>
    </BrowserRouter>
  )
}
