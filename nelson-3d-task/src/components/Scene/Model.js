"use client";
import { useMemo, useCallback, useRef, useEffect } from "react";
import { useGLTF } from "@react-three/drei";
import { useThree, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { db } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";
import { getOrigin } from "../Scene/SceneConfig";

// ─── Constants ────────────────────────────────────────────────────────────────

const SNAP_GRID            = 0.5;
const KB_MOVE_STEP         = 0.05;
const KB_ROTATE_STEP       = 0.03;
const KB_INTERVAL_MS       = 16;
const ROTATE_SENSITIVITY   = 0.008;
const VERTICAL_SENSITIVITY = 0.01;
const COORDS_HZ            = 20;
// Collision is checked at commit-time only (see xzFootprint + detectCollision).

const snapToGrid      = (v) => Math.round(v / SNAP_GRID) * SNAP_GRID;
const toArray         = ({ x, y, z }) => [x, y, z];
const COLLISION_COLOR = new THREE.Color("#ff5544");
const NORMAL_COLOR    = new THREE.Color("#ffffff");

// ─── usePlaneDrag ─────────────────────────────────────────────────────────────
// plain drag   → XZ translate
// Shift+drag   → Y rotate
// Ctrl+drag    → Y translate (vertical lift)

function usePlaneDrag({ meshRef, lockOrbit, onDragEnd, shiftRef, ctrlRef }) {
  const { camera, gl } = useThree();

  const state = useRef({
    active:  false,
    mode:    "translate",
    offset:  new THREE.Vector3(),
    prevX:   0,
    prevY:   0,
    plane:   new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
    rc:      new THREE.Raycaster(),
  });

  const getFloorPoint = useCallback((clientX, clientY) => {
    const { left, top, width, height } = gl.domElement.getBoundingClientRect();
    state.current.rc.setFromCamera(
      new THREE.Vector2(
        ((clientX - left) / width)  *  2 - 1,
        -((clientY - top) / height) *  2 + 1
      ),
      camera
    );
    const hit = new THREE.Vector3();
    return state.current.rc.ray.intersectPlane(state.current.plane, hit) ? hit : null;
  }, [camera, gl]);

  const startDrag = useCallback((clientX, clientY) => {
    if (!meshRef.current) return;
    const s  = state.current;
    s.prevX  = clientX;
    s.prevY  = clientY;
    s.active = true;

    if (ctrlRef.current) {
      s.mode = "vertical";
    } else if (shiftRef.current) {
      s.mode = "rotate";
    } else {
      s.mode = "translate";
      const hit = getFloorPoint(clientX, clientY);
      if (hit) {
        s.offset.set(
          hit.x - meshRef.current.position.x,
          0,
          hit.z - meshRef.current.position.z
        );
      }
    }

    lockOrbit(true);
  }, [meshRef, lockOrbit, getFloorPoint, shiftRef, ctrlRef]);

  useEffect(() => {
    const canvas = gl.domElement;

    const onMove = (e) => {
      const s = state.current;
      if (!s.active || !meshRef.current) return;

      const dy = e.clientY - s.prevY;
      const dx = e.clientX - s.prevX;

      if (s.mode === "translate") {
        const hit = getFloorPoint(e.clientX, e.clientY);
        if (hit) {
          meshRef.current.position.x = hit.x - s.offset.x;
          meshRef.current.position.z = hit.z - s.offset.z;
        }
      }

      if (s.mode === "rotate") {
        meshRef.current.rotation.y -= dx * ROTATE_SENSITIVITY;
      }

      if (s.mode === "vertical") {
        meshRef.current.position.y = Math.max(0, meshRef.current.position.y - dy * VERTICAL_SENSITIVITY);
      }

      s.prevX = e.clientX;
      s.prevY = e.clientY;
    };

    const onUp = () => {
      if (!state.current.active) return;
      state.current.active = false;
      lockOrbit(false);
      onDragEnd();
    };

    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup",   onUp);
    return () => {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup",   onUp);
    };
  }, [gl, meshRef, lockOrbit, onDragEnd, getFloorPoint]);

  return { startDrag };
}

// ─── useKeyboardTransform ─────────────────────────────────────────────────────
// Key map (when model selected):
//
//   Plain          →  XZ translate   (W/S = Z,  A/D = X,  arrows same)
//   Shift+W/S / ↑↓ →  rotate X axis  (pitch)
//   Shift+A/D / ←→ →  rotate Y axis  (yaw)
//   Shift+Q/E      →  rotate Z axis  (roll)
//   Ctrl+W/S / ↑↓  →  Y translate    (lift / lower)

function useKeyboardTransform({ meshRef, isSelectedRef, shiftRef, ctrlRef, onTransformEnd }) {
  const keys = useRef(new Set());

  const apply = useCallback(() => {
    const mesh = meshRef.current;
    if (!mesh || !isSelectedRef.current) return;

    let moved = false;
    const ctrl  = ctrlRef.current;
    const shift = shiftRef.current;

    if (ctrl) {
      if (keys.current.has("ArrowUp")   || keys.current.has("w")) { mesh.position.y = Math.max(0, mesh.position.y + KB_MOVE_STEP); moved = true; }
      if (keys.current.has("ArrowDown") || keys.current.has("s")) { mesh.position.y = Math.max(0, mesh.position.y - KB_MOVE_STEP); moved = true; }
    } else if (shift) {
      // Full 3-axis rotation
      if (keys.current.has("ArrowUp")    || keys.current.has("w")) { mesh.rotation.x -= KB_ROTATE_STEP; moved = true; } // pitch up
      if (keys.current.has("ArrowDown")  || keys.current.has("s")) { mesh.rotation.x += KB_ROTATE_STEP; moved = true; } // pitch down
      if (keys.current.has("ArrowLeft")  || keys.current.has("a")) { mesh.rotation.y += KB_ROTATE_STEP; moved = true; } // yaw left
      if (keys.current.has("ArrowRight") || keys.current.has("d")) { mesh.rotation.y -= KB_ROTATE_STEP; moved = true; } // yaw right
      if (keys.current.has("q"))                                    { mesh.rotation.z += KB_ROTATE_STEP; moved = true; } // roll CCW
      if (keys.current.has("e"))                                    { mesh.rotation.z -= KB_ROTATE_STEP; moved = true; } // roll CW
    } else {
      // XZ translate
      if (keys.current.has("ArrowLeft")  || keys.current.has("a")) { mesh.position.x -= KB_MOVE_STEP; moved = true; }
      if (keys.current.has("ArrowRight") || keys.current.has("d")) { mesh.position.x += KB_MOVE_STEP; moved = true; }
      if (keys.current.has("ArrowUp")    || keys.current.has("w")) { mesh.position.z -= KB_MOVE_STEP; moved = true; }
      if (keys.current.has("ArrowDown")  || keys.current.has("s")) { mesh.position.z += KB_MOVE_STEP; moved = true; }
    }

    if (moved) onTransformEnd();
  }, [meshRef, isSelectedRef, shiftRef, ctrlRef, onTransformEnd]);

  useEffect(() => {
    const MOVE_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "w", "a", "s", "d", "q", "e"]);
    let interval = null;

    const onKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (!MOVE_KEYS.has(e.key) || !isSelectedRef.current) return;
      e.preventDefault();
      keys.current.add(e.key);
      if (!interval) { apply(); interval = setInterval(apply, KB_INTERVAL_MS); }
    };

    const onKeyUp = (e) => {
      keys.current.delete(e.key);
      if (keys.current.size === 0 && interval) { clearInterval(interval); interval = null; }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup",   onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup",   onKeyUp);
      if (interval) clearInterval(interval);
    };
  }, [apply, isSelectedRef]);
}

