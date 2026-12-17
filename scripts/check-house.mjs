// Geometry and energy invariants for the 3D designer. No renderer, DOM or network.
// Usage: node scripts/check-house.mjs
import assert from "node:assert/strict";
import {
  DEFAULT_HOUSE, HOUSE_LIMITS, PANEL_W_M, PANEL_H_M, buildHouse, normalizeHouse,
  layoutArray, makeRackSurface, balconySurface, planeNormal, orientationFactor, estimateDesign,
} from "../src/lib/houseGeometry.js";
import { sunPosition } from "../src/lib/sunPath.js";

let checks = 0, failed = 0;
function check(label, test) {
  checks++;
  try {
    test();
    console.log(`✓ ${label}`);
  } catch (err) {
    failed++;
    console.log(`✗ ${label}: ${err.message}`);
  }
}

const EPS = 1e-8;
const rad = (deg) => deg * Math.PI / 180;
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const diff = (a, b) => a.map((x, i) => x - b[i]);
const at = (s, u, v) => s.origin.map((x, i) => x + s.u[i] * u + s.v[i] * v);
function near(got, want, label) {
  assert.ok(Math.abs(got - want) < EPS, `${label}: got ${got}, want ${want}`);
}
function vector(got, want, label) {
  near(Math.hypot(...diff(got, want)), 0, `${label} [${got}] vs [${want}]`);
}
function frame(s) {
  const { u, v, normal: n } = s;
  for (const axis of [u, v, n]) near(Math.hypot(...axis), 1, `${s.id} unit axis`);
  for (const pair of [[u, v], [u, n], [v, n]]) near(dot(...pair), 0, `${s.id} perpendicular axes`);
  near(u[1], 0, `${s.id} level top edge`);
  assert.ok(v[1] <= EPS, `${s.id} v must point down the face`);
}

console.log("House configuration\n");
check("dimensions clamp at both limits; invalid inputs use defaults", () => {
  for (const [key, [lo, hi]] of Object.entries(HOUSE_LIMITS)) {
    if (key === "frontAzimuthDeg") continue;
    assert.equal(normalizeHouse({ [key]: -100 })[key], lo, `${key} minimum`);
    assert.equal(normalizeHouse({ wallHeightM: 9, [key]: 100 })[key], hi, `${key} maximum`);
    assert.equal(normalizeHouse({ [key]: NaN })[key], DEFAULT_HOUSE[key]);
  }
  assert.equal(normalizeHouse({ roofType: "unknown" }).roofType, DEFAULT_HOUSE.roofType);
});
check("front azimuth wraps in both directions", () => {
  for (const [input, want] of [[-450, 270], [360, 0], [812.5, 92.5]]) {
    assert.equal(normalizeHouse({ frontAzimuthDeg: input }).frontAzimuthDeg, want);
  }
});

console.log("\nWalls, roofs and bounds\n");
const base = { widthM: 12, depthM: 8, overhangM: 0.45, wallHeightM: 3, pitchDeg: 30 };
const cardinals = [0, 90, 180, 270];
const directions = { 0: [0, 0, -1], 90: [1, 0, 0], 180: [0, 0, 1], 270: [-1, 0, 0] };
const bearing = { front: 0, main: 0, east: 270, back: 180, west: 90 };
const roofTypes = ["gable", "hip", "shed", "flat"];
check("four outward walls follow all cardinal rotations on every roof type", () => {
  for (const roofType of roofTypes) for (const frontAzimuthDeg of cardinals) {
    const { walls } = buildHouse({ ...base, roofType, frontAzimuthDeg });
    assert.equal(walls.length, 4);
    for (const side of ["front", "back", "east", "west"]) {
      const wall = walls.find((s) => s.id === `wall-${side}`);
      const az = (frontAzimuthDeg + bearing[side]) % 360;
      frame(wall);
      assert.equal(wall.azimuthDeg, az);
      assert.equal(wall.tiltDeg, 90);
      vector(wall.normal, directions[az], wall.id);
      near(dot(wall.origin, wall.normal), (side === "front" || side === "back" ? base.depthM : base.widthM) / 2, wall.id);
    }
  }
});

