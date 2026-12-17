import { DAYS } from "../data/constants.js";
import { fetchMonthlyGHI } from "./nasaPower.js";

// Monthly GHI is already in peak sun hours/day. Weight by calendar days, not by month.
export function annualMeanPsh(monthly) {
  if (!Array.isArray(monthly) || monthly.length !== DAYS.length) return null;
  let total = 0;
  for (const [i, days] of DAYS.entries()) {
    if (!Number.isFinite(monthly[i]) || monthly[i] <= 0) return null;
    total += monthly[i] * days;
  }
  return Number.isFinite(total) ? Number((total / 365).toFixed(2)) : null;
}

export async function fetchSiteIrradiance(lat, lon) {
  const record = await fetchMonthlyGHI(lat, lon).catch(() => null);
  const monthly = record?.monthly;
  const annualPsh = annualMeanPsh(monthly);
  if (annualPsh === null) throw new Error("NASA data unavailable");
  return { monthly, annualPsh, source: "nasa" };
}

// Empty or unmatched searches return null; a failed service gets a retryable error.
export async function findSiteCoordinates(query) {
  const text = query?.trim();
  if (!text) return null;
  try {
    // geo.js reads Vite's import.meta.env at module load. Keep the math usable in Node.
    const { geocodeAddress } = await import("./geo.js");
    const { lat, lon, formatted } = await geocodeAddress(text);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon, label: formatted || text };
  } catch (error) {
    if (error.message === "not found") return null;
    throw new Error("Address lookup unavailable. Try again or enter coordinates manually.");
  }
}

export function formatSiteSummary({ lat, lon, annualPsh }) {
  return `NASA POWER · ${lat.toFixed(2)}°, ${lon.toFixed(2)}° · ${annualPsh.toFixed(1)} h/day annual average`;
}
