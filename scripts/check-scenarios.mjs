import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value),
  removeItem: key => store.delete(key),
};
const sc = await import("../src/lib/scenarios.js");
function check(name, test) {
  try {
    test();
    process.stdout.write(`✓ ${name}\n`);
  } catch (error) {
    process.stderr.write(`✗ ${name}: ${error.stack}\n`);
    process.exitCode = 1;
  }
}
const metrics = { systemKw: 5.7, panels: 13, offsetPct: 106, annualProdKwh: 8904,
  netCost: 10886, payback: 3.1, savings25: 143338, usageKwh: 8400 };
const inputs = { roof: { shade: [0.1] } };
const a = sc.createSnapshot({ label: "太阳 ☀️ – Málaga", module: "residential", metrics, inputs });
check("versioned, detached snapshot", () => {
  inputs.roof.shade.push(0.3);
  assert.deepEqual(a.inputs.roof.shade, [0.1]);
  assert.equal(a.v, 1);
  assert.ok(sc.isValidSnapshot(JSON.parse(JSON.stringify(a))));
  for (const bad of [null, {}, { v: 2 }, { module: "other" }, { inputs: [] }, { id: "" },
    { metrics: {} }, { metrics: { ...metrics, panels: "13" } }, { createdAt: NaN }]) {
    assert.equal(sc.isValidSnapshot(bad && Object.keys(bad).length ? { ...a, ...bad } : bad), false);
  }
});check("Unicode share links and invalid payloads", () => {
  const encoded = sc.encodeSnapshot(a);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(sc.decodeSnapshot(encoded), a);
  for (const bad of [null, "", "!!!", "a", "e30", encoded + "!"]) assert.equal(sc.decodeSnapshot(bad), null);
});
const b = { ...a, id: "b", module: "commercial", metrics: { ...metrics, netCost: 12000, offsetPct: 110 } };
const c = { ...b, id: "c" };
const d = { ...a, id: "d" };
check("unique higher/lower winners; ties and neutral rows unmarked", () => {
  const winners = sc.bestValue(sc.metricRowsFor([a, b]), [a, b]);
  assert.equal(winners.netCost, 0);
  assert.equal(winners.offsetPct, 1);
  assert.equal(winners.panels, null);
  assert.equal(winners.payback, null);
  assert.equal(sc.bestValue(sc.METRIC_ROWS, [a, b, c]).offsetPct, null);
});
check("add, cap, persist, remove and clear", () => {
  const items = [a, b, c, d].reduce(sc.addScenario, []);
  assert.deepEqual(items, [b, c, d]);
  sc.saveScenarios([a, ...items]);
  assert.deepEqual(sc.loadScenarios(), items);
  assert.deepEqual(sc.removeScenario(items, "c"), [b, d]);
  assert.deepEqual(sc.clearScenarios(), []);
  assert.deepEqual(sc.loadScenarios(), []);
});
check("corrupt storage and quota failure", () => {
  store.set("sc.scenarios.v1", "{");
  assert.deepEqual(sc.loadScenarios(), []);
  localStorage.setItem = () => { throw new Error("Quota exceeded"); };
  assert.equal(sc.saveScenarios([a]), false);
});
