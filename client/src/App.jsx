// ============================================================
// client/src/App.jsx — Root component and client-side routing
//
// Wraps the whole app in React Router and renders:
//   - Header (always visible, contains nav + guest button)
//   - The page matching the current URL path
//   - Footer (always visible)
//
// Route map:
//   /            → Home (landing page, redirects to /dashboard if logged in)
//   /login       → Login
//   /signup      → Signup
//   /dashboard   → Dashboard (record / upload + recent activity)
//   /spaces      → Spaces (manage named groups of analyses)
//   /history     → History (full analysis list with filters)
//   /analysis/:id → Analysis (detail view for a single analysis)
//   /settings    → Settings (profile, privacy, password)
//   /record      → NewRecording (full-screen recording studio)
// ============================================================

import { BrowserRouter as Router, Routes, Route } from 'react-router-dom'
import Header from './components/Header'
import Footer from './components/Footer'
import Home from './pages/Home'
import Dashboard from './pages/Dashboard'
import Spaces from './pages/Spaces'
import History from './pages/History'
import Analysis from './pages/Analysis'
import Login from './pages/Login'
import Signup from './pages/Signup'
import Settings from './pages/Settings'
import NewRecording from './pages/NewRecording'
import './App.css'

function App() {
  return (
    <Router>
      <div className="app">
        <Header />
        <main className="main-content">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/spaces" element={<Spaces />} />
            <Route path="/history" element={<History />} />
            <Route path="/analysis/:id" element={<Analysis />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/record" element={<NewRecording />} />
          </Routes>
        </main>
        <Footer />
      </div>
    </Router>
  )
}

export default App
