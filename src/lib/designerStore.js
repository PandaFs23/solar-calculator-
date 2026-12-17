import { normalizeHouse } from "./houseGeometry.js";

export const DESIGN_VERSION = 1;
export const STORAGE_KEY = "sc.designs.v1";
export const LIMIT = 20;

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && value.trim().length > 0;
const MAX_TIMESTAMP = Date.parse("9999-12-31T23:59:59.999Z");
const timestamp = value => Number.isInteger(value) && value >= 0 && value <= MAX_TIMESTAMP;
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const count = value => Number.isFinite(value) ? clamp(Math.floor(value), 1, 80) : null;
// Auto-fill panel cap: an exact module count for an array (null = full grid).
const panelCap = value => Number.isFinite(value) ? clamp(Math.floor(value), 1, 400) : null;

const number = (value, fallback, lo, hi) => Number.isFinite(value) ? clamp(value, lo, hi) : fallback;

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeSettings(s, createdAt) {
  const { rack } = s;
  return {
    panelProdId: text(s.panelProdId) ? s.panelProdId.trim() : "q_cells_q_home_next_l_g3_420_435_w",
    psh: number(s.psh, 5, 0, 24),
    lat: number(s.lat, 34.05, -90, 90),
    lon: number(s.lon, -118.24, -180, 180),
    usageKwh: number(s.usageKwh, 0, 0, 1e9),
    rate: number(s.rate, 0, 0, 100),
    ...(Number.isFinite(s.costPerWatt) && { costPerWatt: Math.round(clamp(s.costPerWatt, 0, 50) * 100) / 100 }),
    rack: record(rack) ? {
      enabled: rack.enabled === true,
      x: number(rack.x, 0, -100, 100), z: number(rack.z, 9, -100, 100),
      azimuthDeg: number(rack.azimuthDeg, 180, 0, 359),
      tiltDeg: number(rack.tiltDeg, 30, 0, 90),
      widthM: number(rack.widthM, 5, 0.5, 100), heightM: number(rack.heightM, 4.85, 0.5, 100),
    } : null,
    balconyTiltDeg: number(s.balconyTiltDeg, 90, 45, 90),
    date: validDate(s.date) ? s.date : new Date(createdAt).toISOString().slice(0, 10),
    time: typeof s.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) ? s.time : "12:00",
  };
}

function normalizeArrays(arrays) {
  const result = [];
  const ids = new Set();
  for (const item of arrays) {
    if (!record(item) || !text(item.surfaceId)) continue;
    const id = text(item.id) ? item.id.trim() : null;
    if (id && ids.has(id)) continue;
    if (id) ids.add(id);
    result.push({
      id, surfaceId: item.surfaceId.trim(),
      orientation: item.orientation === "landscape" ? "landscape" : "portrait",
      rows: count(item.rows), cols: count(item.cols), count: panelCap(item.count),
    });
  }
  // Reserve every supplied ID before repairing missing IDs.
  let serial = 1;
  for (const item of result) {
    if (item.id) continue;
    while (ids.has(`array-${serial}`)) serial++;
    item.id = `array-${serial++}`;
  }
  return result;
}

// Reject unrecognizable documents. Repair editable fields without retaining scene data.
export function normalizeDesign(obj) {
  try {
    if (!record(obj) || obj.v !== DESIGN_VERSION || !text(obj.id) || !timestamp(obj.createdAt)
      || !text(obj.name) || !record(obj.house) || !Array.isArray(obj.arrays) || !record(obj.settings)) return null;
    const { createdAt, updatedAt, settings } = obj;
    // Match the UI's 60 UTF-16 units without leaving a partial surrogate pair.
    const name = obj.name.trim().slice(0, 60).replace(/[\uD800-\uDFFF]/gu, "").trim();
    if (!name) return null;
    return {
      v: DESIGN_VERSION, id: obj.id.trim(), name, createdAt,
      updatedAt: timestamp(updatedAt) ? Math.max(updatedAt, createdAt) : createdAt,
      // A negative fractional azimuth can round again on the first wrap into [0, 360).
      house: normalizeHouse(normalizeHouse(obj.house)), arrays: normalizeArrays(obj.arrays),
      settings: normalizeSettings(settings, createdAt),
    };
  } catch { return null; }
}