// ─── Collision helpers ────────────────────────────────────────────────────────
// Strategy: measure only the ground-level footprint by clamping the bounding
// box to the lower 30% of the model's height. This excludes roofs, overhangs,
// and chimneys that inflate Box3 far beyond the visible wall footprint.

function groundFootprintRadius(object) {
  const box  = new THREE.Box3().setFromObject(object);
  const h    = box.max.y - box.min.y;
  // Clamp to lower 30% of height — walls, foundations, doors
  const groundBox = new THREE.Box3(
    new THREE.Vector3(box.min.x, box.min.y,          box.min.z),
    new THREE.Vector3(box.max.x, box.min.y + h * 0.3, box.max.z),
  );
  const size = new THREE.Vector3();
  groundBox.getSize(size);
  // Circle radius = half of average XZ dimension
  return (size.x + size.z) / 4;
}

function modelsOverlap(a, b) {
  // First check vertical separation — if models don't share the same Y range
  // (one is stacked above the other), they can't overlap regardless of XZ.
  const boxA = new THREE.Box3().setFromObject(a);
  const boxB = new THREE.Box3().setFromObject(b);
  if (boxA.min.y >= boxB.max.y || boxB.min.y >= boxA.max.y) return false;

  // XZ ground footprint circle test
  const rA   = groundFootprintRadius(a);
  const rB   = groundFootprintRadius(b);
  const dx   = a.position.x - b.position.x;
  const dz   = a.position.z - b.position.z;
  const dist = Math.sqrt(dx * dx + dz * dz);
  return dist < rA + rB;
}

