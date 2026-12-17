// 3D house-designer geometry, module layout and energy estimate — pure JS,
// no three.js imports so it can be unit-tested under plain Node.
//
// World frame: +X = east, +Y = up, +Z = south. Units: meters.
// Azimuth: compass degrees clockwise from north (0 = N, 90 = E, 180 = S).
// Tilt: 0 = horizontal facing up, 90 = vertical.
//
// A "surface" is a planar rectangle (possibly with a clipped polygon, e.g. a
// hip-roof trapezoid) that modules can be laid out on:
//   { id, kind: "roof"|"wall"|"ground"|"balcony", name,
//     origin:[x,y,z],          // top-left corner (u=0, v=0)
//     u:[x,y,z], v:[x,y,z],    // unit axes: u = across (viewer's right), v = down
//     normal:[x,y,z],          // outward unit normal
//     widthM, heightM,         // bounding box in (u, v)
//     polygon: [[uM,vM], ...], // usable region in the same (u, v) metres
//     azimuthDeg, tiltDeg, areaM2 }
// Layout panels with layoutArray(); they come back with world-space placement.

import { monthlySunSamples } from "./sunPath.js";

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export const PANEL_W_M = 1.134; // typical 60/120-cell module short side
export const PANEL_H_M = 2.278; // long side
export const DESIGNER_DERATE = 0.8; // device efficiency × environmental, applied once
export const ROOF_TYPES = ["gable", "hip", "shed", "flat"];

export const DEFAULT_HOUSE = {
  widthM: 11,
  depthM: 8,
  wallHeightM: 3,
  roofType: "gable",
  pitchDeg: 30,
  overhangM: 0.45,
  frontAzimuthDeg: 180, // the front (+local Z) faces south by default
  balcony: false,
  balconyWidthM: 4,
  balconyDepthM: 1.3,
  balconyFloorM: 3,
};

export const HOUSE_LIMITS = {
  widthM: [4, 30],
  depthM: [4, 20],
  wallHeightM: [2.2, 9],
  pitchDeg: [0, 55],
  overhangM: [0, 1.2],
  frontAzimuthDeg: [0, 359],
  balconyWidthM: [1.5, 12],
  balconyDepthM: [0.8, 3],
  balconyFloorM: [0, 9],
};

// ── tiny vector helpers ──────────────────────────────────────────────────
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const r3 = (v) => Math.round(v * 1000) / 1000;
const rv = (v) => [r3(v[0]), r3(v[1]), r3(v[2])];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

export const dirFromAz = (azDeg) => [Math.sin(azDeg * RAD), 0, -Math.cos(azDeg * RAD)];
const COMPASS = ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"];
export function compassName(azDeg) {
  return COMPASS[Math.round((((azDeg % 360) + 360) % 360) / 45) % 8];
}

export function normalizeHouse(input = {}) {
  const d = DEFAULT_HOUSE;
  const c = (key) => {
    const [lo, hi] = HOUSE_LIMITS[key];
    return clamp(num(input[key], d[key]), lo, hi);
  };
  return {
    widthM: c("widthM"),
    depthM: c("depthM"),
    wallHeightM: c("wallHeightM"),
    roofType: ROOF_TYPES.includes(input.roofType) ? input.roofType : d.roofType,
    pitchDeg: c("pitchDeg"),
    overhangM: c("overhangM"),
    frontAzimuthDeg: ((num(input.frontAzimuthDeg, d.frontAzimuthDeg) % 360) + 360) % 360,
    balcony: Boolean(input.balcony),
    balconyWidthM: c("balconyWidthM"),
    balconyDepthM: c("balconyDepthM"),
    balconyFloorM: clamp(num(input.balconyFloorM, d.balconyFloorM), 0, Math.max(0.4, c("wallHeightM") * 2)),
  };
}

function polygonArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

