"use client";
import {
  useRef,
  useState,
  useEffect,
  useMemo,
  createRef,
  Suspense,
  useCallback,
} from "react";
import { Canvas, useThree, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  OrbitControls,
  PerspectiveCamera,
  OrthographicCamera,
  Environment,
  ContactShadows,
  GizmoHelper,
  GizmoViewport,
  Grid,
} from "@react-three/drei";
import Model from "./Model";

// ─── Constants ────────────────────────────────────────────────────────────────

const BG_COLOR = new THREE.Color("#f0ede8");
const CAMERA_2D_Y = 40;
const UP_3D = new THREE.Vector3(0, 1, 0);
const UP_2D = new THREE.Vector3(0, 0, -1);
const PADDING = 1.5;
const MAX_RETRIES = 90; // frames to wait for meshes to mount (~1.5s @ 60fps)
const FIT_FILL = 0.65; // fraction of viewport the scene should occupy in 2D

// ─── getSceneBounds ───────────────────────────────────────────────────────────

function getSceneBounds(modelRefs, fallbackModels) {
  const box = new THREE.Box3();
  let hit = false;

  Object.values(modelRefs).forEach((ref) => {
    if (!ref.current) return;
    const b = new THREE.Box3().setFromObject(ref.current);
    if (!b.isEmpty()) {
      box.union(b);
      hit = true;
    }
  });

  if (!hit) {
    fallbackModels.forEach((m) => {
      const p = new THREE.Vector3(m.position?.x ?? 0, 0, m.position?.z ?? 0);
      box.expandByPoint(p);
    });
    box.expandByScalar(3);
  }

  return box;
}

// ─── TopDownLock ──────────────────────────────────────────────────────────────

function TopDownLock({ orbitRef }) {
  const { camera } = useThree();
  useFrame(() => {
    const ctrl = orbitRef.current;
    if (!ctrl) return;
    const { x, z } = ctrl.target;
    camera.position.set(x, CAMERA_2D_Y, z);
    camera.up.copy(UP_2D);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld();
  });
  return null;
}

// ─── FitCamera ────────────────────────────────────────────────────────────────
// Fires when trigger increments. Retries until real mesh geometry is available.

function FitCamera({ trigger, is2D, orbitRef, modelRefs, fallbackModels }) {
  const { camera, size: canvasSize } = useThree();
  const lastTrigger = useRef(null);
  const retries = useRef(0);

  useFrame(() => {
    const ctrl = orbitRef.current;
    if (!ctrl) return;

    // New trigger — reset retry counter
    if (trigger !== lastTrigger.current) {
      lastTrigger.current = trigger;
      retries.current = 0;
    }

    if (retries.current < 0 || retries.current > MAX_RETRIES) return;

    // Wait until at least one mesh has real geometry
    const hasMesh = Object.values(modelRefs).some((ref) => {
      if (!ref.current) return false;
      const size = new THREE.Vector3();
      new THREE.Box3().setFromObject(ref.current).getSize(size);
      return size.length() > 0.01;
    });

    if (!hasMesh) {
      retries.current++;
      return;
    }

    retries.current = -1; // done

    const box = getSceneBounds(modelRefs, fallbackModels);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    const span = Math.max(size.x, size.z, size.y, 2) * PADDING;

    if (is2D) {
      ctrl.target.set(center.x, 0, center.z);
      camera.position.set(center.x, CAMERA_2D_Y, center.z);
      camera.up.copy(UP_2D);
      camera.lookAt(center.x, 0, center.z);

      if (camera.isOrthographicCamera) {
        // Pixels per world unit = zoom. We want span world-units → FIT_FILL of viewport.
        const minPx = Math.min(canvasSize.width, canvasSize.height);
        camera.zoom = (minPx * FIT_FILL) / span;
        camera.updateProjectionMatrix();
      }
    } else {
      const dist = span * 1.1;
      ctrl.target.set(center.x, 0, center.z);
      camera.position.set(center.x + dist, dist * 0.75, center.z + dist);
      camera.up.copy(UP_3D);
      camera.lookAt(ctrl.target);
    }

    ctrl.update();
  });

  return null;
}

// ─── SceneFloor ───────────────────────────────────────────────────────────────

function SceneFloor() {
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, -0.002, 0]}
      receiveShadow
    >
      <circleGeometry args={[30, 64]} />
      <meshStandardMaterial color="#e8e4de" roughness={1} metalness={0} />
    </mesh>
  );
}

// ─── SceneLoader ─────────────────────────────────────────────────────────────
// DOM overlay shown while GLBs are loading. Hides once SceneReadySignal mounts.

function SceneLoader({ visible }) {
  if (!visible) return null;
  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10 bg-[#f0ede8]/60 backdrop-blur-[2px]">
      <div className="flex flex-col items-center gap-3">
        <div className="w-6 h-6 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" />
        <span className="font-mono text-[10px] text-gray-400 tracking-[0.3em] uppercase">
          Loading models
        </span>
      </div>
    </div>
  );
}

// Renders inside Suspense — when it mounts, Suspense has resolved.
function SceneReadySignal({ onReady }) {
  useEffect(() => {
    onReady();
  }, [onReady]);
  return null;
}

