// "verified" dates the reference check, not a legal opinion or assurance
// that a specific kit, building or installation qualifies. Recheck before use.
const verified = "2026-12-16";
const guide = "https://siapolicy.ai/balcony-solar";
const enacted = (citation, slug) => ({
  status: "legal", verified, citation, url: `${guide}-legal-${slug}.html`,
});
const pending = { status: "pending", verified, citation: "State tracker", url: `${guide}.html` };
export const CA_BILL_URL = "https://leginfo.legislature.ca.gov/faces/billTextClient.xhtml?bill_id=202520260SB868";
export const BALCONY_STATES = {
  CA: enacted("SB 868", "california"),
  CO: enacted("HB26-1007", "colorado"),
  CT: enacted("HB 5340", "connecticut"),
  ME: enacted("LD 1730", "maine"),
  MD: enacted("HB 1532", "maryland"),
  NH: enacted("SB 540", "new-hampshire"),
  NJ: enacted("S 2368", "new-jersey"),
  UT: enacted("HB 340", "utah"),
  VT: enacted("S.202", "vermont"),
  VA: enacted("HB 395", "virginia"),
  NY: { ...pending, citation: "SUNNY Act · tracker" },
  MA: pending,
};

// Absence from the tracker isn't proof of a prohibition.
export function balconyStatus(code) {
  return BALCONY_STATES[code] ?? {
    status: "unconfirmed", verified, citation: "State tracker", url: `${guide}.html`,
  };
}