// Generic planar face → surface. pts are world-space polygon corners (any winding);
// hintNormal resolves which side is "outside". The (u, v) frame is orthonormal:
// u = horizontal across the face (viewer's right), v = down the face.
function faceFromPoints({ id, kind, name, pts, hintNormal }) {
  let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  if (dot(n, hintNormal) < 0) n = mul(n, -1);
  let u;
  if (Math.abs(n[1]) > 0.98) u = [1, 0, 0];
  else u = norm(cross([0, 1, 0], n));
  const v = norm(cross(u, n));
  const p0 = pts[0];
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  const rel = pts.map((p) => {
    const d = sub(p, p0);
    const a = dot(d, u);
    const b = dot(d, v);
    minU = Math.min(minU, a); maxU = Math.max(maxU, a);
    minV = Math.min(minV, b); maxV = Math.max(maxV, b);
    return [a, b];
  });
  const origin = add(p0, add(mul(u, minU), mul(v, minV)));
  const polygon = rel.map(([a, b]) => [r3(a - minU), r3(b - minV)]);
  const tiltDeg = Math.acos(clamp(n[1], -1, 1)) * DEG;
  const azimuthDeg = tiltDeg < 0.5 ? 0 : (((Math.atan2(n[0], -n[2]) * DEG) % 360) + 360) % 360;
  return {
    id, kind, name,
    origin: rv(origin), u: rv(u), v: rv(v), normal: rv(n),
    widthM: r3(maxU - minU), heightM: r3(maxV - minV),
    polygon, areaM2: r3(polygonArea(polygon)),
    azimuthDeg: r3(azimuthDeg), tiltDeg: r3(tiltDeg),
  };
}

// Surface from an explicit orthonormal basis + rectangle (used by racks, balcony).
function surfaceFromBasis({ id, kind, name, origin, u, v, normal, widthM, heightM }) {
  const n = norm(normal);
  const tiltDeg = Math.acos(clamp(n[1], -1, 1)) * DEG;
  const azimuthDeg = tiltDeg < 0.5 ? 0 : (((Math.atan2(n[0], -n[2]) * DEG) % 360) + 360) % 360;
  return {
    id, kind, name,
    origin: rv(origin), u: rv(norm(u)), v: rv(norm(v)), normal: rv(n),
    widthM: r3(widthM), heightM: r3(heightM),
    polygon: [[0, 0], [r3(widthM), 0], [r3(widthM), r3(heightM)], [0, r3(heightM)]],
    areaM2: r3(widthM * heightM),
    azimuthDeg: r3(azimuthDeg), tiltDeg: r3(tiltDeg),
  };
}

// Normal for a tilted plane facing az at tilt t (0 = flat up, 90 = vertical).
export function planeNormal(azimuthDeg, tiltDeg) {
  const t = clamp(tiltDeg, 0, 90) * RAD;
  const a = azimuthDeg * RAD;
  return [Math.sin(a) * Math.sin(t), Math.cos(t), -Math.cos(a) * Math.sin(t)];
}

