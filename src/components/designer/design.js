import { COST_PER_WATT } from "../../data/constants.js";
import {
  DEFAULT_HOUSE, PANEL_H_M, PANEL_W_M, balconySurface, layoutArray, makeRackSurface,
} from "../../lib/houseGeometry.js";
import { sunPosition } from "../../lib/sunPath.js";

// Store inputs only. The preview clock and selection belong to the editing session.
export const DEFAULT_DESIGN = {
  house: DEFAULT_HOUSE,
  arrays: [],
  panelProdId: "q_cells_q_home_next_l_g3_420_435_w",
  rack: { enabled: false, x: 0, z: 10, azimuthDeg: 180, tiltDeg: 30, widthM: 6, heightM: 5.2 },
  balconyTiltDeg: 90,
  lat: 34.05, lon: -118.24, psh: 5, usageKwh: 0, rate: 0, costPerWatt: COST_PER_WATT,
};

export function placeableSurfaces(geometry, rack, balconyTiltDeg) {
  const surfaces = [...geometry.surfaces];
  if (rack.enabled) surfaces.push(makeRackSurface({ ...rack, id: "ground-rack" }));
  const rail = balconySurface(geometry.cfg, { tiltDeg: balconyTiltDeg });
  if (rail) surfaces.push(rail);
  return surfaces;
}

export function newArray(surface) {
  return {
    id: `array-${surface.id}`, surfaceId: surface.id,
    orientation: surface.kind === "balcony" ? "landscape" : "portrait",
    rows: null, cols: null, count: null,
  };
}

export function fitArray(surface, array) {
  const options = {
    orientation: array.orientation, panelWM: PANEL_W_M, panelHM: PANEL_H_M,
    marginM: surface.kind === "balcony" ? 0.08 : 0.25,
  };
  // Ask the polygon-aware layout for capacity too: hip rows need not be equal.
  const capacity = layoutArray(surface, options);
  let layout = array.rows == null && array.cols == null ? capacity
    : layoutArray(surface, { ...options, rows: array.rows, cols: array.cols });
  // Auto-fill can cap an array at an exact panel count with rows/cols still Auto.
  if (array.count != null && Number.isFinite(Number(array.count))) {
    const n = Math.max(0, Math.min(Math.floor(Number(array.count)), layout.panels.length));
    if (n < layout.panels.length) layout = { ...layout, panels: layout.panels.slice(0, n), count: n };
  }
  return { array, surface, capacity, layout };
}

export function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Match monthlySunSamples: use local mean solar time at the site, not the
// browser's time zone. Convert sunPath's names to the renderer's degree props.
export function previewSun(lat, lon, date, time) {
  const siteMidnight = Date.parse(`${date}T00:00:00Z`) - lon * 4 * 60000;
  const at = minutes => {
    const { altitude, azimuth } = sunPosition(lat, lon, new Date(siteMidnight + minutes * 60000));
    return { altitudeDeg: altitude, azimuthDeg: azimuth };
  };
  const [hour, minute] = time.split(":").map(Number);
  const sunArc = Array.from({ length: 97 }, (_, i) => at(i * 15)).filter(p => p.altitudeDeg > 0);
  return { sunNow: at(hour * 60 + minute), sunArc };
}

// Map a saved/imported design document (designerStore shape) onto the
// designer's persisted state shape. Missing settings fall back to defaults.
export function stateFromDesignDoc(doc, base = DEFAULT_DESIGN) {
  if (!doc || typeof doc !== "object") return null;
  const s = doc.settings ?? {};
  const next = {
    ...base,
    house: doc.house ?? base.house,
    arrays: Array.isArray(doc.arrays) ? doc.arrays : [],
    panelProdId: s.panelProdId ?? base.panelProdId,
    rack: s.rack ?? base.rack,
    balconyTiltDeg: s.balconyTiltDeg ?? base.balconyTiltDeg,
    lat: s.lat ?? base.lat, lon: s.lon ?? base.lon, psh: s.psh ?? base.psh,
    usageKwh: s.usageKwh ?? base.usageKwh, rate: s.rate ?? base.rate,
  };
  if (typeof s.costPerWatt === "number") next.costPerWatt = s.costPerWatt;
  return next;
}

// Sanitize whatever came out of localStorage before it reaches the module.
// A hand-edited or older draft (e.g. { arrays: null }) must never crash the
// designer — every field falls back to DEFAULT_DESIGN.
const finiteOr = (v, fallback) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

export function normalizeDesignState(seed) {
  const base = DEFAULT_DESIGN;
  const d = seed && typeof seed === "object" && !Array.isArray(seed) ? seed : {};
  const rackSeed = d.rack && typeof d.rack === "object" && !Array.isArray(d.rack) ? d.rack : {};
  const house = d.house && typeof d.house === "object" && !Array.isArray(d.house) ? d.house : base.house;
  const arrays = Array.isArray(d.arrays)
    ? d.arrays
        .filter(a => a && typeof a === "object" && typeof a.surfaceId === "string" && a.surfaceId)
        .map(a => ({
          id: typeof a.id === "string" && a.id ? a.id : `array-${a.surfaceId}`,
          surfaceId: a.surfaceId,
          orientation: a.orientation === "landscape" ? "landscape" : "portrait",
          rows: finiteOr(a.rows, null),
          cols: finiteOr(a.cols, null),
          count: finiteOr(a.count, null),
        }))
    : [];
  return {
    house,
    arrays,
    panelProdId: typeof d.panelProdId === "string" && d.panelProdId ? d.panelProdId : base.panelProdId,
    rack: { ...base.rack, ...rackSeed, enabled: rackSeed.enabled === true },
    balconyTiltDeg: finiteOr(d.balconyTiltDeg, base.balconyTiltDeg),
    lat: finiteOr(d.lat, base.lat), lon: finiteOr(d.lon, base.lon),
    psh: finiteOr(d.psh, base.psh), usageKwh: finiteOr(d.usageKwh, base.usageKwh),
    rate: finiteOr(d.rate, base.rate), costPerWatt: finiteOr(d.costPerWatt, base.costPerWatt),
  };
}
