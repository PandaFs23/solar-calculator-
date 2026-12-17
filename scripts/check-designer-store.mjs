import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import process from "node:process";

const store = new Map();
const storage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value),
  removeItem: key => store.delete(key),
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
const ds = await import("../src/lib/designerStore.js");
const { DEFAULT_HOUSE, HOUSE_LIMITS, normalizeHouse } = await import("../src/lib/houseGeometry.js");

function check(name, test) {
  try {
    test();
    process.stdout.write(`✓ ${name}\n`);
  } catch (error) {
    process.stderr.write(`✗ ${name}: ${error.stack}\n`);
    process.exitCode = 1;
  }
}

const array = { id: "a", surfaceId: "roof-front", orientation: "landscape", rows: null, cols: 4, count: 14 };
const rack = { enabled: true, x: -2, z: 10, azimuthDeg: 200, tiltDeg: 25, widthM: 5, heightM: 4.85 };
const settings = { panelProdId: "heliene_hx430n_54_430_w_topcon", psh: 5.5, lat: 34, lon: -118,
  usageKwh: 8400, rate: 0.42, rack, balconyTiltDeg: 70, date: "2028-02-29", time: "09:05" };
const name = "太阳 ☀️ – Málaga";
const design = ds.createDesign({ name: `  ${name}  `, house: { widthM: 12 }, arrays: [array], settings });

check("versioned, detached design with normalized house and complete settings", () => {
  assert.equal(ds.DESIGN_VERSION, 1);
  assert.equal(design.v, 1);
  assert.ok(design.id);
  assert.equal(design.name, name);
  assert.equal(design.createdAt, design.updatedAt);
  assert.deepEqual(design.house, { ...DEFAULT_HOUSE, widthM: 12 });
  assert.deepEqual(design.arrays, [array]);
  assert.deepEqual(design.settings, settings);
  assert.notEqual(design.arrays[0], array);
  assert.notEqual(design.settings.rack, rack);
  const copy = JSON.parse(JSON.stringify(design));
  assert.ok(ds.isValidDesign(copy));
  assert.deepEqual(ds.normalizeDesign(copy), design);
});

check("optional cost per watt is bounded, rounded and shareable without changing older designs", () => {
  assert.ok(!("costPerWatt" in design.settings));
  assert.ok(ds.isValidDesign(design));
  assert.deepEqual(ds.decodeDesign(ds.encodeDesign(design)), design);
  for (const [costPerWatt, expected] of [[2.756, 2.76], [0, 0], [-1, 0], [51, 50]]) {
    const priced = ds.createDesign({ name, settings: { ...settings, costPerWatt } });
    assert.equal(priced.settings.costPerWatt, expected);
    assert.ok(ds.isValidDesign(priced));
    assert.deepEqual(ds.decodeDesign(ds.encodeDesign(priced)), priced);
  }
  for (const costPerWatt of [null, "3", NaN, Infinity]) {
    assert.deepEqual(ds.createDesign({ name, settings: { ...settings, costPerWatt } }).settings, settings);
  }
});

check("bad envelopes are rejected, not turned into blank houses", () => {
  for (const bad of [null, {}, [], "design", ...[{ v: 2 }, { id: " " }, { createdAt: -1 },
    { createdAt: undefined }, { createdAt: NaN }, { name: " " }, { house: null }, { house: [] },
    { arrays: {} }, { settings: [] }].map(fields => ({ ...design, ...fields }))]) {
    assert.equal(ds.isValidDesign(bad), false);
    assert.equal(ds.normalizeDesign(bad), null);
  }
  assert.throws(() => ds.createDesign({ name: "  " }), TypeError);
});

