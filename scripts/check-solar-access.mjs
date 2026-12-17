// Hourly self-shade invariants. Run with: node scripts/check-solar-access.mjs
import assert from "node:assert/strict";
import { log } from "node:console";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { buildHouse, layoutArray, makeRackSurface, planeNormal } from "../src/lib/houseGeometry.js";
import { arrayShadeLoss, occluderTriangles } from "../src/lib/solarAccess.js";
import { monthlySunSamples } from "../src/lib/sunPath.js";

let checks = 0, failed = 0;
function check(label, test) {
  checks++;
  try {
    test();
    log(`✓ ${label}`);
  } catch (err) {
    failed++;
    log(`✗ ${label}: ${err.message}`);
  }
}

const house = buildHouse();
check("walls, pitched roofs and gables triangulate in world space", () => {
  const triangles = occluderTriangles(house);
  assert.equal(triangles.length, 14);
  assert.deepEqual(triangles[0], {
    surfaceId: "wall-front", pts: [[-5.5, 3, 4], [5.5, 3, 4], [5.5, 0, 4]],
  });
  const front = triangles.filter(t => t.surfaceId === "roof-front");
  assert.equal(front.length, 2);
  assert.deepEqual(front[0].pts.slice(0, 2), [house.ridge.a, house.ridge.b]);
});

check("exclusions apply to all face types; collapsed gables are skipped", () => {
  const excludeSurfaceIds = ["roof-front", "wall-back", "gable-east"];
  const remaining = occluderTriangles(house, { excludeSurfaceIds });
  assert.equal(remaining.length, 9);
  assert.ok(remaining.every(t => !excludeSurfaceIds.includes(t.surfaceId)));
  assert.equal(occluderTriangles(buildHouse({ pitchDeg: 0 })).length, 12);
});

const panel = { center: [0, 0, 0], normal: [0, 1, 0] };
const flat = { surfaceId: "rack", panels: [panel] };
const wall = (height, id = "south") => ({ gables: [{ id, pts: [
  [-8, 0, 3], [8, 0, 3], [8, height, 3], [-8, height, 3],
] }] });
const shade = (geometry, placements = [flat], occluders = []) =>
  arrayShadeLoss({ geometry, placements, occluders });
const clear = { monthly: Array(12).fill(0), annual: 0 };

check("open sky gives zero loss on every output", () => {
  assert.deepEqual(shade({}), {
    bySurface: { rack: clear }, overall: 0,
    points: [{ surfaceId: "rack", center: panel.center, loss: 0 }],
  });
});
check("tall south wall blocks over 25% annually and more winter than summer sun", () => {
  const { bySurface, overall, points } = shade(wall(7));
  const { monthly, annual } = bySurface.rack;
  assert.ok(annual > 0.25);
  assert.ok(Math.min(monthly[11], monthly[0]) > Math.max(monthly[5], monthly[6]));
  assert.equal(overall, annual);
  assert.equal(points[0].loss, annual);
});

// A horizontal screen above the ray origin blocks every producing hour.
const screen = y => occluderTriangles({ gables: [{ id: "screen", pts: [
  [-10, y, -10], [10, y, -10], [10, y, 10], [-10, y, 10],
] }] });
const facing = normal => ({ surfaceId: "rack", panels: [{ ...panel, normal }] });
check("steep north panel: no loss behind it, zero production in winter", () => {
  const north = facing(planeNormal(0, 89));
  assert.deepEqual(shade(wall(7), [north]).bySurface.rack, clear);
  // Summer sunrise/sunset can illuminate even a north-facing panel here.
  const { monthly } = shade({}, [north], screen(0.01)).bySurface.rack;
  assert.equal(monthly[11], 0);
  assert.equal(monthly[5], 1);
});
check("non-producing and degenerate normals return finite zeros without diluting valid panels", () => {
  for (const n of [[0, -1, 0], [0, 0, 0], [0, NaN, 1], [0, Infinity, 0]]) {
    const invalid = facing(n);
    assert.deepEqual(shade({}, [invalid], screen(0.06)).bySurface.rack, clear);
    const mixed = shade({}, [invalid, flat], screen(0.06));
    assert.equal(mixed.overall, 1);
    assert.deepEqual(mixed.points.map(p => p.loss), [0, 1]);
  }
});

