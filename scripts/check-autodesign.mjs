// Run with: node scripts/check-autodesign.mjs
import assert from "node:assert/strict";
import { log, error } from "node:console";
import process from "node:process";
import { autoDesign, capacitySummary } from "../src/lib/autoDesign.js";
import {
  balconySurface, buildHouse, estimateDesign, layoutArray, makeRackSurface, orientationFactor,
} from "../src/lib/houseGeometry.js";

function check(label, test) {
  try {
    test();
    log(`✓ ${label}`);
  } catch (err) {
    error(`✗ ${label}: ${err.message}`);
    process.exitCode = 1;
  }
}

const house = buildHouse();
const rack = makeRackSurface();
const surfaces = [rack, ...house.surfaces];

check("Non-positive targets leave the design empty with a note", () => {
  for (const targetKw of [0, -1]) {
    const plan = autoDesign({ surfaces, targetKw });
    assert.deepEqual(plan.arrays, []);
    assert.equal(plan.panels, 0);
    assert.equal(plan.achievedKw, 0);
    assert.equal(plan.remainingKw, 0);
    assert.ok(plan.notes.length);
  }
});

check("1.5 kW takes four 430 W panels on the south roof alone", () => {
  const plan = autoDesign({ surfaces, targetKw: 1.5 });
  assert.deepEqual(plan.arrays, [
    { surfaceId: "roof-front", orientation: "portrait", count: 4, rows: 1, cols: null },
  ]);
  assert.equal(plan.panels, 4);
  assert.equal(plan.achievedKw, 1.72);
  assert.equal(plan.remainingKw, 0);
});

check("The full south roof precedes the matching rack and lower-ranked faces", () => {
  const front = house.roofFaces.find((s) => s.id === "roof-front");
  const full = layoutArray(front).count;
  const targetKw = (full + 1.5) * 430 / 1000;
  const plan = autoDesign({ surfaces, targetKw });
  assert.deepEqual(plan.arrays.map((a) => [a.surfaceId, a.count]), [[front.id, full], [rack.id, 2]]);
  assert.ok(plan.achievedKw >= targetKw && plan.achievedKw < targetKw + 0.43);
  assert.equal(plan.remainingKw, 0);
});

check("When capacity runs out, every usable surface is full and the shortfall is reported", () => {
  const targetKw = 100;
  const plan = autoDesign({ surfaces, targetKw });
  const byId = new Map(surfaces.map((s) => [s.id, s]));
  assert.equal(plan.arrays.length, surfaces.length);
  let lastFactor = Infinity;
  for (const a of plan.arrays) {
    const s = byId.get(a.surfaceId);
    assert.ok(s && a.count > 0);
    assert.equal(a.count, layoutArray(s).count);
    assert.equal(a.rows, null);
    assert.equal(a.cols, null);
    const factor = orientationFactor(s);
    assert.ok(factor <= lastFactor);
    lastFactor = factor;
    byId.delete(a.surfaceId);
  }
  assert.ok(plan.remainingKw > 0);
  assert.equal(plan.remainingKw, targetKw - plan.achievedKw);
  assert.ok(plan.notes.includes("capacity limited"));
});

// A wide rail in landscape fits more panels than the cap allows. Portrait fits none.
const withBalcony = buildHouse({ balcony: true, balconyWidthM: 12 });
const rail = balconySurface(withBalcony.cfg);
const balconyOptions = { surfaces: [...withBalcony.surfaces, rail], orientation: "landscape" };

check("Balcony capacity is capped at two 430 W panels across all rails", () => {
  assert.ok(layoutArray(rail, { orientation: "landscape" }).count > 2);
  const plan = autoDesign({ ...balconyOptions, targetKw: 100 });
  assert.equal(plan.arrays.find((a) => a.surfaceId === rail.id)?.count, 2);
  assert.ok(plan.notes.some((n) => /balcony.*cap/i.test(n)));
  const rails = [rail, { ...rail, id: "second-rail" }];
  const shared = autoDesign({ surfaces: rails, orientation: "landscape", targetKw: 10 });
  assert.equal(shared.panels, 2);
  assert.equal(shared.arrays.length, 1);
  assert.deepEqual(autoDesign({ surfaces: rails, targetKw: 10 }).arrays, []);
});

