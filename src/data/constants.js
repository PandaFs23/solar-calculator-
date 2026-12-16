// Mirrored as CSS custom properties on .app-root.
export const C = {
  night: "#060D18", slate: "#0E1B2E", cell: "#16283F", cellLit: "#305379",
  gold: "#F6B93B", goldSoft: "#F6B93B1C", copper: "#F29B61",
  green: "#68DCA7", greenSoft: "#68DCA719", teal: "#62D2E5", tealSoft: "#62D2E519",
  text: "#EEF4FB", dim: "#A0B4CD", line: "#233B57",
  goldBright: "#FFDC83", glass: "#0E1B2EDB", shadow: "0 12px 36px #02081538",
};

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const SEASON = [0.72, 0.82, 0.98, 1.10, 1.18, 1.22, 1.24, 1.20, 1.08, 0.92, 0.76, 0.68];
export const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const USE_SEASON = [0.98, 0.92, 0.90, 0.90, 0.96, 1.05, 1.15, 1.18, 1.10, 0.98, 0.92, 0.96];
export const SCALE_TOTAL = DAYS.reduce((s, d, i) => s + d * SEASON[i], 0);

export const DERATE = 0.8;
export const COST_PER_WATT = 2.75;
export const TAX_CREDIT = 0.30;
export const PANEL_SQFT = 20;
export const RATE_ESCALATION = 0.04;
export const DEGRADATION = 0.005;
// battery economics (NEM 3.0-style: exports worth far less than retail)
export const EXPORT_RATE = 0.08;      // $/kWh for exported surplus
export const BATT_EFF = 0.90;         // round-trip efficiency
export const BATT_UTIL = 0.80;        // avg daily cycling utilization
export const SOLAR_HOUR_SHARE = 0.45; // share of home usage during solar hours
export const BATT_COST_KWH = 1000;    // installed $/kWh before ITC
export const BATT_KW_PER_KWH = 0.5;   // approx continuous inverter output per kWh of storage
export const EV_MI_PER_KWH = 3.5;     // typical EV efficiency