check("normalization clamps geometry and layout, drops invalid surfaces and strips extra fields", () => {
  const dirty = { ...design, name: "  " + "x".repeat(70), house: { widthM: -5, pitchDeg: 100 },
    arrays: [null, {}, { ...array, surfaceId: " " }, { ...array, surfaceId: 1 },
      { ...array, rows: 0, cols: 999, panels: [{}] },
      { id: "b", surfaceId: " roof-back ", orientation: "diagonal", rows: 2.8, cols: null }] };
  assert.equal(ds.isValidDesign(dirty), false);
  const clean = ds.normalizeDesign(dirty);
  assert.equal(clean.name, "x".repeat(60));
  assert.equal(clean.house.widthM, HOUSE_LIMITS.widthM[0]);
  assert.equal(clean.house.pitchDeg, HOUSE_LIMITS.pitchDeg[1]);
  assert.deepEqual(clean.arrays, [{ ...array, rows: 1, cols: 80 },
    { id: "b", surfaceId: "roof-back", orientation: "portrait", rows: 2, cols: null, count: null }]);
  assert.ok(ds.isValidDesign(clean));
  assert.deepEqual(ds.normalizeDesign(clean), clean);
});

check("wrapped fractional azimuths remain shareable and long names never split emoji", () => {
  const wrapped = ds.createDesign({ name: "West", house: { frontAzimuthDeg: -255.98 } });
  assert.deepEqual(ds.decodeDesign(ds.encodeDesign(wrapped)), wrapped);
  const prefix = "x".repeat(59);
  assert.equal(ds.createDesign({ name: prefix + "🌻" }).name, prefix);
});

check("generated array IDs do not displace explicit IDs", () => {
  const arrays = [{ surfaceId: "roof-front" }, { id: "array-1", surfaceId: "roof-back" }];
  const clean = ds.normalizeDesign({ ...design, arrays });
  assert.equal(clean.arrays.length, 2);
  assert.equal(clean.arrays[1].id, "array-1");
  assert.notEqual(clean.arrays[0].id, clean.arrays[1].id);
  assert.ok(ds.isValidDesign(clean));
});

