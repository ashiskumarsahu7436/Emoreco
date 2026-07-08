// ============================================================
// server/routes/speakers.js — Speaker profile CRUD
//
// Speaker profiles store a display name and an optional voice
// embedding (float array from Behavioral Signals). Future
// recordings are auto-matched to a space when their speaker
// embedding is similar enough (cosine similarity > 0.85).
//
// GET    /api/speakers      — list all speaker profiles (embeddings stripped)
// POST   /api/speakers      — create a profile, optionally linking to a space
// PUT    /api/speakers/:id  — update name or space assignment
// DELETE /api/speakers/:id  — delete a profile
//
// All routes require a valid JWT (authenticateToken middleware).
// ============================================================

import express from 'express'
import { authenticateToken } from '../middleware/auth.js'
import { getOne, getAll, run } from '../config/database.js'

const router = express.Router()

// ── GET / ────────────────────────────────────────────────────
// Returns all speaker profiles for the user including the space
// name they are linked to. The raw embedding float array is
// stripped from the response — it is large and not needed by the UI.
router.get('/', authenticateToken, async (req, res) => {
  try {
    const profiles = await getAll(`
      SELECT sp.*, s.name as space_name
      FROM speaker_profiles sp
      LEFT JOIN spaces s ON sp.space_id = s.id
      WHERE sp.user_id = $1
      ORDER BY sp.created_at DESC
    `, [req.user.userId])

    // Remove the embedding field before sending — it's a large float array
    // that is only needed server-side for similarity matching
    res.json(profiles.map(p => ({ ...p, embedding: undefined })))
  } catch (err) {
    console.error('Get speaker profiles error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── POST / ───────────────────────────────────────────────────
// Creates a new speaker profile.
// If analysisId is provided, the speaker embedding from that
// analysis (stored in hume_emotions.speakerEmbedding) is copied
// into the new profile so future recordings can auto-match to it.
router.post('/', authenticateToken, async (req, res) => {
  try {
    const { displayName, spaceId, analysisId } = req.body

    if (!displayName) {
      return res.status(400).json({ error: 'Display name is required' })
    }

    // Try to pull the speaker embedding from an existing analysis
    let embedding = null
    if (analysisId) {
      const analysis = await getOne(
        'SELECT hume_emotions FROM analyses WHERE id = $1 AND user_id = $2',
        [analysisId, req.user.userId]
      )
      if (analysis?.hume_emotions) {
        // hume_emotions may be a JSON string (from DB) or already an object
        const beh = typeof analysis.hume_emotions === 'string'
          ? JSON.parse(analysis.hume_emotions)
          : analysis.hume_emotions
        if (beh.speakerEmbedding) {
          // Store the embedding as a JSON string; it will be parsed when needed
          embedding = JSON.stringify(beh.speakerEmbedding)
        }
      }
    }

    const result = await run(
      'INSERT INTO speaker_profiles (user_id, display_name, space_id, embedding) VALUES ($1, $2, $3, $4)',
      [req.user.userId, displayName, spaceId || null, embedding]
    )

    res.json({
      id: result.lastInsertRowid,
      display_name: displayName,
      space_id: spaceId || null,
      has_embedding: !!embedding   // tells the UI whether auto-matching is possible
    })
  } catch (err) {
    console.error('Create speaker profile error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── PUT /:id ─────────────────────────────────────────────────
// Updates the display name and/or space assignment of a profile.
// Falls back to the current stored values if a field is not supplied.
router.put('/:id', authenticateToken, async (req, res) => {
  try {
    const { displayName, spaceId } = req.body
    const profile = await getOne(
      'SELECT * FROM speaker_profiles WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.userId]
    )
    if (!profile) return res.status(404).json({ error: 'Profile not found' })

    await run(
      'UPDATE speaker_profiles SET display_name = $1, space_id = $2 WHERE id = $3',
      [displayName ?? profile.display_name, spaceId !== undefined ? spaceId : profile.space_id, req.params.id]
    )

    res.json({ success: true })
  } catch (err) {
    console.error('Update speaker profile error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── DELETE /:id ──────────────────────────────────────────────
// Deletes a speaker profile. Future recordings will no longer
// auto-match to the linked space for this speaker.
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const profile = await getOne(
      'SELECT * FROM speaker_profiles WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.userId]
    )
    if (!profile) return res.status(404).json({ error: 'Profile not found' })

    await run('DELETE FROM speaker_profiles WHERE id = $1', [req.params.id])
    res.json({ success: true })
  } catch (err) {
    console.error('Delete speaker profile error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

export default router
