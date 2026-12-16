// node scripts/check-balcony.mjs
import { BALCONY_KITS } from "../src/data/balconyKits.js";
import { BALCONY_STATES } from "../src/data/balconyStates.js";
import { computeBalcony } from "../src/lib/balconyMath.js";

function check(label, pass) {
  console.log(`${pass ? "✓" : "✗"} ${label}`);
  if (!pass) process.exitCode = 1;
}
const close = (a, b) => Math.abs(a - b) < 1e-7;
// 1 kW DC/AC horizontal, 4 PSH, 80% system yield → 1,168 kWh.
// 50% onsite at $0.25, no export credit, 4,000 kWh load, $876 cost:
// $146/year, six years simple payback, $3,650 over 25 constant years.
const base = { acKw: 1, dcKw: 1, mount: "flat", sunHrs: 4, derate: 0.8,
  selfConsumption: 0.5, rate: 0.25, usageKwh: 4000, cost: 876,
  rateEscalation: 0, degradation: 0 };
const model = (changes) => computeBalcony({ ...base, ...changes });
const r = model();
check("Reference generation", close(r.annualKwh, 1168));
check("Reference economics", close(r.annualSavings, 146) && close(r.payback, 6) && close(r.savings25, 3650));
check("No automatic tax credit", r.taxCredit === 0 && r.netCost === 876 && model({ taxCredit: 0.5 }).netCost === 438);
check("Derate once", close(model({ derate: 0.4, deviceEff: 0.9 }).annualKwh, r.annualKwh / 2)
  && close(model({ derate: undefined, deviceEff: 0.95 }).annualKwh, 365 * 4 * 0.95 * 0.88));
const irr = model({ monthlyIrradiance: Array(12).fill(2) });
check("Irradiance replaces PSH only", irr.derate === r.derate && close(irr.annualKwh, r.annualKwh / 2));
check("Reject fill values", model({ monthlyIrradiance: [-999, ...Array(11).fill(2)] }).annualKwh === r.annualKwh);
check("Monthly sum", r.monthly.length === 12 && close(r.monthly.reduce((s, m) => s + m.productionKwh, 0), r.annualKwh));
check("Monthly shade is loss", model({ shadeFactor: [1, ...Array(11).fill(0)] }).monthly[0].productionKwh === 0);
check("Vertical rail penalty", model({ mount: "vertical" }).annualKwh < r.annualKwh);
const capped = model({ acKw: 2, dcKw: 2 });
check("Cap at 1,200 W AC", capped.overLimit && capped.effectiveAcKw === 1.2 && close(capped.annualKwh, 1.2 * r.annualKwh)
  && !model({ acKw: 1.2 }).overLimit);
const zero = model({ usageKwh: 0, batteryKwh: 2 });
check("No usage or savings", zero.offsetPct === 0 && zero.annualSavings === 0 && zero.payback === null);
const battery = model({ batteryKwh: 1, batteryEff: 0.9 });
check("Battery shifts but never generates", battery.annualKwh === r.annualKwh && battery.exportedKwh < r.exportedKwh);
check("Only delivered energy saves retail cost", close(battery.annualSavings, r.annualSavings + 365 * 0.9 * base.rate));
check("Energy conserved", [r, zero, battery].every(x => close(x.annualKwh, x.selfConsumedKwh + x.exportedKwh)
  && close(x.selfConsumedKwh, x.deliveredKwh + x.batteryLossKwh)));
check("Storage respects load", model({ batteryKwh: 2, usageKwh: 100 }).deliveredKwh <= 100.000001);
check("Editable presets carry installed price and consistent DC size", BALCONY_KITS.length === 4 && BALCONY_KITS.every(k =>
  k.dcKw === k.panelCount * k.panelWatts / 1000 && computeBalcony(k).netCost === k.price));
check("Dated state references", Object.values(BALCONY_STATES).every(s => s.verified && s.url.startsWith("https://")));
check("Kit and storage cost combined once", computeBalcony({ ...BALCONY_KITS[1], batteryKwh: 1, batteryPrice: 650 }).grossCost === 1530);
check("Gross override includes storage", model({ batteryKwh: 1, batteryPrice: 650 }).grossCost === 876);
check("Export rate applies only to surplus", close(model({ exportRate: 0.1 }).annualSavings, 146 + r.exportedKwh * 0.1));
