"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { db } from "@/lib/firebase";
import { collection, getDocs, doc, setDoc } from "firebase/firestore";
import Viewer from "@/components/Scene/Viewer";
import Toolbar from "@/components/Scene/Toolbar";
import ModelList from "@/components/Scene/ModelList";
import ControlsTooltip from "../components/Scene/ControlsToolTip";
import { getOrigin } from "../components/Scene/SceneConfig";

// ─── Toast ────────────────────────────────────────────────────────────────────

function OverlapBanner({ visible }) {
  return (
    <div
      className="absolute bottom-0 left-0 right-0 z-[200] pointer-events-none flex justify-center pb-6 transition-all duration-300"
      style={{ opacity: visible ? 1 : 0, transform: visible ? "translateY(0)" : "translateY(8px)" }}
    >
      <div className="flex items-center gap-2.5 px-5 py-3 rounded-xl font-mono text-xs font-bold shadow-xl border"
        style={{ backgroundColor: "#fff1f0", borderColor: "#fca5a5", color: "#dc2626" }}
      >
        <span className="text-base leading-none">⚠</span>
        Models are overlapping — move them apart
      </div>
    </div>
  );
}

// ─── ModeIndicator ────────────────────────────────────────────────────────────
// Shows current transform mode when Shift or Ctrl is held.

function ModeIndicator({ mode }) {
  if (!mode) return null;
  const config = {
    rotate:   { label: "ROTATE MODE",   color: "#e09052", icon: "↻" },
    vertical: { label: "VERTICAL MODE", color: "#52b352", icon: "↕" },
  }[mode];
  if (!config) return null;

  return (
    <div className="absolute bottom-8 right-8 z-[200] pointer-events-none">
      <div
        className="flex items-center gap-2 px-3 py-2 rounded-xl font-mono text-xs font-bold border shadow-lg backdrop-blur"
        style={{
          backgroundColor: `${config.color}18`,
          borderColor:     `${config.color}40`,
          color:           config.color,
        }}
      >
        <span className="text-base leading-none">{config.icon}</span>
        {config.label}
      </div>
    </div>
  );
}

// ─── Home ─────────────────────────────────────────────────────────────────────

export default function Home() {
  const [models,       setModels]       = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [error,        setError]        = useState(null);
  const [is2D,         setIs2D]         = useState(false);
  const [selectedId,   setSelectedId]   = useState(null);
  const [coords,       setCoords]       = useState({});
  const [overlapping,  setOverlapping]  = useState(false);
  const [transformMode, setTransformMode] = useState(null); // "rotate" | "vertical" | null

  const [tooltipTrigger, setTooltipTrigger] = useState(null);
  const modelResetCallbacks    = useRef({});
  const modelRotationCallbacks = useRef({});

  // ── Keyboard mode detection ──────────────────────────────────────────────

  useEffect(() => {
    const down = (e) => {
      if (e.key === "Shift")   setTransformMode("rotate");
      if (e.key === "Control") setTransformMode("vertical");
      if (e.key === "Escape")  setSelectedId(null);
    };
    const up = (e) => {
      if (e.key === "Shift" || e.key === "Control") setTransformMode(null);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup",   up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup",   up);
    };
  }, []);

  // ── Callbacks ────────────────────────────────────────────────────────────

  const registerReset = useCallback((id, fn) => {
    modelResetCallbacks.current[id] = fn;
  }, []);

  const registerRotation = useCallback((id, fn) => {
    modelRotationCallbacks.current[id] = fn;
  }, []);

  const handleRotationCommit = useCallback((id, axis, radians) => {
    modelRotationCallbacks.current[id]?.(axis, radians);
  }, []);

  const handleCoordsChange = useCallback((id, position, rotation) => {
    setCoords((prev) => {
      const cur = prev[id];
      if (
        cur &&
        Math.abs(cur.position.x - position.x) < 0.001 &&
        Math.abs(cur.position.y - position.y) < 0.001 &&
        Math.abs(cur.position.z - position.z) < 0.001 &&
        Math.abs(cur.rotation.x - rotation.x) < 0.001 &&
        Math.abs(cur.rotation.y - rotation.y) < 0.001 &&
        Math.abs(cur.rotation.z - rotation.z) < 0.001
      ) return prev;
      return { ...prev, [id]: { position, rotation } };
    });
  }, []);

  const handleCollision = useCallback(() => {
    setOverlapping(true);
    setTimeout(() => setOverlapping(false), 2000);
  }, []);

  const handleShowTooltip = useCallback((id, x, y) => {
    setTooltipTrigger({ id, x, y, ts: Date.now() });
  }, []);

  // ── Fetch & initial Firestore seed ───────────────────────────────────────

  const fetchModels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await getDocs(collection(db, "models"));
      const data = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((m) => m.modelPath && typeof m.modelPath === "string");

      // For any model missing position/rotation in Firestore, write the origin
      // so subsequent loads always have a valid starting transform.
      await Promise.all(
        data
          .filter((m) => !m.position || !m.rotation)
          .map((m) => {
            const origin = getOrigin(m.id);
            return setDoc(
              doc(db, "models", m.id),
              { position: origin.position, rotation: origin.rotation },
              { merge: true }
            );
          })
      );

      // Ensure every model has position/rotation in memory too
      const seeded = data.map((m) => {
        if (m.position && m.rotation) return m;
        const origin = getOrigin(m.id);
        return { ...m, position: origin.position, rotation: origin.rotation };
      });

      setModels(seeded);
    } catch (err) {
      console.error("Fetch error:", err);
      setError("Failed to load scene.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchModels(); }, [fetchModels]);

  const handleDeselect   = useCallback(() => setSelectedId(null), []);
  const handleResetModel = useCallback((id) => modelResetCallbacks.current[id]?.(), []);


  return (
    <main className="h-screen w-full overflow-hidden relative bg-[#f0ede8]">
      <title>Nelson 3D</title>
      
      {!loading && !error && (
        <Viewer
          models={models}
          is2D={is2D}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onDeselect={handleDeselect}
          registerReset={registerReset}
          registerRotation={registerRotation}
          onCoordsChange={handleCoordsChange}
          onShowTooltip={handleShowTooltip}
          onCollision={handleCollision}
          onOverlapChange={setOverlapping}
        />
      )}



      {/* Initial data loading */}
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#f0ede8]">
          <div className="flex flex-col items-center gap-3">
            <div className="w-7 h-7 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" />
            <span className="font-mono text-[11px] text-gray-400 tracking-[0.3em] uppercase">
              Loading scene
            </span>
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#f0ede8]">
          <div className="flex flex-col items-center gap-4">
            <span className="font-mono text-sm text-red-400">{error}</span>
            <button
              onClick={fetchModels}
              className="px-4 py-2 bg-gray-900 text-white rounded-lg font-mono text-xs hover:bg-black transition-colors"
            >
              RETRY
            </button>
          </div>
        </div>
      )}

      {/* UI overlays */}
      <Toolbar is2D={is2D} onToggle2D={() => setIs2D((v) => !v)} />

      {!loading && !error && (
        <ModelList
          models={models}
          selectedId={selectedId}
          coords={coords}
          onSelect={setSelectedId}
          onResetModel={handleResetModel}
          onRotationCommit={handleRotationCommit}
        />
      )}

      <ControlsTooltip trigger={tooltipTrigger} />

      {/* Mode indicator — shows Shift/Ctrl mode while key is held */}
      {selectedId && <ModeIndicator mode={transformMode} />}

      {/* Overlap banner */}
      <OverlapBanner visible={overlapping} />

    </main>
  );
}