check("a 2 m wall 3 m south shades more than a 1 m wall", () => {
  const tall = shade(wall(2)).overall;
  const short = shade(wall(1)).overall;
  assert.ok(tall > short && short > 0);
  // Independent ray/plane reference: at z=3, |x| <= 8 and y <= 2,
  // weighting all producing LA hours together, not averaging month ratios.
  assert.ok(Math.abs(tall - 0.09216167078534458) < 1e-9);
});
check("only house geometry skips the panel's surface; extras work in either winding", () => {
  const own = wall(7, flat.surfaceId);
  assert.equal(shade(own).overall, 0);
  const reversed = occluderTriangles(own).map(t => ({ ...t, pts: [...t.pts].reverse() }));
  assert.deepEqual(shade(own, [flat], reversed), shade(wall(7)));
});
check("rays start 5 cm above the center and reject hits within 0.1 mm", () => {
  assert.equal(shade({}, [flat], screen(0.04)).overall, 0);
  assert.equal(shade({}, [flat], screen(0.050001)).overall, 0);
  assert.equal(shade({}, [flat], screen(0.06)).overall, 1);
});
check("a box south of a flat roof panel shades it; the same box north does not", () => {
  const roof = buildHouse({ roofType: "flat" });
  const face = roof.roofFaces[0];
  const y = face.origin[1];
  const rooftop = { surfaceId: face.id, panels: [{ center: [0, y, 0], normal: face.normal }] };
  const box = buildHouse({ roofType: "flat", widthM: 4, depthM: 4, wallHeightM: 6, overhangM: 0 });
  const boxAt = z => occluderTriangles(box).map(t => ({
    ...t, pts: t.pts.map(([x, h, d]) => [x, y + h, z + d]),
  }));
  assert.ok(shade(roof, [rooftop], boxAt(4)).overall > 0.25);
  assert.equal(shade(roof, [rooftop], boxAt(-4)).overall, 0);
});

const front = house.roofFaces.find(s => s.id === "roof-front");
const roofArray = layoutArray(front);
const frontWall = layoutArray(house.walls.find(s => s.id === "wall-front"));
const placed = [roofArray, frontWall];
const result = shade(house, placed);
const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
check("default gable roof has little or no self-shade; its overhang shades the wall", () => {
  const annual = result.bySurface[front.id].annual;
  assert.ok(roofArray.count > 0 && annual >= 0 && annual <= 0.3);
  assert.ok(result.bySurface[frontWall.surfaceId].annual > 0);
});
check("ridge and eave both avoid false self-intersections", () => {
  const panels = [0, front.heightM].map(v => ({
    center: front.origin.map((x, i) => x + front.u[i] * front.widthM / 2 + front.v[i] * v),
    normal: front.normal,
  }));
  const { points } = shade(house, [{ surfaceId: front.id, panels }]);
  assert.deepEqual(points.map(p => p.loss), [0, 0]);
});
check("12 bounded monthly losses per surface; finite annual and per-panel losses", () => {
  for (const { monthly, annual } of Object.values(result.bySurface)) {
    assert.equal(monthly.length, 12);
    assert.ok(monthly.every(unit) && unit(annual));
  }
  assert.equal(result.points.length, roofArray.count + frontWall.count);
  assert.ok(result.points.every(p => unit(p.loss)));
});
check("overall lies between the roof and wall losses", () => {
  const annual = Object.values(result.bySurface).map(s => s.annual);
  assert.ok(result.overall > Math.min(...annual) && result.overall < Math.max(...annual));
});
check("repeated placements pool only the supplied panels, in order", () => {
  const high = { center: [0, 9, 0], normal: panel.normal };
  const mixed = shade(wall(7), [flat, { ...flat, panels: [high] }]);
  const single = shade(wall(7)).overall;
  assert.equal(mixed.bySurface.rack.annual, single / 2);
  assert.deepEqual(mixed.points.map(p => p.loss), [single, 0]);
});
check("same geometry and layout give identical results", () => {
  assert.deepEqual(shade(house, placed), result);
});

// Put every triangle below the panels so no ray can exit early on a hit.
const rack = layoutArray(makeRackSurface({ widthM: 24, heightM: 36, tiltDeg: 0 }));
const below = Array.from({ length: 25 }, (_, i) => ({
  pts: [[-50, -i, -50], [50, -i, -50], [0, -i, 50]],
}));
const samples = monthlySunSamples(34.05, -118.24).flat().length;
for (const count of [200, 300]) {
  check(`${count} panels × ${samples} samples × ${below.length} triangles under 150 ms`, () => {
    const placements = [{ ...rack, panels: rack.panels.slice(0, count) }];
    const start = performance.now();
    const timed = shade({}, placements, below);
    const ms = performance.now() - start;
    log(`  ${count} panels: ${ms.toFixed(2)} ms`);
    assert.equal(timed.points.length, count);
    assert.equal(timed.overall, 0);
    assert.ok(ms < 150);
  });
}

log(`\n${checks - failed}/${checks} solar access checks passed.`);
if (failed) process.exitCode = 1;