// Compare only the fields in the schema, independent of input key order.
function matches(value, normalized) {
  if (value === normalized) return true;
  // Older saved documents predate the optional `count` cap field.
  if (value === undefined && normalized === null) return true;
  if (Array.isArray(normalized)) return Array.isArray(value) && value.length === normalized.length
    && normalized.every((item, i) => matches(value[i], item));
  return record(normalized) && record(value)
    && Object.keys(normalized).every(key => matches(value[key], normalized[key]));
}

function validatedDesign(obj) {
  const design = normalizeDesign(obj);
  return design && matches(obj, design) ? design : null;
}

export function isValidDesign(obj) {
  return validatedDesign(obj) !== null;
}

export function createDesign({ name, house = {}, arrays = [], settings = {} }) {
  const createdAt = Date.now();
  const id = globalThis.crypto?.randomUUID?.() ?? `${createdAt}-${Math.random().toString(36).slice(2)}`;
  const design = normalizeDesign({ v: DESIGN_VERSION, id, name, createdAt, updatedAt: createdAt, house, arrays, settings });
  if (!design) throw new TypeError("Invalid design");
  return design;
}

// Share links require an intact document, not a partially repaired import.
export function encodeDesign(design) {
  try {
    const valid = validatedDesign(design);
    if (!valid) return null;
    const bytes = new TextEncoder().encode(JSON.stringify(valid));
    return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))
      .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  } catch { return null; }
}

export function decodeDesign(str) {
  try {
    if (typeof str !== "string" || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
    const binary = atob(str.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    return validatedDesign(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch { return null; }
}

export function designToJSON(design) {
  const valid = validatedDesign(design);
  return valid ? JSON.stringify(valid, null, 2) : null;
}

export function parseDesignJSON(text) {
  try { return typeof text === "string" ? normalizeDesign(JSON.parse(text)) : null; }
  catch { return null; }
}

export function removeDesign(list, id) {
  return list.filter(item => item.id !== id);
}

const newestFirst = (a, b) => b.updatedAt - a.updatedAt;

export function upsertDesign(list, design) {
  const next = normalizeDesign(design);
  if (!next) return list;
  const items = normalizeList(list);
  const now = Date.now();
  // Only an edit may repair a far-future clock. Storage round trips preserve revisions.
  if (items[0]?.updatedAt > now + 60_000) {
    for (const item of items) {
      item.createdAt = Math.min(item.createdAt, now);
      item.updatedAt = Math.min(item.updatedAt, now);
    }
  }
  // Imported timestamps cannot pin the list; rapid local edits still advance in order.
  next.createdAt = Math.min(next.createdAt, now);
  const last = Math.max(Math.min(next.updatedAt, now), items[0]?.updatedAt ?? 0);
  next.updatedAt = Math.max(now, last + 1);
  return [next, ...removeDesign(items, next.id)].slice(0, LIMIT);
}

export function renameDesign(list, id, name) {
  const item = list.find(design => design.id === id);
  return item && text(name) ? upsertDesign(list, { ...item, name }) : list;
}

export function duplicateDesign(list, id) {
  const item = list.find(design => design.id === id);
  return item ? upsertDesign(list, createDesign({ ...item, name: `Copy of ${item.name}` })) : list;
}

// Reading or writing the list must not touch timestamps like a user edit would.
function normalizeList(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  for (const design of list.map(normalizeDesign).filter(Boolean).sort(newestFirst)) {
    if (!result.some(item => item.id === design.id)) result.push(design);
    if (result.length === LIMIT) break;
  }
  return result;
}

export function loadDesigns() {
  try { return normalizeList(JSON.parse(globalThis.localStorage.getItem(STORAGE_KEY))); }
  catch { return []; }
}

export function saveDesigns(list) {
  try {
    if (!Array.isArray(list)) return false;
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeList(list)));
    return true;
  } catch { return false; }
}

export function clearDesigns() {
  try { globalThis.localStorage.removeItem(STORAGE_KEY); } catch { /* Session only */ }
  return [];
}