// ─── Viewer ───────────────────────────────────────────────────────────────────

export default function Viewer({
  models,
  is2D,
  selectedId,
  onSelect,
  onDeselect,
  registerReset,
  onCoordsChange,
  onShowTooltip,
  onCollision,
  onOverlapChange,
  registerRotation,
}) {
  const [orbitEnabled, setOrbitEnabled] = useState(true);
  const orbitRef = useRef();
  const [fitTrigger, setFitTrigger] = useState(0);

  // Trigger fit on mode toggle
  useEffect(() => {
    setFitTrigger((n) => n + 1);
  }, [is2D]);

  // Trigger fit once models are loaded
  useEffect(() => {
    if (models.length > 0) setFitTrigger((n) => n + 1);
  }, [models]);

  const modelRefs = useMemo(
    () => models.reduce((acc, m) => ({ ...acc, [m.id]: createRef() }), {}),
    [models],
  );

  const allRefsArray = useRef([]);
  useEffect(() => {
    allRefsArray.current = Object.values(modelRefs);
  }, [modelRefs]);

  const lockOrbit = useCallback((lock) => setOrbitEnabled(!lock), []);

  const [sceneReady, setSceneReady] = useState(false);
  const onSceneReady = useCallback(() => setSceneReady(true), []);

  return (
    <div className="relative w-full h-full">
    <title>Nelson 3D</title>
      <SceneLoader visible={!sceneReady} />
      <Canvas
        shadows
        dpr={[1, 2]}
        onPointerMissed={onDeselect}
        onCreated={({ scene }) => {
          scene.background = BG_COLOR;
        }}
      >
        <Suspense fallback={null}>
          {is2D ? (
            <OrthographicCamera
              makeDefault
              position={[0, CAMERA_2D_Y, 0]}
              up={UP_2D.toArray()}
              zoom={60}
              near={0.1}
              far={500}
            />
          ) : (
            <PerspectiveCamera
              makeDefault
              position={[8, 8, 8]}
              fov={45}
              near={0.1}
              far={1000}
            />
          )}

          {is2D && <TopDownLock orbitRef={orbitRef} />}

          <FitCamera
            trigger={fitTrigger}
            is2D={is2D}
            orbitRef={orbitRef}
            modelRefs={modelRefs}
            fallbackModels={models}
          />

          <OrbitControls
            ref={orbitRef}
            enabled={orbitEnabled}
            makeDefault
            enableRotate={!is2D}
            enablePan
            screenSpacePanning={false}
            minPolarAngle={0}
            maxPolarAngle={is2D ? 0 : Math.PI / 2.1}
            enableDamping
            dampingFactor={0.08}
            rotateSpeed={0.6}
            zoomSpeed={0.8}
            mouseButtons={{
              LEFT: is2D ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
              MIDDLE: THREE.MOUSE.DOLLY,
              RIGHT: THREE.MOUSE.PAN,
            }}
          />

          <SceneFloor />

          <Grid
            position={[0, 0.001, 0]}
            infiniteGrid
            fadeDistance={35}
            fadeStrength={3}
            cellSize={0.5}
            cellThickness={0.6}
            cellColor="#b8b4ae"
            sectionSize={5}
            sectionThickness={1.5}
            sectionColor="#888480"
          />

          <axesHelper args={[4]} />

          <GizmoHelper alignment="bottom-right" margin={[80, 80]}>
            <GizmoViewport
              axisColors={["#e05252", "#52b352", "#5285e0"]}
              labelColor="#111"
              hideNegativeAxes
            />
          </GizmoHelper>

          <ambientLight intensity={1.0} color="#fff6ee" />
          <directionalLight
            position={[6, 12, 8]}
            intensity={1.6}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-near={0.1}
            shadow-camera-far={60}
            shadow-camera-left={-15}
            shadow-camera-right={15}
            shadow-camera-top={15}
            shadow-camera-bottom={-15}
          />
          <directionalLight
            position={[-8, 6, -6]}
            intensity={0.5}
            color="#c8e0ff"
          />
          <ContactShadows
            position={[0, 0.001, 0]}
            opacity={0.25}
            scale={30}
            blur={2.5}
            far={6}
          />
          <Environment preset="apartment" />

          {models.map((m) =>
            m.modelPath && modelRefs[m.id] ? (
              <Model
                key={m.id}
                id={m.id}
                url={m.modelPath}
                initialPosition={m.position}
                initialRotation={m.rotation}
                lockOrbit={lockOrbit}
                meshRef={modelRefs[m.id]}
                allModelsRefs={allRefsArray}
                isSelected={selectedId === m.id}
                onSelect={onSelect}
                registerReset={registerReset}
                onCoordsChange={onCoordsChange}
                onShowTooltip={onShowTooltip}
                onCollision={onCollision}
                onOverlapChange={onOverlapChange}
                registerRotation={registerRotation}
              />
            ) : null,
          )}

          {/* Signals to the DOM overlay that all models have loaded */}
          <SceneReadySignal onReady={onSceneReady} />
        </Suspense>
      </Canvas>
    </div>
  );
}