check("numeric, rack and calendar settings are safe; defaults are usable without a rack", () => {
  const plain = ds.createDesign({ name: "Empty" });
  assert.deepEqual(plain.arrays, []);
  assert.equal(plain.settings.rack, null);
  assert.match(plain.settings.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(plain.settings.time, /^\d{2}:\d{2}$/);
  assert.ok(ds.isValidDesign(plain));
  const dirty = { ...design, settings: { panelProdId: {}, lat: 500, lon: -300, psh: NaN,
    usageKwh: -1, rate: Infinity, date: "2027-02-29", time: "25:61", balconyTiltDeg: 222,
    rack: { enabled: "false", tiltDeg: 123, x: null, widthM: -1, heightM: Infinity }, secretNote: "omit" } };
  assert.equal(ds.isValidDesign(dirty), false);
  const clean = ds.normalizeDesign(dirty);
  const s = clean.settings;
  assert.deepEqual([s.lat, s.lon, s.usageKwh, s.balconyTiltDeg], [90, -180, 0, 90]);
  assert.ok(Number.isFinite(s.psh) && Number.isFinite(s.rate));
  assert.equal(typeof s.panelProdId, "string");
  assert.equal(s.rack.enabled, false);
  assert.equal(s.rack.tiltDeg, 90);
  assert.ok(s.rack.widthM > 0 && Number.isFinite(s.rack.heightM));
  assert.notEqual(s.date, dirty.settings.date);
  assert.notEqual(s.time, dirty.settings.time);
  assert.ok(!("secretNote" in s));
  assert.ok(ds.isValidDesign(clean));
});

check("Unicode base64url round-trip; invalid designs and links never throw", () => {
  const encoded = ds.encodeDesign(design);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(ds.decodeDesign(encoded), design);
  for (const bad of [null, {}, "", "a", "!!!", "e30", "_w", encoded + "!", encoded + "="]) {
    assert.equal(ds.decodeDesign(bad), null);
  }
  const invalid = { ...design, arrays: [{ ...array, rows: 81 }] };
  assert.equal(ds.encodeDesign(invalid), null);
  assert.equal(ds.encodeDesign({ get v() { throw new Error("blocked"); } }), null);
  const tampered = Buffer.from(JSON.stringify(invalid)).toString("base64url");
  assert.equal(ds.decodeDesign(tampered), null);
});

check("pretty JSON export, normalized import and invalid JSON", () => {
  const json = ds.designToJSON(design);
  assert.ok(json.includes('\n  "v": 1'));
  assert.deepEqual(ds.parseDesignJSON(json), design);
  const edited = JSON.stringify({ ...design, house: { widthM: 100 }, extra: true });
  const imported = ds.parseDesignJSON(edited);
  assert.equal(imported.house.widthM, HOUSE_LIMITS.widthM[1]);
  assert.ok(!("extra" in imported));
  for (const bad of [null, [], "", "{", "null", "[]", "{}", JSON.stringify({ ...design, v: 9 })]) {
    assert.equal(ds.parseDesignJSON(bad), null);
  }
});

check("upserts replace by id, advance timestamps, sort newest first and cap at LIMIT", () => {
  assert.equal(ds.LIMIT, 20);
  const original = { ...design, id: "0", createdAt: 1, updatedAt: 1 };
  const list = Array.from({ length: ds.LIMIT + 2 }, (_, i) => ({ ...original, id: String(i) }))
    .reduce(ds.upsertDesign, []);
  assert.equal(list.length, ds.LIMIT);
  assert.equal(list[0].id, String(ds.LIMIT + 1));
  assert.ok(!list.some(item => item.id === "0" || item.id === "1"));
  const last = list.at(-1);
  const replaced = ds.upsertDesign(list, { ...last, name: "Edited" });
  assert.equal(replaced[0].id, last.id);
  assert.equal(replaced[0].name, "Edited");
  assert.equal(replaced[0].createdAt, last.createdAt);
  assert.ok(replaced[0].updatedAt > last.updatedAt);
  assert.equal(replaced.filter(item => item.id === last.id).length, 1);
  assert.ok(replaced.every((item, i) => !i || item.updatedAt <= replaced[i - 1].updatedAt));
  assert.equal(last.name, name);
  assert.deepEqual(ds.upsertDesign(list, {}), list);
});

check("rapid edits and a new save in the same millisecond stay in order", () => {
  const now = Date.now;
  try {
    Date.now = () => 1000;
    const a = ds.createDesign({ name: "First" });
    const list = ds.renameDesign(ds.upsertDesign([], a), a.id, "Edited");
    const b = ds.createDesign({ name: "Second" });
    assert.equal(ds.upsertDesign(list, b)[0].id, b.id);
  } finally { Date.now = now; }
});

check("an imported future timestamp cannot exhaust later revisions", () => {
  const future = { ...design, id: "future", updatedAt: Date.parse("9999-12-31T23:59:59.999Z") };
  const list = ds.upsertDesign(ds.upsertDesign([], future), design);
  const changed = ds.renameDesign(list, design.id, "Later");
  assert.equal(changed[0].id, design.id);
  assert.ok(changed[0].updatedAt > list[0].updatedAt);
  assert.ok(ds.isValidDesign(changed[0]));
});

check("saving and reloading an edit at the clock-skew boundary preserves its revision", () => {
  const now = Date.now;
  try {
    Date.now = () => 1000;
    const prior = { ...design, createdAt: 0, updatedAt: 61000 };
    const list = ds.upsertDesign([prior], ds.createDesign({ name: "Latest" }));
    assert.ok(ds.saveDesigns(list));
    assert.deepEqual(ds.loadDesigns(), list);
  } finally { Date.now = now; }
});

check("rename, duplicate and remove are immutable and tolerate missing ids", () => {
  const list = [design];
  const renamed = ds.renameDesign(list, design.id, "  New name  ");
  assert.equal(renamed[0].name, "New name");
  assert.ok(renamed[0].updatedAt > design.updatedAt);
  assert.equal(design.name, name);
  assert.deepEqual(ds.renameDesign(renamed, design.id, "  "), renamed);
  const [copy, source] = ds.duplicateDesign(renamed, design.id);
  assert.ok(ds.isValidDesign(copy));
  assert.notEqual(copy.id, source.id);
  assert.notEqual(copy.name, source.name);
  assert.deepEqual(copy.arrays, source.arrays);
  assert.notEqual(copy.arrays[0], source.arrays[0]);
  assert.notEqual(copy.settings.rack, source.settings.rack);
  assert.deepEqual(ds.removeDesign([copy, source], copy.id), renamed);
  assert.deepEqual(ds.duplicateDesign(list, "not found"), list);
  assert.deepEqual(ds.renameDesign(list, "not found", "Edited"), list);
});

check("storage preserves timestamps, deduplicates, caps and clears only designs", () => {
  assert.equal(ds.STORAGE_KEY, "sc.designs.v1");
  const items = Array.from({ length: ds.LIMIT + 1 }, (_, i) => ({
    ...design, id: String(i), createdAt: 0, updatedAt: i,
  }));
  assert.equal(ds.saveDesigns([{}, ...items, { ...items.at(-1), updatedAt: 1 }]), true);
  const expected = items.slice(1).reverse();
  assert.deepEqual(JSON.parse(store.get(ds.STORAGE_KEY)), expected);
  assert.deepEqual(ds.loadDesigns(), expected);
  store.set("sc.scenarios.v1", "other");
  assert.deepEqual(ds.clearDesigns(), []);
  assert.equal(store.has(ds.STORAGE_KEY), false);
  assert.deepEqual(ds.loadDesigns(), []);
  assert.equal(store.get("sc.scenarios.v1"), "other");
});

check("one corrupt house does not hide neighboring designs", () => {
  const broken = { ...design, id: "broken", house: { widthM: { toString: null } } };
  store.set(ds.STORAGE_KEY, JSON.stringify([broken, design]));
  assert.deepEqual(ds.loadDesigns(), [design]);
  assert.equal(ds.normalizeDesign(broken), null);
  assert.equal(ds.isValidDesign(broken), false);
});

check("corrupt, unavailable and over-quota storage is safe", () => {
  for (const bad of ["{", "{}", "null", "[null,1,{}]"]) {
    store.set(ds.STORAGE_KEY, bad);
    assert.deepEqual(ds.loadDesigns(), []);
  }
  const { setItem } = storage;
  try {
    storage.setItem = () => { throw new Error("Quota exceeded"); };
    assert.equal(ds.saveDesigns([design]), false);
    Object.defineProperty(globalThis, "localStorage", { get() { throw new Error("Storage blocked"); } });
    assert.deepEqual(ds.loadDesigns(), []);
    assert.equal(ds.saveDesigns([design]), false);
    assert.deepEqual(ds.clearDesigns(), []);
  } finally {
    storage.setItem = setItem;
    Object.defineProperty(globalThis, "localStorage", { value: storage });
  }
});

const { DESIGNER_PRESETS, getPreset } = await import("../src/data/designerPresets.js");
check("five unique, in-range starter houses with no arrays", () => {
  assert.equal(DESIGNER_PRESETS.length, 5);
  assert.equal(new Set(DESIGNER_PRESETS.map(p => p.id)).size, 5);
  assert.equal(getPreset("missing"), null);
  for (const preset of DESIGNER_PRESETS) {
    assert.ok(preset.id && preset.name && preset.blurb);
    assert.deepEqual(getPreset(preset.id), preset);
    assert.deepEqual(normalizeHouse(preset.house), preset.house);
    for (const [key, [lo, hi]] of Object.entries(HOUSE_LIMITS)) {
      assert.ok(preset.house[key] >= lo && preset.house[key] <= hi, `${preset.id}: ${key}`);
    }
    const starter = ds.createDesign(preset);
    assert.ok(ds.isValidDesign(starter));
    assert.deepEqual(starter.house, preset.house);
    assert.deepEqual(starter.arrays, []);
  }
});
