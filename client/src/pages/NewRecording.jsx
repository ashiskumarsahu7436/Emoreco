// ============================================================
// client/src/pages/NewRecording.jsx — Full-screen recording studio
//
// A dedicated page for recording voice audio with:
//   - Live waveform visualizer (canvas + Web Audio API analyser)
//   - Real-time volume meter and clarity indicator
//   - Pause / resume / stop controls
//   - Auto-analyze toggle (submits immediately after stop)
//   - Title and language fields for labelling the recording
//
// Phase state machine:
//   idle  → startRecording()  → recording
//   recording → pauseRecording()  → paused
//   paused  → resumeRecording() → recording
//   recording/paused → stopAndAnalyze() → stopped
//   stopped → submitAnalysis() → navigates away
// ============================================================

import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import axios from 'axios'
import './NewRecording.css'

const LANGUAGES = ['English (US)', 'English (UK)', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Japanese', 'Chinese']

// ---------------------------------------------------------------------------
// convertToWav
// ---------------------------------------------------------------------------
// Decodes a compressed audio blob (webm/ogg/mp4) into raw PCM via the
// Web Audio API, downmixes to mono, and re-encodes as 16-bit WAV.
// This ensures Deepgram and Behavioral Signals receive a universally
// supported format regardless of what codec the browser used to record.
async function convertToWav(audioBlob) {
  const arrayBuffer = await audioBlob.arrayBuffer()
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)()
  const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer)
  await audioCtx.close()

  const sampleRate = audioBuffer.sampleRate
  const length = audioBuffer.length

  // Average all channels to produce a single mono track
  const monoData = new Float32Array(length)
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    const channelData = audioBuffer.getChannelData(ch)
    for (let i = 0; i < length; i++) {
      monoData[i] += channelData[i] / audioBuffer.numberOfChannels
    }
  }

  // Allocate buffer: 44-byte WAV header + 2 bytes per sample
  const wavBuffer = new ArrayBuffer(44 + length * 2)
  const view = new DataView(wavBuffer)
  const write = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)) }

  write(0, 'RIFF');  view.setUint32(4, 36 + length * 2, true)
  write(8, 'WAVE'); write(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true)
  view.setUint16(22, 1, true);  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true)
  view.setUint16(34, 16, true); write(36, 'data')
  view.setUint32(40, length * 2, true)

  let off = 44
  for (let i = 0; i < length; i++) {
    const s = Math.max(-1, Math.min(1, monoData[i]))
    view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true)
    off += 2
  }
  return new Blob([wavBuffer], { type: 'audio/wav' })
}

// Formats a number of seconds as MM:SS for the recording timer
function formatTime(secs) {
  const m = String(Math.floor(secs / 60)).padStart(2, '0')
  const s = String(secs % 60).padStart(2, '0')
  return `${m}:${s}`
}

