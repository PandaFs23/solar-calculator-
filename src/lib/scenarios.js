export const STORAGE_KEY = "sc.scenarios.v1";
export const LIMIT = 3;
export const METRIC_ROWS = [
  { key: "systemKw", label: "System size", unit: "kW", format: "kw", better: "none" },
  { key: "panels", label: "Panels", unit: "", format: "num", better: "none" },
  { key: "offsetPct", label: "Offset", unit: "%", format: "pct", better: "higher" },
  { key: "annualProdKwh", label: "Annual production", unit: "kWh", format: "kwh", better: "higher", bar: true },
  { key: "netCost", label: "Net cost", unit: "$", format: "usd", better: "lower", bar: true },
  { key: "payback", label: "Payback", unit: "yrs", format: "yrs", better: "lower" },
  { key: "savings25", label: "25-yr savings", unit: "$", format: "usd", better: "higher" },
];

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && value.trim().length > 0;

export function isValidSnapshot(obj) {
  return record(obj) && obj.v === 1 && text(obj.id) && text(obj.label)
    && ["residential", "commercial", "balcony"].includes(obj.module)
    && Number.isInteger(obj.createdAt) && obj.createdAt >= 0 && obj.createdAt <= 8640000000000000
    && record(obj.inputs) && record(obj.metrics)
    && METRIC_ROWS.every(({ key }) => Number.isFinite(obj.metrics[key])
      || (key === "payback" && obj.metrics.payback === null))
    && (obj.metrics.usageKwh === undefined || Number.isFinite(obj.metrics.usageKwh));
}

export function createSnapshot({ label, module, metrics, inputs = {} }) {
  const createdAt = Date.now();
  const id = globalThis.crypto?.randomUUID?.() ?? `${createdAt}-${Math.random().toString(36).slice(2)}`;
  const snapshot = { v: 1, id, label, module, createdAt, metrics, inputs };
  if (!isValidSnapshot(snapshot)) throw new TypeError("Invalid scenario");
  return JSON.parse(JSON.stringify(snapshot));
}
export function encodeSnapshot(obj) {
  try {
    if (!isValidSnapshot(obj)) return null;
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))
      .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  } catch { return null; }
}

export function decodeSnapshot(str) {
  try {
    if (typeof str !== "string" || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
    const binary = atob(str.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const obj = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return isValidSnapshot(obj) ? obj : null;
  } catch { return null; }
}

export function removeScenario(list, id) {
  return list.filter(item => item.id !== id);
}

export function addScenario(list, snap) {
  if (!isValidSnapshot(snap)) return list;
  return [...removeScenario(list, snap.id), snap].sort((a, b) => a.createdAt - b.createdAt).slice(-LIMIT);
}

function normalize(list) {
  return Array.isArray(list) ? list.reduce(addScenario, []) : [];
}

export function loadScenarios() {
  try { return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY))); }
  catch { return []; }
}

export function saveScenarios(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalize(list)));
    return true;
  } catch { return false; }
}

export function clearScenarios() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* Session only */ }
  return [];
}

export function metricRowsFor(scenarios) {
  return scenarios.length ? METRIC_ROWS : [];
}

export function metricValue(row, item) {
  const value = item.metrics[row.key];
  // The calculators use zero for no projected payback.
  return row.key === "payback" && !(value > 0) ? null : value;
}

export function bestValue(rows, scenarios) {
  const winners = {};
  for (const row of rows) {
    winners[row.key] = null;
    if (row.better === "none") continue;
    const values = scenarios.map(item => metricValue(row, item));
    const valid = values.filter(Number.isFinite);
    if (valid.length < 2) continue;
    const best = row.better === "higher" ? Math.max(...valid) : Math.min(...valid);
    if (values.indexOf(best) === values.lastIndexOf(best)) winners[row.key] = values.indexOf(best);
  }
  return winners;
}
