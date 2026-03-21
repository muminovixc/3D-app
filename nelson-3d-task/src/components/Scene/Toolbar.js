"use client";

export default function Toolbar({ is2D, onToggle2D }) {
  return (
    <div className="absolute top-5 left-5 z-50 flex flex-col gap-2 select-none">

      {/* Brand */}
      <div className="bg-white border border-gray-200 rounded-xl shadow-sm px-4 py-3 flex items-center gap-3">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <rect x="0" y="0" width="7" height="7" rx="1.5" fill="#111" />
          <rect x="9" y="0" width="7" height="7" rx="1.5" fill="#111" opacity="0.25" />
          <rect x="0" y="9" width="7" height="7" rx="1.5" fill="#111" opacity="0.25" />
          <rect x="9" y="9" width="7" height="7" rx="1.5" fill="#111" opacity="0.1"  />
        </svg>
        <span className="font-mono font-black text-sm text-gray-900 tracking-widest">NELSON 3D</span>
      </div>

      {/* View toggle */}
      <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
        <SectionLabel>View</SectionLabel>
        <div className="flex mx-2 mb-2 bg-gray-100 rounded-lg p-0.5">
          {["3D", "2D"].map((label) => {
            const active = label === "2D" ? is2D : !is2D;
            return (
              <button
                key={label}
                onClick={() => (label === "2D") !== is2D && onToggle2D()}
                className={`flex-1 py-1.5 rounded-md font-mono text-[11px] font-bold transition-all ${
                  active ? "bg-white text-gray-900 shadow-sm" : "text-gray-400 hover:text-gray-600"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick reference — collapsed, just the modifier keys */}
      <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
        <SectionLabel>Modifier keys</SectionLabel>
        <div className="pb-3 px-3 flex flex-col gap-2">
          <ModifierRow mod="← ↑ ↓ → OR drag"     color="#5285e0" label="Move"   />
          <ModifierRow mod="Shift + ← ↑ ↓ →" color="#e09052" label="Rotate"    />
          <ModifierRow mod="Ctrl + ↑ ↓ "  color="#52b352" label="Up or Down"    />
        </div>
        <div className="px-3 pb-3">
          <p className="font-mono text-[9px] text-gray-400 leading-relaxed">
            Click any model to see full controls.
          </p>
        </div>
      </div>

      {/* Shortcuts */}
      <div className="bg-white border border-gray-100 rounded-xl shadow-sm overflow-hidden">
        <SectionLabel>Shortcuts</SectionLabel>
        <div className="pb-3 px-3 flex flex-col gap-1.5">
          {[["Esc", "Deselect"], ["⟳", "Reset to origin"]].map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between gap-2">
              <kbd className="px-1.5 py-0.5 bg-gray-100 text-gray-600 text-[9px] font-mono rounded border border-gray-200">
                {key}
              </kbd>
              <span className="text-[9px] text-gray-400 font-mono">{desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SectionLabel({ children }) {
  return (
    <div className="px-3 pt-2.5 pb-1.5">
      <span className="font-mono text-[9px] text-gray-400 tracking-[0.25em] uppercase">{children}</span>
    </div>
  );
}

function ModifierRow({ mod, color, label }) {
  return (
    <div className="flex items-center justify-between">
      <kbd className="px-2 py-0.5 bg-gray-100 text-gray-600 text-[9px] font-mono rounded border border-gray-200 min-w-[40px] text-center">
        {mod}
      </kbd>
      <span className="font-mono text-[10px] font-bold" style={{ color }}>{label}</span>
    </div>
  );
}