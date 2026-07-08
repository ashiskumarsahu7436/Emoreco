// ============================================================
// client/src/components/Header.jsx — Top navigation bar
//
// Renders:
//   - EMORECO logo (links to /)
//   - Nav links: Dashboard, Spaces, History (active state driven by URL)
//   - Auth area: Sign In + Get Started (logged out) OR theme toggle +
//     avatar (logged in)
//   - Guest button: shown only to unauthenticated visitors, placed
//     just below the header so the nav bar itself is unchanged
// ============================================================

import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useState, useEffect } from 'react'
import { AudioWaveform, Sun, Moon, Zap } from 'lucide-react'
import axios from 'axios'
import './Header.css'

function Header() {
  const navigate = useNavigate()
  const location = useLocation()

  // Whether the user is currently logged in (checked on every route change)
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  // Two-letter initials shown in the avatar circle when logged in
  const [userInitials, setUserInitials] = useState('JD')
  // Current theme: true = dark, false = light. Reads from localStorage on load.
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('theme')
    return saved ? saved === 'dark' : true
  })
  // Tracks whether the guest account creation API call is in-flight
  const [guestLoading, setGuestLoading] = useState(false)

  // Apply the selected theme to the <html> element whenever it changes.
  // Unauthenticated pages are always dark — theme toggle is only available
  // after login.
  useEffect(() => {
    if (isLoggedIn) {
      document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light')
      localStorage.setItem('theme', isDark ? 'dark' : 'light')
    } else {
      document.documentElement.setAttribute('data-theme', 'dark')
    }
  }, [isDark, isLoggedIn])

  // Re-check login state on every navigation.
  // This keeps the header in sync when the user logs in or out
  // without needing a global auth context.
  useEffect(() => {
    const token = localStorage.getItem('token')
    setIsLoggedIn(!!token)
    if (token) {
      // Build initials from the stored user name (e.g. "John Doe" → "JD")
      const u = JSON.parse(localStorage.getItem('user') || '{}')
      if (u.name) {
        const initials = u.name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)
        setUserInitials(initials)
      }
    }
  }, [location])

  // Called when the visitor clicks "Try as Guest".
  // Creates a temporary account on the server, stores the JWT, and
  // navigates to the dashboard. A page reload is used to re-initialise
  // all components that read auth state from localStorage.
  const handleGuestLogin = async () => {
    setGuestLoading(true)
    try {
      const response = await axios.post('/api/auth/guest')
      localStorage.setItem('token', response.data.token)
      localStorage.setItem('user', JSON.stringify(response.data.user))
      navigate('/dashboard')
      window.location.reload()
    } catch (err) {
      console.error('Guest login failed:', err)
      setGuestLoading(false)
    }
  }

  return (
    <>
      <header className="header">
        {/* Brand logo — always links back to the landing page */}
        <Link to="/" className="logo">
          <span className="logo-icon">
            <AudioWaveform size={20} color="white" strokeWidth={2} />
          </span>
          EMORECO
        </Link>

        {/* Main navigation links — each gets an "active" class when its path matches */}
        <nav className="nav-links">
          <Link to="/dashboard" className={location.pathname === '/dashboard' ? 'active' : ''}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
              <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
            </svg>
            Dashboard
          </Link>
          <Link to="/spaces" className={location.pathname === '/spaces' ? 'active' : ''}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 7a2 2 0 012-2h3.586a1 1 0 01.707.293L10.414 6.5A1 1 0 0011.121 6.793H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/>
            </svg>
            Spaces
          </Link>
          <Link to="/history" className={location.pathname === '/history' ? 'active' : ''}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/>
            </svg>
            History
          </Link>
        </nav>

        {/* Right side: theme toggle + avatar when logged in, auth buttons when logged out */}
        <div className="auth-buttons">
          {isLoggedIn ? (
            <div className="header-user-area">
              <button
                className="header-theme-btn"
                aria-label="Toggle theme"
                onClick={() => setIsDark(v => !v)}
                title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              >
                {isDark ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              {/* Avatar circle links to Settings; shows the user's initials */}
              <Link to="/settings" className={`header-avatar ${location.pathname === '/settings' ? 'active' : ''}`} title="Settings">
                {userInitials}
              </Link>
            </div>
          ) : (
            <>
              <Link to="/login">
                <button className="btn sign-in-btn">Sign In</button>
              </Link>
              <Link to="/signup">
                <button className="btn get-started-btn">Get Started</button>
              </Link>
            </>
          )}
        </div>
      </header>

      {/* Guest button — only shown to unauthenticated visitors */}
      {!isLoggedIn && (
        <div className="guest-btn-wrap">
          <button
            className="guest-bar-btn"
            onClick={handleGuestLogin}
            disabled={guestLoading}
          >
            <Zap size={13} className="guest-bar-icon" />
            {guestLoading ? 'Creating session…' : 'Try as Guest — instant access, no sign‑up'}
          </button>
        </div>
      )}
    </>
  )
}

export default Header
