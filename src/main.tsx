import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import './index.css'
import App from './App.tsx'
import { logError } from './logError'

createRoot(document.getElementById('root')!, { onCaughtError: logError, onUncaughtError: logError }).render(
  <StrictMode>
    <App />
    <Toaster position="top-center" richColors toastOptions={{ closeButtonAriaLabel: '닫기' }} />
  </StrictMode>,
)

