
export const MODEL_ORIGINS = {
  house_a: { position: { x: -2, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
  house_b: { position: { x:  2, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
};

// ─── Fallback for unlisted IDs ────────────────────────────────────────────────
// Models not in MODEL_ORIGINS are auto-placed 4m apart along X.
// This guarantees no two unknown models start at the same position.

const FALLBACK_SPACING = 4;
const fallbackSlots    = new Map();
let   nextSlot         = 1; // start at slot 1 — slot 0 reserved for origin area

export function getOrigin(id) {
  if (MODEL_ORIGINS[id]) return MODEL_ORIGINS[id];

  if (!fallbackSlots.has(id)) {
    fallbackSlots.set(id, nextSlot++);
  }

  const slot = fallbackSlots.get(id);
  return {
    position: { x: slot * FALLBACK_SPACING, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
  };
}