// ── house model ──────────────────────────────────────────────────────────
export function buildHouse(input = {}) {
  const cfg = normalizeHouse(input);
  const { widthM: W, depthM: D, wallHeightM: H, roofType, overhangM: oh, frontAzimuthDeg: A } = cfg;
  const P = cfg.pitchDeg * RAD;
  const tanP = Math.tan(P);
  const cosP = Math.cos(P), sinP = Math.sin(P);
  const rot = (180 - A) * RAD;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const R = (p) => [p[0] * cr + p[2] * sr, p[1], -p[0] * sr + p[2] * cr];
  const Rpts = (pts) => pts.map(R);
  // local azimuths: front = A, back = A+180, east/right = A-90, west/left = A+90
  const azFront = A, azBack = (A + 180) % 360, azRight = (A + 270) % 360, azLeft = (A + 90) % 360;

  // ---- walls (clockwise from outside: TL, TR, BR, BL) ----
  const wallDefs = [
    { id: "wall-front", az: azFront, name: `${compassName(azFront)} wall`,
      pts: [[-W / 2, H, D / 2], [W / 2, H, D / 2], [W / 2, 0, D / 2], [-W / 2, 0, D / 2]], hint: [0, 0, 1] },
    { id: "wall-back", az: azBack, name: `${compassName(azBack)} wall`,
      pts: [[W / 2, H, -D / 2], [-W / 2, H, -D / 2], [-W / 2, 0, -D / 2], [W / 2, 0, -D / 2]], hint: [0, 0, -1] },
    { id: "wall-east", az: azRight, name: `${compassName(azRight)} wall`,
      pts: [[W / 2, H, D / 2], [W / 2, H, -D / 2], [W / 2, 0, -D / 2], [W / 2, 0, D / 2]], hint: [1, 0, 0] },
    { id: "wall-west", az: azLeft, name: `${compassName(azLeft)} wall`,
      pts: [[-W / 2, H, -D / 2], [-W / 2, H, D / 2], [-W / 2, 0, D / 2], [-W / 2, 0, -D / 2]], hint: [-1, 0, 0] },
  ];
  const walls = wallDefs.map((w) => faceFromPoints({
    id: w.id, kind: "wall", name: w.name, pts: Rpts(w.pts), hintNormal: R(w.hint),
  }));

  // ---- roof ----
  const roofFaces = [];
  const gables = [];
  const ridgePts = [];
  const eaveY = H - oh * tanP;
  const eaveZ = D / 2 + oh;
  const rx0 = W / 2 + oh;

  const addRoof = (id, name, pts, hint) => roofFaces.push(faceFromPoints({
    id, kind: "roof", name, pts: Rpts(pts), hintNormal: R(hint),
  }));
  const addGable = (id, pts, hint) => gables.push({
    id, pts: Rpts(pts).map(rv), normal: rv(R(hint)),
  });

  if (roofType === "gable") {
    const R0 = H + (D / 2) * tanP;
    addRoof("roof-front", `${compassName(azFront)} roof`,
      [[-rx0, R0, 0], [rx0, R0, 0], [rx0, eaveY, eaveZ], [-rx0, eaveY, eaveZ]], [0, sinP, cosP]);
    addRoof("roof-back", `${compassName(azBack)} roof`,
      [[rx0, R0, 0], [-rx0, R0, 0], [-rx0, eaveY, -eaveZ], [rx0, eaveY, -eaveZ]], [0, sinP, -cosP]);
    addGable("gable-east", [[W / 2, H, D / 2], [W / 2, H, -D / 2], [W / 2, R0, 0]], [1, 0, 0]);
    addGable("gable-west", [[-W / 2, H, -D / 2], [-W / 2, H, D / 2], [-W / 2, R0, 0]], [-1, 0, 0]);
    ridgePts.push([-rx0, R0, 0], [rx0, R0, 0]);
  } else if (roofType === "hip") {
    const R0 = H + (D / 2) * tanP;
    const rx = Math.max(0, (W - D) / 2); // ridge half-length; 0 = pyramid
    addRoof("roof-front", `${compassName(azFront)} roof`,
      [[-rx, R0, 0], [rx, R0, 0], [W / 2 + oh, eaveY, eaveZ], [-(W / 2 + oh), eaveY, eaveZ]], [0, sinP, cosP]);
    addRoof("roof-back", `${compassName(azBack)} roof`,
      [[rx, R0, 0], [-rx, R0, 0], [-(W / 2 + oh), eaveY, -eaveZ], [W / 2 + oh, eaveY, -eaveZ]], [0, sinP, -cosP]);
    addRoof("roof-east", `${compassName(azRight)} roof`,
      [[rx, R0, 0], [W / 2 + oh, eaveY, -eaveZ], [W / 2 + oh, eaveY, eaveZ]], [1, 0, 0]);
    addRoof("roof-west", `${compassName(azLeft)} roof`,
      [[-rx, R0, 0], [-(W / 2 + oh), eaveY, eaveZ], [-(W / 2 + oh), eaveY, -eaveZ]], [-1, 0, 0]);
    ridgePts.push([-rx, R0, 0], [rx, R0, 0]);
  } else if (roofType === "shed") {
    const yFront = eaveY;
    const yBack = yFront + (D + 2 * oh) * tanP;
    addRoof("roof-main", `${compassName(azFront)} roof`,
      [[-rx0, yBack, -eaveZ], [rx0, yBack, -eaveZ], [rx0, yFront, eaveZ], [-rx0, yFront, eaveZ]], [0, -sinP, cosP]);
    addGable("gable-east", [[W / 2, H, D / 2], [W / 2, H + D * tanP, -D / 2], [W / 2, H, -D / 2]], [1, 0, 0]);
    addGable("gable-west", [[-W / 2, H, -D / 2], [-W / 2, H + D * tanP, -D / 2], [-W / 2, H, D / 2]], [-1, 0, 0]);
    ridgePts.push([-rx0, yBack, -eaveZ], [rx0, yBack, -eaveZ]);
  } else {
    // flat roof: a slightly raised slab
    const y = H + 0.12;
    const x1 = W / 2 + oh, z1 = D / 2 + oh;
    roofFaces.push(faceFromPoints({
      id: "roof-flat", kind: "roof", name: "Flat roof",
      pts: Rpts([[-x1, y, -z1], [x1, y, -z1], [x1, y, z1], [-x1, y, z1]]),
      hintNormal: [0, 1, 0],
    }));
  }

  const surfaces = [...roofFaces, ...walls];

  // ---- balcony (visual + panel surface) ----
  let balcony = null;
  if (cfg.balcony) {
    const bdir = dirFromAz(A);
    const off = D / 2 + cfg.balconyDepthM / 2;
    const c = [bdir[0] * off, cfg.balconyFloorM, bdir[2] * off];
    const railOff = D / 2 + cfg.balconyDepthM;
    balcony = {
      floorY: cfg.balconyFloorM,
      widthM: cfg.balconyWidthM,
      depthM: cfg.balconyDepthM,
      center: rv(c),
      frontAzimuthDeg: A,
      normal: rv(bdir),
      rail: {
        center: rv([bdir[0] * railOff, cfg.balconyFloorM + 0.55, bdir[2] * railOff]),
        widthM: cfg.balconyWidthM,
        heightM: 1.05,
      },
    };
  }

  // ---- bounds (from surfaces) ----
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, maxY: -Infinity };
  for (const s of surfaces) {
    for (const p of s.polygon) {
      for (const q of [add(add(s.origin, mul(s.u, p[0])), mul(s.v, p[1]))]) {
        bounds.minX = Math.min(bounds.minX, q[0]); bounds.maxX = Math.max(bounds.maxX, q[0]);
        bounds.minZ = Math.min(bounds.minZ, q[2]); bounds.maxZ = Math.max(bounds.maxZ, q[2]);
        bounds.maxY = Math.max(bounds.maxY, q[1]);
      }
    }
  }
  for (const k of Object.keys(bounds)) bounds[k] = r3(bounds[k]);

  const ridge = ridgePts.length === 2 ? { a: rv(R(ridgePts[0])), b: rv(R(ridgePts[1])) } : null;

  return {
    ok: true,
    cfg,
    rotationY: r3(rot),
    walls,
    roofFaces,
    surfaces,
    gables,
    ridge,
    balcony,
    bounds,
  };
}

