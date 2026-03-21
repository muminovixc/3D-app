"use client";
import { useMemo, useCallback, useRef, useEffect } from "react";
import { useGLTF } from "@react-three/drei";
import { useThree, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { db } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";
import { getOrigin } from "@/components/Scene/SceneConfig";

// ─── Constants ────────────────────────────────────────────────────────────────

const KB_MOVE_STEP         = 0.05;
const KB_ROTATE_STEP       = 0.03;
const KB_INTERVAL_MS       = 16;
const ROTATE_SENSITIVITY   = 0.008;
const VERTICAL_SENSITIVITY = 0.01;
const COORDS_HZ            = 20;
const COLLISION_COLOR      = new THREE.Color("#ff5544");

const toArray = ({ x, y, z }) => [x, y, z];

// ─── Collision helpers ────────────────────────────────────────────────────────
//
// Root problem: Box3.setFromObject includes roofs and overhangs,
// so boxes are much larger than visible walls → models stop too far apart.
//
// Solution: traverse actual vertex positions, discard any vertex above
// WALL_HEIGHT_RATIO of the full model height, then build XZ box from
// the remaining wall/foundation vertices only. This gives a footprint
// that matches the visible walls exactly, regardless of roof shape.

const WALL_HEIGHT_RATIO = 0.35; // keep lowest 35% of geometry

const _vpos = new THREE.Vector3();

function wallFootprint(object) {
  // Must be called after updateWorldMatrix(true,true)
  const fullBox = new THREE.Box3().setFromObject(object);
  const cutoffY = fullBox.min.y + (fullBox.max.y - fullBox.min.y) * WALL_HEIGHT_RATIO;

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let found = false;

  object.traverse((child) => {
    if (!child.isMesh || !child.geometry?.attributes?.position) return;
    const attr = child.geometry.attributes.position;
    const mat  = child.matrixWorld;
    for (let i = 0; i < attr.count; i++) {
      _vpos.fromBufferAttribute(attr, i).applyMatrix4(mat);
      if (_vpos.y > cutoffY) continue;
      if (_vpos.x < minX) minX = _vpos.x;
      if (_vpos.x > maxX) maxX = _vpos.x;
      if (_vpos.z < minZ) minZ = _vpos.z;
      if (_vpos.z > maxZ) maxZ = _vpos.z;
      found = true;
    }
  });

  if (!found) {
    // Fallback: use full box XZ if no wall geometry found
    return { minX: fullBox.min.x, maxX: fullBox.max.x, minZ: fullBox.min.z, maxZ: fullBox.max.z };
  }
  return { minX, maxX, minZ, maxZ };
}

function fpToBox3(fp) {
  return new THREE.Box3(
    new THREE.Vector3(fp.minX, -1e6, fp.minZ),
    new THREE.Vector3(fp.maxX,  1e6, fp.maxZ),
  );
}

function yRangeOverlaps(a, b) {
  // Full bounding box Y overlap check — stacked models don't collide
  const ba = new THREE.Box3().setFromObject(a);
  const bb = new THREE.Box3().setFromObject(b);
  return ba.min.y < bb.max.y && bb.min.y < ba.max.y;
}

function wallsCollide(fpA, fpB) {
  return fpToBox3(fpA).intersectsBox(fpToBox3(fpB));
}

// ── Generic transform-test-restore helper ─────────────────────────────────────

function withTransform(object, apply, restore, others) {
  apply();
  object.updateWorldMatrix(true, true);
  const fpA = wallFootprint(object);
  const hit = others.some((ref) => {
    if (!ref.current || ref.current === object) return false;
    if (!yRangeOverlaps(object, ref.current)) return false;
    ref.current.updateWorldMatrix(true, true);
    return wallsCollide(fpA, wallFootprint(ref.current));
  });
  restore();
  object.updateWorldMatrix(true, true);
  return hit;
}

function wouldOverlapAt(object, newX, newZ, others) {
  const ox = object.position.x, oz = object.position.z;
  return withTransform(
    object,
    () => { object.position.x = newX; object.position.z = newZ; },
    () => { object.position.x = ox;   object.position.z = oz;   },
    others,
  );
}

function wouldOverlapAtY(object, newY, others) {
  const oy = object.position.y;
  return withTransform(
    object,
    () => { object.position.y = newY; },
    () => { object.position.y = oy;   },
    others,
  );
}

function wouldOverlapAtRotY(object, newRotY, others) {
  const old = object.rotation.y;
  return withTransform(
    object,
    () => { object.rotation.y = newRotY; },
    () => { object.rotation.y = old;     },
    others,
  );
}

function wouldOverlapAtRot3(object, axis, newRot, others) {
  const old = object.rotation[axis];
  return withTransform(
    object,
    () => { object.rotation[axis] = newRot; },
    () => { object.rotation[axis] = old;    },
    others,
  );
}

function isOverlapping(object, others) {
  object.updateWorldMatrix(true, true);
  const fpA = wallFootprint(object);
  return others.some((ref) => {
    if (!ref.current || ref.current === object) return false;
    if (!yRangeOverlaps(object, ref.current)) return false;
    ref.current.updateWorldMatrix(true, true);
    return wallsCollide(fpA, wallFootprint(ref.current));
  });
}

// ─── usePlaneDrag ─────────────────────────────────────────────────────────────
// Drag with real-time collision blocking — model stops at the boundary,
// never enters another model.

function usePlaneDrag({ meshRef, allModelsRefs, lockOrbit, onDragEnd, shiftRef, ctrlRef }) {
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
        -((clientY - top) / height) *  2 + 1,
      ),
      camera,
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
    s.mode   = ctrlRef.current ? "vertical" : shiftRef.current ? "rotate" : "translate";

    if (s.mode === "translate") {
      const hit = getFloorPoint(clientX, clientY);
      if (hit) {
        s.offset.set(
          hit.x - meshRef.current.position.x,
          0,
          hit.z - meshRef.current.position.z,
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
      const mesh = meshRef.current;
      const others = allModelsRefs.current;

      if (s.mode === "translate") {
        const hit = getFloorPoint(e.clientX, e.clientY);
        if (hit) {
          const wantX = hit.x - s.offset.x;
          const wantZ = hit.z - s.offset.z;

          // Try full move first; if blocked, try X-only then Z-only
          if (!wouldOverlapAt(mesh, wantX, wantZ, others)) {
            mesh.position.x = wantX;
            mesh.position.z = wantZ;
          } else if (!wouldOverlapAt(mesh, wantX, mesh.position.z, others)) {
            mesh.position.x = wantX;
          } else if (!wouldOverlapAt(mesh, mesh.position.x, wantZ, others)) {
            mesh.position.z = wantZ;
          }
          // else: fully blocked — don't move at all
          mesh.updateMatrixWorld(true);
        }
      }

      if (s.mode === "rotate") {
        const wantRotY = mesh.rotation.y - dx * ROTATE_SENSITIVITY;
        if (!wouldOverlapAtRotY(mesh, wantRotY, others)) {
          mesh.rotation.y = wantRotY;
        }
      }

      if (s.mode === "vertical") {
        const wantY = Math.max(0, mesh.position.y - dy * VERTICAL_SENSITIVITY);
        if (!wouldOverlapAtY(mesh, wantY, others)) {
          mesh.position.y = wantY;
          mesh.updateMatrixWorld(true);
        }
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
  }, [gl, meshRef, allModelsRefs, lockOrbit, onDragEnd, getFloorPoint]);

  return { startDrag };
}

// ─── useKeyboardTransform ─────────────────────────────────────────────────────

function useKeyboardTransform({ meshRef, allModelsRefs, isSelectedRef, shiftRef, ctrlRef, onTransformEnd }) {
  const keys = useRef(new Set());

  const apply = useCallback(() => {
    const mesh = meshRef.current;
    if (!mesh || !isSelectedRef.current) return;

    const ctrl  = ctrlRef.current;
    const shift = shiftRef.current;
    const others = allModelsRefs.current;

    if (ctrl) {
      if (keys.current.has("ArrowUp")   || keys.current.has("w")) {
        const wantY = mesh.position.y + KB_MOVE_STEP;
        if (!wouldOverlapAtY(mesh, wantY, others)) mesh.position.y = wantY;
      }
      if (keys.current.has("ArrowDown") || keys.current.has("s")) {
        const wantY = Math.max(0, mesh.position.y - KB_MOVE_STEP);
        if (!wouldOverlapAtY(mesh, wantY, others)) mesh.position.y = wantY;
      }
    } else if (shift) {
      if (keys.current.has("ArrowUp")    || keys.current.has("w")) {
        const v = mesh.rotation.x - KB_ROTATE_STEP;
        if (!wouldOverlapAtRot3(mesh, "x", v, others)) mesh.rotation.x = v;
      }
      if (keys.current.has("ArrowDown")  || keys.current.has("s")) {
        const v = mesh.rotation.x + KB_ROTATE_STEP;
        if (!wouldOverlapAtRot3(mesh, "x", v, others)) mesh.rotation.x = v;
      }
      if (keys.current.has("ArrowLeft")  || keys.current.has("a")) {
        const v = mesh.rotation.y + KB_ROTATE_STEP;
        if (!wouldOverlapAtRotY(mesh, v, others)) mesh.rotation.y = v;
      }
      if (keys.current.has("ArrowRight") || keys.current.has("d")) {
        const v = mesh.rotation.y - KB_ROTATE_STEP;
        if (!wouldOverlapAtRotY(mesh, v, others)) mesh.rotation.y = v;
      }
      if (keys.current.has("q")) {
        const v = mesh.rotation.z + KB_ROTATE_STEP;
        if (!wouldOverlapAtRot3(mesh, "z", v, others)) mesh.rotation.z = v;
      }
      if (keys.current.has("e")) {
        const v = mesh.rotation.z - KB_ROTATE_STEP;
        if (!wouldOverlapAtRot3(mesh, "z", v, others)) mesh.rotation.z = v;
      }
    } else {
      const cx = mesh.position.x;
      const cz = mesh.position.z;
      let nx = cx;
      let nz = cz;
      if (keys.current.has("ArrowLeft")  || keys.current.has("a")) nx -= KB_MOVE_STEP;
      if (keys.current.has("ArrowRight") || keys.current.has("d")) nx += KB_MOVE_STEP;
      if (keys.current.has("ArrowUp")    || keys.current.has("w")) nz -= KB_MOVE_STEP;
      if (keys.current.has("ArrowDown")  || keys.current.has("s")) nz += KB_MOVE_STEP;

      if (nx !== cx || nz !== cz) {
        if (!wouldOverlapAt(mesh, nx, nz, others)) {
          mesh.position.x = nx;
          mesh.position.z = nz;
        } else if (!wouldOverlapAt(mesh, nx, cz, others)) {
          mesh.position.x = nx;
        } else if (!wouldOverlapAt(mesh, cx, nz, others)) {
          mesh.position.z = nz;
        }
        mesh.updateMatrixWorld(true);
      }
    }

    onTransformEnd();
  }, [meshRef, allModelsRefs, isSelectedRef, shiftRef, ctrlRef, onTransformEnd]);

  useEffect(() => {
    const MOVE_KEYS = new Set(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","w","a","s","d","q","e"]);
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

  const { scene }   = useGLTF(url);
  const clonedScene = useMemo(() => scene.clone(), [scene]);
  const origin      = useMemo(() => getOrigin(id), [id]);

  const initPosRef    = useRef(toArray(initialPosition));
  const initRotRef    = useRef(toArray(initialRotation));
  const committedRef  = useRef({ pos: initPosRef.current, rot: initRotRef.current });
  const isSelectedRef = useRef(isSelected);
  const shiftRef      = useRef(false);
  const ctrlRef       = useRef(false);
  const coordsTimer   = useRef(0);

  // Capture original material colors from clonedScene — before any rendering
  const originalColors = useMemo(() => {
    const map = new Map();
    clonedScene.traverse((child) => {
      if (!child.isMesh) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((mat) => {
        if (mat.color && !map.has(mat.uuid)) map.set(mat.uuid, mat.color.clone());
      });
    });
    return map;
  }, [clonedScene]);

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

  // ── Frame loop ─────────────────────────────────────────────────────────────

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    // Real-time overlap check for highlight + banner
    const colliding = isOverlapping(mesh, allModelsRefs.current);
    onOverlapChange?.(colliding);

    // Tint materials
    if (originalColors.size > 0) {
      const speed = delta * 8;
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
            const dr = Math.abs(mat.color.r - orig.r);
            const dg = Math.abs(mat.color.g - orig.g);
            const db = Math.abs(mat.color.b - orig.b);
            if (dr + dg + db < 0.01) {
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

  // ── Persist ────────────────────────────────────────────────────────────────

  const persist = useCallback(
    (position, rotation) =>
      setDoc(doc(db, "models", id), { position, rotation }, { merge: true })
        .catch((err) => console.error("Persist error:", err)),
    [id],
  );

  const commitTransform = useCallback(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const { position: p, rotation: r } = mesh;
    committedRef.current = { pos: [p.x, p.y, p.z], rot: [r.x, r.y, r.z] };
    persist({ x: p.x, y: p.y, z: p.z }, { x: r.x, y: r.y, z: r.z });
  }, [meshRef, persist]);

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

  // ── External rotation from UI input ───────────────────────────────────────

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
    meshRef,
    allModelsRefs,
    lockOrbit,
    onDragEnd: commitTransform,
    shiftRef,
    ctrlRef,
  });

  useKeyboardTransform({
    meshRef,
    allModelsRefs,
    isSelectedRef,
    shiftRef,
    ctrlRef,
    onTransformEnd: commitTransform,
  });

  const onPointerDown = useCallback((e) => {
    e.stopPropagation();
    onSelect(id);
    onShowTooltip?.(id, e.clientX, e.clientY);
    startDrag(e.clientX, e.clientY);
  }, [id, onSelect, onShowTooltip, startDrag]);

  return (
    <primitive
      ref={(node) => { if (node) meshRef.current = node; }}
      object={clonedScene}
      position={initPosRef.current}
      rotation={initRotRef.current}
      onPointerDown={onPointerDown}
    />
  );
}