// An equal-pitch hip rises over half the SHORT side. The long sides have
// trapezoids, with a top edge as long as the difference between the spans.
function roofGeometry(cfg) {
  const { widthM, depthM, overhangM, roofType, pitchDeg, frontAzimuthDeg } = cfg;
  const { roofFaces, surfaces, gables, ridge, balcony, bounds } = buildHouse(cfg);
  const W = widthM + 2 * overhangM, D = depthM + 2 * overhangM;
  const tilt = roofType === "flat" ? 0 : pitchDeg;
  const cos = Math.cos(rad(tilt)), sin = Math.sin(rad(tilt));
  const hip = roofType === "hip";
  const ridgeLength = hip ? Math.abs(W - D) : W;
  const run = hip ? Math.min(W, D) / 2 : roofType === "gable" ? D / 2 : D;
  const ids = { gable: ["front", "back"], hip: ["front", "back", "east", "west"], shed: ["main"], flat: ["flat"] };
  assert.deepEqual(roofFaces.map((s) => s.id).sort(), ids[roofType].map((side) => `roof-${side}`).sort());
  assert.equal(surfaces.length, roofFaces.length + 4);
  assert.equal(gables.length, roofType === "gable" || roofType === "shed" ? 2 : 0);
  assert.equal(balcony, null);
  if (roofType === "flat") assert.equal(ridge, null);
  else near(Math.hypot(...diff(ridge.a, ridge.b)), ridgeLength, "ridge length");
  for (const s of roofFaces) {
    const side = s.id.slice(5);
    const span = side === "east" || side === "west" ? D : W;
    const top = hip ? (span === Math.max(W, D) ? ridgeLength : 0) : span;
    assert.equal(s.polygon.length, top > 0 ? 4 : 3, `${s.id} vertices`);
    frame(s);
    assert.equal(s.tiltDeg, tilt);
    if (tilt === 0) vector(s.normal, [0, 1, 0], s.id);
    else {
      const az = (frontAzimuthDeg + bearing[side]) % 360;
      assert.equal(s.azimuthDeg, az);
      vector(s.normal, [sin * Math.sin(rad(az)), cos, -sin * Math.cos(rad(az))], s.id);
    }
    near(s.widthM, span, `${s.id} eave`);
    near(s.heightM, run / cos, `${s.id} slope`);
    const area = (span + top) / 2 * run / cos;
    near(s.areaM2, area, `${s.id} area`);
    // Triangulate independently rather than trusting the reported area.
    const [a, b, c, d] = s.polygon;
    const triangle = (p, q) => Math.abs((p[0] - a[0]) * (q[1] - a[1]) - (p[1] - a[1]) * (q[0] - a[0])) / 2;
    near(triangle(b, c) + (d ? triangle(c, d) : 0), area, `${s.id} polygon`);
  }
  const x = Math.abs(Math.cos(rad(frontAzimuthDeg))), z = Math.abs(Math.sin(rad(frontAzimuthDeg)));
  near(bounds.maxX, (W * x + D * z) / 2, "east extent");
  near(bounds.maxZ, (W * z + D * x) / 2, "south extent");
  near(bounds.minX, -bounds.maxX, "west extent");
  near(bounds.minZ, -bounds.maxZ, "north extent");
  const rise = roofType === "flat" ? 0.12 : (run - overhangM) * Math.tan(rad(tilt));
  near(bounds.maxY, cfg.wallHeightM + rise, "highest point");
}
for (const roofType of roofTypes) {
  check(`${roofType}: normals, tilt, polygon area, gables, ridge and bounds`, () => {
    for (const frontAzimuthDeg of cardinals) roofGeometry({ ...base, roofType, frontAzimuthDeg });
  });
}
check("square and deep hips: four valid faces and ridge along the long axis", () => {
  for (const widthM of [8, 6]) roofGeometry({ ...base, roofType: "hip", widthM, frontAzimuthDeg: 180 });
});
check("zero pitch never flips a roof upside down", () => {
  for (const roofType of roofTypes) roofGeometry({ ...base, roofType, pitchDeg: 0, frontAzimuthDeg: 90 });
});
check("shallow and flat roofs keep their local frame when rotated", () => {
  for (const roofType of roofTypes) roofGeometry({ ...base, roofType, pitchDeg: 5, frontAzimuthDeg: 121 });
});
check("steep shed faces up and its rear wall meets the high edge", () => {
  const cfg = { ...base, roofType: "shed", pitchDeg: 55, frontAzimuthDeg: 180 };
  roofGeometry(cfg);
  const back = buildHouse(cfg).walls.find((s) => s.id === "wall-back");
  near(back.heightM, cfg.wallHeightM + cfg.depthM * Math.tan(rad(cfg.pitchDeg)), "shed rear wall");
});

