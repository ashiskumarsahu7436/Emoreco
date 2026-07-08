// ============================================================
// client/src/main.jsx — React application entry point
//
// Bootstraps the React app into the #root div.
// Also handles the initial theme decision before any component
// renders, to avoid a flash of the wrong theme on page load.
// ============================================================

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import './light-theme.css'

// Apply the correct theme immediately (before first paint).
// Rules:
//   - If the user is NOT logged in → always dark (landing/auth pages are dark-only)
//   - If the user IS logged in → use their saved preference, defaulting to dark
const token = localStorage.getItem('token')
const saved = localStorage.getItem('theme')
// Only apply saved theme preference when the user is logged in.
// Landing, login, and signup pages are always dark.
document.documentElement.setAttribute('data-theme', (token && saved === 'light') ? 'light' : 'dark')

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
