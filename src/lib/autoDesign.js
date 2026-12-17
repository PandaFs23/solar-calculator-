import { DESIGNER_DERATE, layoutArray, orientationFactor } from "./houseGeometry.js";

const priority = { roof: 0, ground: 1, wall: 2, balcony: 3 };
const validWatts = (watts) => Number.isFinite(watts) && watts > 0;
const compareId = (a, b) => a < b ? -1 : a > b ? 1 : 0;

// Round-trip exact multiples before ceil/floor: e.g. 8.05 kW at 350 W
// evaluates to 23.000000000000004 panels in floating-point arithmetic.
function panelUnits(kw, watts) {
  const units = kw * 1000 / watts;
  const nearest = Math.round(units);
  return nearest * watts / 1000 === kw ? nearest : units;
}

function rankedLayouts(surfaces, {
  lat, lon, panelWatts, balconyCapKw, maxPerSurface = Infinity, ...layoutOptions
}) {
  const ranked = surfaces.map((surface) => ({
    surface,
    factor: orientationFactor(surface, lat, lon),
    layout: layoutArray(surface, layoutOptions),
  })).sort((a, b) =>
    b.factor - a.factor ||
    priority[a.surface.kind] - priority[b.surface.kind] ||
    compareId(a.surface.id, b.surface.id)
  );

  const limit = Math.max(0, Math.floor(maxPerSurface));
  let balconyLeft = Math.max(0, Math.floor(panelUnits(balconyCapKw, panelWatts)));
  return ranked.map(({ surface, factor, layout }) => {
    const available = Math.min(layout.count, limit);
    const balcony = surface.kind === "balcony";
    const capacity = balcony ? Math.min(available, balconyLeft) : available;
    if (balcony) balconyLeft -= capacity;
    return { surface, factor, layout, capacity, balconyCapped: capacity < available };
  });
}

// A row cap is just a hint: trimming by count must keep the full layout's
// prefix. Bottom-aligned hip rows can move while retaining the same IDs.
function arrayForCount(surface, layout, count, layoutOptions) {
  let rows = null;
  if (count < layout.count) {
    const guess = Math.ceil(count / Math.max(1, layout.cols));
    const capped = layoutArray(surface, { ...layoutOptions, rows: guess });
    const matches = layout.panels.slice(0, count).every((panel, i) => {
      const other = capped.panels[i];
      return other && panel.id === other.id && panel.uM === other.uM && panel.vM === other.vM;
    });
    if (matches) rows = guess;
  }
  return { surfaceId: surface.id, orientation: layoutOptions.orientation, count, rows, cols: null };
}

function fillNotes(balconyLimited, balconyCapKw, remaining) {
  const notes = [];
  if (balconyLimited) notes.push(`Balcony capped at ${balconyCapKw} kW.`);
  if (remaining > 0) notes.push("capacity limited");
  return notes;
}

export function autoDesign({
  surfaces = [], targetKw, panelWatts = 430, orientation = "portrait",
  lat = 34.05, lon = -118.24, balconyCapKw = 1.2, gapM = 0.03, marginM = 0.25,
  maxPerSurface = Infinity,
}) {
  if (!(targetKw > 0) || !validWatts(panelWatts)) {
    return {
      targetKw, achievedKw: 0, panels: 0, arrays: [], remainingKw: targetKw > 0 ? targetKw : 0,
      notes: [targetKw > 0 ? "Set a positive panel wattage." : "Set a target greater than 0 kW."],
    };
  }

  const arrays = [];
  let balconyLimited = false;
  // Round up once for the whole system, not once per surface.
  const targetPanels = Math.ceil(panelUnits(targetKw, panelWatts));
  let panels = 0;
  const candidates = rankedLayouts(surfaces, {
    lat, lon, panelWatts, orientation, balconyCapKw, gapM, marginM, maxPerSurface,
  });
  const layoutOptions = { orientation, gapM, marginM };
  for (const { surface, layout, capacity, balconyCapped } of candidates) {
    const needed = targetPanels - panels;
    if (balconyCapped && needed > capacity) balconyLimited = true;
    const count = Math.min(capacity, needed);
    if (!count) continue;
    arrays.push(arrayForCount(surface, layout, count, layoutOptions));
    panels += count;
    if (panels >= targetPanels) break;
  }

  const achievedKw = panels * panelWatts / 1000;
  const remainingKw = Math.max(0, targetKw - achievedKw);
  const notes = fillNotes(balconyLimited, balconyCapKw, remainingKw);
  return { targetKw, achievedKw, panels, arrays, remainingKw, notes };
}

