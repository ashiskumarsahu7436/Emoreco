// ============================================================
// client/src/pages/Dashboard.jsx — Main user dashboard
//
// Two primary actions available here:
//   1. Record with Microphone — navigates to /record (full recording studio)
//   2. Upload Audio File     — drag-and-drop or file picker, analyzes inline
//
// Also shows:
//   - Summary stats (total analyses, recordings, saved spaces)
//   - Recent activity (last 5 analyses with emotion badge + timestamp)
// ============================================================

import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import './Dashboard.css'

// ---------------------------------------------------------------------------
// convertToWav
// ---------------------------------------------------------------------------
// The browser records audio in whatever format it natively supports
// (usually audio/webm on Chrome, audio/ogg on Firefox). Behavioral Signals
// works best with WAV, so we decode the blob through the Web Audio API and
// re-encode it as a standard 16-bit mono PCM WAV before uploading.
//
// Steps:
//   1. Decode the compressed audio into raw PCM samples via AudioContext
//   2. Downmix to mono by averaging all channels
//   3. Write a 44-byte WAV header followed by the 16-bit sample data
//   4. Return the result as a new Blob of type audio/wav
async function convertToWav(audioBlob) {
  const arrayBuffer = await audioBlob.arrayBuffer()
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)()
  const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer)
  await audioCtx.close()

  const sampleRate = audioBuffer.sampleRate
  const length = audioBuffer.length

  // Downmix to mono: average all channels sample-by-sample
  const monoData = new Float32Array(length)
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    const channelData = audioBuffer.getChannelData(ch)
    for (let i = 0; i < length; i++) {
      monoData[i] += channelData[i] / audioBuffer.numberOfChannels
    }
  }

  // Build the WAV file: 44-byte header + 16-bit PCM samples
  const wavBuffer = new ArrayBuffer(44 + length * 2)
  const view = new DataView(wavBuffer)
  const write = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)) }

  // WAV header fields (little-endian)
  write(0, 'RIFF');  view.setUint32(4, 36 + length * 2, true)
  write(8, 'WAVE'); write(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true)   // PCM format
  view.setUint16(22, 1, true);  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true)
  view.setUint16(34, 16, true); write(36, 'data')
  view.setUint32(40, length * 2, true)

  // Write 16-bit signed PCM samples
  let off = 44
  for (let i = 0; i < length; i++) {
    const s = Math.max(-1, Math.min(1, monoData[i]))
    view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true)
    off += 2
  }
  return new Blob([wavBuffer], { type: 'audio/wav' })
}

