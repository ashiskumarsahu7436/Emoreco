// ============================================================
// server/routes/analyses.js — Analysis CRUD + chat + PDF
//
// POST   /api/analyses              — upload audio and run full analysis
// GET    /api/analyses              — list analyses (optional ?spaceId filter)
// GET    /api/analyses/:id          — get a single analysis
// POST   /api/analyses/:id/chat     — ask the AI a follow-up question
// GET    /api/analyses/:id/pdf      — generate a PDF report (backend path)
// DELETE /api/analyses/:id          — delete one analysis
// DELETE /api/analyses              — bulk delete (optionally scoped to a space)
//
// All routes require a valid JWT (authenticateToken middleware).
// ============================================================

import express from 'express'
import multer from 'multer'
import { authenticateToken } from '../middleware/auth.js'
import { analyzeAudio, chatWithAI, generatePDF } from '../controllers/analysisController.js'
import { getOne, getAll, run } from '../config/database.js'

const router = express.Router()

// Multer stores uploaded audio files in the uploads/ directory.
// Files are deleted by the analysis controller after processing.
// Max file size is 50 MB — large enough for most voice recordings.
const upload = multer({
  dest: 'uploads/',
  limits: { fileSize: 50 * 1024 * 1024 }
})

// ── POST / ──────────────────────────────────────────────────
// Accepts a multipart form with an audio file field named "audio".
// Heavy lifting (Deepgram + Behavioral Signals + Groq) is done
// inside the analyzeAudio controller.
router.post('/', authenticateToken, upload.single('audio'), analyzeAudio)

// ── GET / ───────────────────────────────────────────────────
// Returns all analyses for the logged-in user, newest first.
// Optional query params:
//   ?spaceId=<id>  — filter to a specific space (returns all, no LIMIT)
//   ?limit=<n>     — cap results (default 50); ignored when spaceId is set
// hume_emotions and chat_history are stored as JSON strings in the DB
// and are parsed here before sending to the client.
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { spaceId, limit = 50 } = req.query

    // Start with the mandatory user filter ($1)
    let queryText = `
      SELECT a.*, s.name as space_name
      FROM analyses a
      LEFT JOIN spaces s ON a.space_id = s.id
      WHERE a.user_id = $1
    `
    const params = [req.user.userId]

    // Append optional space filter as the next positional parameter
    if (spaceId) {
      queryText += ` AND a.space_id = $${params.length + 1}`
      params.push(spaceId)
    }

    queryText += ' ORDER BY a.created_at DESC'

    if (!spaceId) {
      queryText += ` LIMIT ${parseInt(limit)}`
    }

    const analyses = await getAll(queryText, params)

    // Parse JSON columns before returning so the client gets objects, not strings
    const result = analyses.map(a => ({
      ...a,
      hume_emotions: a.hume_emotions ? JSON.parse(a.hume_emotions) : null,
      chat_history: a.chat_history ? JSON.parse(a.chat_history) : []
    }))

    res.json(result)
  } catch (err) {
    console.error('Get analyses error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── GET /:id ─────────────────────────────────────────────────
// Returns a single analysis, including its space name.
// The user_id check ensures users can only read their own data.
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const analysis = await getOne(`
      SELECT a.*, s.name as space_name
      FROM analyses a
      LEFT JOIN spaces s ON a.space_id = s.id
      WHERE a.id = $1 AND a.user_id = $2
    `, [req.params.id, req.user.userId])

    if (!analysis) {
      return res.status(404).json({ error: 'Analysis not found' })
    }

    res.json({
      ...analysis,
      hume_emotions: analysis.hume_emotions ? JSON.parse(analysis.hume_emotions) : null,
      chat_history: analysis.chat_history ? JSON.parse(analysis.chat_history) : []
    })
  } catch (err) {
    console.error('Get analysis error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── POST /:id/chat ───────────────────────────────────────────
// Sends a follow-up message to the AI about this specific analysis.
// The conversation history is persisted in the chat_history column.
router.post('/:id/chat', authenticateToken, chatWithAI)

// ── GET /:id/pdf ─────────────────────────────────────────────
// Generates a formatted PDF report using pdfkit on the server.
// Note: the frontend also has a client-side PDF path using jspdf.
router.get('/:id/pdf', authenticateToken, generatePDF)

// ── DELETE /:id ──────────────────────────────────────────────
// Deletes a single analysis. Ownership is verified before deletion.
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    // Confirm the analysis exists and belongs to this user
    const analysis = await getOne(
      'SELECT * FROM analyses WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.userId]
    )

    if (!analysis) {
      return res.status(404).json({ error: 'Analysis not found' })
    }

    await run('DELETE FROM analyses WHERE id = $1', [req.params.id])
    res.json({ message: 'Analysis deleted successfully' })
  } catch (err) {
    console.error('Delete analysis error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

// ── DELETE / ─────────────────────────────────────────────────
// Bulk delete. Two modes:
//   ?spaceId=<id>  — deletes all analyses in that space (space must belong to user)
//   (no params)    — deletes ALL analyses for the user (full history clear)
router.delete('/', authenticateToken, async (req, res) => {
  try {
    const { spaceId } = req.query

    if (spaceId) {
      // Verify the space belongs to this user before deleting its analyses
      const space = await getOne(
        'SELECT * FROM spaces WHERE id = $1 AND user_id = $2',
        [spaceId, req.user.userId]
      )

      if (!space) {
        return res.status(404).json({ error: 'Space not found' })
      }

      const result = await run(
        'DELETE FROM analyses WHERE space_id = $1 AND user_id = $2',
        [spaceId, req.user.userId]
      )
      res.json({ message: 'Space history cleared successfully', deletedCount: result.changes })
    } else {
      // No spaceId — wipe the entire analysis history for this user
      const result = await run('DELETE FROM analyses WHERE user_id = $1', [req.user.userId])
      res.json({ message: 'All history cleared successfully', deletedCount: result.changes })
    }
  } catch (err) {
    console.error('Clear history error:', err)
    res.status(500).json({ error: 'Server error' })
  }
})

export default router
