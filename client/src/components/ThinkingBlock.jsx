// ============================================================
// client/src/components/ThinkingBlock.jsx
//
// Collapsible block that shows the AI's internal reasoning text.
//
// The Groq model (Qwen3) sometimes wraps its chain-of-thought in
// <think>…</think> tags before giving the final answer. The
// parseAIResponse utility extracts that text, and this component
// renders it in an expandable "Show AI reasoning" panel so the
// user can inspect how the AI arrived at its conclusion without
// it cluttering the main answer.
// ============================================================

import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import './ThinkingBlock.css'

// Props:
//   thinking  (string) — the raw reasoning text extracted from the AI response.
//                        If null/undefined, the component renders nothing.
function ThinkingBlock({ thinking }) {
  const [open, setOpen] = useState(false)

  // Don't render anything if there is no reasoning text
  if (!thinking) return null

  return (
    <div className="tb-wrap">
      {/* Toggle button — clicking it shows or hides the reasoning */}
      <button className="tb-header" onClick={() => setOpen(v => !v)}>
        <span className="tb-title">
          <span className="tb-brain">🧠</span>
          Thinking
        </span>
        <span className="tb-toggle">
          {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          <span className="tb-hint">{open ? 'Hide reasoning' : 'Show AI reasoning'}</span>
        </span>
      </button>

      {/* The reasoning text, shown only when open is true */}
      <div className={`tb-body ${open ? 'tb-body--open' : ''}`}>
        <div className="tb-content">
          <pre className="tb-text">{thinking}</pre>
        </div>
      </div>
    </div>
  )
}

export default ThinkingBlock