export function capacitySummary({
  surfaces = [], panelWatts = 430, orientation = "portrait", lat, lon, balconyCapKw = 1.2,
  gapM = 0.03, marginM = 0.25, maxPerSurface = Infinity,
}) {
  if (!validWatts(panelWatts)) return { totalKw: 0, bySurface: [] };
  const candidates = rankedLayouts(surfaces, {
    lat, lon, panelWatts, orientation, balconyCapKw, gapM, marginM, maxPerSurface,
  });
  const bySurface = candidates.map(({ surface, factor, capacity: count }) => ({
    surfaceId: surface.id, name: surface.name, kind: surface.kind,
    count, kw: count * panelWatts / 1000, factor,
  }));
  const panels = bySurface.reduce((sum, entry) => sum + entry.count, 0);
  return { totalKw: panels * panelWatts / 1000, bySurface };
}

// Keep fractional kWh until display; rounding per surface can shift a target by a panel.
function annualKwh(kw, psh, derate, factor) {
  if (!(psh > 0) || !(derate > 0)) return 0;
  const kwh = kw * psh * 365 * derate * factor;
  return Number.isFinite(kwh) ? kwh : 0;
}

export function productionCapacity({
  surfaces = [], panelWatts = 430, psh = 5, derate = DESIGNER_DERATE,
  orientation = "portrait", lat, lon, balconyCapKw = 1.2, gapM, marginM, maxPerSurface,
}) {
  const summary = capacitySummary({
    surfaces, panelWatts, orientation, lat, lon, balconyCapKw, gapM, marginM, maxPerSurface,
  });
  const bySurface = summary.bySurface.map((s) => ({
    ...s, kwh: annualKwh(s.kw, psh, derate, s.factor),
  }));
  const totalPanels = bySurface.reduce((sum, s) => sum + s.count, 0);
  const totalKwh = bySurface.reduce((sum, s) => sum + s.kwh, 0);
  return { totalKwh, totalKw: summary.totalKw, totalPanels, bySurface };
}

export function autoDesignForOffset({
  surfaces = [], usageKwh, offsetPct = 100, psh = 5, derate = DESIGNER_DERATE,
  panelWatts = 430, orientation = "portrait", lat = 34.05, lon = -118.24,
  balconyCapKw = 1.2, gapM = 0.03, marginM = 0.25, maxPerSurface = Infinity,
}) {
  const usage = Number.isFinite(usageKwh) ? Math.max(0, usageKwh) : 0;
  const targetOffsetPct = Math.min(1000, Math.max(0, offsetPct)) || 0;
  const targetKwh = targetOffsetPct === 100 ? usage : usage * targetOffsetPct / 100;
  if (!targetKwh || !validWatts(panelWatts)) {
    const note = !usage ? "Set annual usage greater than 0 kWh."
      : !targetKwh ? "Set a positive offset percentage." : "Set a positive panel wattage.";
    return {
      targetKwh, targetOffsetPct, achievedKwh: 0, achievedPct: 0,
      panels: 0, arrays: [], remainingKwh: targetKwh, notes: [note],
    };
  }

  const layoutOptions = { orientation, gapM, marginM };
  const candidates = rankedLayouts(surfaces, {
    lat, lon, panelWatts, balconyCapKw, maxPerSurface, ...layoutOptions,
  });
  const arrays = [];
  // Allow a few floating-point steps when comparing exact panel multiples,
  // without rounding the reported target or the energy of any surface.
  const threshold = targetKwh * (1 - 8 * Number.EPSILON);
  let panels = 0, achievedKwh = 0;
  let balconyLimited = false;
  for (const { surface, layout, capacity, factor, balconyCapped } of candidates) {
    const kwh = (count) => annualKwh(count * panelWatts / 1000, psh, derate, factor);
    const perPanelKwh = kwh(1);
    if (!(perPanelKwh > 0)) continue;
    const needed = Math.ceil((threshold - achievedKwh) / perPanelKwh);
    if (balconyCapped && needed > capacity) balconyLimited = true;
    const count = Math.min(capacity, needed);
    if (!count) continue;
    arrays.push(arrayForCount(surface, layout, count, layoutOptions));
    panels += count;
    achievedKwh += kwh(count);
    if (achievedKwh >= threshold) break;
  }

  const achievedPct = achievedKwh / usage * 100;
  const remainingKwh = achievedKwh >= threshold ? 0 : targetKwh - achievedKwh;
  const notes = fillNotes(balconyLimited, balconyCapKw, remainingKwh);
  return { targetKwh, targetOffsetPct, achievedKwh, achievedPct, panels, arrays, remainingKwh, notes };
}