console.log("\nPanel fit and placement\n");
// Independent convex-polygon test: all directed edges see the point on
// the same side. Either winding is OK; corners may touch the boundary.
function contains(poly, x, y) {
  const sides = poly.map(([u, v], i) => {
    const [a, b] = poly[(i + 1) % poly.length];
    return (a - u) * (y - v) - (b - v) * (x - u);
  });
  return sides.every((d) => d >= -EPS) || sides.every((d) => d <= EPS);
}
function inside(s, layout) {
  assert.ok(layout.count > 0, `${s.id}: no panels`);
  assert.equal(layout.count, layout.panels.length);
  for (const p of layout.panels) {
    for (const u of [p.uM, p.uM + p.wM]) for (const v of [p.vM, p.vM + p.hM]) {
      assert.ok(contains(s.polygon, u, v), `${p.id}: outside at (${u}, ${v})`);
    }
  }
}
function separated({ panels }) {
  for (const [i, p] of panels.entries()) for (const q of panels.slice(i + 1)) {
    const apart = p.uM + p.wM <= q.uM + EPS || q.uM + q.wM <= p.uM + EPS
      || p.vM + p.hM <= q.vM + EPS || q.vM + q.hM <= p.vM + EPS;
    assert.ok(apart, `${p.id} overlaps ${q.id}`);
  }
}
function onPlane(s, { panels }) {
  assert.ok(panels.length > 0);
  for (const p of panels) {
    near(dot(diff(p.center, s.origin), s.normal), 0.035, `${p.id} standoff`);
    const basePoint = at(s, p.uM + p.wM / 2, p.vM + p.hM / 2);
    vector(diff(p.center, basePoint), s.normal.map((x) => x * 0.035), `${p.id} center`);
  }
}
const rectangle = buildHouse({ ...base, frontAzimuthDeg: 121 }).roofFaces[0];
const grid = layoutArray(rectangle);
check("rectangle fits the full grid; every module corner is inside", () => {
  const fit = (span, size) => Math.floor((span - 2 * 0.25 + 0.03) / (size + 0.03));
  assert.equal(grid.cols, fit(rectangle.widthM, PANEL_W_M));
  assert.equal(grid.rows, fit(rectangle.heightM, PANEL_H_M));
  assert.equal(grid.count, grid.rows * grid.cols);
  inside(rectangle, grid);
});
check("no pair overlaps, including fractional dimensions with zero gap", () => {
  separated(grid);
  const packed = layoutArray(rectangle, { panelWM: 1.1234, gapM: 0 });
  inside(rectangle, packed);
  separated(packed);
});
check("panel centers project to the module midpoint 35 mm above the plane", () => onPlane(rectangle, grid));
check("landscape swaps the sides; row and column caps limit the fit", () => {
  const capped = layoutArray(rectangle, { orientation: "landscape", rows: 2, cols: 3 });
  assert.deepEqual([capped.rows, capped.cols, capped.count], [2, 3, 6]);
  assert.ok(capped.panels.every((p) => p.wM === PANEL_H_M && p.hM === PANEL_W_M));
  assert.equal(layoutArray(rectangle, { cols: 0 }).count, 0);
  assert.equal(layoutArray(rectangle, { rows: 0 }).count, 0);
  inside(rectangle, capped);
  separated(capped);
});
check("hip trapezoids and triangles fit panels without clipping or overlap", () => {
  for (const s of buildHouse({ ...base, roofType: "hip" }).roofFaces) {
    const layout = layoutArray(s);
    inside(s, layout);
    separated(layout);
    onPlane(s, layout);
    assert.equal(layout.rows, new Set(layout.panels.map((p) => p.row)).size);
  }
});
check("one-row hip layouts use the wide eave, not the unusable apex", () => {
  const triangle = buildHouse({ ...base, roofType: "hip", depthM: 6 }).roofFaces.find((s) => s.polygon.length === 3);
  const row = layoutArray(triangle, { rows: 1 });
  inside(triangle, row);
  assert.equal(row.rows, 1);
});
check("an asymmetric clip rejects overhanging columns beyond the first", () => {
  const clipped = { ...rectangle, widthM: 10, heightM: 4, polygon: [[0, 0], [4, 0], [10, 4], [0, 4]] };
  const layout = layoutArray(clipped, { panelWM: 1, panelHM: 1, gapM: 0 });
  inside(clipped, layout);
  separated(layout);
});
check("exact fits include edges and tolerate decimal arithmetic", () => {
  const rack = makeRackSurface({ widthM: 4, heightM: 2 });
  const flush = layoutArray(rack, { panelWM: 1, panelHM: 1, gapM: 0, marginM: 0 });
  assert.equal(flush.count, 8);
  inside(rack, flush);
  separated(flush);
  const decimal = makeRackSurface({ widthM: 0.5, heightM: 3 });
  assert.equal(layoutArray(decimal, { panelWM: 0.1, marginM: 0.2, gapM: 0 }).count, 1);
});
check("tiny surfaces and nonpositive module dimensions give finite empty layouts", () => {
  const tiny = makeRackSurface({ widthM: 0.5, heightM: 0.5 });
  for (const layout of [layoutArray(tiny), layoutArray(rectangle, { panelHM: 0 }), layoutArray(rectangle, { panelWM: -1 })]) {
    assert.deepEqual([layout.rows, layout.cols, layout.count, layout.panels], [0, 0, 0, []]);
  }
});