check("A per-surface limit never creates empty arrays or consumes unused balcony budget", () => {
  const rails = [rail, { ...rail, id: "second-rail" }];
  const opts = { surfaces: rails, orientation: "landscape", targetKw: 10 };
  assert.deepEqual(autoDesign({ ...opts, maxPerSurface: 1 }).arrays.map((a) => a.count), [1, 1]);
  assert.deepEqual(autoDesign({ ...opts, maxPerSurface: 0 }).arrays, []);
  assert.deepEqual(autoDesign({ ...opts, balconyCapKw: 0 }).arrays, []);
});

check("Row caps plus trimming reproduce the full-layout prefix, including clipped hip faces", () => {
  const hip = buildHouse({ roofType: "hip" });
  for (const surface of [...house.roofFaces, ...hip.roofFaces]) {
    for (const orientation of ["portrait", "landscape"]) {
      const opts = { orientation, gapM: 0.05, marginM: 0.15 };
      const full = layoutArray(surface, opts);
      for (let count = 1; count <= full.count; count++) {
        const plan = autoDesign({ ...opts, surfaces: [surface], targetKw: count * 430 / 1000 });
        const [a] = plan.arrays;
        assert.equal(a.count, count);
        assert.equal(a.orientation, orientation);
        assert.equal(a.cols, null);
        if (count === full.count) assert.equal(a.rows, null);
        else if (house.roofFaces.includes(surface)) assert.equal(a.rows, Math.ceil(count / full.cols));
        const visible = layoutArray(surface, { ...opts, rows: a.rows, cols: a.cols }).panels.slice(0, a.count);
        assert.deepEqual(visible.map((p) => p.id), full.panels.slice(0, count).map((p) => p.id));
      }
    }
  }
});

check("Ties break by kind then ID, independent of input order or repeated calls", () => {
  const tied = ["balcony", "wall", "ground", "roof", "roof"].map((kind, i) => ({
    ...rack, kind, id: `${kind}-${i}`,
  }));
  const opts = { surfaces: tied, targetKw: 10, maxPerSurface: 1 };
  const plan = autoDesign(opts);
  assert.deepEqual(plan.arrays.map((a) => a.surfaceId), ["roof-3", "roof-4", "ground-2", "wall-1", "balcony-0"]);
  assert.deepEqual(autoDesign(opts), plan);
  assert.deepEqual(autoDesign({ ...opts, surfaces: [...tied].reverse() }), plan);
});

check("Exact panel multiples do not round up by a whole panel", () => {
  const plan = autoDesign({ surfaces, panelWatts: 350, targetKw: 8.05 });
  assert.equal(plan.panels, 23);
  assert.equal(plan.achievedKw, plan.targetKw);
});

check("Capacity by surface and total kW agree with the filled design and estimateDesign", () => {
  const opts = { ...balconyOptions, panelWatts: 435, lat: -33.87, lon: 151.21 };
  const { totalKw, bySurface } = capacitySummary(opts);
  const plan = autoDesign({ ...opts, targetKw: 100 });
  const estimate = estimateDesign({ ...opts, arrays: plan.arrays });
  assert.equal(plan.arrays[0].surfaceId, "roof-back");
  assert.equal(bySurface.length, opts.surfaces.length);
  for (const entry of bySurface) {
    const s = opts.surfaces.find((s) => s.id === entry.surfaceId);
    assert.ok(s);
    assert.equal(entry.name, s.name);
    assert.equal(entry.kind, s.kind);
    assert.equal(entry.factor, orientationFactor(s, opts.lat, opts.lon));
    assert.equal(entry.count, plan.arrays.find((a) => a.surfaceId === s.id)?.count);
    assert.equal(entry.kw, entry.count * opts.panelWatts / 1000);
  }
  assert.ok(Math.abs(totalKw - bySurface.reduce((sum, s) => sum + s.kw, 0)) < 1e-9);
  assert.equal(totalKw, estimate.kw);
  assert.equal(plan.achievedKw, totalKw);
});

check("Invalid wattages produce no panels or non-finite kW totals", () => {
  for (const panelWatts of [0, -430, NaN, Infinity]) {
    const opts = { surfaces, panelWatts, targetKw: 5 };
    const plan = autoDesign(opts);
    assert.equal(plan.panels, 0);
    assert.equal(plan.achievedKw, 0);
    assert.equal(plan.remainingKw, opts.targetKw);
    assert.ok(plan.notes.length);
    assert.equal(capacitySummary(opts).totalKw, 0);
  }
});
