// ============================================================
// server/routes/auth.js — Authentication routes
//
// POST /api/auth/signup         — create a new account
// POST /api/auth/login          — sign in with email + password
// POST /api/auth/change-password — update password (requires token)
// POST /api/auth/guest          — one-click temporary guest session
// ============================================================

import express from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { v4 as uuidv4 } from 'uuid'
import { getOne, run } from '../config/database.js'

const router = express.Router()

// ── POST /signup ────────────────────────────────────────────
// Validates input, hashes the password with bcrypt (cost 10),
// inserts the new user row, and returns a JWT + user object.
router.post('/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'All fields are required' })
    }

    // Prevent duplicate accounts for the same email address
    const existingUser = await getOne('SELECT * FROM users WHERE email = $1', [email])
    if (existingUser) {
      return res.status(400).json({ error: 'Email already registered' })
    }

    // Hash the password — we never store plain text
    const hashedPassword = await bcrypt.hash(password, 10)
    const result = await run(
      'INSERT INTO users (name, email, password) VALUES ($1, $2, $3)',
      [name, email, hashedPassword]
    )

    // Issue a 30-day JWT so the user stays logged in across sessions
    const token = jwt.sign(
      { userId: result.lastInsertRowid, email },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    )

    res.json({
      token,
      user: { id: result.lastInsertRowid, name, email }
    })
  } catch (err) {
    console.error('Signup error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── POST /login ─────────────────────────────────────────────
// Looks up the user by email, compares the submitted password
// against the stored bcrypt hash, and returns a JWT on success.
// We return the same generic error for both "no user" and "wrong
// password" to avoid leaking which emails are registered.
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' })
    }

    const user = await getOne('SELECT * FROM users WHERE email = $1', [email])
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' })
    }

    // Compare submitted password with the stored hash
    const validPassword = await bcrypt.compare(password, user.password)
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid credentials' })
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    )

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email }
    })
  } catch (err) {
    console.error('Login error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── POST /change-password ───────────────────────────────────
// Requires a valid JWT in the Authorization header (not the
// standard authenticateToken middleware because this route does
// its own token verification inline).
// Validates the current password, then replaces it with the new
// bcrypt hash. Minimum length of 8 characters is enforced.
router.post('/change-password', async (req, res) => {
  try {
    // Manually extract and verify the token for this route
    const authHeader = req.headers['authorization']
    const token = authHeader && authHeader.split(' ')[1]
    if (!token) return res.status(401).json({ error: 'Access token required' })

    let payload
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET)
    } catch {
      return res.status(403).json({ error: 'Invalid or expired token' })
    }

    const { currentPassword, newPassword } = req.body
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Both current and new password are required' })
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' })
    }

    const user = await getOne('SELECT * FROM users WHERE id = $1', [payload.userId])
    if (!user) return res.status(404).json({ error: 'User not found' })

    // Verify the user knows their current password before allowing the change
    const valid = await bcrypt.compare(currentPassword, user.password)
    if (!valid) return res.status(401).json({ error: 'Current password is incorrect' })

    const hashed = await bcrypt.hash(newPassword, 10)
    await run('UPDATE users SET password = $1 WHERE id = $2', [hashed, payload.userId])

    res.json({ message: 'Password updated successfully' })
  } catch (err) {
    console.error('Change password error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── POST /guest ─────────────────────────────────────────────
// Creates a throwaway account with machine-generated credentials.
// No input is required from the user — the button click is enough.
//
// How it works:
//   - A unique email like guest_a1b2c3d4@emoreco.guest is generated
//   - A random UUID is used as the password (never exposed or usable for login)
//   - The account is marked is_guest=true and expires_at = 30 days from now
//   - On every server start, initDb() deletes all expired guest rows (CASCADE)
// ---------------------------------------------------------------------------
router.post('/guest', async (req, res) => {
  try {
    // Build unique, non-guessable guest credentials
    const uid          = uuidv4().replace(/-/g, '').slice(0, 16)
    const name         = 'Guest User'
    const email        = `guest_${uid}@emoreco.guest`
    const password     = uuidv4() // random — never exposed or used for login
    const hashedPwd    = await bcrypt.hash(password, 10)
    const expiresAt    = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days from now

    const result = await run(
      `INSERT INTO users (name, email, password, is_guest, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [name, email, hashedPwd, true, expiresAt]
    )

    // The guest JWT carries isGuest: true so the frontend can show a
    // "you're in guest mode" banner if needed
    const token = jwt.sign(
      { userId: result.lastInsertRowid, email, isGuest: true },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    )

    res.json({
      token,
      user: { id: result.lastInsertRowid, name, email, isGuest: true }
    })
  } catch (err) {
    console.error('Guest account creation error:', err)
    res.status(500).json({ error: 'Could not create guest session' })
  }
})

export default router
