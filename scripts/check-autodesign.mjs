// Run with: node scripts/check-autodesign.mjs
import assert from "node:assert/strict";
import { log, error } from "node:console";
import process from "node:process";
import { autoDesign, autoDesignForOffset, capacitySummary, productionCapacity } from "../src/lib/autoDesign.js";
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
        const usageKwh = plan.targetKw * 5 * 365 * 0.8 * orientationFactor(surface);
        const offset = autoDesignForOffset({ ...opts, surfaces: [surface], usageKwh });
        assert.deepEqual(offset.arrays, plan.arrays);
        const [a] = plan.arrays;
        assert.equal(a.count, count);
        assert.equal(a.orientation, orientation);
        assert.equal(a.cols, null);
        if (count === full.count) assert.equal(a.rows, null);
        else if (house.roofFaces.includes(surface)) assert.equal(a.rows, Math.ceil(count / full.cols));
        const visible = layoutArray(surface, { ...opts, rows: a.rows, cols: a.cols }).panels.slice(0, a.count);
        assert.deepEqual(visible.map((p) => p.id), full.panels.slice(0, count).map((p) => p.id));
        assert.deepEqual(visible.map((p) => p.center), full.panels.slice(0, count).map((p) => p.center));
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
  const offset = autoDesignForOffset({ ...opts, usageKwh: 9000 });
  assert.deepEqual(offset.arrays, plan.arrays);
  assert.deepEqual(autoDesignForOffset({ ...opts, surfaces: [...tied].reverse(), usageKwh: 9000 }), offset);
});

check("Exact panel multiples do not round up by a whole panel", () => {
  const plan = autoDesign({ surfaces, panelWatts: 350, targetKw: 8.05 });
  assert.equal(plan.panels, 23);
  assert.equal(plan.achievedKw, plan.targetKw);

  // Subtracting the first face's output can put the quotient just above 2.
  const [first, second] = productionCapacity({ surfaces: house.surfaces }).bySurface;
  const usageKwh = first.kwh + 2 * 430 / 1000 * 5 * 365 * 0.8 * second.factor;
  const offset = autoDesignForOffset({ surfaces: house.surfaces, usageKwh });
  assert.deepEqual(offset.arrays.map((a) => [a.surfaceId, a.count]),
    [[first.surfaceId, first.count], [second.surfaceId, 2]]);
  assert.equal(offset.achievedKwh, usageKwh);

  // 110 / 100 alone rounds upward. An exact five-panel target must not take six.
  const flat = buildHouse({ roofType: "flat" });
  const exact = autoDesignForOffset({
    surfaces: flat.roofFaces, panelWatts: 550, usageKwh: 3650, offsetPct: 110,
  });
  assert.equal(exact.panels, 5);
  assert.equal(exact.targetKwh, 4015);
  assert.equal(exact.remainingKwh, 0);
  const opts = { surfaces: flat.roofFaces, psh: 5.1 };
  assert.equal(autoDesignForOffset({ ...opts, usageKwh: 3201.78 }).panels, 5);
  assert.equal(autoDesignForOffset({ ...opts, usageKwh: 3201.79 }).panels, 6);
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
    assert.equal(autoDesignForOffset({ ...opts, usageKwh: 9000 }).panels, 0);
    assert.equal(productionCapacity(opts).totalKwh, 0);
  }
});

check("Production capacity sums unrounded annual energy for each ranked surface", () => {
  const opts = { ...balconyOptions, panelWatts: 435, lat: -33.87, lon: 151.21, psh: 4.7, derate: 0.79 };
  const cap = productionCapacity(opts);
  const summary = capacitySummary(opts);
  assert.deepEqual(cap.bySurface, summary.bySurface.map((s) => ({
    ...s, kwh: s.count * opts.panelWatts / 1000 * opts.psh * 365 * opts.derate * s.factor,
  })));
  assert.equal(cap.totalPanels, cap.bySurface.reduce((sum, s) => sum + s.count, 0));
  assert.equal(cap.totalKw, cap.totalPanels * opts.panelWatts / 1000);
  assert.equal(cap.totalKwh, cap.bySurface.reduce((sum, s) => sum + s.kwh, 0));
  for (const usageKwh of [1, 9000, cap.totalKwh, cap.totalKwh * 2]) {
    const plan = autoDesignForOffset({ ...opts, usageKwh });
    assert.ok(plan.panels <= cap.totalPanels && plan.achievedKwh <= cap.totalKwh);
    assert.ok(plan.achievedKwh >= Math.min(usageKwh, cap.totalKwh));
  }
  for (const layout of [{ gapM: 0, marginM: 0 }, { gapM: 0.05, marginM: 0.15, maxPerSurface: 5 }]) {
    const custom = productionCapacity({ ...opts, ...layout });
    const full = autoDesignForOffset({ ...opts, ...layout, usageKwh: 1e6 });
    assert.equal(custom.totalPanels, full.panels);
    assert.equal(custom.totalKwh, full.achievedKwh);
  }
  for (const inputs of [{ psh: 0 }, { psh: NaN }, { derate: Infinity }, { derate: -1 }]) {
    assert.equal(productionCapacity({ ...opts, ...inputs }).totalKwh, 0);
    assert.equal(autoDesignForOffset({ ...opts, ...inputs, usageKwh: 9000 }).panels, 0);
  }
});

