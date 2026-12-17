// Designer self-shade in houseGeometry's world frame: +X east, +Y up, +Z south (m).
import { monthlySunSamples } from "./sunPath.js";

const RAD = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// All house polygons are convex. Gable vertices are already in world space.
export function occluderTriangles(geometry, { excludeSurfaceIds = [] } = {}) {
  const excluded = new Set(excludeSurfaceIds);
  const triangles = [];
  function fan(surfaceId, vertices) {
    if (excluded.has(surfaceId)) return;
    for (let i = 1; i + 1 < vertices.length; i++) {
      const a = vertices[0], b = vertices[i], c = vertices[i + 1];
      const area2 = Math.hypot(...cross(sub(b, a), sub(c, a)));
      if (area2 > 1e-12 && Number.isFinite(area2)) triangles.push({ pts: [a, b, c], surfaceId });
    }
  }
  for (const { id, origin, u, v, polygon } of [...(geometry?.walls ?? []), ...(geometry?.roofFaces ?? [])]) {
    fan(id, polygon.map(([s, t]) => origin.map((x, i) => x + u[i] * s + v[i] * t)));
  }
  for (const { id, pts } of geometry?.gables ?? []) fan(id, pts);
  return triangles;
}

function sunDirection({ altitude, azimuth }) {
  const alt = altitude * RAD, az = azimuth * RAD;
  return [Math.cos(alt) * Math.sin(az), Math.sin(alt), -Math.cos(alt) * Math.cos(az)];
}

function prepare({ pts: [a, b, c], surfaceId }) {
  return { a, e1: sub(b, a), e2: sub(c, a), surfaceId };
}

// Two-sided Möller–Trumbore. Keep the inner loop allocation-free; the first
// positive hit suffices, regardless of face winding or distance to other hits.
function blocked(origin, dir, triangles) {
  for (const { a, e1, e2 } of triangles) {
    const px = dir[1] * e2[2] - dir[2] * e2[1];
    const py = dir[2] * e2[0] - dir[0] * e2[2];
    const pz = dir[0] * e2[1] - dir[1] * e2[0];
    const det = e1[0] * px + e1[1] * py + e1[2] * pz;
    if (Math.abs(det) < 1e-10) continue;

    const tx = origin[0] - a[0], ty = origin[1] - a[1], tz = origin[2] - a[2];
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1[2] - tz * e1[1];
    const qy = tz * e1[0] - tx * e1[2];
    const qz = tx * e1[1] - ty * e1[0];
    const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det;
    if (t > 1e-4) return true;
  }
  return false;
}

// All results are LOSS fractions: 0 = clear, 1 = fully shaded. Solar access
// (the fraction of unshaded production retained) is 1 - loss.
const loss = (shaded, total) => total > 0 ? shaded / total : 0;

function panelLoss({ center, normal }, months, triangles, energy) {
  // Invalid normals must not contaminate other panels' energy totals.
  const norm2 = normal && dot(normal, normal);
  if (!Number.isFinite(norm2) || norm2 === 0) return 0;
  const origin = center.map((x, i) => x + 0.05 * normal[i]);
  let total = 0, shaded = 0;
  for (let m = 0; m < months.length; m++) {
    let available = 0, shadow = 0;
    for (const dir of months[m]) {
      const weight = dot(normal, dir);
      if (weight <= 0.02) continue;
      available += weight;
      if (blocked(origin, dir, triangles)) shadow += weight;
    }
    energy[m].total += available;
    energy[m].shaded += shadow;
    total += available;
    shaded += shadow;
  }
  return loss(shaded, total);
}

// Use only the supplied (already trimmed) panels. One representative day per
// month, one center ray per producing hour, weighted by the incidence cosine.
export function arrayShadeLoss({ geometry, placements = [], lat = 34.05, lon = -118.24, occluders = [] }) {
  const months = monthlySunSamples(lat, lon).map(samples => samples.map(sunDirection));
  const house = occluderTriangles(geometry).map(prepare);
  const extra = occluders.map(prepare);
  const surfaces = new Map();
  const points = [];
  for (const { surfaceId, panels } of placements) {
    if (!surfaces.has(surfaceId)) surfaces.set(surfaceId, months.map(() => ({ total: 0, shaded: 0 })));
    const energy = surfaces.get(surfaceId);
    const triangles = house.filter(t => t.surfaceId !== surfaceId).concat(extra);
    for (const panel of panels) {
      points.push({ surfaceId, center: panel.center, loss: panelLoss(panel, months, triangles, energy) });
    }
  }

  // Pool weights before division, not percentages across unequal months or faces.
  let total = 0, shaded = 0;
  const bySurface = Object.fromEntries(Array.from(surfaces, ([id, energy]) => {
    const available = energy.reduce((sum, e) => sum + e.total, 0);
    const shadow = energy.reduce((sum, e) => sum + e.shaded, 0);
    total += available;
    shaded += shadow;
    const monthly = energy.map(e => loss(e.shaded, e.total));
    return [id, { monthly, annual: loss(shadow, available) }];
  }));
  return { bySurface, overall: loss(shaded, total), points };
}
