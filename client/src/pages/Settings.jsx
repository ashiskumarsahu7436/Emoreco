// ============================================================
// client/src/pages/Settings.jsx — User settings page
//
// Tabs:
//   Profile  — display name, email (read-only), avatar
//   Privacy  — change password
//   Analysis Defaults, Notifications, Billing — "coming soon" stubs
//
// Known limitations (listed, not fixed):
//   - handleSave only updates localStorage; it does NOT call an API.
//   - handleDeleteAccount only clears localStorage; it does NOT call an API.
//   - Avatar "Change" and "Remove" buttons have no handlers.
// ============================================================

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import {
  User,
  Mail,
  Lock,
  Shield,
  Bell,
  CreditCard,
  Activity,
  LogOut,
  Trash2,
  Check,
  Eye,
  EyeOff,
  AlertTriangle,
} from 'lucide-react'
import './Settings.css'

// Tab definitions — each has an id, label, and lucide icon component
const TABS = [
  { id: 'profile',   label: 'Profile',           icon: User },
  { id: 'privacy',   label: 'Privacy & Security', icon: Shield },
  { id: 'analysis',  label: 'Analysis Defaults',  icon: Activity },
  { id: 'notifs',    label: 'Notifications',       icon: Bell },
  { id: 'billing',   label: 'Billing',             icon: CreditCard },
]

