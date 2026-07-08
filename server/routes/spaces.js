// ============================================================
// server/routes/spaces.js — Space CRUD
//
// Spaces are named containers that group related analyses
// together (e.g., "Team Meetings", "Client A").
//
// GET    /api/spaces      — list all spaces with their analysis count
// POST   /api/spaces      — create a new space
// DELETE /api/spaces/:id  — delete a space (analyses are SET NULL, not deleted)
//
// All routes require a valid JWT (authenticateToken middleware).
// ============================================================

import express from 'express'
import { authenticateToken } from '../middleware/auth.js'
import { getOne, getAll, run } from '../config/database.js'

const router = express.Router()

// ── GET / ────────────────────────────────────────────────────
// Returns all spaces for the logged-in user with a COUNT of how
// many analyses belong to each space. Newest spaces appear first.
router.get('/', authenticateToken, async (req, res) => {
  try {
    const spaces = await getAll(`
      SELECT s.*, COUNT(a.id) as analysis_count
      FROM spaces s
      LEFT JOIN analyses a ON s.id = a.space_id
      WHERE s.user_id = $1
      GROUP BY s.id
      ORDER BY s.created_at DESC
    `, [req.user.userId])

    res.json(spaces)
  } catch (err) {
    console.error('Get spaces error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── POST / ───────────────────────────────────────────────────
// Creates a new space. name is required; personName is optional
// (used when the space tracks a specific individual's voice).
router.post('/', authenticateToken, async (req, res) => {
  try {
    const { name, personName } = req.body

    if (!name) {
      return res.status(400).json({ error: 'Space name is required' })
    }

    const result = await run(
      'INSERT INTO spaces (user_id, name, person_name) VALUES ($1, $2, $3)',
      [req.user.userId, name, personName || '']
    )

    res.json({
      id: result.lastInsertRowid,
      name,
      person_name: personName || '',
      user_id: req.user.userId
    })
  } catch (err) {
    console.error('Create space error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── DELETE /:id ──────────────────────────────────────────────
// Deletes a space after confirming ownership.
// Analyses that belonged to this space have their space_id set to
// NULL (ON DELETE SET NULL in the schema), so they are preserved
// in the user's history — just no longer grouped under a space.
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    // Confirm the space exists and belongs to the requesting user
    const space = await getOne(
      'SELECT * FROM spaces WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.userId]
    )

    if (!space) {
      return res.status(404).json({ error: 'Space not found' })
    }

    await run('DELETE FROM spaces WHERE id = $1', [req.params.id])
    res.json({ message: 'Space deleted' })
  } catch (err) {
    console.error('Delete space error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

export default router
