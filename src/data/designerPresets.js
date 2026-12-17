import { DEFAULT_HOUSE } from "../lib/houseGeometry.js";

// Example annual loads only. Leave location, utility rates and panel selection to the user.
export const DESIGNER_PRESETS = [
  {
    id: "california-ranch", name: "California ranch",
    blurb: "A single story with a long south-facing roof and a 30° pitch.",
    house: { ...DEFAULT_HOUSE, widthM: 12, depthM: 8, wallHeightM: 3, roofType: "gable", pitchDeg: 30 },
    settings: { usageKwh: 8400 },
  },
  {
    id: "two-story-hip", name: "Two-story hip",
    blurb: "Four sloping roof faces and a balcony on the second floor.",
    house: { ...DEFAULT_HOUSE, widthM: 10, depthM: 9, wallHeightM: 5.8, roofType: "hip", pitchDeg: 24,
      balcony: true, balconyFloorM: 2.9 },
    settings: { usageKwh: 11000, balconyTiltDeg: 90 },
  },
  {
    id: "modern-flat-roof", name: "Modern flat roof",
    blurb: "A wide, open roof deck for comparing portrait and landscape layouts.",
    house: { ...DEFAULT_HOUSE, widthM: 14, depthM: 9, wallHeightM: 3.2, roofType: "flat", pitchDeg: 3,
      overhangM: 0.2 },
    settings: { usageKwh: 9600 },
  },
  {
    id: "shed-studio", name: "Shed studio",
    blurb: "A compact studio with one roof plane sloping gently to the south.",
    house: { ...DEFAULT_HOUSE, widthM: 8, depthM: 6, wallHeightM: 2.7, roofType: "shed", pitchDeg: 10,
      overhangM: 0.3 },
    settings: { usageKwh: 3600 },
  },
  {
    id: "townhome-balcony", name: "Townhome balcony",
    blurb: "A narrow gable roof and a 3.4 m balcony for testing rail-mounted panels.",
    house: { ...DEFAULT_HOUSE, widthM: 7, depthM: 7, wallHeightM: 6, roofType: "gable", pitchDeg: 25,
      balcony: true, balconyWidthM: 3.4 },
    settings: { usageKwh: 6000, balconyTiltDeg: 75 },
  },
];

export function getPreset(id) {
  return DESIGNER_PRESETS.find(preset => preset.id === id) ?? null;
}