function Settings() {
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState('profile')

  // Profile form
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [profileSaved, setProfileSaved] = useState(false) // brief success flash

  // Password change form
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showCurrentPw, setShowCurrentPw] = useState(false)
  const [showNewPw, setShowNewPw] = useState(false)
  const [showConfirmPw, setShowConfirmPw] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [passwordSaved, setPasswordSaved] = useState(false) // brief success flash

  // Load stored user data into the profile form on mount
  useEffect(() => {
    const token = localStorage.getItem('token')
    if (!token) { navigate('/login'); return }
    const user = JSON.parse(localStorage.getItem('user') || '{}')
    setName(user.name || '')
    setEmail(user.email || '')
  }, [navigate])

  // Returns the user's two-letter initials for the avatar circle
  const getInitials = (fullName) => {
    if (!fullName) return '?'
    return fullName.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)
  }

  // Saves the profile changes.
  // NOTE: currently only updates localStorage — no API call is made.
  // The server user record is not updated.
  const handleSave = () => {
    const user = JSON.parse(localStorage.getItem('user') || '{}')
    localStorage.setItem('user', JSON.stringify({ ...user, name }))
    setProfileSaved(true)
    setTimeout(() => setProfileSaved(false), 2500)
  }

  // Changes the user's password via the /api/auth/change-password endpoint.
  // Validates client-side before hitting the server.
  const handleChangePassword = async (e) => {
    e.preventDefault()
    setPasswordError('')
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match')
      return
    }
    try {
      const token = localStorage.getItem('token')
      await axios.post('/api/auth/change-password', {
        currentPassword,
        newPassword,
      }, { headers: { Authorization: `Bearer ${token}` } })
      // Clear the form fields after a successful change
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordSaved(true)
      setTimeout(() => setPasswordSaved(false), 2500)
    } catch (err) {
      setPasswordError(err.response?.data?.error || 'Failed to change password')
    }
  }

  // Logs the user out by clearing localStorage and redirecting to login
  const handleLogout = () => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    navigate('/login')
    window.location.reload()
  }

  // Clears local auth state and redirects.
  // NOTE: does NOT call an API to delete the account from the database.
  const handleDeleteAccount = async () => {
    if (!confirm('Are you sure you want to delete your account? This action cannot be undone.')) return
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    navigate('/')
    window.location.reload()
  }

  return (
    <div className="settings-page">
      <div className="settings-outer">

        {/* ── Header ── */}
        <div className="settings-header">
          <h1>Settings</h1>
          <p>Manage your account and preferences.</p>
        </div>

        <div className="settings-layout">

          {/* ── Left: Tab navigation ── */}
          <nav className="settings-nav">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={`settings-nav-item ${activeTab === id ? 'active' : ''}`}
                onClick={() => setActiveTab(id)}
              >
                <Icon size={15} />
                {label}
              </button>
            ))}

            {/* Danger-zone actions at the bottom of the nav */}
            <div className="settings-nav-divider" />
            <button className="settings-nav-item logout" onClick={handleLogout}>
              <LogOut size={15} />
              Sign Out
            </button>
          </nav>

          {/* ── Right: Active tab content ── */}
          <div className="settings-content">

            {/* ── Profile tab ── */}
            {activeTab === 'profile' && (
              <div className="settings-panel">
                <div className="settings-panel-header">
                  <h2>Profile</h2>
                  <p>Update your display name and avatar.</p>
                </div>

                {/* Avatar section — Change/Remove buttons are UI placeholders only */}
                <div className="profile-avatar-section">
                  <div className="profile-avatar-circle">{getInitials(name)}</div>
                  <div className="profile-avatar-actions">
                    <button className="avatar-btn">Change</button>
                    <button className="avatar-btn danger">Remove</button>
                  </div>
                </div>

                <div className="profile-form">
                  {/* Display name — editable */}
                  <div className="form-field">
                    <label>Display Name</label>
                    <div className="field-input-wrap">
                      <User className="field-ico" size={14} />
                      <input
                        type="text"
                        value={name}
                        onChange={e => setName(e.target.value)}
                        placeholder="Your full name"
                      />
                    </div>
                  </div>

                  {/* Email — read-only; changing email is not yet supported */}
                  <div className="form-field">
                    <label>Email Address</label>
                    <div className="field-input-wrap">
                      <Mail className="field-ico" size={14} />
                      <input type="email" value={email} readOnly className="readonly" />
                    </div>
                    <p className="field-hint">Email cannot be changed after registration.</p>
                  </div>

                  <div className="profile-form-actions">
                    <button
                      className={`save-btn ${profileSaved ? 'saved' : ''}`}
                      onClick={handleSave}
                    >
                      {profileSaved ? <><Check size={14} /> Saved</> : 'Save Changes'}
                    </button>
                  </div>
                </div>

                {/* Danger zone */}
                <div className="danger-zone">
                  <div className="danger-zone-header">
                    <AlertTriangle size={15} color="#ef4444" />
                    <h3>Danger Zone</h3>
                  </div>
                  <p className="danger-zone-desc">
                    Deleting your account is permanent and cannot be undone. All analyses and spaces will be lost.
                  </p>
                  <button className="delete-account-btn" onClick={handleDeleteAccount}>
                    <Trash2 size={14} /> Delete Account
                  </button>
                </div>
              </div>
            )}

            {/* ── Privacy & Security tab ── */}
            {activeTab === 'privacy' && (
              <div className="settings-panel">
                <div className="settings-panel-header">
                  <h2>Privacy &amp; Security</h2>
                  <p>Change your password or review security settings.</p>
                </div>

                <form className="password-form" onSubmit={handleChangePassword}>
                  <h3 className="pw-section-title">Change Password</h3>

                  {/* Current password */}
                  <div className="form-field">
                    <label>Current Password</label>
                    <div className="field-input-wrap">
                      <Lock className="field-ico" size={14} />
                      <input
                        type={showCurrentPw ? 'text' : 'password'}
                        value={currentPassword}
                        onChange={e => setCurrentPassword(e.target.value)}
                        placeholder="Enter current password"
                        required
                        className="with-eye"
                      />
                      <button type="button" className="eye-toggle" onClick={() => setShowCurrentPw(v => !v)}>
                        {showCurrentPw ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>

                  {/* New password */}
                  <div className="form-field">
                    <label>New Password</label>
                    <div className="field-input-wrap">
                      <Lock className="field-ico" size={14} />
                      <input
                        type={showNewPw ? 'text' : 'password'}
                        value={newPassword}
                        onChange={e => setNewPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        required
                        className="with-eye"
                      />
                      <button type="button" className="eye-toggle" onClick={() => setShowNewPw(v => !v)}>
                        {showNewPw ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>

                  {/* Confirm new password */}
                  <div className="form-field">
                    <label>Confirm New Password</label>
                    <div className="field-input-wrap">
                      <Lock className="field-ico" size={14} />
                      <input
                        type={showConfirmPw ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={e => setConfirmPassword(e.target.value)}
                        placeholder="Repeat new password"
                        required
                        className="with-eye"
                      />
                      <button type="button" className="eye-toggle" onClick={() => setShowConfirmPw(v => !v)}>
                        {showConfirmPw ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>

                  {/* Validation error from client-side check or server response */}
                  {passwordError && <div className="pw-error">{passwordError}</div>}

                  <div className="profile-form-actions">
                    <button type="submit" className={`save-btn ${passwordSaved ? 'saved' : ''}`}>
                      {passwordSaved ? <><Check size={14} /> Updated</> : 'Update Password'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ── Coming-soon stubs ── */}
            {['analysis', 'notifs', 'billing'].includes(activeTab) && (
              <div className="settings-panel settings-coming-soon">
                <div className="coming-soon-icon">
                  {activeTab === 'analysis' && <Activity size={32} color="#3f3f46" />}
                  {activeTab === 'notifs'   && <Bell size={32} color="#3f3f46" />}
                  {activeTab === 'billing'  && <CreditCard size={32} color="#3f3f46" />}
                </div>
                <h2>Coming Soon</h2>
                <p>This section is under construction.</p>
              </div>
            )}

          </div>
        </div>
      </div>
    </div>
  )
}

export default Settings
