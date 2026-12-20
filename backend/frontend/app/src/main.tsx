import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// The owner's analytics dashboard is its own bundle: users never download it, and it never
// mounts the app's sign-in, install prompt or menus.
const isAnalytics = /^\/analystics\/?$/.test(window.location.pathname)
const AnalyticsApp = lazy(() => import('./analytics/AnalyticsApp'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isAnalytics ? (
      <Suspense fallback={null}>
        <AnalyticsApp />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