// A ground-mounted rack: plane of `widthM` × `heightM`, bottom edge at `bottomY`
// centred at (x, z), facing azimuthDeg and tilted tiltDeg from horizontal.
export function makeRackSurface({
  id = "ground-rack", name = "Ground mount", x = 0, z = 9,
  azimuthDeg = 180, tiltDeg = 30, widthM = 5, heightM = 4.85, bottomY = 0.15,
} = {}) {
  const n = norm(planeNormal(azimuthDeg, tiltDeg));
  let u;
  if (Math.abs(n[1]) > 0.98) u = [1, 0, 0];
  else u = norm(cross([0, 1, 0], n));
  const v = norm(cross(u, n));
  const w = Math.max(0.5, Number(widthM) || 5);
  const h = Math.max(0.5, Number(heightM) || 4.85);
  const bottomCenter = [Number(x) || 0, Number(bottomY) || 0, Number(z) || 0];
  const origin = sub(sub(bottomCenter, mul(u, w / 2)), mul(v, h));
  return surfaceFromBasis({ id, kind: "ground", name, origin, u, v, normal: n, widthM: w, heightM: h });
}

// Balcony rail surface: vertical (or leaned-back) plane on the outer edge of
// the balcony. Returns null when the house has no balcony.
export function balconySurface(input, { tiltDeg = 90 } = {}) {
  const cfg = normalizeHouse(input);
  if (!cfg.balcony) return null;
  const A = cfg.frontAzimuthDeg;
  const bdir = dirFromAz(A);
  const off = cfg.depthM / 2 + cfg.balconyDepthM;
  const w = Math.max(0.6, cfg.balconyWidthM - 0.2);
  const h = 1.65;
  const tilt = clamp(num(tiltDeg, 90), 45, 90);
  const n = norm(planeNormal(A, tilt));
  const u = norm(cross([0, 1, 0], n));
  const v = norm(cross(u, n));
  const bottomCenter = [bdir[0] * off, cfg.balconyFloorM + 0.05, bdir[2] * off];
  const origin = sub(sub(bottomCenter, mul(u, w / 2)), mul(v, h));
  return surfaceFromBasis({
    id: "balcony-rail", kind: "balcony", name: `${compassName(A)} balcony`,
    origin, u, v, normal: n, widthM: w, heightM: h,
  });
}

