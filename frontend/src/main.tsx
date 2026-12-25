import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import 'react-loading-skeleton/dist/skeleton.css'

import App from './App'
import { rememberSignupSource } from './auth/signupSource'
import { initErrorTracking } from './errorTracking'
import './index.css'
import { keepClippedJob } from './lib/clippedJob'
import { keepExtensionKey } from './lib/extensionLink'
import { isDemo } from './mode'
import { watchForMissingFiles } from './staleBuild'

// First, so what the extension sends is never part of an address anything else reads.
keepClippedJob()
keepExtensionKey()
// Crash reports, only when this build has a Sentry DSN; it never delays the first render.
void initErrorTracking()
watchForMissingFiles()
// Before the first render: the router may change the address. The demo has no accounts.
if (!isDemo()) rememberSignupSource()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
