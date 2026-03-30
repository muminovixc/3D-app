"use client";
import { Fragment, useState, useCallback, useRef, useEffect } from "react";

// ─── Constants ────────────────────────────────────────────────────────────────

const AXES = [
  { key: "x", color: "#e05252" },
  { key: "y", color: "#52b352" },
  { key: "z", color: "#5285e0" },
];

const STEP_DEG = 5; // degrees per click on +/-

const fmt   = (v) => (v == null ? "—" : Number(v).toFixed(2));
const toDeg = (r) => (r == null ? 0 : (r * 180) / Math.PI);
const toRad = (d) => (d * Math.PI) / 180;
const fmtDeg = (r) => (r == null ? "—" : toDeg(r).toFixed(1) + "°");

// ─── RotationInput ────────────────────────────────────────────────────────────
// Three ways to change rotation:
// 1. Drag the axis label left/right (scrubber)
// 2. Click +/- buttons for 5° steps
// 3. Click the value text to type a number

function RotationInput({ value, color, axis, onCommit }) {
  const [editing,  setEditing]  = useState(false);
  const [draft,    setDraft]    = useState("");
  const inputRef  = useRef(null);
  const dragState = useRef(null); // { startX, startDeg }

  const currentDeg = toDeg(value ?? 0);

  // ── Text editing ──────────────────────────────────────────────────────────

  const openEdit = () => {
    setDraft(currentDeg.toFixed(1));
    setEditing(true);
    setTimeout(() => { inputRef.current?.select(); }, 0);
  };

  const commitEdit = (raw) => {
    const num = parseFloat(raw);
    if (!isNaN(num)) onCommit(axis, toRad(num));
    setEditing(false);
  };

  // ── Scrubber drag on label ────────────────────────────────────────────────

  const onLabelPointerDown = useCallback((e) => {
    e.preventDefault();
    dragState.current = { startX: e.clientX, startDeg: currentDeg };
    e.target.setPointerCapture(e.pointerId);
  }, [currentDeg]);

  const onLabelPointerMove = useCallback((e) => {
    if (!dragState.current) return;
    const dx  = e.clientX - dragState.current.startX;
    const newDeg = dragState.current.startDeg + dx * 0.5; // 0.5°/px
    onCommit(axis, toRad(newDeg));
  }, [axis, onCommit]);

  const onLabelPointerUp = useCallback((e) => {
    dragState.current = null;
    e.target.releasePointerCapture(e.pointerId);
  }, []);

  // ── Step buttons ──────────────────────────────────────────────────────────

  const step = useCallback((delta) => {
    onCommit(axis, toRad(currentDeg + delta));
  }, [axis, onCommit, currentDeg]);

  // Hold-to-repeat on step buttons
  const holdRef = useRef(null);
  const startHold = useCallback((delta) => {
    step(delta);
    holdRef.current = setInterval(() => step(delta), 120);
  }, [step]);
  const stopHold = useCallback(() => {
    clearInterval(holdRef.current);
  }, []);

  useEffect(() => () => clearInterval(holdRef.current), []);

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex items-center gap-1">
      {/* Draggable axis label */}
      <span
        className="font-mono text-[9px] font-bold w-3 flex-shrink-0 cursor-ew-resize select-none"
        style={{ color, touchAction: "none" }}
        onPointerDown={onLabelPointerDown}
        onPointerMove={onLabelPointerMove}
        onPointerUp={onLabelPointerUp}
        title="Drag to scrub"
      >
        {axis.toUpperCase()}
      </span>

      {/* Step down */}
      <button
        className="w-4 h-4 flex items-center justify-center rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 text-[10px] leading-none flex-shrink-0 select-none"
        onPointerDown={() => startHold(-STEP_DEG)}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        title={`-${STEP_DEG}°`}
      >−</button>

      {/* Value — click to type */}
      {editing ? (
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commitEdit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter")  { e.currentTarget.blur(); }
            if (e.key === "Escape") { setEditing(false); }
          }}
          className="flex-1 text-right font-mono text-[11px] tabular-nums rounded px-1 py-0.5 border border-gray-400 bg-white text-gray-900 outline-none min-w-0"
        />
      ) : (
        <span
          className="flex-1 text-right font-mono text-[11px] tabular-nums text-gray-800 cursor-text hover:text-gray-900 select-none px-1 min-w-0 truncate"
          onClick={openEdit}
          title="Click to type a value"
        >
          {toDeg(value ?? 0).toFixed(1)}°
        </span>
      )}

      {/* Step up */}
      <button
        className="w-4 h-4 flex items-center justify-center rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 text-[10px] leading-none flex-shrink-0 select-none"
        onPointerDown={() => startHold(STEP_DEG)}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        title={`+${STEP_DEG}°`}
      >+</button>
    </div>
  );
}

// ─── CoordTable ───────────────────────────────────────────────────────────────

function CoordTable({ position, rotation, onRotationCommit }) {
  return (
    <div className="pt-2 pb-2.5 px-3 flex flex-col gap-1">
      {/* Headers */}
      <div className="grid grid-cols-2 gap-x-2 mb-0.5">
        <p className="font-mono text-[8px] text-gray-400 tracking-[0.2em]">POSITION</p>
        <p className="font-mono text-[8px] text-gray-400 tracking-[0.2em]">ROTATION</p>
      </div>

      {AXES.map(({ key, color }) => (
        <div key={key} className="grid grid-cols-2 gap-x-2 items-center">
          {/* Position — read-only */}
          <div className="flex items-center justify-between pr-1">
            <span className="font-mono text-[9px] font-bold w-3 flex-shrink-0" style={{ color }}>
              {key.toUpperCase()}
            </span>
            <span className="font-mono text-[11px] text-gray-800 tabular-nums">
              {fmt(position?.[key])}
            </span>
          </div>

          {/* Rotation — scrubber + step + type */}
          <RotationInput
            axis={key}
            value={rotation?.[key]}
            color={color}
            onCommit={onRotationCommit}
          />
        </div>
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
    <div className={`rounded-xl border overflow-hidden transition-all duration-150 ${
      isSelected ? "border-gray-500 shadow-md" : "border-gray-200 shadow-sm hover:border-gray-300"
    }`}>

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
          className={`flex items-center justify-center w-7 h-7 rounded-lg font-mono text-base leading-none transition-all flex-shrink-0 ${
            isSelected
              ? "text-white/50 hover:text-white hover:bg-white/15"
              : "text-gray-300 hover:text-gray-700 hover:bg-gray-100"
          }`}
        >⟳</button>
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

      {/* Axis legend + scrubber hint */}
      <div className="bg-white/90 backdrop-blur border border-gray-200 rounded-xl px-4 py-2.5 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <p className="font-mono text-[8px] text-gray-400 tracking-[0.25em]">AXES</p>
          <p className="font-mono text-[8px] text-gray-300 tracking-wide">drag label · +/- · click</p>
        </div>
        <div className="flex items-center gap-4">
          {AXES.map(({ key, color }) => (
            <div key={key} className="flex items-center gap-1.5">
              <div className="w-4 h-[2px] rounded-full" style={{ backgroundColor: color }} />
              <span className="font-mono text-[10px] font-bold" style={{ color }}>{key.toUpperCase()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}