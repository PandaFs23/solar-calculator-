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
    balconyFloorM: Math.min(c("balconyFloorM"), c("wallHeightM") * 2),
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

// Faces end with the bottom-right and bottom-left corners as seen from
// outside. The eave defines across even for a shallow or horizontal roof;
// crossing it with the slope avoids ambiguous normal hints at zero pitch.
function faceFromPoints({ id, kind, name, pts }) {
  const bottomLeft = pts.at(-1);
  const u = norm(sub(pts.at(-2), bottomLeft));
  const n = norm(cross(u, sub(pts[0], bottomLeft)));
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
  return surfaceFromBasis({
    id, kind, name, origin, u, v, normal: n,
    widthM: maxU - minU, heightM: maxV - minV,
    polygon: rel.map(([a, b]) => [a - minU, b - minV]),
  });
}

// Keep geometry at full precision: rounded basis vectors skew the plane and
// rounded dimensions change both polygon area and exact-fit panel counts.
function surfaceFromBasis({ id, kind, name, origin, u, v, normal, widthM, heightM,
  polygon = [[0, 0], [widthM, 0], [widthM, heightM], [0, heightM]],
}) {
  const tiltDeg = r3(Math.acos(clamp(normal[1], -1, 1)) * DEG);
  const azimuthDeg = tiltDeg === 0 ? 0 : r3(Math.atan2(normal[0], -normal[2]) * DEG + 360) % 360;
  return {
    id, kind, name, origin, u, v, normal, widthM, heightM,
    polygon, areaM2: polygonArea(polygon), azimuthDeg, tiltDeg,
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
  // The shed rises across the entire depth, including the top of the back wall.
  const backH = roofType === "shed" ? H + D * tanP : H;
  const rot = (180 - A) * RAD;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const R = (p) => [p[0] * cr + p[2] * sr, p[1], -p[0] * sr + p[2] * cr];
  const Rpts = (pts) => pts.map(R);
  // local azimuths: front = A, back = A+180, east/right = A-90, west/left = A+90
  const azFront = A, azBack = (A + 180) % 360, azRight = (A + 270) % 360, azLeft = (A + 90) % 360;

  // ---- walls (clockwise from outside: TL, TR, BR, BL) ----
  const wallDefs = [
    { id: "wall-front", az: azFront,
      pts: [[-W / 2, H, D / 2], [W / 2, H, D / 2], [W / 2, 0, D / 2], [-W / 2, 0, D / 2]] },
    { id: "wall-back", az: azBack,
      pts: [[W / 2, backH, -D / 2], [-W / 2, backH, -D / 2], [-W / 2, 0, -D / 2], [W / 2, 0, -D / 2]] },
    { id: "wall-east", az: azRight,
      pts: [[W / 2, H, D / 2], [W / 2, H, -D / 2], [W / 2, 0, -D / 2], [W / 2, 0, D / 2]] },
    { id: "wall-west", az: azLeft,
      pts: [[-W / 2, H, -D / 2], [-W / 2, H, D / 2], [-W / 2, 0, D / 2], [-W / 2, 0, -D / 2]] },
  ];
  const walls = wallDefs.map((w) => faceFromPoints({
    id: w.id, kind: "wall", name: `${compassName(w.az)} wall`, pts: Rpts(w.pts),
  }));

  // ---- roof ----
  const roofFaces = [];
  const gables = [];
  const ridgePts = [];
  const eaveY = H - oh * tanP;
  const eaveZ = D / 2 + oh;
  const rx0 = W / 2 + oh;

  const addRoof = (id, name, pts) => roofFaces.push(faceFromPoints({
    id, kind: "roof", name, pts: Rpts(pts),
  }));
  const addGable = (id, pts, hint) => gables.push({
    id, pts: Rpts(pts), normal: R(hint),
  });

  if (roofType === "gable") {
    const R0 = H + (D / 2) * tanP;
    addRoof("roof-front", `${compassName(azFront)} roof`,
      [[-rx0, R0, 0], [rx0, R0, 0], [rx0, eaveY, eaveZ], [-rx0, eaveY, eaveZ]]);
    addRoof("roof-back", `${compassName(azBack)} roof`,
      [[rx0, R0, 0], [-rx0, R0, 0], [-rx0, eaveY, -eaveZ], [rx0, eaveY, -eaveZ]]);
    addGable("gable-east", [[W / 2, H, D / 2], [W / 2, H, -D / 2], [W / 2, R0, 0]], [1, 0, 0]);
    addGable("gable-west", [[-W / 2, H, -D / 2], [-W / 2, H, D / 2], [-W / 2, R0, 0]], [-1, 0, 0]);
    ridgePts.push([-rx0, R0, 0], [rx0, R0, 0]);
  } else if (roofType === "hip") {
    // Inset each eave corner by half the short span. The ridge follows the
    // long axis; coincident ridge endpoints give a triangle, not a zero edge.
    const R0 = H + Math.min(W, D) / 2 * tanP;
    const rx = Math.max(0, (W - D) / 2), rz = Math.max(0, (D - W) / 2);
    const peak = ([x, z]) => [x * rx, R0, z * rz];
    const eave = ([x, z]) => [x * rx0, eaveY, z * eaveZ];
    const addHip = (side, az, left, right) => {
      const a = peak(left), b = peak(right);
      const top = a[0] === b[0] && a[2] === b[2] ? [a] : [a, b];
      addRoof(`roof-${side}`, `${compassName(az)} roof`, [...top, eave(right), eave(left)]);
    };
    addHip("front", azFront, [-1, 1], [1, 1]);
    addHip("back", azBack, [1, -1], [-1, -1]);
    addHip("east", azRight, [1, 1], [1, -1]);
    addHip("west", azLeft, [-1, -1], [-1, 1]);
    ridgePts.push([-rx, R0, -rz], [rx, R0, rz]);
  } else if (roofType === "shed") {
    const yFront = eaveY;
    const yBack = yFront + (D + 2 * oh) * tanP;
    addRoof("roof-main", `${compassName(azFront)} roof`,
      [[-rx0, yBack, -eaveZ], [rx0, yBack, -eaveZ], [rx0, yFront, eaveZ], [-rx0, yFront, eaveZ]]);
    addGable("gable-east", [[W / 2, H, D / 2], [W / 2, backH, -D / 2], [W / 2, H, -D / 2]], [1, 0, 0]);
    addGable("gable-west", [[-W / 2, H, -D / 2], [-W / 2, backH, -D / 2], [-W / 2, H, D / 2]], [-1, 0, 0]);
    ridgePts.push([-rx0, yBack, -eaveZ], [rx0, yBack, -eaveZ]);
  } else {
    // flat roof: a slightly raised slab
    const y = H + 0.12;
    addRoof("roof-flat", "Flat roof",
      [[-rx0, y, -eaveZ], [rx0, y, -eaveZ], [rx0, y, eaveZ], [-rx0, y, eaveZ]]);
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
      center: c,
      frontAzimuthDeg: A,
      normal: bdir,
      rail: {
        center: [bdir[0] * railOff, cfg.balconyFloorM + 0.55, bdir[2] * railOff],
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

  const ridge = ridgePts.length === 2 ? { a: R(ridgePts[0]), b: R(ridgePts[1]) } : null;

  return {
    ok: true,
    cfg,
    rotationY: rot,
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
  const az = num(azimuthDeg, 180);
  const n = norm(planeNormal(az, num(tiltDeg, 30)));
  // Azimuth fixes the across-axis even at zero tilt; a fixed world X can
  // point out of the plane on low-pitch east/west racks.
  const u = dirFromAz(az - 90);
  const v = norm(cross(u, n));
  const w = Math.max(0.5, num(widthM, 5));
  const h = Math.max(0.5, num(heightM, 4.85));
  const bottomCenter = [num(x, 0), num(bottomY, 0), num(z, 0)];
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

const EPS = 1e-9;

export function layoutArray(surface, {
  panelWM = PANEL_W_M, panelHM = PANEL_H_M,
  orientation = "portrait", gapM = 0.03, marginM = 0.25,
  rows = null, cols = null,
} = {}) {
  const w = num(orientation === "landscape" ? panelHM : panelWM, 0);
  const h = num(orientation === "landscape" ? panelWM : panelHM, 0);
  if (w <= 0 || h <= 0) return { surfaceId: surface.id, rows: 0, cols: 0, count: 0, panels: [] };
  const polygon = surface.polygon?.length >= 3
    ? surface.polygon
    : [[0, 0], [surface.widthM, 0], [surface.widthM, surface.heightM], [0, surface.heightM]];
  const gap = Math.max(0, num(gapM, 0.03));
  const margin = Math.max(0, num(marginM, 0.25));
  // A mathematically exact fit can land a few ulps below an integer.
  const fit = (span, size, cap) => {
    const n = Math.floor((span - 2 * margin + gap) / (size + gap) + EPS);
    return Math.max(0, cap == null ? n : Math.min(n, Math.floor(cap)));
  };
  const R = fit(surface.heightM, h, rows), C = fit(surface.widthM, w, cols);
  const inside = (x, y) => pointInPolygon(polygon, x, y) || onEdge(polygon, x, y);
  const fitsRow = (left, top, count) => {
    // Testing only the leftmost panel assumes a symmetric clip.
    for (let c = 0; c < count; c++) {
      const x = left + c * (w + gap);
      if (!inside(x, top) || !inside(x + w, top) || !inside(x, top + h) || !inside(x + w, top + h)) return false;
    }
    return true;
  };

  // For hips, pack from the full eave instead of wasting the only allowed
  // row at a narrow ridge or apex. Rectangles retain their top margin.
  const { widthM, heightM } = surface;
  const widerBase = inside(0, heightM) && inside(widthM, heightM) && !(inside(0, 0) && inside(widthM, 0));
  const firstV = widerBase ? heightM - margin - R * h - (R - 1) * gap : margin;
  const panels = [];
  let usedRows = 0, usedCols = 0;
  for (let r = 0; r < R; r++) {
    const v0 = firstV + r * (h + gap);
    for (let k = C; k >= 1; k--) {
      const startU = (widthM - k * w - (k - 1) * gap) / 2;
      if (!fitsRow(startU, v0, k)) continue;
      const row = usedRows++;
      usedCols = Math.max(usedCols, k);
      for (let c = 0; c < k; c++) {
        const u0 = startU + c * (w + gap);
        const centerU = u0 + w / 2, centerV = v0 + h / 2;
        const center = add(add(add(surface.origin, mul(surface.u, centerU)), mul(surface.v, centerV)), mul(surface.normal, 0.035));
        panels.push({
          id: `${surface.id}-r${row}c${c}`, row, col: c,
          uM: u0, vM: v0, wM: w, hM: h,
          center, u: surface.u, v: surface.v, normal: surface.normal,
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
    if (Math.abs(crossZ) <= EPS && x >= Math.min(x1, x2) - EPS && x <= Math.max(x1, x2) + EPS
      && y >= Math.min(y1, y2) - EPS && y <= Math.max(y1, y2) + EPS) return true;
  }
  return false;
}

// ── energy estimate ──────────────────────────────────────────────────────
// Plane-of-array → horizontal irradiance factor from the app's own sun-path
// samples (same NOAA subset as ShadingEditor). Ratio = Σ cosθ / Σ sin(alt).
export function orientationFactor(surface, lat = 34.05, lon = -118.24) {
  const n = surface.normal;
  if (n[1] === 1) return 1; // A shallow slope still has a directional gain/loss.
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
  // Optional shade loss per surface: { [surfaceId]: number | { annual } } (0..1).
  shade = null,
} = {}) {
  const byId = surfaces instanceof Map ? surfaces : new Map(surfaces.map((s) => [s.id, s]));
  const rows = [];
  let kw = 0, panels = 0, annualKwh = 0, grossCost = 0;
  for (const a of arrays ?? []) {
    if (!a) continue;
    const surface = byId.get(a.surfaceId);
    const count = Math.max(0, Math.floor(num(a.count, 0)));
    if (!surface || !count) continue;
    const w = num(a.panelWatts, panelWatts);
    const f = orientationFactor(surface, lat, lon);
    const aKw = (count * w) / 1000;
    const shadeEntry = shade ? shade[surface.id] : null;
    const shadeLoss = clamp(typeof shadeEntry === "number" ? shadeEntry : num(shadeEntry?.annual, 0), 0, 1);
    const kwh = aKw * num(psh, 5) * 365 * num(derate, DESIGNER_DERATE) * f * (1 - shadeLoss);
    const row = {
      surfaceId: surface.id, kind: surface.kind, name: surface.name, count, panelWatts: w,
      kw: r3(aKw), factor: f, shadeLoss: r3(shadeLoss), annualKwh: Math.round(kwh),
      tiltDeg: surface.tiltDeg, azimuthDeg: surface.azimuthDeg,
    };
    // Sum the reported rows so totals, offset and savings reconcile. Pricing
    // still uses actual nameplate watts, not a rounded kW display value.
    rows.push(row);
    kw += row.kw; panels += count; annualKwh += row.annualKwh;
    grossCost += count * w * num(costPerWatt, 2.75);
  }
  return {
    arrays: rows,
    kw: r3(kw), panels,
    annualKwh,
    orientationAvg: kw > 0 ? r3(rows.reduce((s, r) => s + r.factor * r.kw, 0) / kw) : 0,
    shadeAvg: kw > 0 ? r3(rows.reduce((s, r) => s + (r.shadeLoss ?? 0) * r.kw, 0) / kw) : 0,
    offsetPct: usageKwh > 0 ? r3((annualKwh / usageKwh) * 100) : null,
    annualSavings: rate > 0 ? Math.round(annualKwh * rate) : 0,
    grossCost: Math.round(grossCost),
    netCost: Math.round(grossCost * (1 - clamp(num(taxCredit, 0), 0, 1))),
  };
}