console.log("\nRacks and balconies\n");
check("rack normals match planeNormal even at shallow and vertical tilts", () => {
  for (const [azimuthDeg, tiltDeg] of [[90, 5], [243, 30], [0, 90], [157, 0]]) {
    const rack = makeRackSurface({ azimuthDeg, tiltDeg });
    frame(rack);
    vector(rack.normal, planeNormal(azimuthDeg, tiltDeg), rack.id);
    assert.equal(rack.tiltDeg, tiltDeg);
    if (tiltDeg) assert.equal(rack.azimuthDeg, azimuthDeg);
  }
});
check("rack stays anchored along the bottom edge and supports an array", () => {
  const rack = makeRackSurface({ x: -3, z: 8, bottomY: 0.4, azimuthDeg: 120, tiltDeg: 7 });
  for (const u of [0, rack.widthM]) near(at(rack, u, rack.heightM)[1], 0.4, "bottom edge");
  vector(at(rack, rack.widthM / 2, rack.heightM), [-3, 0.4, 8], "bottom center");
  near(rack.origin[1], 0.4 + rack.heightM * Math.sin(rad(7)), "top edge");
  const layout = layoutArray(rack);
  inside(rack, layout);
  onPlane(rack, layout);
});
check("balcony is opt-in; vertical rails face the house front", () => {
  assert.equal(balconySurface({ balcony: false }), null);
  for (const frontAzimuthDeg of cardinals) {
    const cfg = { balcony: true, frontAzimuthDeg };
    const { balcony } = buildHouse(cfg);
    const rail = balconySurface(cfg, { tiltDeg: 90 });
    frame(rail);
    assert.equal(rail.tiltDeg, 90);
    assert.equal(rail.azimuthDeg, frontAzimuthDeg);
    vector(rail.normal, directions[frontAzimuthDeg], "rail normal");
    vector(balcony.normal, rail.normal, "balcony normal");
  }
});
check("a 4 m balcony carries landscape modules at 60° and 90°", () => {
  const cfg = { balcony: true, balconyWidthM: 4, frontAzimuthDeg: 131 };
  const { balcony } = buildHouse(cfg);
  for (const tiltDeg of [60, 90]) {
    const rail = balconySurface(cfg, { tiltDeg });
    assert.equal(rail.tiltDeg, tiltDeg);
    vector(rail.normal, planeNormal(131, tiltDeg), "rail tilt");
    const [x, , z] = balcony.rail.center;
    vector(at(rail, rail.widthM / 2, rail.heightM), [x, balcony.floorY + 0.05, z], "rail anchor");
    const layout = layoutArray(rail, { orientation: "landscape" });
    inside(rail, layout);
    onPlane(rail, layout);
  }
});

console.log("\nSun path and orientation\n");
const south = buildHouse({ ...base, frontAzimuthDeg: 180 });
const flat = buildHouse({ roofType: "flat" }).roofFaces[0];
const factor = (s) => orientationFactor(s, 34, -118.24);
check("Los Angeles near summer solar noon: high and southerly", () => {
  const sun = sunPosition(34.05, -118.24, new Date("2025-06-21T20:00:00Z"));
  assert.ok(sun.altitude > 70 && sun.altitude <= 90, `altitude ${sun.altitude}`);
  assert.ok(Math.abs(sun.azimuth - 180) < 15, `azimuth ${sun.azimuth}`);
});
check("horizontal = 1; both 30° and shallow south roofs gain at 34° N", () => {
  assert.equal(factor(flat), 1);
  for (const pitchDeg of [30, 2]) {
    const front = buildHouse({ pitchDeg, frontAzimuthDeg: 180 }).roofFaces.find((s) => s.id === "roof-front");
    assert.ok(factor(front) > 1, `${pitchDeg}° south roof: ${factor(front)}`);
  }
});
check("north wall < east and west walls < south wall", () => {
  const wall = (az) => factor(south.walls.find((s) => s.azimuthDeg === az));
  for (const az of [90, 270]) assert.ok(wall(0) < wall(az) && wall(az) < wall(180), `${az}° wall`);
});
check("orientation factors stay in [0, 1.6] across latitudes and tilts", () => {
  for (const lat of [-70, -34, 0, 34, 70]) for (const s of [flat, ...south.surfaces]) {
    const f = orientationFactor(s, lat);
    assert.ok(f >= 0 && f <= 1.6, `${s.id} at ${lat}°: ${f}`);
  }
});
check("turning the house 180° swaps front and back production factors", () => {
  const north = buildHouse({ ...base, frontAzimuthDeg: 0 });
  for (const [from, to] of [["roof-front", "roof-back"], ["roof-back", "roof-front"]]) {
    assert.equal(factor(south.roofFaces.find((s) => s.id === from)), factor(north.roofFaces.find((s) => s.id === to)));
  }
});

