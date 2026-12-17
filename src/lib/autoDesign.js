import { layoutArray, orientationFactor } from "./houseGeometry.js";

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
    // The UI lays out with the same gaps/margins and trims panels.slice(0, count).
    // A rows cap is only emitted when it reproduces the full-layout prefix: on
    // bottom-aligned hip faces a row cap keeps the widest (bottom) rows, not the
    // prefix, so those arrays stay uncapped and are trimmed by count alone.
    let rows = null;
    if (count < layout.count) {
      const guess = Math.ceil(count / Math.max(1, layout.cols));
      const capped = layoutArray(surface, { ...layoutOptions, rows: guess, cols: null });
      const prefix = layout.panels.slice(0, count).map((p) => p.id).join("|");
      const got = capped.panels.slice(0, count).map((p) => p.id).join("|");
      if (capped.panels.length >= count && got === prefix) rows = guess;
    }
    arrays.push({ surfaceId: surface.id, orientation, count, rows, cols: null });
    panels += count;
    if (panels >= targetPanels) break;
  }

  const achievedKw = panels * panelWatts / 1000;
  const remainingKw = Math.max(0, targetKw - achievedKw);
  const notes = [];
  if (balconyLimited) notes.push(`Balcony capped at ${balconyCapKw} kW.`);
  if (remainingKw > 0) notes.push("capacity limited");
  return { targetKw, achievedKw, panels, arrays, remainingKw, notes };
}

export function capacitySummary({
  surfaces = [], panelWatts = 430, orientation = "portrait", lat, lon, balconyCapKw = 1.2,
}) {
  if (!validWatts(panelWatts)) return { totalKw: 0, bySurface: [] };
  const candidates = rankedLayouts(surfaces, { lat, lon, panelWatts, orientation, balconyCapKw });
  const bySurface = candidates.map(({ surface, factor, capacity: count }) => ({
    surfaceId: surface.id, name: surface.name, kind: surface.kind,
    count, kw: count * panelWatts / 1000, factor,
  }));
  const panels = bySurface.reduce((sum, entry) => sum + entry.count, 0);
  return { totalKw: panels * panelWatts / 1000, bySurface };
}
