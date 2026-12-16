// Generic editable examples, NOT owner DB products, certification claims
// or quotes. Installed kit estimates exclude optional storage.
function kit(id, name, acKw, panelCount, panelWatts, price, note) {
  return {
    id, name, acKw, dcKw: panelCount * panelWatts / 1000, panelCount, panelWatts,
    inverter: `${acKw * 1000} W microinverter`, deviceEff: 0.96, price, note,
  };
}

export const BALCONY_KITS = [
  kit("compact-600", "Compact", 0.6, 2, 350, 650, "Two smaller panels for a short rail."),
  kit("duo-800", "Duo", 0.8, 2, 400, 880, "Matched panel and inverter wattage."),
  kit("plus-1000", "Duo Plus", 1, 2, 500, 1150, "Check clearance for larger panels."),
  kit("quad-1200", "Quad", 1.2, 4, 400, 1750, "Extra DC capacity can clip at the AC limit."),
];

export const BALCONY_BATTERIES = [
  { batteryKwh: 1, batteryEff: 0.90, batteryPrice: 650 },
  { batteryKwh: 2, batteryEff: 0.90, batteryPrice: 1100 },
];