export default function NewRecording() {
  const navigate = useNavigate()

  // Refs hold mutable values that must not trigger re-renders
  const canvasRef = useRef(null)           // waveform canvas element
  const mediaRecorderRef = useRef(null)    // active MediaRecorder instance
  const audioChunksRef = useRef([])        // accumulated audio data chunks
  const analyserRef = useRef(null)         // Web Audio AnalyserNode for frequency data
  const animFrameRef = useRef(null)        // requestAnimationFrame handle
  const streamRef = useRef(null)           // MediaStream (microphone)
  const timerRef = useRef(null)            // setInterval handle for elapsed counter
  const audioCtxRef = useRef(null)         // AudioContext (kept alive during recording)
  const mimeTypeRef = useRef('audio/webm') // codec chosen at record time

  // ── Phase state machine ────────────────────────────────────
  // 'idle' | 'recording' | 'paused' | 'stopped'
  const [phase, setPhase] = useState('idle')
  const [elapsed, setElapsed] = useState(0)    // seconds recorded
  const [audioFile, setAudioFile] = useState(null)
  const [title, setTitle] = useState('Recording #001')
  const [language, setLanguage] = useState('English (US)')
  const [autoAnalyze, setAutoAnalyze] = useState(true) // auto-submit after stop
  const [volume, setVolume] = useState(0)      // 0-100 input level for the meter
  const [volumeDb, setVolumeDb] = useState(-60) // dB label shown next to the bar
  const [clarity, setClarity] = useState(0)    // 0-100 high-frequency content score
  const [loading, setLoading] = useState(false) // true while the analysis API call runs
  const [recordingCount, setRecordingCount] = useState(1)

  // Fetch the user's existing analysis count to auto-title the recording
  useEffect(() => {
    const token = localStorage.getItem('token')
    if (!token) { navigate('/login'); return }
    // Fetch analysis count to set recording number
    axios.get('/api/analyses', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => {
        const n = (r.data?.length || 0) + 1
        setRecordingCount(n)
        setTitle(`Recording #${String(n).padStart(3, '0')}`)
      }).catch(() => {})
  }, [navigate])

  // ---------------------------------------------------------------------------
  // drawWaveform — canvas animation loop
  // ---------------------------------------------------------------------------
  // Called every animation frame via requestAnimationFrame.
  // When recording: reads frequency data from the AnalyserNode and draws
  //   blue gradient bars proportional to each frequency band's amplitude.
  // When idle/paused: draws a slow sine-wave ambient animation.
  // Canvas animation
  const drawWaveform = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const W = canvas.width
    const H = canvas.height
    ctx.clearRect(0, 0, W, H)

    if (analyserRef.current && phase === 'recording') {
      const bufLen = analyserRef.current.frequencyBinCount
      const dataArr = new Uint8Array(bufLen)
      analyserRef.current.getByteFrequencyData(dataArr)

      // Volume calculation
      let sum = 0
      for (let i = 0; i < bufLen; i++) sum += dataArr[i]
      const avg = sum / bufLen
      const vol = Math.min(100, (avg / 128) * 100 * 2)
      setVolume(vol)
      const db = avg > 0 ? Math.round(20 * Math.log10(avg / 128)) : -60
      setVolumeDb(Math.max(-60, Math.min(0, db)))

      // Clarity: proportion of energy in the upper 40% of frequency bands
      // High clarity = the microphone is picking up speech frequencies well
      const highFreqSlice = dataArr.slice(Math.floor(bufLen * 0.6))
      const highAvg = highFreqSlice.reduce((a, b) => a + b, 0) / highFreqSlice.length
      setClarity(Math.min(100, (highAvg / 80) * 100))

      // Draw bars
      const barCount = 38
      const barW = 5
      const gap = (W - barCount * barW) / (barCount + 1)
      const step = Math.floor(bufLen / barCount)

      for (let i = 0; i < barCount; i++) {
        const value = dataArr[i * step] / 255
        const barH = Math.max(4, value * H * 0.75)
        const x = gap + i * (barW + gap)
        const y = (H - barH) / 2

        // Blue gradient bars
        const grad = ctx.createLinearGradient(0, y, 0, y + barH)
        grad.addColorStop(0, 'rgba(99, 179, 237, 0.9)')
        grad.addColorStop(0.5, 'rgba(59, 130, 246, 1)')
        grad.addColorStop(1, 'rgba(99, 179, 237, 0.9)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.roundRect(x, y, barW, barH, 2)
        ctx.fill()
      }
    } else {
      // Idle / paused: flat ambient bars using a slow sine wave
      const barCount = 38
      const barW = 5
      const gap = (W - barCount * barW) / (barCount + 1)
      const t = Date.now() / 1000

      for (let i = 0; i < barCount; i++) {
        const wave = Math.sin(t * 0.6 + i * 0.35) * 0.15 + 0.12
        const barH = Math.max(3, wave * (H * 0.4))
        const x = gap + i * (barW + gap)
        const y = (H - barH) / 2
        ctx.fillStyle = phase === 'paused'
          ? 'rgba(148, 163, 184, 0.3)'
          : 'rgba(71, 85, 105, 0.4)'
        ctx.beginPath()
        ctx.roundRect(x, y, barW, barH, 2)
        ctx.fill()
      }
    }

    animFrameRef.current = requestAnimationFrame(drawWaveform)
  }, [phase])

  // Start/restart the animation loop whenever the phase changes
  useEffect(() => {
    animFrameRef.current = requestAnimationFrame(drawWaveform)
    return () => cancelAnimationFrame(animFrameRef.current)
  }, [drawWaveform])

  // Keep the canvas pixel dimensions in sync with its CSS display size
  // Canvas resize
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const resize = () => {
      canvas.width = canvas.offsetWidth
      canvas.height = canvas.offsetHeight
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [])

  // ── Recording controls ─────────────────────────────────────

  // Requests mic access, sets up the AudioContext analyser for visualisation,
  // picks the best available codec, and starts the MediaRecorder.
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream

      // AudioContext for analysis
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)()
      audioCtxRef.current = audioCtx
      const source = audioCtx.createMediaStreamSource(stream)
      const analyser = audioCtx.createAnalyser()
      analyser.fftSize = 256                   // 128 frequency bins
      analyser.smoothingTimeConstant = 0.8     // smooth out rapid fluctuations
      source.connect(analyser)
      analyserRef.current = analyser

      // Detect the actual MIME type the browser supports
      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/ogg',
        'audio/mp4',
      ]
      const supportedMime = preferredTypes.find(t => MediaRecorder.isTypeSupported(t)) || ''
      mimeTypeRef.current = supportedMime || 'audio/webm'

      // MediaRecorder
      const mr = new MediaRecorder(stream, supportedMime ? { mimeType: supportedMime } : {})
      mediaRecorderRef.current = mr
      audioChunksRef.current = []
      mr.ondataavailable = e => audioChunksRef.current.push(e.data)
      mr.onstop = () => {
        // Assemble all chunks into a single blob when the recorder stops
        const blob = new Blob(audioChunksRef.current, { type: mimeTypeRef.current })
        setAudioFile(blob)
      }
      mr.start()
      setPhase('recording')
      setElapsed(0)

      // Increment elapsed counter every second
      timerRef.current = setInterval(() => setElapsed(s => s + 1), 1000)
    } catch {
      alert('Microphone access denied. Please allow microphone access and try again.')
    }
  }

  const pauseRecording = () => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.pause()
      clearInterval(timerRef.current) // freeze the timer while paused
      setPhase('paused')
    }
  }

  const resumeRecording = () => {
    if (mediaRecorderRef.current?.state === 'paused') {
      mediaRecorderRef.current.resume()
      timerRef.current = setInterval(() => setElapsed(s => s + 1), 1000)
      setPhase('recording')
    }
  }

  // Stops the recorder and optionally triggers auto-analysis after a short
  // delay (the blob is assembled asynchronously in mr.onstop).
  const stopAndAnalyze = async () => {
    clearInterval(timerRef.current)
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
      streamRef.current?.getTracks().forEach(t => t.stop())
      analyserRef.current = null
      setPhase('stopped')

      // Wait for blob then auto-analyze if toggle is on
      if (autoAnalyze) {
        setTimeout(() => submitAnalysis(), 400)
      }
    }
  }

  // Resets all recording state back to idle without submitting
  const resetRecording = () => {
    clearInterval(timerRef.current)
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
    streamRef.current?.getTracks().forEach(t => t.stop())
    analyserRef.current = null
    audioChunksRef.current = []
    setAudioFile(null)
    setElapsed(0)
    setVolume(0)
    setVolumeDb(-60)
    setClarity(0)
    setPhase('idle')
  }

  // Converts recorded chunks to WAV and posts to the analysis API
  const submitAnalysis = async () => {
    const mime = mimeTypeRef.current || 'audio/webm'
    const rawBlob = new Blob(audioChunksRef.current, { type: mime })
    if (!rawBlob.size) return
    setLoading(true)
    try {
      const wavBlob = await convertToWav(rawBlob)
      const formData = new FormData()
      formData.append('audio', wavBlob, `${title}.wav`)
      formData.append('sourceType', 'mic')
      const token = localStorage.getItem('token')
      const res = await axios.post('/api/analyses', formData, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' }
      })
      navigate(`/analysis/${res.data.analysisId}`)
    } catch (err) {
      alert(err.response?.data?.error || 'Analysis failed. Please try again.')
      setLoading(false)
    }
  }

  // Cleanup on unmount: stop timer, cancel animation, release mic and AudioContext
  useEffect(() => {
    return () => {
      clearInterval(timerRef.current)
      cancelAnimationFrame(animFrameRef.current)
      streamRef.current?.getTracks().forEach(t => t.stop())
      audioCtxRef.current?.close()
    }
  }, [])

  // Convenience booleans derived from phase for cleaner JSX conditionals
  const isRecording = phase === 'recording'
  const isPaused = phase === 'paused'
  const isStopped = phase === 'stopped'
  const isIdle = phase === 'idle'

  // Clarity label and colour for the live level meter
  const clarityLabel = clarity > 66 ? 'Good' : clarity > 33 ? 'Fair' : 'Weak'
  const clarityColor = clarity > 66 ? '#3b82f6' : clarity > 33 ? '#f59e0b' : '#ef4444'

  return (
    <div className="nr-page">
      {/* ── Breadcrumb + Title ── */}
      <div className="nr-header">
        <div className="nr-breadcrumb">
          <Link to="/dashboard">Dashboard</Link>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6"/></svg>
          <span>New Recording</span>
        </div>
        <div className="nr-title-row">
          <div>
            <h1>Record with Microphone</h1>
            <p>Capture a live voice note and analyze emotion the moment you stop.</p>
          </div>
          {/* Status badge changes based on current recording phase */}
          {isRecording && (
            <div className="nr-rec-badge">
              <span className="nr-rec-dot" />
              Recording in progress
            </div>
          )}
          {isPaused && (
            <div className="nr-rec-badge paused">
              <span className="nr-rec-dot paused" />
              Paused
            </div>
          )}
        </div>
      </div>

      {/* ── Two-column layout ── */}
      <div className="nr-layout">

        {/* Left: Visualizer panel */}
        <div className="nr-viz-panel">
          {/* Dark stage with gradient */}
          <div className="nr-stage">
            <div className="nr-stage-bg" />
            <div className="nr-stage-overlay" />

            {/* Elapsed time counter */}
            <div className="nr-timer">
              <span className="nr-timer-dot" />
              {formatTime(elapsed)}
            </div>

            {/* Live waveform drawn by drawWaveform onto this canvas */}
            <div className="nr-canvas-wrap">
              <canvas ref={canvasRef} className="nr-canvas" />
            </div>
          </div>

          {/* Transport controls: reset | start/stop | pause/resume */}
          <div className="nr-controls">
            <button className="nr-ctrl-btn" onClick={resetRecording} title="Restart" disabled={isIdle && elapsed === 0}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="1 4 1 10 7 10"/>
                <path d="M3.51 15a9 9 0 1 0 .49-3.56"/>
              </svg>
            </button>

            {/* Centre button changes function based on phase */}
            {isIdle && (
              <button className="nr-stop-btn start" onClick={startRecording}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/>
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
                  <line x1="12" y1="19" x2="12" y2="22"/>
                </svg>
              </button>
            )}
            {(isRecording || isPaused) && (
              <button className="nr-stop-btn" onClick={stopAndAnalyze} title="Stop">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="4" y="4" width="16" height="16" rx="2"/>
                </svg>
              </button>
            )}
            {isStopped && (
              <button className="nr-stop-btn stopped" onClick={submitAnalysis} disabled={loading}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
              </button>
            )}

            {/* Right side: pause when recording, resume when paused, disabled otherwise */}
            {isRecording && (
              <button className="nr-ctrl-btn" onClick={pauseRecording} title="Pause">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="8" y1="5" x2="8" y2="19"/><line x1="16" y1="5" x2="16" y2="19"/>
                </svg>
              </button>
            )}
            {isPaused && (
              <button className="nr-ctrl-btn" onClick={resumeRecording} title="Resume">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polygon points="5 3 19 12 5 21 5 3"/>
                </svg>
              </button>
            )}
            {(isIdle || isStopped) && (
              <button className="nr-ctrl-btn" disabled>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="8" y1="5" x2="8" y2="19"/><line x1="16" y1="5" x2="16" y2="19"/>
                </svg>
              </button>
            )}
          </div>

          {/* Mic label */}
          <div className="nr-mic-label">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
              <line x1="12" y1="19" x2="12" y2="22"/>
            </svg>
            {isIdle ? 'Click the mic to start recording' : 'Listening on Built-in Microphone'}
          </div>
        </div>

        {/* Right: Details panel */}
        <div className="nr-details-panel">

          {/* Recording Details — title, language, auto-analyze toggle */}
          <div className="nr-details-card">
            <div className="nr-details-header">
              <h3>Recording Details</h3>
              <p>Set how this clip is processed.</p>
            </div>

            <div className="nr-field">
              <label>Title</label>
              <div className="nr-input-icon">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/>
                </svg>
                <input
                  type="text"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                />
              </div>
            </div>

            {/* Language field — UI only; actual language detection is done by Deepgram */}
            <div className="nr-field">
              <label>Language</label>
              <div className="nr-select-wrap">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/>
                  <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
                </svg>
                <select value={language} onChange={e => setLanguage(e.target.value)}>
                  {LANGUAGES.map(l => <option key={l}>{l}</option>)}
                </select>
                <svg className="nr-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9"/></svg>
              </div>
            </div>

            {/* Auto-analyze toggle — when on, analysis starts as soon as recording stops */}
            <div className="nr-toggle-row">
              <div className="nr-toggle-label">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2">
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
                </svg>
                Auto-analyze on stop
              </div>
              <button
                className={`nr-toggle ${autoAnalyze ? 'on' : 'off'}`}
                onClick={() => setAutoAnalyze(v => !v)}
              >
                <span className="nr-toggle-thumb" />
              </button>
            </div>
          </div>

          {/* Live Levels — volume meter and clarity indicator, active only while recording */}
          <div className="nr-levels-card">
            <h3>Live Levels</h3>

            <div className="nr-level-row">
              <div className="nr-level-labels">
                <span>Input Volume</span>
                <span className="nr-level-value">{isRecording ? `${volumeDb} dB` : '— dB'}</span>
              </div>
              <div className="nr-level-track">
                <div
                  className="nr-level-fill volume"
                  style={{ width: `${isRecording ? volume : 0}%` }}
                />
              </div>
            </div>

            <div className="nr-level-row">
              <div className="nr-level-labels">
                <span>Clarity</span>
                <span className="nr-level-value" style={{ color: isRecording ? clarityColor : '#52525b' }}>
                  {isRecording ? clarityLabel : '—'}
                </span>
              </div>
              <div className="nr-level-track">
                <div
                  className="nr-level-fill clarity"
                  style={{ width: `${isRecording ? clarity : 0}%`, '--clarity-color': clarityColor }}
                />
              </div>
            </div>
          </div>

          {/* Primary action button — label and behaviour change with phase */}
          <button
            className={`nr-action-btn ${loading ? 'loading' : ''}`}
            onClick={isIdle ? startRecording : stopAndAnalyze}
            disabled={loading || isStopped}
          >
            {loading ? (
              <>
                <div className="nr-spinner" />
                Analyzing…
              </>
            ) : isIdle ? (
              <>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/>
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>
                </svg>
                Start Recording
              </>
            ) : isStopped ? (
              <>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                Analyze Recording
              </>
            ) : (
              <>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                Stop & Analyze
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
