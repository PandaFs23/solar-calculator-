import { MONTHS, DAYS, RATE_ESCALATION, DEGRADATION, BATT_EFF } from "../data/constants.js";

const positive = (n) => Number.isFinite(n) ? Math.max(0, n) : 0;
const share = (n) => Math.min(1, positive(n));

// Fractions throughout (0.96 device, 0.10 shade LOSS). Flat daily PSH or
// POWER ALLSKY_SFC_SW_DWN, kWh/m²/day. Reject incomplete/fill series whole.
export function computeBalcony({
  acKw, dcKw, deviceEff = 0.96, derate = deviceEff * 0.88,
  sunHrs = 5, monthlyIrradiance, shadeFactor, mount = "flat", orientationFactor = 1,
  selfConsumption = 0.6, usageKwh, rate, exportRate = 0,
  batteryKwh = 0, batteryEff = BATT_EFF,
  // An explicit cost is all-in; otherwise use the catalog prices.
  price, batteryPrice, cost = positive(price) + positive(batteryPrice),
  taxCredit = 0, rateEscalation = RATE_ESCALATION, degradation = DEGRADATION,
} = {}) {
  const acLimitKw = 1.2;
  const effectiveAcKw = Math.min(positive(acKw), acLimitKw);
  const hasIrr = monthlyIrradiance?.length === 12 && DAYS.every((_, i) => positive(monthlyIrradiance[i]) > 0);
  const load = positive(usageKwh);
  const grossCost = positive(cost);
  const netCost = grossCost * (1 - share(taxCredit));
  // Screening factors relative to horizontal GHI, NOT measured transposition.
  // At CA latitudes a vertical rail misses much of the high summer sun;
  // modest tilt can gain in winter. Compare site angles at https://pvwatts.nrel.gov/.
  const mountFactor = mount === "vertical" ? 0.65 : mount === "tilted" ? 1.08 : 1;
  const facing = mount === "flat" ? 1 : share(orientationFactor);
  // Conservative equivalent full-sun block: cap the effective nameplate
  // before losses, bound the tilt gain by the same AC ceiling. Not hourly clipping.
  const kw = Math.min(effectiveAcKw, positive(dcKw) * mountFactor * facing) * share(derate);
  const production = DAYS.map((days, i) => {
    const psh = hasIrr ? monthlyIrradiance[i] : positive(sunHrs);
    return kw * psh * days * (1 - share(shadeFactor?.[i]));
  });

  function project(year) {
    const monthly = MONTHS.map((month, i) => {
      const productionKwh = production[i] * (1 - share(degradation)) ** year;
      const usageKwh = load / 12;
      const direct = Math.min(usageKwh, productionKwh * share(selfConsumption));
      // At most one cycle/day, charged from surplus only. Gross onsite
      // consumption includes storage losses; only delivered kWh offset load.
      const eff = share(batteryEff);
      const charged = eff ? Math.min(productionKwh - direct, positive(batteryKwh) * DAYS[i], (usageKwh - direct) / eff) : 0;
      const selfConsumedKwh = direct + charged;
      const deliveredKwh = direct + charged * eff;
      const batteryLossKwh = charged * (1 - eff);
      const exportedKwh = productionKwh - selfConsumedKwh;
      return { month, productionKwh, usageKwh, selfConsumedKwh, exportedKwh, deliveredKwh, batteryLossKwh };
    });
    const sum = (key) => monthly.reduce((total, m) => total + m[key], 0);
    const annualKwh = sum("productionKwh");
    const selfConsumedKwh = sum("selfConsumedKwh");
    const exportedKwh = sum("exportedKwh");
    const deliveredKwh = sum("deliveredKwh");
    const batteryLossKwh = sum("batteryLossKwh");
    const annualSavings = deliveredKwh * positive(rate) * (1 + rateEscalation) ** year
      + exportedKwh * positive(exportRate);
    return { monthly, annualKwh, selfConsumedKwh, exportedKwh, deliveredKwh, batteryLossKwh, annualSavings };
  }

  const first = project(0);
  let savings25 = first.annualSavings;
  for (let year = 1; year < 25; year++) savings25 += project(year).annualSavings;
  return {
    ...first, grossCost, netCost, taxCredit: share(taxCredit), savings25,
    payback: first.annualSavings > 0 ? netCost / first.annualSavings : null,
    offsetPct: load ? first.annualKwh / load * 100 : 0,
    billOffsetPct: load * rate > 0 ? first.annualSavings / (load * rate) * 100 : 0,
    acLimitKw, effectiveAcKw, overLimit: acKw > acLimitKw,
    derate: share(derate), mountFactor, irradianceBasis: hasIrr ? "nasa" : "manual",
  };
}