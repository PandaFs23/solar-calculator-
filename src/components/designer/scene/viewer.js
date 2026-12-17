import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createStage } from "./stage";
import { createModel } from "./model";
import { disposeTree } from "./resources";

export function createViewer(container) {
  const canvas = document.createElement("canvas");
  const options = { antialias: true, powerPreference: "high-performance" };
  const context = canvas.getContext("webgl2", options);
  if (!context) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context, ...options });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  // Three r187 removed PCFSoftShadowMap; PCF now uses a soft Vogel disk filter.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  canvas.setAttribute("aria-label", "3D solar design. Drag to orbit, scroll to zoom, click to select.");
  Object.assign(canvas.style, { display: "block", position: "absolute", inset: 0, width: "100%", height: "100%", cursor: "grab" });
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const stage = createStage(scene);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.2, 700);
  camera.position.set(11, 11.5, 17);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  controls.dampingFactor = 0.13;
  controls.rotateSpeed = 0.65;
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI * 0.485;

  let model, selected, hovered, onSurface, onArray, down, pointer;
  let frame = 0, visible = false, dirty = false, fitDistance = 0;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const hits = [];
  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    ray.setFromCamera(ndc, camera);
    hits.length = 0;
    // Depth-test the panel frames together with their hosts. Panels sit proud
    // of the surface, but a panel on a hidden wall must not steal the click.
    ray.intersectObjects(model.targets, false, hits);
    return hits[0]?.object.userData;
  }

  function schedule() {
    if (visible && !frame) frame = requestAnimationFrame(render);
  }
  function invalidate() {
    dirty = true;
    schedule();
  }
  function relight() {
    renderer.shadowMap.needsUpdate = true;
    invalidate();
  }
  function hover(next) {
    canvas.style.cursor = next ? "pointer" : "grab";
    if (hovered === next) return;
    hovered = next;
    model?.highlight(selected, hovered);
    invalidate();
  }
  function render() {
    frame = 0;
    if (!model || !visible) return;
    // 'change' schedules the next frame only while inertia is active.
    controls.update();
    if (pointer) {
      camera.updateMatrixWorld();
      hover(pick(pointer));
      pointer = null;
    }
    // Moving inside the same pick target needs a ray test, not a redraw.
    if (!dirty) return;
    dirty = false;
    scene.fog.near = controls.getDistance() + model.radius * 0.45;
    scene.fog.far = scene.fog.near + model.radius * 3;
    renderer.render(scene, camera);
  }

  function fit() {
    if (!model || !visible) return;
    const { radius, height } = model;
    const targetY = height * 0.38;
    const distance = Math.max(radius * 2.81, radius * 3.42 / camera.aspect, height * 2.1 + radius);
    // Retain the user's orbit, zoom and pan across prop changes and resizes.
    const scale = distance / (fitDistance || camera.position.distanceTo(controls.target));
    camera.position.sub(controls.target).multiplyScalar(scale);
    controls.target.y = targetY;
    controls.cursor.y = targetY;
    controls.maxTargetRadius = radius * 0.72;
    controls.minDistance = Math.max(3, radius * 0.48);
    controls.maxDistance = distance * 2.3;
    camera.position.add(controls.target);
    controls.update();
    fitDistance = distance;
    stage.fit(radius, height, container.clientHeight, camera.fov);
    invalidate();
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = container;
    visible = w > 0 && h > 0;
    if (!visible) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    // Make room for the near side of the ground dial below the house.
    camera.setViewOffset(w, h, 0, h * 0.065, w, h);
    fit();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  controls.addEventListener("change", invalidate);
  const events = {
    pointerdown(event) {
      down = event.isPrimary && event.button === 0 ? event : null;
      pointer = null;
      hover();
      canvas.style.cursor = "grabbing";
    },
    pointermove(event) {
      if (down && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) >= 6) down = null;
      if (event.buttons || event.pointerType === "touch") return;
      pointer = event;
      schedule();
    },
    pointerup(event) {
      const click = down?.pointerId === event.pointerId && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 6;
      down = null;
      hover();
      if (!model || !click) return;
      const hit = pick(event);
      if (event.pointerType !== "touch") hover(hit);
      if (hit?.arrayId != null) onArray?.(hit.arrayId);
      else onSurface?.(hit?.surfaceId ?? null);
    },
    pointercancel() { down = pointer = null; hover(); },
    pointerleave() { pointer = null; hover(); },
    webglcontextrestored: relight,
  };
  for (const [name, fn] of Object.entries(events)) canvas.addEventListener(name, fn);

  return {
    setModel(geometry, surfaces, arrays) {
      if (model) disposeTree(model.root);
      model = createModel(geometry, surfaces, arrays);
      scene.add(model.root);
      model.root.updateMatrixWorld();
      model.highlight(selected, hovered);
      fit();
      relight();
    },
    setSun(sun) { stage.setSun(sun); relight(); },
    setArc(arc) { stage.setArc(arc); invalidate(); },
    select(id) { selected = id; model?.highlight(selected, hovered); invalidate(); },
    setCallbacks(surface, array) { onSurface = surface; onArray = array; },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.removeEventListener("change", invalidate);
      controls.dispose();
      for (const [name, fn] of Object.entries(events)) canvas.removeEventListener(name, fn);
      disposeTree(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