// ─── Model ────────────────────────────────────────────────────────────────────

export default function Model({
  id,
  url,
  initialPosition,
  initialRotation,
  lockOrbit,
  allModelsRefs,
  meshRef,
  isSelected,
  onSelect,
  registerReset,
  onCoordsChange,
  onShowTooltip,
  onCollision,
  onOverlapChange,
  registerRotation,
}) {
  if (!url) return null;

  const { scene }      = useGLTF(url);
  const clonedScene    = useMemo(() => scene.clone(), [scene]);
  const origin         = useMemo(() => getOrigin(id), [id]);

  const initPosRef     = useRef(toArray(initialPosition));
  const initRotRef     = useRef(toArray(initialRotation));
  const committedRef   = useRef({ pos: initPosRef.current, rot: initRotRef.current });
  const isSelectedRef  = useRef(isSelected);
  const shiftRef       = useRef(false);
  const ctrlRef        = useRef(false);
  const coordsTimer    = useRef(0);

  useEffect(() => { isSelectedRef.current = isSelected; }, [isSelected]);

  useEffect(() => {
    const down = (e) => {
      if (e.key === "Shift")   shiftRef.current = true;
      if (e.key === "Control") ctrlRef.current  = true;
    };
    const up = (e) => {
      if (e.key === "Shift")   shiftRef.current = false;
      if (e.key === "Control") ctrlRef.current  = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup",   up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup",   up);
    };
  }, []);

  // ── Frame loop ────────────────────────────────────────────────────────────
  // originalColors: captured from clonedScene at memo time — before any
  // rendering occurs, guaranteeing untainted original material colors.

  // Capture original colors from clonedScene immediately — before any
  // frame is rendered and before collision tinting can corrupt them.
  const originalColors = useMemo(() => {
    const map = new Map();
    clonedScene.traverse((child) => {
      if (!child.isMesh) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((mat) => {
        if (mat.color && !map.has(mat.uuid)) {
          map.set(mat.uuid, mat.color.clone());
        }
      });
    });
    return map;
  }, [clonedScene]);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    // Real-time collision check — ground footprint circles
    const colliding = allModelsRefs.current.some((ref) => {
      if (!ref.current || ref.current === mesh) return false;
      return modelsOverlap(mesh, ref.current);
    });

    onOverlapChange?.(colliding);

    // Tint materials: lerp toward red when colliding, snap back to original when clear
    if (originalColors.size > 0) {
      const speed = delta * 8; // ~0.5s transition
      mesh.traverse((child) => {
        if (!child.isMesh) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((mat) => {
          if (!mat.color) return;
          const orig = originalColors.get(mat.uuid);
          if (!orig) return;
          if (colliding) {
            mat.color.lerp(COLLISION_COLOR, Math.min(speed, 1));
          } else {
            // Snap to original once close enough — prevents infinite lerp
            if (mat.color.r === orig.r && mat.color.g === orig.g && mat.color.b === orig.b) return;
            const dr = mat.color.r - orig.r;
            const dg = mat.color.g - orig.g;
            const db = mat.color.b - orig.b;
            if (Math.abs(dr) + Math.abs(dg) + Math.abs(db) < 0.01) {
              mat.color.copy(orig);
            } else {
              mat.color.lerp(orig, Math.min(speed, 1));
            }
          }
        });
      });
    }

    // Throttled coord push
    coordsTimer.current += delta;
    if (coordsTimer.current < 1 / COORDS_HZ) return;
    coordsTimer.current = 0;
    const { x, y, z }             = mesh.position;
    const { x: rx, y: ry, z: rz } = mesh.rotation;
    onCoordsChange?.(id, { x, y, z }, { x: rx, y: ry, z: rz });
  });

  // ── Persist & collision ────────────────────────────────────────────────────

  const persist = useCallback(
    (position, rotation) =>
      setDoc(doc(db, "models", id), { position, rotation }, { merge: true })
        .catch((err) => console.error("Persist error:", err)),
    [id]
  );

  const detectCollision = useCallback(() => {
    if (!meshRef.current) return false;
    return allModelsRefs.current.some((ref) => {
      if (!ref.current || ref.current === meshRef.current) return false;
      return modelsOverlap(meshRef.current, ref.current);
    });
  }, [meshRef, allModelsRefs]);

  const commitTransform = useCallback(() => {
    if (!meshRef.current) return;
    if (detectCollision()) {
      // Rollback position but keep red highlight briefly so user sees why
      meshRef.current.position.set(...committedRef.current.pos);
      meshRef.current.rotation.set(...committedRef.current.rot);
      onCollision?.();
      return;
    }
    const { position: p, rotation: r } = meshRef.current;
    committedRef.current = { pos: [p.x, p.y, p.z], rot: [r.x, r.y, r.z] };
    persist({ x: p.x, y: p.y, z: p.z }, { x: r.x, y: r.y, z: r.z });
  }, [meshRef, detectCollision, persist]);

  // ── Reset ──────────────────────────────────────────────────────────────────

  useEffect(() => {
    registerReset?.(id, () => {
      const mesh = meshRef.current;
      if (!mesh) return;
      const pos = toArray(origin.position);
      const rot = toArray(origin.rotation);
      mesh.position.set(...pos);
      mesh.rotation.set(...rot);
      mesh.updateMatrixWorld(true);
      committedRef.current = { pos, rot };
      persist(origin.position, origin.rotation);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── External rotation (from UI input) ────────────────────────────────────

  useEffect(() => {
    registerRotation?.(id, (axis, radians) => {
      const mesh = meshRef.current;
      if (!mesh) return;
      mesh.rotation[axis] = radians;
      mesh.updateMatrixWorld(true);
      const { position: p, rotation: r } = mesh;
      committedRef.current = { pos: [p.x, p.y, p.z], rot: [r.x, r.y, r.z] };
      persist({ x: p.x, y: p.y, z: p.z }, { x: r.x, y: r.y, z: r.z });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Drag & keyboard ────────────────────────────────────────────────────────

  const { startDrag } = usePlaneDrag({
    meshRef, lockOrbit, onDragEnd: commitTransform, shiftRef, ctrlRef,
  });

  useKeyboardTransform({
    meshRef, isSelectedRef, shiftRef, ctrlRef, onTransformEnd: commitTransform,
  });

  const onPointerDown = useCallback((e) => {
    e.stopPropagation();
    onSelect(id);
    onShowTooltip?.(id, e.clientX, e.clientY);
    startDrag(e.clientX, e.clientY);
  }, [id, onSelect, onShowTooltip, startDrag]);

  return (
    <primitive
      ref={(node) => {
        if (!node) return;
        meshRef.current = node;
      }}
      object={clonedScene}
      position={initPosRef.current}
      rotation={initRotRef.current}
      onPointerDown={onPointerDown}
    />
  );
}