// ── panel layout ─────────────────────────────────────────────────────────
export function pointInPolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const EPS = 1e-6;

export function layoutArray(surface, {
  panelWM = PANEL_W_M, panelHM = PANEL_H_M,
  orientation = "portrait", gapM = 0.03, marginM = 0.25,
  rows = null, cols = null,
} = {}) {
  const w = orientation === "landscape" ? panelHM : panelWM;
  const h = orientation === "landscape" ? panelWM : panelHM;
  const polygon = surface.polygon?.length >= 3
    ? surface.polygon
    : [[0, 0], [surface.widthM, 0], [surface.widthM, surface.heightM], [0, surface.heightM]];
  const gap = Math.max(0, num(gapM, 0.03));
  const margin = Math.max(0, num(marginM, 0.25));
  const availW = surface.widthM - 2 * margin;
  const availH = surface.heightM - 2 * margin;
  const maxCols = Math.max(0, Math.floor((availW + gap) / (w + gap)));
  const maxRows = Math.max(0, Math.floor((availH + gap) / (h + gap)));
  const R = Math.min(maxRows, rows == null ? maxRows : Math.max(0, Math.floor(rows)));
  const C = Math.min(maxCols, cols == null ? maxCols : Math.max(0, Math.floor(cols)));

  const inside = (r, c, k) => {
    // block of k columns starting at left index `left`, row r
    const left = c;
    const blockW = k * w + (k - 1) * gap;
    const startU = (surface.widthM - blockW) / 2;
    const u0 = startU + left * (w + gap);
    const v0 = margin + r * (h + gap);
    return [[u0, v0], [u0 + w, v0], [u0 + w, v0 + h], [u0, v0 + h]].every(([a, b]) => pointInPolygon(polygon, a + EPS, b + EPS))
      && [[u0, v0], [u0 + w, v0], [u0 + w, v0 + h], [u0, v0 + h]].every(([a, b]) => pointInPolygon(polygon, a - EPS, b - EPS) || onEdge(polygon, a, b));
  };

  const panels = [];
  let usedRows = 0, usedCols = 0;
  for (let r = 0; r < R; r++) {
    for (let k = C; k >= 1; k--) {
      if (!inside(r, 0, k)) continue;
      usedRows = Math.max(usedRows, r + 1);
      usedCols = Math.max(usedCols, k);
      const blockW = k * w + (k - 1) * gap;
      const startU = (surface.widthM - blockW) / 2;
      for (let c = 0; c < k; c++) {
        const u0 = startU + c * (w + gap);
        const v0 = margin + r * (h + gap);
        const centerU = u0 + w / 2, centerV = v0 + h / 2;
        const center = add(add(add(surface.origin, mul(surface.u, centerU)), mul(surface.v, centerV)), mul(surface.normal, 0.035));
        panels.push({
          id: `${surface.id}-r${r}c${c}`, row: r, col: c,
          uM: r3(u0), vM: r3(v0), wM: w, hM: h,
          center: rv(center), u: surface.u, v: surface.v, normal: surface.normal,
        });
      }
      break;
    }
  }
  return { surfaceId: surface.id, rows: usedRows, cols: usedCols, count: panels.length, panels };
}

