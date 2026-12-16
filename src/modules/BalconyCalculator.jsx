import { BatteryCharging, Plug, ShieldCheck, Sun, TrendingUp, Zap } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Field from "../components/Field.jsx";
import NumInput from "../components/NumInput.jsx";
import ScenarioBar from "../components/ScenarioBar.jsx";
import AnimatedNumber from "../components/AnimatedNumber.jsx";
import Section from "../components/Section.jsx";
import Slider from "../components/Slider.jsx";
import Stat from "../components/Stat.jsx";
import Toggle from "../components/Toggle.jsx";
import { BALCONY_KITS, BALCONY_BATTERIES } from "../data/balconyKits.js";
import { CA_BILL_URL, balconyStatus } from "../data/balconyStates.js";
import { C, DEGRADATION, RATE_ESCALATION } from "../data/constants.js";
import { STATE_CODES } from "../data/utilities.js";
import useLocalStorage from "../hooks/useLocalStorage.js";
import { computeBalcony } from "../lib/balconyMath.js";

const fmt = n => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const dollars = n => `$${fmt(n)}`;
const card = {
  minWidth: 0, padding: "clamp(16px, 3vw, 26px)", border: `1px solid ${C.line}`, borderRadius: 18,
  background: `linear-gradient(145deg, #ffffff06, transparent 65%), ${C.slate}`,
  boxShadow: `inset 0 1px #ffffff06, ${C.shadow}`,
};
const note = { color: C.dim, fontSize: 13, lineHeight: 1.55 };
const pair = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 130px),1fr))", gap: 10 };
const row = { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" };
const select = { width: "100%", background: C.night, color: C.text, border: `1px solid ${C.line}`, borderRadius: 8,
  padding: 10, fontFamily: "inherit", fontSize: 16, minHeight: 44 };
const summary = { cursor: "pointer", color: C.gold, fontSize: 14, padding: "13px 0" };
// Broad US orientation estimates, not site-specific solar geometry.
const facing = { South: 1, Southeast: 0.95, Southwest: 0.95, East: 0.8, West: 0.8, North: 0.5 };
const defaults = {
  ...BALCONY_KITS[1], ...BALCONY_BATTERIES[0], state: "CA", storage: false,
  mount: "vertical", direction: "South", shade: 10, sunHrs: 5, monthlyUsage: 350, rate: 0.32,
  selfConsumption: 0.65, taxCredit: 0, exportRate: 0, degradation: DEGRADATION, rateEscalation: RATE_ESCALATION,
};

function Heading({ number, children }) {
  return <h2 style={{ ...row, fontSize: 19, margin: "0 0 18px" }}>
    <span className="mono" style={{ color: C.gold, fontSize: 13 }}>{number}</span>{children}
  </h2>;
}

function Rules({ state }) {
  const { status, citation, verified, url } = balconyStatus(state);
  const ca = state === "CA";
  const label = { legal: "Legal · law passed", pending: "Pending", unconfirmed: "Not yet confirmed legal" }[status];
  return <div style={{ ...note, background: C.night, padding: 16, borderRadius: 12, marginBottom: 28 }}>
    <div style={{ ...row, color: ca || status !== "legal" ? C.gold : C.green, fontWeight: 700, fontSize: 15 }}>
      <ShieldCheck size={18} aria-hidden="true" />{ca ? "Enacted · effective Jan 1, 2027" : label}
    </div>
    {ca ? <>
      <p style={{ color: C.text }}>California SB 868 · Chaptered Sep 30, 2026. The interconnection exemption sunsets Jan 1, 2030.</p>
      <ul style={{ paddingLeft: 17 }}>
        <li>≤1,200 W AC total per dwelling, connected via a receptacle for onsite consumption only.</li>
        <li>Meet NEC and California Electrical Code requirements.</li>
        <li>UL or equivalent NRTL certification for plug-in PV and certified anti-islanding (no backfeed during outages).</li>
        <li>For qualifying systems, utilities cannot require approval or fees but may require online notice.</li>
      </ul>
      <p>No right to attach equipment to a rental. Check landlord and HOA rules. No preset implies certification.</p>
      <a href={CA_BILL_URL} target="_blank" rel="noreferrer">Official bill text ↗</a> · </>
      : <p>Check local AC limits, effective dates, utility rules and property permissions before buying. The 1,200 W model cap is California’s, not a local determination.</p>}
    <a href={url} target="_blank" rel="noreferrer">{citation} guide ↗</a>
    <div>Reference checked {verified}. Verify before relying. Not legal advice.</div>
  </div>;
}

function Results({ r, settings, priceInput }) {
  const { panelCount, panelWatts, acKw, storage, price, batteryPrice } = settings;
  const used = r.annualKwh ? r.selfConsumedKwh / r.annualKwh * 100 : 0;
  return <section className="sticky-results" id="balcony-results" style={{ ...card, overflowWrap: "anywhere" }}>
    <div style={{ background: `linear-gradient(120deg, ${C.goldSoft}, transparent)`, borderRadius: 12, padding: 18 }}>
      <div className="mono" style={{ ...row, fontSize: 12, color: C.gold, letterSpacing: 1 }}><Sun size={18} /> YEAR ONE · ESTIMATE</div>
      <div aria-live="polite" style={{ fontSize: "clamp(34px,5vw,50px)", fontWeight: 700, margin: "8px 0" }}>
        <AnimatedNumber value={r.annualKwh} format={fmt} /> <span style={{ fontSize: 19, color: C.gold }}>kWh</span>
      </div>
      <strong style={{ color: C.green }}>{dollars(r.annualSavings)} saved</strong> · {fmt(r.billOffsetPct)}% bill offset
      <div style={{ ...note, marginTop: 8 }}>{panelCount} × {panelWatts} W panels · {fmt(acKw * 1000)} W AC<br />
        {settings.monthlyUsage ? `Generation equals ${fmt(r.offsetPct)}% of usage.` : "No electricity usage entered."}</div>
    </div>
    {r.overLimit && <p role="alert" style={{ color: C.gold }}>Above the CA dwelling limit. Output capped at 1,200 W AC for this estimate only.</p>}
    <div style={{ ...pair, margin: "16px 0" }}>
      <Stat icon={<Plug size={16} color={C.gold} />} label="Net cost" value={dollars(r.netCost)} sub="After credits" />
      <Stat icon={<Zap size={16} color={C.gold} />} label="Payback" value={r.payback == null ? "—" : `${r.payback.toFixed(1)} yr`} sub="At year-one rates" />
    </div>
    <Stat icon={<TrendingUp size={17} color={C.green} />} label="25-year savings" value={dollars(r.savings25)} accent={C.green}
      sub="Cumulative bill savings before equipment and replacement costs" />
    <h3 style={{ fontSize: 16, margin: "24px 0 8px" }}>Monthly energy · kWh</h3>
    <div style={{ ...row, ...note }}><span style={{ color: C.gold }}>■ Solar</span><span style={{ color: C.teal }}>■ Usage</span></div>
    <ResponsiveContainer width="100%" height={186}>
      <ComposedChart data={r.monthly} margin={{ top: 15, right: 4, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={C.line} />
        <XAxis dataKey="month" tick={{ fill: C.dim, fontSize: 11 }} axisLine={false} tickLine={false} />
        <YAxis width={40} tick={{ fill: C.dim, fontSize: 11 }} axisLine={false} tickLine={false} />
        <Tooltip cursor={{ fill: C.cell }} contentStyle={{ background: C.night, borderColor: C.line, borderRadius: 8 }} formatter={v => `${fmt(v)} kWh`} />
        <Bar dataKey="productionKwh" name="Solar" fill={C.gold} radius={[3,3,0,0]} isAnimationActive={false} />
        <Bar dataKey="usageKwh" name="Usage" fill={C.teal} radius={[3,3,0,0]} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
    <div style={{ ...row, ...note, justifyContent: "space-between" }}>
      <span style={{ color: C.green }}>Onsite · {fmt(r.selfConsumedKwh)} kWh</span>
      <span>Surplus · {fmt(r.exportedKwh)} kWh</span>
    </div>
    <div style={{ height: 7, borderRadius: 5, background: r.annualKwh ? C.dim : C.line, margin: "10px 0" }}>
      <div style={{ width: `${used}%`, height: "100%", background: C.green, borderRadius: 5 }} />
    </div>
    <p style={note}>{storage && `Onsite includes ${fmt(r.batteryLossKwh)} kWh lost in storage. `}Only energy delivered to loads offsets purchases. Surplus may be exported or curtailed; no export payment assumed unless entered.</p>
    {priceInput}
    {storage && <p style={note}>{dollars(price)} kit + {dollars(batteryPrice)} storage = {dollars(r.grossCost)} gross</p>}
    <div style={note}>Estimate — kits and prices vary; not legal advice. Excludes fixed fees and financing.</div>
  </section>;
}

// Shared Section has an icon-only switch and does not forward aria-label.
function labelBatterySwitch(node) {
  node?.querySelector("button")?.setAttribute("aria-label", "Add battery storage");
}

// The shared moduleProps are optional: this mode uses no address or geocoding.
export default function BalconyCalculator() {
  const [saved, setSaved] = useLocalStorage("sc.balcony.v1", defaults);
  const s = { ...defaults, ...saved };
  const update = change => setSaved(prev => ({ ...prev, ...change }));
  const r = computeBalcony({
    ...s, dcKw: s.panelCount * s.panelWatts / 1000, usageKwh: s.monthlyUsage * 12,
    orientationFactor: facing[s.direction], shadeFactor: Array(12).fill(s.shade / 100),
    batteryKwh: s.storage ? s.batteryKwh : 0, batteryPrice: s.storage ? s.batteryPrice : 0,
    exportRate: s.state === "CA" ? 0 : s.exportRate,
  });
  const number = (key, label, max, decimals = 0, scale = 1, min = 0) => (
    <label style={{ display: "block", fontSize: 13, lineHeight: 1.8 }}>
      {label}
      <NumInput value={s[key] * scale} min={min} max={max} step={10 ** -decimals} decimals={decimals}
        onChange={n => update({ [key]: (key === "panelCount" ? Math.round(n) : n) / scale })} />
    </label>
  );
  const range = (key, label, scale) => (
    <Field label={`${label} · ${fmt(s[key] * scale)}%`}>
      <div role="group" aria-label={label}>
        <Slider value={Math.round(s[key] * scale)} min={0} max={100} step={1} onChange={n => update({ [key]: n / scale })} />
      </div>
    </Field>
  );
  return <main className="app-screen balcony" style={{ maxWidth: 1040, margin: "0 auto", padding: "0 20px 64px", colorScheme: "dark" }}>
    <style>{`
      .balcony a { color: ${C.teal}; text-underline-offset: 3px; }
      .balcony input[type=number], .balcony button:not([aria-pressed]) { min-height: 44px; }
      .balcony input[type=range] { margin: 20px 0; }
      .balcony input[type=range]:focus-visible { outline: 2px solid ${C.gold}; outline-offset: 8px; }
      .balcony button, .balcony summary { touch-action: manipulation; user-select: none; }
      @media (hover:hover) and (pointer:fine) {
        .balcony :is(button, summary, a):hover { filter: brightness(1.15); }
      }
    `}</style>
    <header className="reveal" style={{ margin: "12px 0 18px" }}>
      <span className="mono" style={{
        display: "inline-block", fontSize: 11.5, letterSpacing: 1.6, color: C.gold,
        background: C.goldSoft, border: `1px solid ${C.gold}44`, borderRadius: 99, padding: "5px 12px",
      }}>
        BALCONY / PLUG-IN SOLAR
      </span>
      <h1 className="text-gradient" style={{
        width: "fit-content", fontSize: "clamp(32px, 4vw, 46px)", fontWeight: 700, letterSpacing: "-0.04em",
        margin: "14px 0 10px", lineHeight: 1.1, textWrap: "balance",
        backgroundImage: `linear-gradient(110deg, ${C.text} 33%, ${C.gold})`,
        backgroundClip: "text", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
      }}>
        Plug-in solar, sized honestly
      </h1>
      <p style={{ ...note, fontSize: 15, margin: "0 0 4px" }}>
        Compare small solar kits and see how much of your daytime electricity they could cover.{" "}
        <a href="#balcony-results">View estimate ↓</a>
      </p>
    </header>
    <ScenarioBar module="balcony" metrics={{
      systemKw: s.acKw, panels: s.panelCount, offsetPct: r.billOffsetPct,
      annualProdKwh: r.annualKwh, netCost: r.netCost, payback: r.payback,
      savings25: r.savings25, usageKwh: s.monthlyUsage * 12,
    }} />
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 300px),1fr))", gap: 24 }}>
      <div className="reveal" style={{ ...card, "--d": "60ms" }}>
        <Heading number="01">Local rules</Heading>
        <Field label="State" hint="Changing state updates rules, not your sun hours or rates.">
          <select aria-label="State" style={select} value={s.state} onChange={e => update({ state: e.target.value })}>
            {Object.entries(STATE_CODES).map(([name, code]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </Field>
        <Rules state={s.state} />
        <Heading number="02">Choose a starting kit</Heading>
        <div style={{ ...pair, gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
          {BALCONY_KITS.map(k => {
            const active = s.id === k.id;
            return <button key={k.id} aria-pressed={active} onClick={() => update(k)} style={{
              textAlign: "left", padding: 12, borderRadius: 12, fontFamily: "inherit", cursor: "pointer",
              background: active ? C.goldSoft : C.night, border: `1px solid ${active ? C.gold : C.line}`,
              color: C.text, fontSize: 14, lineHeight: 1.6,
            }}>
              <strong style={{ color: active ? C.gold : C.text }}>{k.name}{active && " ✓"}</strong><br />
              <span className="mono">{fmt(k.acKw * 1000)} W AC</span><br />
              <span style={note}>{fmt(k.dcKw * 1000)} W DC</span><br />
              {dollars(k.price)} est.
            </button>;
          })}
        </div>
        <p style={note}>Preset: {s.inverter}. {s.note} All specs and installed prices are editable estimates.</p>
        <details style={{ marginBottom: 14 }}>
          <summary style={summary}>Edit panel and inverter specs</summary>
          <div style={pair}>
            {number("panelCount", "Panel count", 20, 0, 1, 1)}
            {number("panelWatts", "Watts per panel", 1000, 0, 1, 1)}
            {number("acKw", "Inverter W AC", 5000, 0, 1000, 1)}
            {number("deviceEff", "Device efficiency %", 100, 1, 100)}
          </div>
          <p style={note}>System derate: {(r.derate * 100).toFixed(1)}% (device efficiency × 0.88 for environmental losses). Output uses the lower of adjusted DC and capped AC before derate.</p>
        </details>
        <div ref={labelBatterySwitch}>
          <Section title="Add battery storage" icon={<BatteryCharging size={19} color={C.teal} />} color={C.teal} fill={C.tealSoft}
            on={s.storage} setOn={storage => update({ storage })}>
            <div style={{ ...row, marginBottom: 10 }}>
              {BALCONY_BATTERIES.map(b => <Toggle key={b.batteryKwh} active={s.batteryKwh === b.batteryKwh} color={C.teal} onClick={() => update(b)}>
                {b.batteryKwh} kWh · {dollars(b.batteryPrice)} est.
              </Toggle>)}
            </div>
            <div style={pair}>
              {number("batteryKwh", "Capacity (kWh)", 10, 1, 1, 0.1)}
              {number("batteryEff", "Round trip %", 100, 1, 100)}
              {number("batteryPrice", "Battery est. ($)", 20000)}
            </div>
            <div style={note}>Up to one cycle per day from surplus solar. No backup power assumed.</div>
          </Section>
        </div>
        <Heading number="03">Sun and placement</Heading>
        <Field label="Mount" hint="Approximate yield relative to horizontal sunlight, not a site survey.">
          <select style={select} aria-label="Mount" value={s.mount} onChange={e => update({ mount: e.target.value })}>
            <option value="vertical">Vertical rail · 65%</option>
            <option value="tilted">Tilted 30–45° · 108%</option>
            <option value="flat">Flat · 100%</option>
          </select>
        </Field>
        {s.mount !== "flat" && <Field label="Facing direction · estimated factor">
          <select aria-label="Facing direction" style={select} value={s.direction} onChange={e => update({ direction: e.target.value })}>
            {Object.entries(facing).map(([dir, factor]) => <option key={dir} value={dir}>{dir} · {fmt(factor * 100)}%</option>)}
          </select>
        </Field>}
        {number("sunHrs", "Peak sun hours / day · year-round estimate", 12, 1)}
        {range("shade", "Shading loss", 1)}
        <Heading number="04">Your electricity use</Heading>
        <div style={pair}>
          {number("monthlyUsage", "Monthly usage (kWh)", 50000)}
          {number("rate", "Rate ($/kWh)", 5, 3)}
        </div>
        {range("selfConsumption", "Solar used directly during the day", 100)}
        <p style={note}>Estimate the share of generation your home uses before storage. Monthly use is held constant.</p>
        <details>
          <summary style={summary}>Rates, credits and panel aging</summary>
          <p style={note}>Federal §25D ended for property placed in service after Dec 31, 2025. Enter only a credit you have verified.</p>
          <div style={pair}>
            {number("taxCredit", "Eligible credit %", 100, 1, 100)}
            {number("rateEscalation", "Rate growth % / yr", 15, 1, 100)}
            {number("degradation", "Output loss % / yr", 10, 2, 100)}
            {s.state !== "CA" && number("exportRate", "Export ($/kWh)", 5, 3)}
          </div>
          <div style={note}>{s.state === "CA" ? "CA: no export compensation modeled." : "Only enter a fixed export rate if your tariff allows it."}</div>
        </details>
      </div>
      <Results r={r} settings={s} priceInput={number("price", "Installed kit estimate ($) · excluding storage", 50000)} />
    </div>
  </main>;
}