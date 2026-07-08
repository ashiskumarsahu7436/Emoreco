// ============================================================
// server/index.js — EMORECO backend entry point
//
// Responsibilities:
//   1. Load environment variables from .env (via dotenv)
//   2. Guard against missing JWT_SECRET so the app fails fast
//      instead of silently issuing unsigned tokens
//   3. Configure Express middleware (CORS, JSON body parsing)
//   4. Mount all API route groups under /api/*
//   5. In production, serve the compiled React frontend so a
//      single Render web service handles both API and UI
//   6. Start the HTTP server after the database is ready
// ============================================================

import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'
import authRoutes from './routes/auth.js'
import spacesRoutes from './routes/spaces.js'
import analysesRoutes from './routes/analyses.js'
import speakersRoutes from './routes/speakers.js'
import { initDb } from './config/database.js'

// Load variables from server/.env into process.env
dotenv.config()

// Hard-stop if JWT_SECRET is missing — every token we issue
// would be insecure without it, so there is no safe fallback.
if (!process.env.JWT_SECRET) {
  console.error('❌ FATAL ERROR: JWT_SECRET environment variable is not set')
  process.exit(1)
}

// __dirname is not available in ES modules, so we derive it from import.meta.url
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
const PORT = process.env.PORT || 3000

// ── Middleware ──────────────────────────────────────────────
// Allow all cross-origin requests (frontend dev server runs on a different port)
app.use(cors())
// Parse JSON bodies up to 50 MB (audio base64 payloads can be large)
app.use(express.json({ limit: '50mb' }))
app.use(express.urlencoded({ extended: true, limit: '50mb' }))

// ── API Routes ──────────────────────────────────────────────
app.use('/api/auth', authRoutes)       // signup, login, guest, change-password
app.use('/api/spaces', spacesRoutes)   // CRUD for spaces
app.use('/api/analyses', analysesRoutes) // audio upload, analysis CRUD, chat, PDF
app.use('/api/speakers', speakersRoutes) // speaker profile CRUD

// Simple health-check endpoint — used by Render and monitoring tools
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'EMORECO API is running' })
})

// ── Production static file serving ─────────────────────────
// When deployed on Render, the React build lives in client/dist.
// Express serves it directly so we don't need a separate static host.
// The wildcard catch-all ensures React Router handles client-side paths.
if (process.env.NODE_ENV === 'production') {
  const clientBuildPath = path.join(__dirname, '..', 'client', 'dist')
  app.use(express.static(clientBuildPath))
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientBuildPath, 'index.html'))
  })
}

// ── Global error handler ────────────────────────────────────
// Catches any error thrown inside a route handler that was not
// handled locally. Returns a generic 500 so we never leak stack
// traces to the client.
app.use((err, req, res, next) => {
  console.error('Error:', err)
  res.status(500).json({ error: 'Internal server error' })
})

// ── Server start ────────────────────────────────────────────
// We initialise the database first (creates tables if they don't
// exist) and only then bind to the port. This way the server is
// never reachable before the schema is ready.
async function start() {
  try {
    await initDb()
    console.log('📊 Database initialized')
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`✅ Server running on http://localhost:${PORT}`)
      console.log(`🚀 API ready at http://localhost:${PORT}/api`)
    })
  } catch (err) {
    console.error('Failed to start server:', err)
    process.exit(1)
  }
}

start()