const offsetOptions = { surfaces: house.surfaces, usageKwh: 9000, psh: 5, derate: 0.8, panelWatts: 430 };

check("Zero or invalid usage and nonpositive offsets leave an empty plan with a note", () => {
  for (const usageKwh of [0, -1, NaN, Infinity, undefined]) {
    const plan = autoDesignForOffset({ surfaces, usageKwh });
    assert.deepEqual(plan.arrays, []);
    assert.equal(plan.panels, 0);
    assert.equal(plan.targetKwh, 0);
    assert.equal(plan.achievedKwh, 0);
    assert.equal(plan.achievedPct, 0);
    assert.equal(plan.remainingKwh, 0);
    assert.ok(plan.notes.length);
  }
  const zero = autoDesignForOffset({ ...offsetOptions, offsetPct: -10 });
  assert.equal(zero.targetOffsetPct, 0);
  assert.equal(zero.targetKwh, 0);
  assert.deepEqual(zero.arrays, []);
  assert.ok(zero.notes.length);
});

check("100% of 9,000 kWh fills the best gable face to within one panel of the target", () => {
  const plan = autoDesignForOffset(offsetOptions);
  const front = house.roofFaces.find((s) => s.id === "roof-front");
  const step = 0.43 * 5 * 365 * 0.8 * orientationFactor(front);
  assert.equal(plan.targetKwh, 9000);
  assert.equal(plan.targetOffsetPct, 100);
  assert.deepEqual(plan.arrays.map((a) => a.surfaceId), [front.id]);
  assert.equal(plan.panels, Math.ceil(9000 / step));
  assert.ok(Math.abs(plan.achievedKwh - plan.panels * step) < 1e-9);
  assert.equal(plan.achievedPct, plan.achievedKwh / 9000 * 100);
  assert.ok(plan.achievedPct >= 100 && plan.achievedPct < 100 + step / 9000 * 100);
  assert.equal(plan.remainingKwh, 0);
  assert.deepEqual(plan.notes, []);
});

check("50% offsets need about half the panels and report coverage of annual usage", () => {
  const full = autoDesignForOffset(offsetOptions);
  const half = autoDesignForOffset({ ...offsetOptions, offsetPct: 50 });
  assert.equal(half.targetOffsetPct, 50);
  assert.equal(half.targetKwh, full.targetKwh / 2);
  assert.equal(half.panels, Math.ceil(full.panels / 2));
  assert.equal(half.achievedPct, half.achievedKwh / offsetOptions.usageKwh * 100);
  assert.ok(half.achievedPct >= 50 && half.achievedPct < 50 + full.achievedPct / full.panels);
});

check("Oversized offsets clamp at 1,000%, fill all available panels and report the shortfall", () => {
  const plan = autoDesignForOffset({ ...offsetOptions, offsetPct: 2000 });
  const cap = productionCapacity(offsetOptions);
  assert.equal(plan.targetOffsetPct, 1000);
  assert.equal(plan.targetKwh, offsetOptions.usageKwh * 10);
  assert.deepEqual(plan.arrays.map((a) => [a.surfaceId, a.count]),
    cap.bySurface.map((s) => [s.surfaceId, s.count]));
  assert.equal(plan.panels, cap.totalPanels);
  assert.equal(plan.achievedKwh, cap.totalKwh);
  assert.ok(plan.achievedPct < plan.targetOffsetPct);
  assert.ok(plan.remainingKwh > 0);
  assert.equal(plan.remainingKwh, plan.targetKwh - plan.achievedKwh);
  assert.ok(plan.notes.includes("capacity limited"));
});

check("Balcony offset production respects a single 1.2 kW cap across multiple rails", () => {
  const rails = [rail, { ...rail, id: "second-rail" }];
  const opts = { surfaces: rails, orientation: "landscape", usageKwh: 9000 };
  const plan = autoDesignForOffset(opts);
  const limit = 1.2 * 5 * 365 * 0.8 * orientationFactor(rail);
  assert.equal(plan.panels, 2);
  assert.ok(plan.achievedKwh > 0 && plan.achievedKwh <= limit);
  assert.equal(plan.achievedKwh, productionCapacity(opts).totalKwh);
  assert.ok(plan.notes.some((n) => /balcony.*cap/i.test(n)));
  assert.deepEqual(autoDesignForOffset({ ...opts, maxPerSurface: 1 }).arrays.map((a) => a.count), [1, 1]);
  assert.deepEqual(autoDesignForOffset({ ...opts, balconyCapKw: 0 }).arrays, []);
});
