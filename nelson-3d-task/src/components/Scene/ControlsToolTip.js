"use client";
import { useEffect, useRef, useState } from "react";

// Shows briefly when a model is first clicked, then fades out.
// Position follows the click point, clamped inside viewport.

const ROWS = [
  { keys: ["←", "↑", "↓","→"],      color: "#5285e0", label: "Move XZ"   },
   { keys: ["drag"],              color: "#5285e0", label: "Move XZ"   },
  { keys: ["Shift", "+", "← ↑ ↓ →"], color: "#e09052", label: "Rotate"  },
  { keys: ["Ctrl",  "+", "↑ ↓",], color: "#52b352", label: "Up or Down"    },
];

const SHOW_MS    = 3000;
const FADE_MS    = 400;
const OFFSET_Y   = -16; // px above click point
const TOOLTIP_W  = 220;
const TOOLTIP_H  = 220; // approx

export default function ControlsTooltip({ trigger }) {
  // trigger: { id, x, y, ts } — changes on each click
  const [visible, setVisible] = useState(false);
  const [fading,  setFading]  = useState(false);
  const [pos,     setPos]     = useState({ x: 0, y: 0 });
  const timerRef = useRef(null);

  useEffect(() => {
    if (!trigger) return;

    // Clear previous timer
    clearTimeout(timerRef.current);

    // Clamp position inside viewport
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const x  = Math.min(trigger.x, vw - TOOLTIP_W - 12);
    const y  = Math.max(12, Math.min(trigger.y + OFFSET_Y - TOOLTIP_H, vh - TOOLTIP_H - 12));

    setPos({ x, y });
    setFading(false);
    setVisible(true);

    timerRef.current = setTimeout(() => {
      setFading(true);
      setTimeout(() => setVisible(false), FADE_MS);
    }, SHOW_MS);

    return () => clearTimeout(timerRef.current);
  }, [trigger]);

  if (!visible) return null;

  return (
    <div
      className="absolute z-[100] pointer-events-none"
      style={{
        left:       pos.x,
        top:        pos.y,
        width:      TOOLTIP_W,
        opacity:    fading ? 0 : 1,
        transition: fading ? `opacity ${FADE_MS}ms ease` : "opacity 120ms ease",
      }}
    >
      <div className="bg-gray-900/95 backdrop-blur-sm rounded-xl border border-white/10 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-3 py-2 border-b border-white/8">
          <span className="font-mono text-[9px] text-white/40 tracking-[0.25em] uppercase">Controls</span>
        </div>

        {/* Rows */}
        <div className="px-3 py-2 flex flex-col gap-1.5">
          {ROWS.map(({ keys, color, label }, i) => (
            <div key={i} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 flex-wrap">
                {keys.map((k, ki) =>
                  k === "+" ? (
                    <span key={ki} className="text-white/30 font-mono text-[9px]">+</span>
                  ) : (
                    <kbd
                      key={ki}
                      className="px-1.5 py-0.5 rounded text-[9px] font-mono border"
                      style={{
                        backgroundColor: "rgba(255,255,255,0.08)",
                        borderColor:     "rgba(255,255,255,0.12)",
                        color:           "rgba(255,255,255,0.7)",
                      }}
                    >
                      {k}
                    </kbd>
                  )
                )}
              </div>
              <span className="font-mono text-[10px] font-bold flex-shrink-0" style={{ color }}>
                {label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}