function onEdge(poly, x, y) {
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const crossZ = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
    if (Math.abs(crossZ) < 1e-5 && x >= Math.min(x1, x2) - 1e-5 && x <= Math.max(x1, x2) + 1e-5
      && y >= Math.min(y1, y2) - 1e-5 && y <= Math.max(y1, y2) + 1e-5) return true;
  }
  return false;
}

// ── energy estimate ──────────────────────────────────────────────────────
// Plane-of-array → horizontal irradiance factor from the app's own sun-path
// samples (same NOAA subset as ShadingEditor). Ratio = Σ cosθ / Σ sin(alt).
export function orientationFactor(surface, lat = 34.05, lon = -118.24) {
  const n = surface.normal;
  if (Math.abs(n[1] - 1) < 0.002) return 1;
  let num2 = 0, den = 0;
  for (const samples of monthlySunSamples(lat, lon)) {
    for (const s of samples) {
      const alt = s.altitude * RAD, az = s.azimuth * RAD;
      const dir = [Math.cos(alt) * Math.sin(az), Math.sin(alt), -Math.cos(alt) * Math.cos(az)];
      num2 += Math.max(0, dot(n, dir));
      den += Math.max(0.01, Math.sin(alt));
    }
  }
  return den > 0 ? r3(Math.min(num2 / den, 1.6)) : 1;
}

// arrays: [{ surfaceId, count, panelWatts? }]  (surfaces: array or Map by id)
export function estimateDesign({
  surfaces = [], arrays = [], psh = 5, panelWatts = 430, lat = 34.05, lon = -118.24,
  derate = DESIGNER_DERATE, usageKwh = 0, rate = 0, costPerWatt = 2.75, taxCredit = 0,
} = {}) {
  const byId = surfaces instanceof Map ? surfaces : new Map(surfaces.map((s) => [s.id, s]));
  const rows = [];
  let kw = 0, panels = 0, annualKwh = 0, grossCost = 0;
  for (const a of arrays) {
    const surface = byId.get(a.surfaceId);
    const count = Math.max(0, Math.floor(num(a.count, 0)));
    if (!surface || !count) continue;
    const w = num(a.panelWatts, panelWatts);
    const f = orientationFactor(surface, lat, lon);
    const aKw = (count * w) / 1000;
    const kwh = aKw * num(psh, 5) * 365 * num(derate, DESIGNER_DERATE) * f;
    kw += aKw; panels += count; annualKwh += kwh;
    grossCost += aKw * 1000 * num(costPerWatt, 2.75);
    rows.push({
      surfaceId: surface.id, kind: surface.kind, name: surface.name, count, panelWatts: w,
      kw: r3(aKw), factor: f, annualKwh: Math.round(kwh),
      tiltDeg: surface.tiltDeg, azimuthDeg: surface.azimuthDeg,
    });
  }
  return {
    arrays: rows,
    kw: r3(kw), panels,
    annualKwh: Math.round(annualKwh),
    orientationAvg: kw > 0 ? r3(rows.reduce((s, r) => s + r.factor * r.kw, 0) / kw) : 0,
    offsetPct: usageKwh > 0 ? r3((annualKwh / usageKwh) * 100) : null,
    annualSavings: rate > 0 ? Math.round(annualKwh * rate) : 0,
    grossCost: Math.round(grossCost),
    netCost: Math.round(grossCost * (1 - clamp(num(taxCredit, 0), 0, 1))),
  };
}