console.log("\nDesign estimates\n");
const design = {
  surfaces: south.surfaces, psh: 5, panelWatts: 430, derate: 0.8, costPerWatt: 2.75,
  arrays: [{ surfaceId: "roof-front", count: 2 }, { surfaceId: "roof-back", count: 2, panelWatts: 405 }],
};
const estimate = estimateDesign(design);
check("panels, DC kW and annual kWh equal the sums of the reported arrays", () => {
  assert.equal(estimate.arrays.length, 2);
  assert.equal(estimate.panels, 4);
  near(estimate.kw, (2 * 430 + 2 * 405) / 1000, "DC kW");
  const sum = (key) => estimate.arrays.reduce((total, row) => total + row[key], 0);
  assert.equal(estimate.panels, sum("count"));
  near(estimate.kw, sum("kw"), "summed DC kW");
  const fractional = estimateDesign({ ...design, arrays: design.arrays.map((row) => ({
    ...row, count: 1, panelWatts: (row.panelWatts ?? design.panelWatts) + 0.4,
  })) });
  near(fractional.kw, fractional.arrays.reduce((n, row) => n + row.kw, 0), "fractional-watt arrays");
  assert.equal(estimate.annualKwh, sum("annualKwh"));
});
check("PSH, orientation and system derate each enter production exactly once", () => {
  for (const row of estimate.arrays) {
    const surface = design.surfaces.find((s) => s.id === row.surfaceId);
    const kwh = row.count * row.panelWatts / 1000 * design.psh * 365 * design.derate * orientationFactor(surface);
    assert.equal(row.annualKwh, Math.round(kwh));
  }
  const unit = estimateDesign({
    surfaces: [flat], arrays: [{ surfaceId: flat.id, count: 2, panelWatts: 500 }], psh: 1, derate: 0.8,
  });
  assert.equal(unit.annualKwh, 365 * 0.8);
});
check("unknown surfaces, absent entries and nonpositive counts are inert", () => {
  const extras = [{ surfaceId: "missing", count: 9 }, { surfaceId: "wall-front", count: 0 },
    { surfaceId: "wall-back", count: -3 }, { surfaceId: "roof-front" }, null];
  assert.deepEqual(estimateDesign({ arrays: null }), estimateDesign());
  assert.deepEqual(estimateDesign({ ...design, arrays: [...design.arrays, ...extras] }), estimate);
  assert.equal(estimateDesign().panels, 0);
});
check("zero usage gives null offset; usage and rate use the reported kWh", () => {
  assert.equal(estimateDesign({ ...design, usageKwh: 0 }).offsetPct, null);
  const withUsage = estimateDesign({ ...design, usageKwh: 5000, rate: 0.32 });
  near(withUsage.offsetPct, estimate.annualKwh / 5000 * 100, "offset %");
  assert.equal(withUsage.annualSavings, Math.round(estimate.annualKwh * 0.32));
});
check("gross uses watts × estimated $/W; credit defaults to zero and clamps", () => {
  const gross = (2 * 430 + 2 * 405) * design.costPerWatt;
  assert.equal(estimate.grossCost, Math.round(gross));
  assert.equal(estimate.netCost, estimate.grossCost);
  for (const [taxCredit, payable] of [[0.25, 0.75], [-1, 1], [1.1, 0]]) {
    const result = estimateDesign({ ...design, taxCredit });
    assert.equal(result.grossCost, Math.round(gross));
    assert.equal(result.netCost, Math.round(gross * payable));
  }
});
check("repeated estimates and Map-based surface lookup agree", () => {
  assert.deepEqual(estimateDesign(design), estimate);
  const surfaces = new Map(design.surfaces.map((s) => [s.id, s]));
  assert.deepEqual(estimateDesign({ ...design, surfaces }), estimate);
});

console.log(failed ? `\n${failed} of ${checks} check(s) FAILED.` : `\nAll ${checks} house checks passed.`);
process.exit(failed ? 1 : 0);
