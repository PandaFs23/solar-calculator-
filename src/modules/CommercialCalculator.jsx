import { useState, useMemo, useRef, useEffect } from "react";
import { Building2, Zap, DollarSign, Percent, TrendingUp, BatteryCharging, Loader2, MapPin, Gauge, Printer, Sliders, Trees, Home } from "lucide-react";
import {
  ComposedChart, Bar, Line, Area, AreaChart, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid, Legend, ReferenceLine,
} from "recharts";

import { C, RATE_ESCALATION, EXPORT_RATE, TAX_CREDIT, DEGRADATION, PANEL_SQFT } from "../data/constants.js";
import { STATES, UTILITIES, getSchedules } from "../data/utilities.js";
import { COMMERCIAL_PANEL_PRODUCTS, COMMERCIAL_INVERTER_PRODUCTS, COMMERCIAL_COST_TIERS } from "../data/commercialProducts.js";
import { BATTERY_PRODUCTS } from "../data/products.js";
import { computeCommercial, tierCostPerWatt } from "../lib/commercialMath.js";
import { fetchAddressSuggestions, geocodeAddress, fetchPeakSunHours, guessUtility, fetchPropertyType } from "../lib/geo.js";
import { shadeFactorForMonths } from "../lib/shading.js";
import { checkFeasibility } from "../lib/feasibility.js";
import useLocalStorage from "../hooks/useLocalStorage.js";
import ModeSuggestionBanner from "../components/ModeSuggestionBanner.jsx";
import AerialView from "../components/AerialView.jsx";
import RegulationsPanel from "../components/RegulationsPanel.jsx";
import Toggle from "../components/Toggle.jsx";
import Field from "../components/Field.jsx";
import NumInput from "../components/NumInput.jsx";
import Slider from "../components/Slider.jsx";
import Stat from "../components/Stat.jsx";
import MonthlyUsageGrid from "../components/MonthlyUsageGrid.jsx";
import ExistingSystemsPanel from "../components/ExistingSystemsPanel.jsx";
import ShadingEditor from "../components/ShadingEditor.jsx";
import IrradiancePanel from "../components/IrradiancePanel.jsx";
import ScenarioBar from "../components/ScenarioBar.jsx";
import AnimatedNumber from "../components/AnimatedNumber.jsx";
import FeasibilityPanel from "../components/FeasibilityPanel.jsx";

const COM_ADVANCED_DEFAULTS = {
  degradation: DEGRADATION, taxCredit: TAX_CREDIT, panelSqft: PANEL_SQFT,
  rateEscalation: RATE_ESCALATION, exportRate: EXPORT_RATE,
};

const surface = {
  minWidth: 0, padding: 24, borderRadius: 20, border: `1px solid ${C.line}`,
  background: `linear-gradient(180deg, ${C.cell}55, transparent 280px), ${C.slate}`,
  boxShadow: `0 12px 32px ${C.night}33`,
};
const labelStyle = { fontSize: 12, fontWeight: 600, letterSpacing: 1.6, color: C.gold };
const divider = { ...labelStyle, borderTop: `1px solid ${C.line}`, paddingTop: 24, margin: "28px 0 18px" };
const inset = { padding: "clamp(14px, 3vw, 22px)", borderRadius: 14, background: `${C.night}99`, border: `1px solid ${C.line}` };
const chartTooltip = { background: C.night, border: `1px solid ${C.line}`, borderRadius: 10, color: C.text, fontSize: 13 };

function SiteInput({ label, value, onChange }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, justifyContent: "space-between" }}>
      <span style={{ fontSize: 13.5, color: C.dim }}>{label}</span>
      <input type="number" min={0} value={value || ""} placeholder="0"
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        style={{ background: C.slate, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: "10px 12px", minHeight: 44, fontSize: 15, fontFamily: "'IBM Plex Mono', monospace", width: "100%", minWidth: 0, boxSizing: "border-box" }} />
    </label>
  );
}
function ConstInput({ label, value, step, min, max, decimals, onChange }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, justifyContent: "space-between" }}>
      <span style={{ fontSize: 13.5, color: C.dim }}>{label}</span>
      <input type="number" step={step} min={min} max={max}
        value={typeof value === "number" ? value.toFixed(decimals) : value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (!isNaN(v)) onChange(Math.max(min, Math.min(max, v)));
        }}
        style={{ background: C.slate, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: "10px 12px", minHeight: 44, fontSize: 15, fontFamily: "'IBM Plex Mono', monospace", width: "100%", minWidth: 0, boxSizing: "border-box" }} />
    </label>
  );
}

