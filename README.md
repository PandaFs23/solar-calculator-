# Solar Sizing Calculator

Hello! My name is Nick and I wanted to create this solar app tool for anyone to use and get a free way to look at starting to design their own solar system. I never saw a tool online without them selling data to installers and adverts to get to set up a system with so much haste. I work in the solar industry as a service technician so I see a lot of missteps and horrible mistakes along the way. Please let me know if anything fails and or you're having trouble with the system in any way — I will be happy to get it fixed.

---

A professional-grade residential solar sizing tool. Enter your usage manually or estimate it from your monthly bill. Calculates panel count, system cost, payback period, and 25-year savings — factoring in existing solar, batteries, and future loads like EVs.

**Live app:** [pandafs23.github.io/solar-calculator-](https://pandafs23.github.io/solar-calculator-/)

---

## Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) v18 or higher
- npm v9 or higher

### Install
```bash
git clone https://github.com/PandaFs23/solar-calculator-.git
cd solar-calculator-
npm install
```

### Run locally

**Frontend (React + Vite):**
```bash
npm run dev
# Opens at http://localhost:5173
```

**API server (optional — for local testing of the calculation engine):**
```bash
npm run api
# Runs at http://localhost:3001
```

**Lint:**
```bash
# First install ESLint (one-time):
npm install --save-dev eslint @eslint/js globals eslint-plugin-react eslint-plugin-react-hooks

npm run lint
```

**Check the calculation didn't move:**
```bash
npm run check-regression   # residential reference scenario + honest-data invariants
npm run check-feasibility  # NEC ampacity / AC-current consistency
npm run check-balcony      # plug-in kit reference scenario + invariants (1,200 W AC cap)
npm run check-scenarios    # scenario schema, share links, store cap
npm run check-house        # 3D geometry / layout / estimate assertions (35)
npm run check-designer-store   # saved designs, presets, share links
npm run check-autodesign   # auto-fill ranking, caps, rows/count contract
npm run check-solar-access # hourly self-shading engine
npm run check              # all eight
```
Asserts the documented reference scenario and the honest-data invariants (derate applied exactly once, irradiance drives peak sun hours only, blank tracked systems stay inert). Run it with `npm run build` before any commit.

---

## Architecture

```
solar-calculator-/
├── src/
│   ├── App.jsx                        ← Thin shell: header + Residential|Commercial mode switch
│   ├── modules/
│   │   ├── ResidentialCalculator.jsx  ← Residential calculator
│   │   └── CommercialCalculator.jsx   ← Commercial calculator (demand charges, MACRS, peak shaving)
│   ├── components/                    ← Shared UI (AerialView, inputs, toggles, stats, banner)
│   ├── data/                          ← Data catalogs — easy to update without touching UI
│   │   ├── constants.js               ← Colors, seasonal factors, calc constants
│   │   ├── utilities.js               ← 100+ US utilities, rate schedules, getSchedules(u, commercial)
│   │   ├── products.js                ← Residential panels, inverters, batteries
│   │   ├── commercialProducts.js      ← Large-format commercial panels, 3-phase inverters, cost tiers
│   │   ├── appliances.js              ← Household load defaults (watts + annual kWh)
│   │   └── configs.js                 ← System configuration presets
│   ├── lib/
│   │   ├── geo.js                     ← Geocoding (Geoapify → Nominatim fallback), irradiance, OSM property type
│   │   ├── solarMath.js               ← Residential sizing/economics model (pure)
│   │   └── commercialMath.js          ← Commercial sizing/economics model (pure)
│   ├── main.jsx                       ← App entry point
│   └── index.css                      ← Global styles
├── CLAUDE.md                          ← Authoritative dev briefing (data rules, model assumptions)
├── server.js                          ← Local Node.js API server (port 3001)
├── solar-calculator.js                ← Standalone CLI calculator
└── .github/workflows/
    └── deploy.yml                     ← Auto-deploy to GitHub Pages on every push to main
```

### Key Features
- **Balcony / plug-in solar mode** — size a receptacle-connected plug-in kit against California SB 868 (≤1,200 W AC per dwelling, effective 2027-01-01, sunset 2030-01-01), with a 10-state legality reference, kit presets, mount/facing/shade adjustments, and onsite vs. surplus split. Estimates only; not legal advice
- **Save & compare scenarios** — snapshot up to three designs and compare them side by side with best-value highlights; share links round-trip through a URL-safe encoded snapshot
- **3D Designer** — model your own house (gable / hip / shed / flat roof, dimensions, pitch, overhang, front azimuth, optional balcony, ground-mount rack), then place PV arrays on roof faces, walls, the ground rack or the balcony rail. Three.js scene with sun position, shadow, sun-path arc and compass; click a surface to add/select its array. Includes house presets, one-click **auto-fill to a target kW or % of usage**, **hourly self-shading** (sun-path ray cast against the modeled house), **address lookup + NASA POWER sun data**, saved designs with **share links / JSON export-import**, and a **Send to Residential sizing** handoff
- **Address lookup** — Geoapify (or keyless Nominatim) geocoding for the exact property
- **Real irradiance** — NASA POWER monthly climatology sets the peak-sun-hours basis for both the annual total and the month-by-month split, replacing a flat regional guess. On by default; falls back to Open-Meteo, then a regional average, with the active source always labelled
- **Multi-array support** — track up to 5 existing systems (main roof, garage, a later expansion on a different inverter); their production sums into the offset
- **Monthly usage entry** — 12-month kWh grid (Advanced) for month-by-month production vs. usage instead of an annual average
- **Satellite roof view** — Esri World Imagery aerial map centered on the located address
- **Product catalog** — Real panel, inverter, and battery specs (see `src/data/products.js`)
- **25-year savings model** — Includes utility rate escalation (4%/yr), panel degradation (0.5%/yr), and battery arbitrage economics
- **Print / PDF report** — `window.print()` produces a clean customer-ready report

---

## Updating Data

All product and utility data lives in `src/data/` — no need to touch the component:

| File | What to update |
|---|---|
| `src/data/utilities.js` | Add or edit utilities, rate schedules |
| `src/data/products.js` | Add new panels, inverters, or batteries |
| `src/data/constants.js` | Adjust tax credit %, cost per watt, export rate, default constants |
| `src/data/appliances.js` | Add or adjust household load defaults |
| `src/data/configs.js` | Edit system configuration preset descriptions |

---

## API Reference

The local server (`npm run api`) exposes:

### `POST /calculate`
Calculate a solar system sizing from JSON input.

**Example request body:**
```json
{
  "utilityId": "sdge",
  "inputMode": "kwh",
  "annualKwh": 8400,
  "panelProdId": "q_cells_q_home_next_l_g3_420_435_w",
  "invProdId": "enphase_iq8m",
  "battMode": "new",
  "battProdId": "pw3",
  "battUnits": 1
}
```

Run a sample calculation from the command line:
```bash
node solar-calculator.js sample
```

### `GET /health`
Returns `{ "status": "ok" }`.

---

## Deployment

Pushing to `main` automatically builds and deploys to GitHub Pages via `.github/workflows/deploy.yml`. No manual steps needed.

---

## Third-Party Services

| Service | Used for | Key required | Notes |
|---|---|---|---|
| [Geoapify](https://www.geoapify.com) | Address geocoding + autocomplete | Optional | Two keys, split by workload — `VITE_GEOAPIFY_KEY_PRIMARY` for lookups, `VITE_GEOAPIFY_KEY_SECONDARY` as the HTTP 429 retry target (the free tier is metered per key). Falls back to Nominatim with no keys. |
| [Nominatim / OpenStreetMap](https://nominatim.org) | Address geocoding fallback | No | Free public API. Browser automatically sends the page URL as a `Referer` header, which identifies the app per Nominatim's usage policy. |
| [NASA POWER](https://power.larc.nasa.gov) | Monthly solar irradiance (primary) | No | Free, no key. Monthly climatology by lat/lon; sets the peak-sun-hours basis for the production model. |
| [Open-Meteo](https://open-meteo.com) | Historical solar irradiance (fallback) | No | Free, generous limits, no key needed. Used when NASA POWER is unavailable. |
| [Esri World Imagery](https://www.esri.com) | Satellite roof view | No | Public tile endpoint. Attribution shown in the map view ("Imagery © Esri World Imagery") as required. |

---

## License

MIT