function Dashboard() {
  const navigate = useNavigate()

  // ── UI state ──────────────────────────────────────────────
  const [showRecordModal, setShowRecordModal] = useState(false) // (unused — recording moved to /record)
  const [isRecording, setIsRecording] = useState(false)
  const [audioFile, setAudioFile] = useState(null)       // recorded audio blob
  const [loading, setLoading] = useState(false)          // mic recording analysis in-flight
  const [selectedSpace, setSelectedSpace] = useState(null)
  const [spaces, setSpaces] = useState([])
  const [stats, setStats] = useState({ total: 0, recordings: 0, savedSpaces: 0 })
  const [recentActivity, setRecentActivity] = useState([]) // last 5 analyses
  const [userName, setUserName] = useState('there')        // first name for the greeting
  const [isDragging, setIsDragging] = useState(false)      // drag-over state for dropzone
  const [uploadFile, setUploadFile] = useState(null)       // file selected for upload
  const [uploadLoading, setUploadLoading] = useState(false) // upload analysis in-flight

  // Refs for the MediaRecorder and its recorded chunks
  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])
  const fileInputRef = useRef(null)
  const mimeTypeRef = useRef('audio/webm') // tracks which codec was chosen at record-time

  // Redirect to login if no token, then load dashboard data
  useEffect(() => {
    const token = localStorage.getItem('token')
    if (!token) {
      navigate('/login')
      return
    }
    const user = JSON.parse(localStorage.getItem('user') || '{}')
    if (user.name) setUserName(user.name.split(' ')[0]) // show first name only
    fetchData()
  }, [navigate])

  // Load spaces and recent analyses in parallel for the stats + activity panels
  const fetchData = async () => {
    try {
      const token = localStorage.getItem('token')
      const headers = { Authorization: `Bearer ${token}` }
      const [spacesRes, analysesRes] = await Promise.all([
        axios.get('/api/spaces', { headers }),
        axios.get('/api/analyses', { headers })
      ])
      const spacesData = spacesRes.data
      const analysesData = analysesRes.data
      setSpaces(spacesData)
      setStats({
        total: analysesData.length,
        recordings: analysesData.length,
        savedSpaces: spacesData.length
      })
      // Only show the 5 most recent items in the activity feed
      setRecentActivity(analysesData.slice(0, 5))
    } catch (err) {
      console.error('Error fetching data:', err)
    }
  }

  // ── Microphone recording ──────────────────────────────────
  // Requests microphone permission, picks the best available codec,
  // and starts a MediaRecorder session.
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      // Try codecs in preference order; fall back to browser default if none match
      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/ogg',
        'audio/mp4',
      ]
      const supportedMime = preferredTypes.find(t => MediaRecorder.isTypeSupported(t)) || ''
      mimeTypeRef.current = supportedMime || 'audio/webm'
      mediaRecorderRef.current = new MediaRecorder(stream, supportedMime ? { mimeType: supportedMime } : {})
      audioChunksRef.current = []
      mediaRecorderRef.current.ondataavailable = (e) => audioChunksRef.current.push(e.data)
      mediaRecorderRef.current.onstop = () => {
        // Combine all chunks into a single blob when recording stops
        const blob = new Blob(audioChunksRef.current, { type: mimeTypeRef.current })
        setAudioFile(blob)
      }
      mediaRecorderRef.current.start()
      setIsRecording(true)
    } catch {
      alert('Microphone access denied. Please allow microphone access.')
    }
  }

  // Stops the recording and releases the microphone
  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop()
      mediaRecorderRef.current.stream.getTracks().forEach(t => t.stop())
      setIsRecording(false)
    }
  }

  // Resets modal state and stops any in-progress recording
  const closeRecordModal = () => {
    setShowRecordModal(false)
    setIsRecording(false)
    setAudioFile(null)
    setSelectedSpace(null)
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop()
      mediaRecorderRef.current.stream.getTracks().forEach(t => t.stop())
    }
  }

  // Converts the recorded blob to WAV, then posts it to the analysis API.
  // Navigates to the analysis result page on success.
  const analyzeRecording = async () => {
    if (!audioFile) return
    setLoading(true)
    try {
      const wavBlob = await convertToWav(audioFile)
      const formData = new FormData()
      formData.append('audio', wavBlob, 'recording.wav')
      formData.append('sourceType', 'mic')
      if (selectedSpace) formData.append('spaceId', selectedSpace)
      const token = localStorage.getItem('token')
      const res = await axios.post('/api/analyses', formData, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' }
      })
      navigate(`/analysis/${res.data.analysisId}`)
    } catch (err) {
      alert(err.response?.data?.error || 'Analysis failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  // ── File upload drag-and-drop handlers ───────────────────
  const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true) }
  const handleDragLeave = () => setIsDragging(false)
  const handleDrop = (e) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files[0]
    if (file && file.type.startsWith('audio/')) setUploadFile(file)
    else alert('Please drop an audio file.')
  }

  // Called when the user picks a file via the hidden <input type="file">
  const handleFileSelect = (e) => {
    const file = e.target.files[0]
    if (file) setUploadFile(file)
  }

  // Posts the selected file directly (no WAV conversion needed for uploads)
  const analyzeUpload = async () => {
    if (!uploadFile) return
    setUploadLoading(true)
    try {
      const formData = new FormData()
      formData.append('audio', uploadFile)
      formData.append('sourceType', 'upload')
      if (selectedSpace) formData.append('spaceId', selectedSpace)
      const token = localStorage.getItem('token')
      const res = await axios.post('/api/analyses', formData, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' }
      })
      navigate(`/analysis/${res.data.analysisId}`)
    } catch (err) {
      alert(err.response?.data?.error || 'Analysis failed. Please try again.')
    } finally {
      setUploadLoading(false)
    }
  }

  // ── Display helpers ───────────────────────────────────────

  // Converts a UTC date string to a human-readable relative time label
  const formatTimeAgo = (dateStr) => {
    const diff = Date.now() - new Date(dateStr).getTime()
    const mins = Math.floor(diff / 60000)
    if (mins < 1) return 'Just now'
    if (mins < 60) return `${mins}m ago`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs}h ago`
    const days = Math.floor(hrs / 24)
    if (days === 1) return 'Yesterday'
    return `${days}d ago`
  }

  // Maps an emotion string to a colour used in the activity feed badges
  const getEmotionColor = (emotion) => {
    if (!emotion) return '#9f9fa9'
    const e = emotion.toLowerCase()
    if (e.includes('joy') || e.includes('happy')) return '#00bc7d'
    if (e.includes('calm') || e.includes('neutral')) return '#f59e0b'
    if (e.includes('sad') || e.includes('anxiety') || e.includes('fear')) return '#ef4444'
    if (e.includes('anger') || e.includes('angry')) return '#ef4444'
    if (e.includes('surprise')) return '#8b5cf6'
    return '#155dfc'
  }

  // Extracts and capitalises just the first word of the emotion string for display
  const getEmotionLabel = (emotion) => {
    if (!emotion) return 'Unknown'
    const words = emotion.trim().split(/\s+/)
    return words[0].charAt(0).toUpperCase() + words[0].slice(1)
  }

  return (
    <div className="db-page">
      <div className="db-container">

        {/* Welcome Row */}
        <div className="db-welcome-row">
          <div>
            <h1 className="db-welcome-title">Welcome back, {userName}</h1>
            <p className="db-welcome-sub">Capture a voice note or upload audio to begin emotion analysis.</p>
          </div>
          <div className="db-status-badge">
            <span className="db-status-dot" />
            All systems operational
          </div>
        </div>

        {/* Action Cards — Record and Upload side by side */}
        <div className="db-cards-grid">

          {/* Record Card — navigates to the full /record studio page */}
          <div className="db-card db-card-record">
            <div className="db-card-record-bg" />
            <div className="db-card-record-gradient" />
            <div className="db-card-body">
              <div className="db-card-icon db-card-icon-blue">
                <MicIcon />
              </div>
              <h2 className="db-card-title">Record with Microphone</h2>
              <p className="db-card-desc">Start a live recording directly from your browser and analyze emotion in real time.</p>
            </div>
            <button className="db-btn-primary" onClick={() => navigate('/record')}>
              <MicIconSm /> Start Recording
            </button>
          </div>

          {/* Upload Card — drag-and-drop zone + hidden file input */}
          <div className="db-card db-card-upload">
            <div className="db-card-body">
              <div className="db-card-icon db-card-icon-dark">
                <UploadIcon />
              </div>
              <h2 className="db-card-title">Upload Audio File</h2>
              <p className="db-card-desc">Drop an existing recording (MP3, WAV, M4A) to run a full emotion analysis.</p>
            </div>
            {/* Dropzone: active class changes border style when file is dragged over */}
            <div
              className={`db-dropzone${isDragging ? ' db-dropzone-active' : ''}${uploadFile ? ' db-dropzone-ready' : ''}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              {/* Hidden file input triggered by clicking the dropzone or the Choose File button */}
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleFileSelect}
                style={{ display: 'none' }}
              />
              <UploadCloudIcon />
              <span className="db-dropzone-text">
                {uploadFile ? uploadFile.name : 'Drag & drop or click to browse'}
              </span>
            </div>
            <div className="db-upload-row">
              <button className="db-btn-ghost" onClick={() => fileInputRef.current?.click()}>
                <FileIcon /> Choose File
              </button>
              {/* Analyze button only appears once a file has been selected */}
              {uploadFile && (
                <button
                  className="db-btn-primary"
                  onClick={analyzeUpload}
                  disabled={uploadLoading}
                >
                  {uploadLoading ? 'Analyzing...' : 'Analyze'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Stats Row — counts pulled from the API on load */}
        <div className="db-stats-grid">
          <div className="db-stat-card">
            <div className="db-stat-header">
              <span className="db-stat-label">Total Analyses</span>
              <WaveformIcon color="#155dfc" />
            </div>
            <div className="db-stat-value">{stats.total}</div>
          </div>
          <div className="db-stat-card">
            <div className="db-stat-header">
              <span className="db-stat-label">Recordings</span>
              <MicIconStat color="#00bc7d" />
            </div>
            <div className="db-stat-value">{stats.recordings}</div>
          </div>
          <div className="db-stat-card">
            <div className="db-stat-header">
              <span className="db-stat-label">Saved Spaces</span>
              <FolderIcon color="#8b5cf6" />
            </div>
            <div className="db-stat-value">{stats.savedSpaces}</div>
          </div>
        </div>

        {/* Recent Activity — last 5 analyses; click a row to open it */}
        <div className="db-recent-card">
          <div className="db-recent-header">
            <div className="db-recent-title">
              <ClockIcon />
              Recent Activity
            </div>
            <button className="db-view-all" onClick={() => navigate('/history')}>
              View all <ArrowIcon />
            </button>
          </div>

          {recentActivity.length === 0 ? (
            <div className="db-empty">No analyses yet. Record or upload audio to get started.</div>
          ) : (
            <div className="db-activity-list">
              {recentActivity.map((item, i) => (
                <div
                  key={item.id}
                  className="db-activity-row"
                  onClick={() => navigate(`/analysis/${item.id}`)}
                >
                  <div className="db-activity-icon">
                    <MicIconSm />
                  </div>
                  <div className="db-activity-info">
                    <span className="db-activity-name">
                      {item.space_name || `Recording #${String(item.id).padStart(3, '0')}`}
                    </span>
                    <span className="db-activity-meta">
                      {item.language ? item.language.toUpperCase() : 'EN'}
                    </span>
                  </div>
                  <div className="db-activity-right">
                    {/* Emotion badge with a coloured dot driven by a CSS custom property */}
                    <span
                      className="db-emotion-badge"
                      style={{ '--emotion-color': getEmotionColor(item.primary_emotion) }}
                    >
                      <span className="db-emotion-dot" />
                      {getEmotionLabel(item.primary_emotion)}
                    </span>
                    <span className="db-activity-time">{formatTimeAgo(item.created_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Record Modal — legacy modal, currently unused (record button navigates to /record) */}
      {showRecordModal && (
        <div className="db-modal-overlay" onClick={closeRecordModal}>
          <div className="db-modal" onClick={e => e.stopPropagation()}>
            <div className="db-modal-header">
              <h2 className="db-modal-title">Record Audio</h2>
              <button className="db-modal-close" onClick={closeRecordModal}>
                <CloseIcon />
              </button>
            </div>

            <div className="db-modal-space">
              <label className="db-modal-label">Space (optional)</label>
              <select
                className="db-modal-select"
                value={selectedSpace || ''}
                onChange={e => setSelectedSpace(e.target.value || null)}
              >
                <option value="">General Analysis</option>
                {spaces.map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>

            <div className="db-recording-area">
              <div className={`db-rec-indicator${isRecording ? ' db-rec-active' : ''}`}>
                <div className="db-rec-icon-wrap">
                  <MicIcon />
                </div>
                {isRecording && <div className="db-rec-pulse" />}
              </div>
              <p className="db-rec-status">{isRecording ? 'Recording...' : audioFile ? 'Ready to analyze' : 'Ready to record'}</p>
            </div>

            <div className="db-modal-actions">
              {!isRecording && !audioFile && (
                <button className="db-btn-primary db-btn-wide" onClick={startRecording}>
                  <MicIconSm /> Start Recording
                </button>
              )}
              {isRecording && (
                <button className="db-btn-stop db-btn-wide" onClick={stopRecording}>
                  <StopIcon /> Stop Recording
                </button>
              )}
              {audioFile && !isRecording && (
                <button className="db-btn-primary db-btn-wide" onClick={analyzeRecording} disabled={loading}>
                  {loading ? 'Analyzing...' : 'Analyze Audio'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Inline SVG icon components ────────────────────────────────
// These are defined locally to avoid importing an icon library
// for just a handful of shapes used only on this page.
function MicIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 1 3 3v7a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3z"/>
      <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
      <line x1="12" y1="19" x2="12" y2="22"/>
    </svg>
  )
}
function MicIconSm() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 1 3 3v7a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3z"/>
      <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
      <line x1="12" y1="19" x2="12" y2="22"/>
    </svg>
  )
}
function UploadIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
      <polyline points="17 8 12 3 7 8"/>
      <line x1="12" y1="3" x2="12" y2="15"/>
    </svg>
  )
}
function UploadCloudIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="16 16 12 12 8 16"/>
      <line x1="12" y1="12" x2="12" y2="21"/>
      <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>
    </svg>
  )
}
function WaveformIcon({ color }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
    </svg>
  )
}
function MicIconStat({ color }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 1 3 3v7a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3z"/>
      <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
      <line x1="12" y1="19" x2="12" y2="22"/>
    </svg>
  )
}
function FolderIcon({ color }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
    </svg>
  )
}
function ClockIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
    </svg>
  )
}
function ArrowIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
    </svg>
  )
}
function FileIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
    </svg>
  )
}
function StopIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <rect x="4" y="4" width="16" height="16" rx="2"/>
    </svg>
  )
}
function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
    </svg>
  )
}

export default Dashboard
