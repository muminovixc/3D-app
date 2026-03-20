"use client";
import { Fragment, useState, useCallback } from "react";

// ─── Constants ────────────────────────────────────────────────────────────────

const AXES = [
  { key: "x", color: "#e05252" },
  { key: "y", color: "#52b352" },
  { key: "z", color: "#5285e0" },
];

const fmt   = (v) => (v == null ? "—" : Number(v).toFixed(2));
const toDeg = (r) => (r == null ? "" : ((r * 180) / Math.PI).toFixed(1));
const toRad = (d) => (parseFloat(d) * Math.PI) / 180;

// ─── RotationInput ────────────────────────────────────────────────────────────
// Editable input for a single rotation axis (value shown in degrees).
// Commits on Enter or blur. Rejects non-numeric input.

function RotationInput({ value, color, axis, onCommit }) {
  // Local draft — shows what user is typing; synced from prop when not focused
  const [draft,   setDraft]   = useState(null); // null = not editing
  const [focused, setFocused] = useState(false);

  const displayed = focused && draft !== null
    ? draft
    : (value == null ? "" : toDeg(value));

  const commit = useCallback((raw) => {
    const num = parseFloat(raw);
    if (!isNaN(num)) onCommit(axis, toRad(num));
    setDraft(null);
    setFocused(false);
  }, [axis, onCommit]);

  return (
    <div className="flex items-center justify-between gap-1">
      <span className="font-mono text-[9px] font-bold w-3 flex-shrink-0" style={{ color }}>
        {axis.toUpperCase()}
      </span>
      <input
        type="text"
        inputMode="decimal"
        value={displayed}
        onFocus={() => { setFocused(true); setDraft(toDeg(value) ?? ""); }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.currentTarget.blur(); }
          if (e.key === "Escape") { setDraft(null); setFocused(false); e.currentTarget.blur(); }
        }}
        className={`
          w-16 text-right font-mono text-[11px] tabular-nums rounded px-1 py-0.5
          border transition-colors outline-none
          ${focused
            ? "border-gray-400 bg-white text-gray-900"
            : "border-transparent bg-transparent text-gray-800 hover:border-gray-200 hover:bg-gray-50"
          }
        `}
      />
      <span className="font-mono text-[9px] text-gray-400 w-3">°</span>
    </div>
  );
}

// ─── CoordTable ───────────────────────────────────────────────────────────────

function CoordTable({ position, rotation, onRotationCommit }) {
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 pt-2 pb-2.5 px-3">
      {/* Headers */}
      <p className="font-mono text-[8px] text-gray-400 tracking-[0.2em] pb-1">POSITION</p>
      <p className="font-mono text-[8px] text-gray-400 tracking-[0.2em] pb-1">ROTATION</p>

      {/* Rows */}
      {AXES.map(({ key, color }) => (
        <Fragment key={key}>
          {/* Position — read-only display */}
          <div className="flex items-center justify-between pr-1">
            <span className="font-mono text-[9px] font-bold w-3 flex-shrink-0" style={{ color }}>
              {key.toUpperCase()}
            </span>
            <span className="font-mono text-[11px] text-gray-800 tabular-nums">
              {fmt(position?.[key])}
            </span>
          </div>

          {/* Rotation — editable */}
          <RotationInput
            axis={key}
            value={rotation?.[key]}
            color={color}
            onCommit={onRotationCommit}
          />
        </Fragment>
      ))}
    </div>
  );
}

// ─── ModelCard ────────────────────────────────────────────────────────────────

function ModelCard({ model, index, isSelected, coords, onSelect, onResetModel, onRotationCommit }) {
  const name = model.name ?? `Object_${String(index + 1).padStart(2, "0")}`;
  const pos  = coords?.position;
  const rot  = coords?.rotation;

  return (
    <div className={`
      rounded-xl border overflow-hidden transition-all duration-150
      ${isSelected
        ? "border-gray-500 shadow-md"
        : "border-gray-200 shadow-sm hover:border-gray-300"
      }
    `}>
      {/* Header */}
      <div className={`flex items-center gap-2 pl-3 pr-2 py-2.5 ${isSelected ? "bg-gray-900" : "bg-white"}`}>
        <button
          onClick={() => onSelect(isSelected ? null : model.id)}
          className="flex-1 flex items-center gap-2.5 min-w-0 text-left"
        >
          <span className={`w-2 h-2 rounded-full flex-shrink-0 ring-2 transition-all ${
            isSelected ? "bg-white ring-white/30" : "bg-transparent ring-gray-300"
          }`} />
          <span className={`font-mono text-xs font-bold truncate tracking-wide ${
            isSelected ? "text-white" : "text-gray-700"
          }`}>{name}</span>
        </button>

        <button
          onClick={() => onResetModel(model.id)}
          title="Reset to origin"
          className={`
            flex items-center justify-center w-7 h-7 rounded-lg
            font-mono text-base leading-none transition-all flex-shrink-0
            ${isSelected
              ? "text-white/50 hover:text-white hover:bg-white/15"
              : "text-gray-300 hover:text-gray-700 hover:bg-gray-100"
            }
          `}
        >
          ⟳
        </button>
      </div>

      {/* Coordinates */}
      <div className={`border-t ${isSelected ? "bg-gray-50 border-gray-200" : "bg-white border-gray-100"}`}>
        <CoordTable
          position={pos}
          rotation={rot}
          onRotationCommit={(axis, radians) => onRotationCommit(model.id, axis, radians)}
        />
      </div>
    </div>
  );
}

// ─── ModelList ────────────────────────────────────────────────────────────────

export default function ModelList({ models, selectedId, coords, onSelect, onResetModel, onRotationCommit }) {
  if (!models.length) return null;

  return (
    <div className="absolute top-5 right-5 z-50 w-60 flex flex-col gap-2">
      {models.map((m, i) => (
        <ModelCard
          key={m.id}
          model={m}
          index={i}
          isSelected={m.id === selectedId}
          coords={coords[m.id]}
          onSelect={onSelect}
          onResetModel={onResetModel}
          onRotationCommit={onRotationCommit}
        />
      ))}

      {/* Axis legend */}
      <div className="bg-white/90 backdrop-blur border border-gray-200 rounded-xl px-4 py-2.5 shadow-sm">
        <p className="font-mono text-[8px] text-gray-400 tracking-[0.25em] mb-2">AXES</p>
        <div className="flex items-center gap-4">
          {AXES.map(({ key, color }) => (
            <div key={key} className="flex items-center gap-1.5">
              <div className="w-4 h-[2px] rounded-full" style={{ backgroundColor: color }} />
              <span className="font-mono text-[10px] font-bold" style={{ color }}>
                {key.toUpperCase()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}