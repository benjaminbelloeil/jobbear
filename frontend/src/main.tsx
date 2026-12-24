import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import 'react-loading-skeleton/dist/skeleton.css'

import App from './App'
import { initErrorTracking } from './errorTracking'
import './index.css'
import { watchForMissingFiles } from './staleBuild'

// Crash reports, only when this build has a Sentry DSN; it never delays the first render.
void initErrorTracking()
watchForMissingFiles()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
