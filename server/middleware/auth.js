// ============================================================
// server/middleware/auth.js — JWT authentication middleware
//
// Every protected route calls authenticateToken before its
// own handler runs. It reads the Bearer token from the
// Authorization header, verifies it with JWT_SECRET, and
// attaches the decoded payload to req.user so handlers can
// access req.user.userId without re-checking the token.
//
// Returns 401 if no token is provided.
// Returns 403 if the token is invalid or expired.
// ============================================================

import jwt from 'jsonwebtoken'

export const authenticateToken = (req, res, next) => {
  // Expect the header to be: Authorization: Bearer <token>
  const authHeader = req.headers['authorization']
  const token = authHeader && authHeader.split(' ')[1]

  // No token at all — request is unauthenticated
  if (!token) {
    return res.status(401).json({ error: 'Access token required' })
  }

  try {
    // Verify signature and expiry; throws if either check fails
    const user = jwt.verify(token, process.env.JWT_SECRET)
    req.user = user  // make { userId, email, isGuest } available downstream
    next()
  } catch (err) {
    // Token is malformed, signed with a different secret, or expired
    return res.status(403).json({ error: 'Invalid or expired token' })
  }
}
