import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Build marker: bump to bust immutable asset cache after a bad deploy.
export const BUILD_ID = "2026-12-13-fix2"
console.info("Vidoza Web build", BUILD_ID)