export default function CommercialCalculator({ onSwitchMode, onLocated, suppressedAddresses, suppressAddress }) {
  const [stateSel, setStateSel] = useState("CA");
  const [utilityId, setUtilityId] = useState("sdge");
  const [scheduleId, setScheduleId] = useState("gs_demand");

  // usage & billing — commercial bills have TWO components (3a)
  const [inputMode, setInputMode] = useState("kwh"); // 'kwh' | 'bill'
  const [annualKwh, setAnnualKwh] = useState(120000);
  const [monthlyBill, setMonthlyBill] = useState(3500);
  const [energyRate, setEnergyRate] = useState(0.29);   // sdge gs_demand est.
  const [peakKw, setPeakKw] = useState(40);             // demand line on the bill
  const [demandRate, setDemandRate] = useState(16);     // $/kW/month
  const [sunHrs, setSunHrs] = useState(5.5);

  // sizing & economics (3d)
  const [selfCons, setSelfCons] = useState(0.75);       // daytime-coincident load
  const [panels, setPanels] = useState(null);
  const [panelProdId, setPanelProdId] = useState(COMMERCIAL_PANEL_PRODUCTS[0].id);
  const [invProdId, setInvProdId] = useState(COMMERCIAL_INVERTER_PRODUCTS[0].id);
  const [cpwOverride, setCpwOverride] = useState(null); // null = auto tier
  const [macrsOn, setMacrsOn] = useState(false);
  const [taxRate, setTaxRate] = useState(0.26);

  // battery — demand-charge shaving, not backup
  const [battMode, setBattMode] = useState("none");     // 'none' | 'new'
  const [battProdId, setBattProdId] = useState("pw3");
  const [battUnits, setBattUnits] = useState(2);
  const [shaveDepth, setShaveDepth] = useState(0.25);

  // report + chart
  const [businessName, setBusinessName] = useState("");
  const [chartView, setChartView] = useState("monthly");

  // ---- Advanced tab state ----
  const [viewMode, setViewMode] = useState("basic");
  const [monthlyUsageKwh, setMonthlyUsageKwh] = useState(Array(12).fill(0));
  const [advOverrides, setAdvOverrides] = useState(COM_ADVANCED_DEFAULTS);
  const [additionalSystems, setAdditionalSystems] = useLocalStorage("sc.com.systems.v1", []);
  const [obstacles, setObstacles] = useState([]);
  const [irradiance, setIrradiance] = useState(null);
  const [useIrr, setUseIrr] = useState(false);
  const [siteFeas, setSiteFeas] = useState({
    availableRoofSqft: 0, roofPsfCapacity: 0,
    mainBreakerAmps: 0, interconnectKw: 0,
    panelWeightLb: 0,
  });
  const [feasibilityAck, setFeasibilityAck] = useState(false);

  // address lookup (shared with residential via lib/geo.js)
  const [address, setAddress] = useState("");
  const [geoState, setGeoState] = useState("idle");
  const [geoMsg, setGeoMsg] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [sitePos, setSitePos] = useState(null);
  const [propType, setPropType] = useState(null); // OSM building-tag hint for the located address
  const sugTimer = useRef(null);
  // Monotonic token so out-of-order address lookups can't overwrite newer state.
  const geoReqToken = useRef(0);

  const utility = UTILITIES.find((u) => u.id === utilityId);
  const schedules = getSchedules(utility, true);
  const schedule = schedules.find((s) => s.id === scheduleId) || schedules[0];
  const panelProd = COMMERCIAL_PANEL_PRODUCTS.find((p) => p.id === panelProdId);
  const invProd = COMMERCIAL_INVERTER_PRODUCTS.find((p) => p.id === invProdId);
  const battProd = BATTERY_PRODUCTS.find((p) => p.id === battProdId);
  const panelW = panelProd.watts;

  const pickUtility = (id) => {
    const u = UTILITIES.find((x) => x.id === id);
    setUtilityId(id);
    setStateSel(u.st);
    const sched = getSchedules(u, true)[1]; // General Service Demand (TOU)
    setScheduleId(sched.id);
    setEnergyRate(sched.rate ?? u.rate * 0.75);
    setDemandRate(sched.demandRate ?? 16);
    setSunHrs(u.sunHrs);
  };

  const pickUtilityKeepSun = (id, psh) => {
    const u = UTILITIES.find((x) => x.id === id);
    setUtilityId(id);
    setStateSel(u.st);
    const sched = getSchedules(u, true)[1];
    setScheduleId(sched.id);
    setEnergyRate(sched.rate ?? u.rate * 0.75);
    setDemandRate(sched.demandRate ?? 16);
    setSunHrs(Math.round(Math.min(7, Math.max(3, psh)) * 10) / 10);
  };

  const pickSchedule = (sid) => {
    setScheduleId(sid);
    const sched = schedules.find((x) => x.id === sid);
    if (sched && sched.rate != null) setEnergyRate(sched.rate);
    if (sched && sched.demandRate != null) setDemandRate(sched.demandRate);
  };

  // editing either rate directly flips the schedule to Custom
  const setEnergyRateCustom = (v) => { setEnergyRate(v); setScheduleId("customrate"); };
  const setDemandRateCustom = (v) => { setDemandRate(v); setScheduleId("customrate"); };

  const pickState = (st) => {
    setStateSel(st);
    const first = UTILITIES.find((u) => u.st === st);
    if (first && utility.st !== st) pickUtility(first.id);
  };

  const onAddressChange = (v) => {
    setAddress(v);
    if (sugTimer.current) clearTimeout(sugTimer.current);
    if (v.trim().length < 4) { setSuggestions([]); return; }
    sugTimer.current = setTimeout(async () => {
      try {
        setSuggestions(await fetchAddressSuggestions(v));
      } catch (err) { console.warn("Address suggestion fetch failed:", err); setSuggestions([]); }
    }, 700);
  };

  const pickSuggestion = (sug) => {
    setAddress(sug.label);
    setSuggestions([]);
    fetchSolarFor(sug.lat, sug.lon, sug.label, sug.state);
  };

  const lookupAddress = async () => {
    if (!address.trim()) return;
    setSuggestions([]);
    setGeoState("loading");
    setGeoMsg("Locating address…");
    try {
      const { lat, lon, formatted, state } = await geocodeAddress(address);
      await fetchSolarFor(lat, lon, formatted, state);
    } catch (err) {
      console.warn("Address lookup failed:", err);
      setGeoState("error");
      setGeoMsg("Couldn't find that address — try adding the city/state, pick a suggestion from the list, or set sun hours manually.");
    }
  };

  const fetchSolarFor = async (la, lo, shortName, stateName) => {
    // Claim this lookup's token. A newer address bumps geoReqToken.current, so
    // any async result from an earlier lookup is discarded instead of applied.
    const token = ++geoReqToken.current;
    const isStale = () => token !== geoReqToken.current;

    setSitePos({ la, lo });
    setGeoState("loading");
    setGeoMsg("Pulling a year of solar data for this location…");
    // property-type hint runs in parallel and never blocks the solar data
    setPropType(null);
    onLocated?.(shortName);
    fetchPropertyType(la, lo)
      .then((pt) => { if (!isStale()) setPropType({ ...pt, addr: shortName }); })
      .catch((err) => console.warn("Property type lookup failed:", err));
    try {
      const { psh, yr } = await fetchPeakSunHours(la, lo);
      if (isStale()) return; // a newer address won the race — abandon this result
      setSunHrs(Math.round(psh * 10) / 10);
      let guessed = "";
      const g = guessUtility(la, lo, stateName);
      if (g) { pickUtilityKeepSun(g.id, psh); guessed = ` · looks like ${g.label} territory`; }
      setGeoState("done");
      setGeoMsg(`${shortName} — measured ${psh.toFixed(1)} peak sun hrs/day (${yr} data)${guessed}`);
    } catch (err) {
      if (isStale()) return;
      console.warn("Solar data fetch failed:", err);
      setGeoState("error");
      setGeoMsg("Found the address but couldn't pull its solar data — set sun hours manually.");
    }
  };

  // ---- Advanced-tab derived data ----
  const shadeFactor = useMemo(() => {
    if (viewMode !== "advanced" || !obstacles.length || !sitePos) return null;
    return shadeFactorForMonths(sitePos.la, sitePos.lo, obstacles);
  }, [viewMode, obstacles, sitePos]);
  const activeMonthlyIrr = (viewMode === "advanced" && useIrr && irradiance?.monthly) ? irradiance.monthly : null;
  const activeOverrides = viewMode === "advanced" ? advOverrides : undefined;
  const activeMonthlyUsage = (viewMode === "advanced" && monthlyUsageKwh.some((v) => v > 0)) ? monthlyUsageKwh : null;

  const r = useMemo(() => computeCommercial({
    inputMode, annualKwh, monthlyBill,
    energyRate, peakKw, demandRate,
    sunHrs, panels, panelW, invProd,
    selfConsumption: selfCons,
    costPerWattOverride: cpwOverride,
    macrsOn, taxRate,
    battMode, battUnits, battProd,
    shaveDepth,
    monthlyUsageKwh: activeMonthlyUsage,
    monthlyIrradiance: activeMonthlyIrr,
    shadeFactor,
    overrides: activeOverrides,
  }), [inputMode, annualKwh, monthlyBill, energyRate, peakKw, demandRate, sunHrs, panels, panelW, invProd, selfCons, cpwOverride, macrsOn, taxRate, battMode, battUnits, battProd, shaveDepth, activeMonthlyUsage, activeMonthlyIrr, shadeFactor, activeOverrides]);

  // ---- Feasibility ----
  const feasibility = useMemo(() => checkFeasibility({
    nPanels: r.nPanels, actualKw: r.actualKw,
    panel: panelProd, inverter: invProd,
    battKwhEff: r.battKwhEff, dailyUsageKwh: r.usageKwh / 365,
    invArch: "threephase",
    availableRoofSqft: siteFeas.availableRoofSqft || null,
    panelSqft: (activeOverrides?.panelSqft) ?? PANEL_SQFT,
    panelWeightLb: siteFeas.panelWeightLb || null,
    roofPsfCapacity: siteFeas.roofPsfCapacity || null,
    interconnectKw: siteFeas.interconnectKw || null,
    mainBreakerAmps: siteFeas.mainBreakerAmps || null,
    serviceVoltage: 480, // commercial three-phase default
  }), [r.nPanels, r.actualKw, r.battKwhEff, r.usageKwh, panelProd, invProd, siteFeas, activeOverrides]);

  useEffect(() => { if (feasibility.summary.errors > 0) setFeasibilityAck(false); }, [feasibility.summary.errors]);

  const fmt = (n, d = 0) =>
    n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });

  const shownNew = Math.min(r.nPanels, 60);
  const overflow = r.nPanels - shownNew;
  const offsetColor = r.offsetPct >= 95 ? C.green : r.offsetPct >= 60 ? C.gold : C.copper;
  const hasBatt = battMode === "new";

  return (
    <>
      <div className="app-screen" style={{ fontSize: 14, lineHeight: 1.5, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere", maxWidth: 1040, margin: "0 auto", padding: "0 20px 72px" }}>
        <header className="reveal" style={{ margin: "12px 0 24px" }}>
          <span className="mono" style={{ ...labelStyle, display: "inline-block", background: C.goldSoft, border: `1px solid ${C.gold}44`, borderRadius: 99, padding: "5px 12px" }}>
            COMMERCIAL DESIGN
          </span>
          <h1 className="text-gradient" style={{
            width: "fit-content", fontSize: "clamp(32px, 4vw, 46px)", fontWeight: 700, letterSpacing: "-0.04em",
            margin: "14px 0 10px", lineHeight: 1.1, textWrap: "balance",
            backgroundImage: `linear-gradient(110deg, ${C.text} 33%, ${C.gold})`,
            backgroundClip: "text", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
          }}>
            Commercial solar &amp; storage
          </h1>
          <p style={{ color: C.dim, margin: "0 0 22px", fontSize: 15, lineHeight: 1.6 }}>Estimate energy and demand costs, then compare solar and storage. Verify rates against the actual tariff.</p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <input type="text" value={businessName} placeholder="Business name (for the report)"
              onChange={(e) => setBusinessName(e.target.value)}
              style={{ flex: "1 1 300px", minWidth: 0, maxWidth: 360, height: 46, background: `${C.slate}99`, color: C.text, border: `1px solid ${C.line}`, borderRadius: 12, padding: "0 16px", fontSize: 15, fontFamily: "inherit" }} />
            <button className="lift" onClick={() => window.print()}
              style={{
                display: "flex", justifyContent: "center", alignItems: "center", gap: 9, padding: "0 20px", minHeight: 46, borderRadius: 12,
                background: `linear-gradient(115deg, ${C.gold} 25%, ${C.copper})`, boxShadow: `0 6px 20px ${C.gold}22`,
                border: "none", color: C.night, fontFamily: "inherit", fontSize: 14, fontWeight: 700, cursor: "pointer",
              }}>
              <Printer size={17} /> Save PDF report
            </button>
            <span style={{ fontSize: 14, color: C.dim }}>Opens the print dialog — choose "Save as PDF"</span>
          </div>
        </header>

        <ScenarioBar module="commercial" result={r} />

        {/* Basic / Advanced view pill */}
        <div role="tablist" aria-label="Detail level" style={{ display: "inline-flex", gap: 3, padding: 3, border: `1px solid ${C.line}`, borderRadius: 999, background: C.slate, marginBottom: 20 }}>
          {[["basic", "Basic", <Home size={13} key="hi" />], ["advanced", "Advanced", <Sliders size={13} key="si" />]].map(([m, label, ic]) => (
            <button key={m} role="tab" aria-selected={viewMode === m} onClick={() => setViewMode(m)}
              style={{
                display: "flex", alignItems: "center", gap: 6,
                padding: "10px 18px", minHeight: 44, fontSize: 13.5, fontFamily: "inherit", fontWeight: 600, cursor: "pointer",
                background: viewMode === m ? C.goldSoft : "transparent",
                color: viewMode === m ? C.gold : C.dim,
                border: `1px solid ${viewMode === m ? C.gold : "transparent"}`,
                borderRadius: 999,
              }}>
              {ic}{label}
            </button>
          ))}
        </div>

        <div style={{ display: "grid", gap: 28, gridTemplateColumns: "minmax(0, 1fr)" }}>
          <div style={{ display: "grid", gap: 24, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" }}>

            {/* ---- inputs ---- */}
            <div className="reveal" style={{ ...surface, "--d": "60ms" }}>
              <h2 className="mono" style={{ ...labelStyle, margin: "0 0 20px" }}>SITE & UTILITY</h2>
              <Field label="Business address" hint="Type to see address suggestions — picking one pulls a year of measured solar data for the exact site">
                <div style={{ position: "relative" }}>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input type="text" value={address} placeholder="500 Commerce Way, San Diego, CA"
                      onChange={(e) => onAddressChange(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") lookupAddress(); }}
                      onBlur={() => setTimeout(() => setSuggestions([]), 200)}
                      style={{ flex: 1, background: C.night, color: C.text, border: `1px solid ${C.line}`, borderRadius: 8, padding: "9px 12px", fontSize: 14, fontFamily: "inherit", minWidth: 0 }} />
                    <button onClick={lookupAddress} disabled={geoState === "loading"}
                      style={{
                        display: "flex", alignItems: "center", gap: 6, minHeight: 44, padding: "9px 14px", borderRadius: 10,
                        background: C.goldSoft, border: `1px solid ${C.gold}`, color: C.gold,
                        fontFamily: "inherit", fontSize: 13.5, fontWeight: 500, cursor: geoState === "loading" ? "wait" : "pointer", whiteSpace: "nowrap",
                      }}>
                      {geoState === "loading" ? <Loader2 size={15} className="spin" /> : <MapPin size={15} />}
                      Locate
                    </button>
                  </div>
                  {suggestions.length > 0 && (
                    <div style={{
                      position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 20,
                      background: C.night, border: `1px solid ${C.gold}66`, borderRadius: 8, overflow: "hidden",
                      boxShadow: "0 8px 24px rgba(0,0,0,.5)",
                    }}>
                      {suggestions.map((sug, i) => (
                        <button key={i} onMouseDown={() => pickSuggestion(sug)}
                          style={{
                            display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left",
                            padding: "9px 12px", background: "transparent", border: "none",
                            borderTop: i > 0 ? `1px solid ${C.line}` : "none",
                            color: C.text, fontSize: 13.5, fontFamily: "inherit", cursor: "pointer",
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = C.goldSoft}
                          onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}>
                          <MapPin size={13} color={C.gold} style={{ flexShrink: 0 }} />
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sug.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {geoMsg && (
                  <div className="mono" style={{ fontSize: 12, marginTop: 8, lineHeight: 1.6, color: geoState === "done" ? C.green : geoState === "error" ? C.copper : C.dim }}>
                    {geoMsg}
                  </div>
                )}
                {sitePos && geoState === "done" && (
                  <div style={{ marginTop: 10 }}>
                    <AerialView la={sitePos.la} lo={sitePos.lo} />
                    <div className="mono" style={{ fontSize: 12, color: C.dim, marginTop: 4 }}>Roof view of the located property — check usable roof area, HVAC units, and shading</div>
                    {propType?.propertyType === "residential" && !suppressedAddresses?.has(propType.addr) && (
                      <ModeSuggestionBanner osmLabel={propType.osmLabel} targetMode="residential"
                        onSwitch={() => { suppressAddress?.(propType.addr); onSwitchMode?.("residential"); }}
                        onDismiss={() => suppressAddress?.(propType.addr)} />
                    )}
                  </div>
                )}
              </Field>

              <Field label="State">
                <select value={stateSel} onChange={(e) => pickState(e.target.value)}
                  style={{ width: "100%", background: C.night, color: C.text, border: `1px solid ${C.line}`, minHeight: 44, borderRadius: 10, padding: "10px 12px", fontSize: 13.5, fontFamily: "inherit", cursor: "pointer" }}>
                  {STATES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </Field>

              <RegulationsPanel stateCode={stateSel} />

              <Field label="Utility">
                <select value={utilityId} onChange={(e) => pickUtility(e.target.value)}
                  style={{ width: "100%", background: C.night, color: C.text, border: `1px solid ${C.line}`, minHeight: 44, borderRadius: 10, padding: "10px 12px", fontSize: 13.5, fontFamily: "inherit", cursor: "pointer" }}>
                  {UTILITIES.filter((u) => u.st === stateSel || u.id === "custom").map((u) => (
                    <option key={u.id} value={u.id}>{u.name} — {u.region}</option>
                  ))}
                </select>
                <div className="mono" style={{ fontSize: 12, color: C.dim, marginTop: 8 }}>
                  {sunHrs} sun hrs/day{geoState === "done" ? " (measured at this address)" : " (regional default — use the address lookup for measured data)"}
                </div>
              </Field>

              <Field label="Rate schedule" hint={schedule.note || "Pick the plan from the bill — or set custom rates below"}>
                <select value={scheduleId} onChange={(e) => pickSchedule(e.target.value)}
                  style={{ width: "100%", background: C.night, color: C.text, border: `1px solid ${C.line}`, minHeight: 44, borderRadius: 10, padding: "10px 12px", fontSize: 13.5, fontFamily: "inherit", cursor: "pointer" }}>
                  {schedules.map((sch) => (
                    <option key={sch.id} value={sch.id}>{sch.name}{sch.rate != null ? ` — ~$${sch.rate.toFixed(2)}/kWh + $${sch.demandRate}/kW·mo` : ""}</option>
                  ))}
                </select>
                <div className="mono" style={{ fontSize: 12, color: C.dim, marginTop: 8, lineHeight: 1.7 }}>
                  Commercial tariff lookup:{" "}
                  <a href="https://apps.openei.org/USURDB/" target="_blank" rel="noopener noreferrer" style={{ color: C.gold, textDecoration: "underline" }}>OpenEI rate database</a>
                  {" · "}
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(utility.name.split(" (")[0] + " commercial general service rate schedule tariff demand charge")}`} target="_blank" rel="noopener noreferrer" style={{ color: C.gold, textDecoration: "underline" }}>search current tariffs</a>
                  {utility.link && (
                    <>
                      {" · "}
                      <a href={utility.link} target="_blank" rel="noopener noreferrer" style={{ color: C.gold, textDecoration: "underline" }}>{utility.name.split(" (")[0]} site</a>
                    </>
                  )}
                </div>
              </Field>

              <h2 className="mono" style={divider}>USAGE & DEMAND</h2>
              <Field label="How do you want to enter usage?">
                <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                  <Toggle active={inputMode === "kwh"} onClick={() => setInputMode("kwh")}>Annual kWh</Toggle>
                  <Toggle active={inputMode === "bill"} onClick={() => setInputMode("bill")}>Monthly bill $</Toggle>
                </div>
                {inputMode === "kwh" ? (
                  <>
                    <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 8 }}>Annual energy from the bills (kWh) — the most accurate way to size</div>
                    <NumInput prefix="kWh" value={annualKwh} min={5000} max={5000000} step={1000} onChange={setAnnualKwh} />
                    <Slider value={annualKwh} min={20000} max={1000000} step={5000} onChange={setAnnualKwh} />
                  </>
                ) : (
                  <>
                    <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 8 }}>Total monthly bill including the demand line — energy usage is backed out from the rates below</div>
                    <NumInput prefix="$" value={monthlyBill} min={100} max={100000} step={100} onChange={setMonthlyBill} />
                    <Slider value={monthlyBill} min={500} max={25000} step={100} onChange={setMonthlyBill} />
                  </>
                )}
              </Field>

              <Field label={`Peak demand: ${fmt(peakKw)} kW`} hint="From the bill's demand line (kW, sometimes 'maximum demand') — drives the demand charge">
                <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                  <div style={{ flex: 1 }}>
                    <Slider value={peakKw} min={5} max={500} step={5} onChange={setPeakKw} />
                  </div>
                  <NumInput prefix="kW" value={peakKw} min={1} max={5000} step={5} onChange={setPeakKw} />
                </div>
              </Field>

              <Field label={`Demand charge: $${demandRate.toFixed(2)}/kW per month${scheduleId === "customrate" ? " (custom)" : ""}`}
                hint="Typical range $10–25/kW/mo — editing switches the schedule to Custom">
                <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                  <div style={{ flex: 1 }}>
                    <Slider value={demandRate} min={0} max={40} step={0.5} onChange={setDemandRateCustom} />
                  </div>
                  <NumInput prefix="$" value={demandRate} min={0} max={100} step={0.5} onChange={setDemandRateCustom} decimals={2} />
                </div>
              </Field>

              <Field label={`Energy rate: $${energyRate.toFixed(2)}/kWh${scheduleId === "customrate" ? " (custom)" : ""}`}
                hint="Editable any time — adjusting it switches the schedule to Custom">
                <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                  <div style={{ flex: 1 }}>
                    <Slider value={energyRate} min={0.05} max={0.50} step={0.01} onChange={setEnergyRateCustom} />
                  </div>
                  <NumInput prefix="$" value={energyRate} min={0.02} max={2} step={0.01} onChange={setEnergyRateCustom} decimals={2} />
                </div>
              </Field>

              {/* blended-rate decomposition — demand charges are where batteries earn their keep */}
              <div style={{ ...inset, marginBottom: 24 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <Gauge size={15} color={C.gold} />
                  <span className="mono" style={{ fontSize: 12, letterSpacing: 2, color: C.dim }}>ANNUAL BILL DECOMPOSITION</span>
                </div>
                <div className="mono" style={{ display: "grid", gap: 12, fontSize: 13.5, lineHeight: 1.6 }}>
                  <span style={{ color: C.gold }}>Energy: {fmt(r.usageKwh)} kWh × ${energyRate.toFixed(2)} = ${fmt(r.annualEnergyCost)}/yr</span>
                  <span style={{ color: C.teal }}>Demand: {fmt(peakKw)} kW × ${demandRate.toFixed(2)} × 12 = ${fmt(r.annualDemandCost)}/yr ({fmt(r.demandShare * 100)}% of the bill)</span>
                  <span style={{ paddingTop: 12, borderTop: `1px solid ${C.line}`, fontWeight: 600, color: C.text }}>Total ${fmt(r.annualBill)}/yr → blended ${r.blendedRate.toFixed(3)}/kWh</span>
                </div>
                <div style={{ height: 12, borderRadius: 99, background: C.slate, border: `1px solid ${C.line}`, overflow: "hidden", display: "flex", marginTop: 8 }}>
                  <div style={{ width: `${(1 - r.demandShare) * 100}%`, background: `linear-gradient(90deg, ${C.copper}, ${C.gold} 85%, ${C.gold})` }} />
                  <div style={{ width: `${r.demandShare * 100}%`, background: C.teal }} />
                </div>
                <div className="mono" style={{ fontSize: 12, color: C.dim, marginTop: 4 }}>
                  <span style={{ color: C.gold }}>■</span> energy &nbsp; <span style={{ color: C.teal }}>■</span> demand
                </div>
              </div>

              <h2 className="mono" style={divider}>SOLAR DESIGN</h2>
              <Field label={`Solar self-consumption: ${Math.round(selfCons * 100)}%`}
                hint="Share of solar output used on-site. Commercial load is daytime-coincident, so 70–85% is typical (vs ~35% residential). Surplus exports at the low export rate.">
                <Slider value={selfCons} min={0.5} max={0.95} step={0.05} onChange={setSelfCons} />
              </Field>

              <Field label={`New array: ${r.nPanels} panels`}
                hint={panels === null ? "Auto-sized to cover 100% of annual usage — drag to explore" : `Auto size: ${r.autoPanels} panels`}>
                <Slider value={r.nPanels} min={0} max={Math.max(120, r.autoPanels + 30)} step={1} onChange={(v) => setPanels(v)} />
                {panels !== null && (
                  <button onClick={() => setPanels(null)}
                    style={{ marginTop: 8, background: "transparent", border: `1px solid ${C.line}`, color: C.dim, borderRadius: 6, minHeight: 40, padding: "8px 14px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
                    Reset to auto size
                  </button>
                )}
              </Field>

              <Field label="Panel product (large-format commercial)" hint={panelProd.note}>
                <select value={panelProdId} onChange={(e) => setPanelProdId(e.target.value)}
                  style={{ width: "100%", background: C.night, color: C.text, border: `1px solid ${C.line}`, minHeight: 44, borderRadius: 10, padding: "10px 12px", fontSize: 13.5, fontFamily: "inherit", cursor: "pointer" }}>
                  {[...new Set(COMMERCIAL_PANEL_PRODUCTS.map((p) => p.mfr))].map((m) => (
                    <optgroup key={m} label={m}>
                      {COMMERCIAL_PANEL_PRODUCTS.filter((p) => p.mfr === m).map((p) => (
                        <option key={p.id} value={p.id}>{p.name} — {p.watts} W · {p.eff}%</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </Field>

              <Field label="Inverter system (three-phase)" hint={invProd.note}>
                <select value={invProdId} onChange={(e) => setInvProdId(e.target.value)}
                  style={{ width: "100%", background: C.night, color: C.text, border: `1px solid ${C.line}`, minHeight: 44, borderRadius: 10, padding: "10px 12px", fontSize: 13.5, fontFamily: "inherit", cursor: "pointer" }}>
                  {COMMERCIAL_INVERTER_PRODUCTS.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} — {p.deviceEff}% device / {Math.round(p.derate * 1000) / 10}% system</option>
                  ))}
                </select>
              </Field>

              <Field label={`Installed cost: $${r.costPerWatt.toFixed(2)}/W${cpwOverride !== null ? " (custom)" : " (auto by size tier)"}`}
                hint={COMMERCIAL_COST_TIERS.map((t) => t.label).join(" · ")}>
                <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                  <div style={{ flex: 1 }}>
                    <Slider value={r.costPerWatt} min={1.0} max={3.5} step={0.05} onChange={(v) => setCpwOverride(v)} />
                  </div>
                  <NumInput prefix="$" value={r.costPerWatt} min={0.5} max={6} step={0.05} onChange={(v) => setCpwOverride(v)} decimals={2} />
                </div>
                {cpwOverride !== null && (
                  <button onClick={() => setCpwOverride(null)}
                    style={{ marginTop: 8, background: "transparent", border: `1px solid ${C.line}`, color: C.dim, borderRadius: 6, minHeight: 40, padding: "8px 14px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
                    Reset to auto tier (${tierCostPerWatt(r.actualKw).toFixed(2)}/W)
                  </button>
                )}
              </Field>

              {/* MACRS */}
              <div style={{ margin: "0 -24px 22px", padding: "18px 24px", background: macrsOn ? C.greenSoft : "transparent", borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}`, transition: "background .25s" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <DollarSign size={16} color={macrsOn ? C.green : C.dim} />
                    <span style={{ fontSize: 13.5, fontWeight: 500 }}>MACRS 5-yr depreciation (estimate — not tax advice)</span>
                  </div>
                  <button onClick={() => setMacrsOn(!macrsOn)} aria-pressed={macrsOn}
                    style={{ flexShrink: 0, width: 46, height: 26, borderRadius: 13, cursor: "pointer", position: "relative", background: macrsOn ? C.green : "#22385A", border: "none", transition: "background .2s" }}>
                    <span style={{ position: "absolute", top: 3, left: macrsOn ? 23 : 3, width: 20, height: 20, borderRadius: "50%", background: C.text, transition: "left .2s" }} />
                  </button>
                </div>
                {macrsOn && (
                  <div style={{ marginTop: 14 }}>
                    <Field label={`Combined tax rate: ${Math.round(taxRate * 100)}%`} hint="Federal + state marginal rate applied to the depreciable basis (basis = cost − ½ × ITC)">
                      <Slider value={taxRate} min={0.10} max={0.45} step={0.01} onChange={setTaxRate} />
                    </Field>
                    <div className="mono" style={{ fontSize: 12, color: C.green, lineHeight: 1.8 }}>
                      Basis ${fmt(r.macrsBasis)} × {Math.round(taxRate * 100)}% ≈ ${fmt(r.macrsBenefit)} tax benefit
                      <br />Effective after-tax cost: ${fmt(r.effectiveCost)} — confirm with the business's tax professional
                    </div>
                  </div>
                )}
              </div>

              {/* battery — demand shaving */}
              <div style={{ margin: "0 -24px 0", padding: "18px 24px 0", background: hasBatt ? C.tealSoft : "transparent", transition: "background .25s" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                  <BatteryCharging size={16} color={hasBatt ? C.teal : C.dim} />
                  <span style={{ fontSize: 13.5, fontWeight: 500 }}>Battery — demand-charge shaving</span>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <Toggle active={battMode === "none"} onClick={() => setBattMode("none")} color={C.teal}>None</Toggle>
                  <Toggle active={battMode === "new"} onClick={() => setBattMode("new")} color={C.teal}>Add battery</Toggle>
                </div>
                {hasBatt && (
                  <div style={{ marginTop: 16 }}>
                    <Field label="Battery product" hint={battProd.note}>
                      <select value={battProdId} onChange={(e) => setBattProdId(e.target.value)}
                        style={{ width: "100%", background: C.night, color: C.text, border: `1px solid ${C.line}`, minHeight: 44, borderRadius: 10, padding: "10px 12px", fontSize: 13.5, fontFamily: "inherit", cursor: "pointer" }}>
                        {BATTERY_PRODUCTS.map((p) => (
                          <option key={p.id} value={p.id}>{p.name} — {p.unitKwh} kWh / {p.unitKw} kW (~${p.price.toLocaleString()}/unit)</option>
                        ))}
                      </select>
                    </Field>
                    <Field label={`Units: ${battUnits} × ${battProd.unitKwh} kWh = ${r.battKwhEff.toFixed(1)} kWh · ${r.battKw.toFixed(1)} kW output`}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        {[1, 2, 4, 6, 8].map((n) => (
                          <Toggle key={n} active={battUnits === n} onClick={() => setBattUnits(n)} color={C.teal} small>{n} unit{n > 1 ? "s" : ""}</Toggle>
                        ))}
                      </div>
                    </Field>
                    <Field label={`Peak shave target: ${Math.round(shaveDepth * 100)}% of peak`}
                      hint="How much of the monthly peak the battery tries to clip. Deeper shaves need more energy capacity — sizing here assumes a ~3-hour peak window; real 15-minute interval data is needed to guarantee a level.">
                      <Slider value={shaveDepth} min={0.1} max={0.5} step={0.05} onChange={setShaveDepth} />
                    </Field>
                    <div className="mono" style={{ fontSize: 12, color: C.teal, lineHeight: 1.8, paddingBottom: 18 }}>
                      Clips ~{r.clippedKw.toFixed(1)} kW off the {fmt(peakKw)} kW peak → billed demand ~{r.newPeakKw.toFixed(1)} kW
                      <br />Demand savings: ~${fmt(r.demandSavings)}/yr at ${demandRate.toFixed(2)}/kW·mo
                      <br />Adds ${fmt(r.battCost)} to system cost (ITC-eligible)
                    </div>
                  </div>
                )}
                {!hasBatt && <div style={{ paddingBottom: 18 }} />}
              </div>
            </div>

            {/* ---- system + demand panel ----
                 sticky-results (App.jsx) pins this alongside the inputs on
                 wide screens so the live numbers stay on screen while editing */}
            <div className="sticky-results reveal" style={{ ...surface, "--d": "120ms" }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", alignItems: "center", paddingBottom: 16, borderBottom: `1px solid ${C.line}` }}>
                <h2 className="mono" style={{ ...labelStyle, margin: 0, color: C.text }}>PROPOSED SYSTEM</h2>
                <span className="mono" style={{ fontSize: 14, color: C.gold }}>
                  {r.nPanels} × {panelW} W · {fmt(r.actualKw, 1)} kW
                </span>
              </div>

              <div style={{ margin: "20px 0 22px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 12 }}>
                  <span style={{ fontSize: 15, color: C.dim }}>Energy offset</span>
                  <span className="mono" style={{ fontSize: "clamp(32px, 4vw, 44px)", lineHeight: 1.1, letterSpacing: "-0.05em", fontWeight: 700, color: offsetColor }}><AnimatedNumber value={Math.min(r.offsetPct, 999)} format={(n) => `${fmt(n)}%`} /></span>
                </div>
                <div style={{ height: 12, borderRadius: 99, background: C.night, border: `1px solid ${C.line}`, overflow: "hidden" }}>
                  <div style={{ width: `${Math.min(r.offsetPct, 100)}%`, height: "100%", background: `linear-gradient(90deg, ${C.copper}, ${C.gold} 85%, ${C.gold})`, transition: "width .35s ease-out" }} />
                </div>
                <div className="mono" style={{ fontSize: 12, color: C.dim, marginTop: 5 }}>
                  {fmt(r.selfUsedKwh)} kWh self-consumed at ${energyRate.toFixed(2)} · {fmt(r.exportedKwh)} kWh exported at ${EXPORT_RATE.toFixed(2)}
                </div>
              </div>

              <dl style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12, margin: "0 0 24px" }}>
                {[
                  ["ENERGY / YR", `$${fmt(r.annualEnergyCost)}`, C.gold],
                  ["DEMAND / YR", `$${fmt(r.annualDemandCost)}`, C.teal],
                ].map(([label, value, color]) => (
                  <div key={label} style={{ ...inset, padding: "14px 12px" }}>
                    <dt className="mono" style={{ fontSize: 12, letterSpacing: 1, color: C.dim }}>{label}</dt>
                    <dd style={{ margin: "6px 0 0", fontWeight: 650, fontSize: "clamp(16px, 2vw, 21px)", color }}>{value}</dd>
                  </div>
                ))}
              </dl>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(10, 1fr)", gap: 4, alignContent: "start", maxWidth: 360, marginInline: "auto" }}>
                {Array.from({ length: shownNew }).map((_, i) => (
                  <div key={`n-${shownNew}-${i}`} className="cell" title="Panel"
                    style={{ aspectRatio: "1 / 1.24", borderRadius: 5, boxShadow: `inset 0 1px 0 ${C.text}22`, background: `linear-gradient(160deg, ${C.cellLit}, ${C.cell})`, border: `1px solid ${C.line}`, animationDelay: `${i * 8}ms` }} />
                ))}
              </div>
              {overflow > 0 && <div className="mono" style={{ fontSize: 12, color: C.dim, marginTop: 6 }}>+ {overflow} more panels</div>}

              {/* demand analysis */}
              <div style={{ marginTop: 24, padding: 18, borderRadius: 14, background: hasBatt ? C.tealSoft : C.night, border: `1px solid ${hasBatt ? C.teal + "55" : C.line}` }}>
                <div className="mono" style={{ fontSize: 12, letterSpacing: 1.5, color: hasBatt ? C.teal : C.dim, marginBottom: 8 }}>DEMAND ANALYSIS</div>
                <div className="mono" style={{ fontSize: 13.5, lineHeight: 1.9 }}>
                  <span style={{ color: C.text }}>▸ Billed peak today: {fmt(peakKw)} kW → ${fmt(r.annualDemandCost)}/yr in demand charges</span>
                  {hasBatt ? (
                    <>
                      <br /><span style={{ color: C.teal }}>▸ Battery clips ~{r.clippedKw.toFixed(1)} kW → new billed peak ~{r.newPeakKw.toFixed(1)} kW</span>
                      <strong style={{ display: "block", marginTop: 12, fontSize: 16, color: C.teal }}> Demand savings ~${fmt(r.demandSavings)}/yr</strong>
                    </>
                  ) : (
                    <><br /><span style={{ color: C.dim }}>▸ Add a battery to clip monthly peaks — at ${demandRate.toFixed(0)}/kW·mo every clipped kW saves ${fmt(demandRate * 12)}/yr</span></>
                  )}
                </div>
              </div>

              {/* exact equipment list */}
              <div style={{ marginTop: 24, padding: 18, borderRadius: 14, background: C.night, border: `1px solid ${C.line}` }}>
                <div className="mono" style={{ fontSize: 12, letterSpacing: 1.5, color: C.dim, marginBottom: 6 }}>EXACT EQUIPMENT FOR THIS FACILITY</div>
                <div className="mono" style={{ fontSize: 13.5, lineHeight: 1.9 }}>
                  <span style={{ color: C.gold }}>▸ {r.nPanels} × {panelProd.mfr} {panelProd.name} ({panelW} W)</span> = {fmt(r.actualKw, 1)} kW solar
                  {r.nPanels > 0 && <><br /><span style={{ color: C.gold }}>▸ {invProd.name}</span></>}
                  {hasBatt && <><br /><span style={{ color: C.teal }}>▸ {battUnits} × {battProd.name}</span> = {r.battKwhEff.toFixed(1)} kWh / {r.battKw.toFixed(1)} kW</>}
                  <br /><span style={{ color: C.dim }}>▸ Offsets {fmt(Math.min(r.offsetPct, 999))}% of {fmt(r.usageKwh)} kWh/yr · needs ≈ {fmt(r.roofArea)} sq ft of roof</span>
                </div>
              </div>
            </div>
          </div>

          {/* ---- Advanced controls ---- */}
          {viewMode === "advanced" && (
            <div className="reveal" style={{ ...surface, "--d": "180ms" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, justifyContent: "space-between", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Sliders size={16} color={C.gold} />
                  <h2 className="mono" style={{ ...labelStyle, margin: 0, color: C.text }}>ADVANCED PARAMETERS</h2>
                </div>
                <button onClick={() => setAdvOverrides(COM_ADVANCED_DEFAULTS)}
                  style={{ background: "transparent", border: `1px solid ${C.line}`, color: C.dim, borderRadius: 6, minHeight: 40, padding: "8px 14px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
                  Reset all to defaults
                </button>
              </div>
              <p style={{ fontSize: 14, color: C.dim, margin: "0 0 22px", lineHeight: 1.6 }}>
                Every calculation constant editable. All prices remain estimates until distributor pricing is loaded.
              </p>

              <div style={{ ...inset, marginTop: 24 }}>
                <h3 className="mono" style={{ ...labelStyle, margin: "0 0 12px", color: C.teal }}>MONTHLY kWh USAGE (Jan–Dec)</h3>
                <p style={{ fontSize: 14, color: C.dim, margin: "0 0 12px", lineHeight: 1.6 }}>
                  When any value is &gt; 0 the sum becomes the annual energy usage. Leaving all zeros uses the Basic-tab input.
                </p>
                <MonthlyUsageGrid values={monthlyUsageKwh}
                  onChange={setMonthlyUsageKwh}
                  onFillEven={() => {
                    const base = activeMonthlyUsage ? monthlyUsageKwh.reduce((s, v) => s + v, 0) : annualKwh;
                    setMonthlyUsageKwh(Array(12).fill(Math.round(base / 12)));
                  }}
                  onClear={() => setMonthlyUsageKwh(Array(12).fill(0))} />
              </div>

              <div style={{ ...inset, marginTop: 24 }}>
                <h3 className="mono" style={{ ...labelStyle, margin: "0 0 12px", color: C.teal }}>TRACKED FACILITIES (up to 5)</h3>
                <p style={{ fontSize: 14, color: C.dim, margin: "0 0 12px", lineHeight: 1.6 }}>
                  Multi-site portfolio tracking. Combined production sums across facilities. Persists per browser.
                </p>
                <ExistingSystemsPanel systems={additionalSystems} setSystems={setAdditionalSystems}
                  aggregateKwh={additionalSystems.reduce((s, x) => s + ((Number(x.measuredKwh) > 0) ? Number(x.measuredKwh) : Number(x.ratedKw || 0) * sunHrs * 0.8 * 365), 0)} />
              </div>

              <div style={{ ...inset, marginTop: 24 }}>
                <h3 className="mono" style={{ ...labelStyle, margin: "0 0 12px", color: C.teal }}>SITE IRRADIANCE (NASA POWER)</h3>
                <IrradiancePanel sitePos={sitePos}
                  irradiance={irradiance} setIrradiance={setIrradiance}
                  useIrr={useIrr} setUseIrr={setUseIrr} />
              </div>

              <div style={{ ...inset, marginTop: 24 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <Trees size={14} color={C.dim} />
                  <h3 className="mono" style={{ ...labelStyle, margin: "0 0 12px", color: C.teal }}>SHADING OBSTACLES</h3>
                </div>
                <ShadingEditor obstacles={obstacles} setObstacles={setObstacles}
                  shadeFactor={shadeFactor || Array(12).fill(0)}
                  hasLocation={!!sitePos} />
              </div>

              <div style={{ ...inset, marginTop: 24 }}>
                <h3 className="mono" style={{ ...labelStyle, margin: "0 0 12px", color: C.teal }}>SITE-SPECIFIC INPUTS (feasibility)</h3>
                <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))" }}>
                  <SiteInput label="Available roof (sq ft)" value={siteFeas.availableRoofSqft}
                    onChange={(v) => setSiteFeas({ ...siteFeas, availableRoofSqft: v })} />
                  <SiteInput label="Roof capacity (psf)" value={siteFeas.roofPsfCapacity}
                    onChange={(v) => setSiteFeas({ ...siteFeas, roofPsfCapacity: v })} />
                  <SiteInput label="Panel weight (lb ea.)" value={siteFeas.panelWeightLb}
                    onChange={(v) => setSiteFeas({ ...siteFeas, panelWeightLb: v })} />
                  <SiteInput label="Service size (A)" value={siteFeas.mainBreakerAmps}
                    onChange={(v) => setSiteFeas({ ...siteFeas, mainBreakerAmps: v })} />
                  <SiteInput label="Interconnect cap (kW)" value={siteFeas.interconnectKw}
                    onChange={(v) => setSiteFeas({ ...siteFeas, interconnectKw: v })} />
                </div>
              </div>

              <div style={{ ...inset, marginTop: 24 }}>
                <h3 className="mono" style={{ ...labelStyle, margin: "0 0 12px", color: C.teal }}>CALCULATION CONSTANTS</h3>
                <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
                  <ConstInput label="Federal ITC (%)" value={advOverrides.taxCredit * 100}
                    step={1} min={0} max={50} decimals={0}
                    onChange={(v) => setAdvOverrides({ ...advOverrides, taxCredit: v / 100 })} />
                  <ConstInput label="Panel degradation (%/yr)" value={advOverrides.degradation * 100}
                    step={0.1} min={0} max={2} decimals={2}
                    onChange={(v) => setAdvOverrides({ ...advOverrides, degradation: v / 100 })} />
                  <ConstInput label="Utility escalation (%/yr)" value={advOverrides.rateEscalation * 100}
                    step={0.5} min={0} max={10} decimals={1}
                    onChange={(v) => setAdvOverrides({ ...advOverrides, rateEscalation: v / 100 })} />
                  <ConstInput label="Export rate ($/kWh)" value={advOverrides.exportRate}
                    step={0.01} min={0} max={1} decimals={2}
                    onChange={(v) => setAdvOverrides({ ...advOverrides, exportRate: v })} />
                  <ConstInput label="Panel footprint (sqft)" value={advOverrides.panelSqft}
                    step={1} min={10} max={40} decimals={0}
                    onChange={(v) => setAdvOverrides({ ...advOverrides, panelSqft: v })} />
                </div>
              </div>
            </div>
          )}

          {/* ---- charts ---- */}
          <div className="reveal" style={{ ...surface, "--d": "240ms" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 18 }}>
              <h2 className="mono" style={{ ...labelStyle, margin: 0, color: C.text }}>PRODUCTION OVER TIME</h2>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Toggle active={chartView === "monthly"} onClick={() => setChartView("monthly")} small>Monthly production</Toggle>
                <Toggle active={chartView === "savings"} onClick={() => setChartView("savings")} small>25-year savings</Toggle>
              </div>
            </div>

            <div style={{ width: "100%", height: 300 }}>
              <ResponsiveContainer>
                {chartView === "monthly" ? (
                  <ComposedChart data={r.monthly} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="commercialSolar" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={C.gold} />
                        <stop offset="100%" stopColor={C.gold} stopOpacity={0.18} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={C.line} strokeOpacity={0.6} strokeWidth={0.8} strokeDasharray="3 6" vertical={false} />
                    <XAxis dataKey="month" tick={{ fill: C.dim, fontSize: 12 }} axisLine={{ stroke: C.line }} tickLine={false} />
                    <YAxis tick={{ fill: C.dim, fontSize: 12 }} axisLine={false} tickLine={false} unit=" kWh" width={80} />
                    <Tooltip contentStyle={chartTooltip} cursor={{ fill: C.tealSoft, stroke: C.line }} labelStyle={{ color: C.text }}
                      formatter={(v, name) => [`${v.toLocaleString()} kWh`, name]} />
                    <Legend wrapperStyle={{ fontSize: 13 }} />
                    <Bar dataKey="solar" name="Solar production" legendType="rect" fill="url(#commercialSolar)" radius={[6, 6, 0, 0]} />
                    <Line dataKey="usage" name="Facility usage" stroke={C.copper} strokeWidth={2.5} dot={{ r: 3, fill: C.copper }} />
                  </ComposedChart>
                ) : (
                  <AreaChart data={r.savings} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="comSavedGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={C.teal} stopOpacity={0.45} />
                        <stop offset="100%" stopColor={C.teal} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={C.line} strokeOpacity={0.6} strokeWidth={0.8} strokeDasharray="3 6" vertical={false} />
                    <XAxis dataKey="year" tick={{ fill: C.dim, fontSize: 12 }} axisLine={{ stroke: C.line }} tickLine={false} label={{ value: "Years", fill: C.dim, fontSize: 12, dy: 14 }} />
                    <YAxis tick={{ fill: C.dim, fontSize: 12 }} axisLine={false} tickLine={false} width={80} tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} />
                    <Tooltip contentStyle={chartTooltip} cursor={{ fill: C.tealSoft, stroke: C.line }} labelStyle={{ color: C.text }}
                      labelFormatter={(y) => `Year ${y}`} formatter={(v, name) => [`$${v.toLocaleString()}`, name]} />
                    <Legend wrapperStyle={{ fontSize: 13 }} />
                    <Area dataKey="saved" name="Cumulative savings (energy + demand)" stroke={C.teal} strokeWidth={2.5} fill="url(#comSavedGrad)" />
                    <ReferenceLine y={r.effectiveCost} stroke={C.gold} strokeDasharray="6 4"
                      label={{ value: `System cost $${fmt(r.effectiveCost)}`, fill: C.gold, fontSize: 12, position: "insideTopRight" }} />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
            <p className="mono" style={{ fontSize: 12, color: C.dim, margin: "12px 0 0" }}>
              {chartView === "monthly"
                ? "Commercial usage runs flatter across the year than residential; solar output still peaks in summer."
                : `Rates rise ${RATE_ESCALATION * 100}%/yr, panels degrade 0.5%/yr. Break-even ~${fmt(r.payback, 1)} yrs${macrsOn ? " (after-tax cost incl. MACRS estimate)" : ""}.`}
            </p>
          </div>

          {/* ---- results ---- */}
          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
            <Stat icon={<Percent size={16} color={offsetColor} />} label="Energy offset" value={`${fmt(Math.min(r.offsetPct, 999))}%`}
              sub={`of ${fmt(r.usageKwh)} kWh/yr`} accent={offsetColor} />
            <Stat icon={<Zap size={16} color={C.gold} />} label="System size" value={`${fmt(r.actualKw, 1)} kW`} sub={`${r.nPanels} × ${panelW} W panels`} />
            <Stat icon={<Building2 size={16} color={C.gold} />} label="Blended rate" value={`$${r.blendedRate.toFixed(3)}`}
              sub={`${fmt(r.demandShare * 100)}% of bill is demand charges`} />
            {hasBatt && (
              <Stat icon={<BatteryCharging size={16} color={C.teal} />} label="Demand savings" value={`$${fmt(r.demandSavings)}/yr`}
                sub={`clips ~${r.clippedKw.toFixed(1)} kW off the peak`} accent={C.teal} />
            )}
            <Stat icon={<DollarSign size={16} color={C.gold} />} label={macrsOn ? "Cost after ITC + MACRS (est.)" : "Cost after 30% ITC"} value={`$${fmt(r.effectiveCost)}`}
              sub={`$${fmt(r.grossCost)} gross at $${r.costPerWatt.toFixed(2)}/W${hasBatt ? " incl. battery" : ""}`} />
            <Stat icon={<TrendingUp size={16} color={C.green} />} label="Payback" value={r.payback > 0 ? `${fmt(r.payback, 1)} yrs` : "—"}
              sub={`saves ~$${fmt(r.annualSavings)}/yr (energy + demand)`} accent={C.green} />
            <Stat icon={<TrendingUp size={16} color={C.green} />} label="25-year savings" value={`$${fmt(r.savings25)}`} sub="with rate escalation" accent={C.green} />
          </div>

          <p style={{ color: C.dim, fontSize: 14, lineHeight: 1.6, margin: 0 }}>
            All numbers are estimates for a first conversation, not a quote. Commercial rate schedules and demand charges vary widely — pull the actual tariff (links above) and 12 months of bills with the demand line. Panel and inverter specs marked "placeholder — confirm" await the owner's product database; installed $/W uses size-tier estimates, not distributor pricing. MACRS depreciation is an estimate and not tax advice — model it with the business's CPA. Demand-shave results assume a ~3-hour peak window; guaranteeing a shave level requires 15-minute interval data.
          </p>

          {/* ---- Feasibility panel ---- */}
          <div className="reveal" style={{ ...surface, "--d": "300ms", borderColor: feasibility.summary.errors > 0 ? C.copper : C.line }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <Gauge size={16} color={feasibility.summary.errors > 0 ? C.copper : C.green} />
              <h2 className="mono" style={{ ...labelStyle, margin: 0, color: C.text }}>BUILD FEASIBILITY</h2>
            </div>
            <p style={{ fontSize: 14, color: C.dim, margin: "0 0 22px", lineHeight: 1.6 }}>
              Site-specific rules (roof area, service size, interconnect cap) fire only when their inputs are supplied in the Advanced tab.
            </p>
            <FeasibilityPanel result={feasibility} />
            {feasibility.summary.errors > 0 && (
              <div style={{ marginTop: 14, padding: "10px 14px", background: "#3B1E1233", border: `1px solid ${C.copper}`, borderRadius: 10, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <span className="mono" style={{ fontSize: 12, color: C.copper }}>
                  Blockers present — proposal is not build-ready until they are resolved{feasibilityAck ? " (acknowledged for this session)" : ""}.
                </span>
                {!feasibilityAck && (
                  <button onClick={() => setFeasibilityAck(true)}
                    style={{ background: "transparent", border: `1px solid ${C.copper}`, color: C.copper, borderRadius: 6, padding: "5px 12px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
                    Acknowledge and continue
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ---- commercial PDF report (print only) ---- */}
      <div className="print-report">
        <div style={{ borderBottom: "3px solid #F5B62E", paddingBottom: 10, marginBottom: 18 }}>
          <div className="mono" style={{ fontSize: 11, letterSpacing: 3, color: "#946A0E" }}>COMMERCIAL SOLAR + STORAGE ESTIMATE</div>
          <div style={{ fontSize: 26, fontWeight: 700, margin: "4px 0" }}>System Proposal</div>
          <div style={{ fontSize: 12.5, color: "#444" }}>
            Prepared for: <b>{businessName || "________________"}</b> &nbsp;·&nbsp; {address || "Address on file"} &nbsp;·&nbsp; {new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}
          </div>
        </div>

        {sitePos && (
          <div style={{ marginBottom: 14 }}>
            <AerialView la={sitePos.la} lo={sitePos.lo} height={190} />
          </div>
        )}

        <div style={{ fontSize: 13, lineHeight: 1.7 }}>
          <div style={{ fontWeight: 700, fontSize: 14, borderBottom: "1px solid #ccc", marginBottom: 6 }}>Site &amp; Billing</div>
          <div>
            Utility: <b>{utility.name}</b>{schedule.id !== "customrate" ? ` — ${schedule.name}` : " — custom rates"} · Solar resource: <b>{sunHrs} peak sun hrs/day</b><br />
            Energy: <b>{fmt(r.usageKwh)} kWh/yr</b> at ~${energyRate.toFixed(2)}/kWh = ${fmt(r.annualEnergyCost)}/yr<br />
            Demand: <b>{fmt(peakKw)} kW peak</b> at ${demandRate.toFixed(2)}/kW·mo = ${fmt(r.annualDemandCost)}/yr ({fmt(r.demandShare * 100)}% of the bill)<br />
            Total ${fmt(r.annualBill)}/yr → blended rate ${r.blendedRate.toFixed(3)}/kWh
          </div>

          <div style={{ fontWeight: 700, fontSize: 14, borderBottom: "1px solid #ccc", margin: "14px 0 6px" }}>Recommended System</div>
          <div>
            {r.nPanels > 0 && <>• <b>{r.nPanels} × {panelProd.mfr} {panelProd.name}</b> ({panelW} W, {panelProd.eff}% efficiency) = <b>{fmt(r.actualKw, 1)} kW</b><br /></>}
            {r.nPanels > 0 && <>• <b>{invProd.name}</b> — {invProd.deviceEff}% device efficiency<br /></>}
            {hasBatt && <>• <b>{battUnits} × {battProd.name}</b> = {r.battKwhEff.toFixed(1)} kWh storage / {r.battKw.toFixed(1)} kW output<br /></>}
            • Energy offset: <b>{fmt(Math.min(r.offsetPct, 999))}%</b> ({Math.round(selfCons * 100)}% self-consumed on-site) · Roof area: ~{fmt(r.roofArea)} sq ft
          </div>

          <div style={{ fontWeight: 700, fontSize: 14, borderBottom: "1px solid #ccc", margin: "14px 0 6px" }}>Demand Analysis</div>
          <div>
            Billed peak demand today: <b>{fmt(peakKw)} kW</b> → ${fmt(r.annualDemandCost)}/yr in demand charges<br />
            {hasBatt ? (
              <>
                Battery clips <b>~{r.clippedKw.toFixed(1)} kW</b> (target {Math.round(shaveDepth * 100)}% of peak, ~3-hr window) → new billed peak <b>~{r.newPeakKw.toFixed(1)} kW</b><br />
                Estimated demand savings: <b>${fmt(r.demandSavings)}/yr</b> — verify with 15-minute interval data before guaranteeing a shave level
              </>
            ) : (
              <>No battery in this proposal — each kW clipped from the peak would save ${fmt(demandRate * 12)}/yr at the current demand charge.</>
            )}
          </div>

          <div style={{ fontWeight: 700, fontSize: 14, borderBottom: "1px solid #ccc", margin: "14px 0 6px" }}>Investment &amp; Savings</div>
          <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 12.5 }}>
            <tbody>
              <tr><td style={{ padding: "3px 0" }}>System cost (before incentives, ${r.costPerWatt.toFixed(2)}/W est.)</td><td style={{ textAlign: "right" }}><b>${fmt(r.grossCost)}</b></td></tr>
              <tr><td style={{ padding: "3px 0" }}>Federal tax credit (30% ITC)</td><td style={{ textAlign: "right" }}>−${fmt(r.itc)}</td></tr>
              {macrsOn && <tr><td style={{ padding: "3px 0" }}>MACRS 5-yr depreciation benefit (estimate, not tax advice)</td><td style={{ textAlign: "right" }}>−${fmt(r.macrsBenefit)}</td></tr>}
              <tr style={{ borderTop: "1px solid #ccc" }}><td style={{ padding: "3px 0" }}><b>{macrsOn ? "Effective after-tax cost (est.)" : "Net investment"}</b></td><td style={{ textAlign: "right" }}><b>${fmt(r.effectiveCost)}</b></td></tr>
              <tr><td style={{ padding: "3px 0" }}>First-year savings (energy + demand)</td><td style={{ textAlign: "right" }}>${fmt(r.annualSavings)}/yr</td></tr>
              <tr><td style={{ padding: "3px 0" }}>Estimated payback</td><td style={{ textAlign: "right" }}>{r.payback > 0 ? `${fmt(r.payback, 1)} years` : "—"}</td></tr>
              <tr><td style={{ padding: "3px 0" }}>25-year savings (4%/yr rate escalation)</td><td style={{ textAlign: "right" }}><b>${fmt(r.savings25)}</b></td></tr>
            </tbody>
          </table>

          <div style={{ fontWeight: 700, fontSize: 14, borderBottom: "1px solid #ccc", margin: "14px 0 6px" }}>Estimated Monthly Production (kWh)</div>
          <table className="mono" style={{ borderCollapse: "collapse", width: "100%", fontSize: 10.5, textAlign: "right" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #999" }}>
                <th style={{ textAlign: "left" }}>Month</th><th>Solar</th><th>Usage</th><th>Offset</th>
              </tr>
            </thead>
            <tbody>
              {r.monthly.map((m) => (
                <tr key={m.month}>
                  <td style={{ textAlign: "left", padding: "1px 0" }}>{m.month}</td>
                  <td>{fmt(m.solar)}</td><td>{fmt(m.usage)}</td>
                  <td>{fmt((m.solar / Math.max(m.usage, 1)) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ fontSize: 10, color: "#555", marginTop: 16, lineHeight: 1.5, borderTop: "1px solid #ccc", paddingTop: 8 }}>
            This is a preliminary estimate, not a binding quote or tax advice. Production modeled from measured local irradiance and {Math.round(invProd.derate * 100)}% system output after real-world losses, with 0.5%/yr panel degradation. Rates and demand charges are generic estimates — verify against the utility's current commercial tariff. Installed cost uses size-tier $/W estimates, not distributor pricing. MACRS treatment must be confirmed by a tax professional. Demand-shave modeling assumes a ~3-hour peak window; final battery sizing requires 15-minute interval data. Final design and pricing follow a site survey and engineering review.
          </div>
        </div>
      </div>
    </>
  );
}
