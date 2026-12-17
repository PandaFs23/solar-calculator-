import { useLayoutEffect, useRef, useState } from "react";
import { CircleDollarSign, Fence, House, PanelsTopLeft, Sun } from "lucide-react";
import NumInput from "../NumInput.jsx";
import Section from "../Section.jsx";
import Slider from "../Slider.jsx";
import Toggle from "../Toggle.jsx";
import { C, MONTHS } from "../../data/constants.js";
import { fetchSiteIrradiance, findSiteCoordinates, formatSiteSummary } from "../../lib/designerSite.js";
import { HOUSE_LIMITS, ROOF_TYPES } from "../../lib/houseGeometry.js";

const roofProfiles = {
  gable: "M2 12 16 3 30 12",
  hip: "M2 12 10 3H22L30 12M10 3 7 12M22 3 25 12M2 12H30",
  shed: "M2 3 30 12M4 4V12",
  flat: "M2 6H30V9H2Z",
};

function NumberField({ label, value, onChange, limits: [min, max], decimals = 1 }) {
  return <label className="ds-number">
    {label}
    <NumInput value={value} min={min} max={max} decimals={decimals} step={10 ** -decimals}
      onChange={n => onChange(Number(n.toFixed(decimals)))} />
  </label>;
}

function HouseControls({ house, rack, balconyTiltDeg, update }) {
  const editHouse = change => update({ house: { ...house, ...change } });
  const editRack = change => update({ rack: { ...rack, ...change } });
  const dimension = (key, label, decimals) => <NumberField label={label} value={house[key]}
    limits={HOUSE_LIMITS[key]} decimals={decimals} onChange={n => editHouse({ [key]: n })} />;
  const rackField = (key, label, limits, decimals) => <NumberField label={label} value={rack[key]}
    limits={limits} decimals={decimals} onChange={n => editRack({ [key]: n })} />;

  return <section className="card" id="designer-house" aria-label="House settings">
    <h2 className="mono ds-label"><House size={17} aria-hidden="true" /> House</h2>
    <div className="ds-roofs" role="group" aria-label="Roof type">
      {ROOF_TYPES.map(type => <Toggle key={type} active={house.roofType === type}
        onClick={() => editHouse({ roofType: type })}>
        <svg width="32" height="20" viewBox="0 0 32 20" aria-hidden="true" fill="none"
          stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5">
          <path d="M5 12v6h22v-6" opacity=".65" />
          <path d={roofProfiles[type]} />
        </svg>
        {type[0].toUpperCase() + type.slice(1)}
      </Toggle>)}
    </div>
    <div className="ds-pair">
      {dimension("widthM", "Width (m)")}
      {dimension("depthM", "Depth (m)")}
      {dimension("wallHeightM", "Wall height (m)")}
      {house.roofType === "flat" ? <div className="ds-note">Pitch (°)<div className="control">0 · Flat</div></div>
        : dimension("pitchDeg", "Pitch (°)", 0)}
      {dimension("overhangM", "Overhang (m)", 2)}
      {dimension("frontAzimuthDeg", "Front azimuth (°)", 0)}
    </div>
    <p className="ds-note">Azimuth runs clockwise from north. South is 180°.</p>
    <Section title={<span className="mono ds-label">Balcony</span>} icon={<Fence size={17} aria-hidden="true" />} color={C.gold} fill={C.goldSoft}
      on={house.balcony} setOn={balcony => editHouse({ balcony })}>
      <div className="ds-pair">
        {dimension("balconyWidthM", "Rail width (m)")}
        {dimension("balconyDepthM", "Projection (m)")}
        {dimension("balconyFloorM", "Floor height (m)")}
        <NumberField label="Rail tilt (°)" value={balconyTiltDeg} limits={[45, 90]} decimals={0}
          onChange={n => update({ balconyTiltDeg: n })} />
      </div>
    </Section>
    <Section title={<span className="mono ds-label">Ground mount</span>} icon={<PanelsTopLeft size={17} aria-hidden="true" />} color={C.gold} fill={C.goldSoft}
      on={rack.enabled} setOn={enabled => editRack({ enabled })}>
      <div className="ds-pair">
        {rackField("tiltDeg", "Rack tilt (°)", [0, 90], 0)}
        {rackField("azimuthDeg", "Azimuth (°)", [0, 359], 0)}
        {rackField("x", "X · East (m)", [-40, 40])}
        {rackField("z", "Z · South (m)", [-40, 40])}
        {rackField("widthM", "Rack width (m)", [1, 30])}
        {rackField("heightM", "Rack height (m)", [1, 15])}
      </div>
      <p className="ds-note">X and Z position the lower edge from the house center. Check clearance in the preview.</p>
    </Section>
  </section>;
}

function SiteControls({ lat, lon, psh, update }) {
  const [address, setAddress] = useState("");
  const [lookup, setLookup] = useState(null);
  const [sun, setSun] = useState(null);
  const [pending, setPending] = useState(null);
  const sameSite = site => site?.lat === lat && site.lon === lon;

  // The parent's update closes over the entire design. Apply async results to the
  // latest edit, and never overwrite coordinates changed while we were waiting.
  const latest = useRef(null);
  useLayoutEffect(() => {
    latest.current = { lat, lon, psh, update };
    return () => { latest.current = null; };
  }, [lat, lon, psh, update]);

  async function locate() {
    if (!address.trim()) {
      setLookup({ lat, lon, error: "Enter an address, city or ZIP code." });
      return;
    }
    setPending("address");
    try {
      const site = await findSiteCoordinates(address);
      if (!sameSite(latest.current)) return;
      if (!site) {
        setLookup({ lat, lon, error: "No match found. Try a US city and state or ZIP code." });
        return;
      }
      const coords = { lat: Number(site.lat.toFixed(4)), lon: Number(site.lon.toFixed(4)) };
      latest.current.update(coords);
      setLookup({ ...coords, label: site.label });
    } catch (error) {
      setLookup({ lat, lon, error: error.message });
    } finally {
      setPending(null);
    }
  }

  async function fetchSun() {
    setPending("sun");
    try {
      const data = await fetchSiteIrradiance(lat, lon);
      setSun({ ...data, lat, lon });
      if (sameSite(latest.current) && latest.current.psh === psh) {
        latest.current.update({ psh: data.annualPsh });
      }
    } catch {
      setSun({ lat, lon, error: "NASA data unavailable. PSH unchanged. Try again or set it manually below." });
    } finally {
      setPending(null);
    }
  }

  const profile = sameSite(sun) && sun.monthly ? sun : null;
  let sunNote = sun?.error;
  if (pending === "sun") sunNote = <span className="ds-sr">Fetching NASA sun data…</span>;
  else if (sun && !sameSite(sun)) sunNote = "Location changed — fetch again";
  else if (profile) {
    const status = psh === profile.annualPsh ? "PSH updated" : "using manual PSH";
    sunNote = `NASA POWER climatology · annual average ${profile.annualPsh.toFixed(1)} h/day — ${status}`;
  }

  return <>
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "end", gap: 8 }}>
      <label style={{ flex: "1 1 190px" }}>Site address
        <input className="control" placeholder="Address, city or ZIP" aria-label="Site address"
          name="siteAddress" autoComplete="off" enterKeyHint="search" style={{ fontSize: 16 }}
          value={address} disabled={!!pending} onChange={e => { setAddress(e.target.value); setLookup(null); }}
          onKeyDown={e => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            e.stopPropagation();
            locate();
          }} />
      </label>
      <button className="btn" type="button" disabled={!!pending} onClick={locate} style={{ flex: "1 0 auto" }}>
        {pending === "address" ? "Searching…" : "Find coordinates"}
      </button>
    </div>
    <div className="ds-note" role="status" aria-live="polite" style={{ marginBottom: 12 }}>
      {pending === "address" ? <span className="ds-sr">Searching…</span> : sameSite(lookup) &&
        (lookup.error || `Coordinates from: ${lookup.label}`)}
    </div>
    <div className="ds-pair">
      <NumberField label="Latitude" value={lat} limits={[-90, 90]} decimals={4} onChange={n => update({ lat: n })} />
      <NumberField label="Longitude" value={lon} limits={[-180, 180]} decimals={4} onChange={n => update({ lon: n })} />
    </div>
    <button type="button" className="btn" style={{ width: "100%", marginTop: 8 }}
      disabled={!!pending} onClick={fetchSun}>
      {pending === "sun" ? "Fetching…" : "Fetch NASA sun data"}
    </button>
    <div className="ds-note" role="status" aria-live="polite">{sunNote}</div>
    {profile && <dl className="mono ds-note" aria-label={`Monthly peak sun hours per day. ${formatSiteSummary(profile)}`}
      style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", rowGap: 6, textAlign: "center" }}>
      {MONTHS.map((month, i) => <div key={month}>
        <dt>{month}</dt>
        <dd style={{ margin: 0, color: C.goldBright }}>{profile.monthly[i].toFixed(1)}</dd>
      </div>)}
    </dl>}
  </>;
}

// The shared Slider supplies a generic aria-label and doesn't forward props.
function labelPsh(node) {
  node?.querySelector("input")?.setAttribute("aria-label", "Peak sun hours per day");
}

export default function DesignControls({ design, update, date, time, setDate, setTime }) {
  const { house, rack, balconyTiltDeg, lat, lon, psh, usageKwh, rate, costPerWatt } = design;
  return <div className="ds-controls reveal">
    <HouseControls house={house} rack={rack} balconyTiltDeg={balconyTiltDeg} update={update} />
    <section className="card" aria-label="Sun and site settings">
      <h2 className="mono ds-label"><Sun size={17} aria-hidden="true" /> Sun &amp; site</h2>
      <SiteControls lat={lat} lon={lon} psh={psh} update={update} />
      <div className="ds-clock">
        <label>Preview date<input className="control" type="date" max="9999-12-31" name="previewDate" value={date}
          onChange={e => e.target.value && e.target.validity.valid && setDate(e.target.value)} /></label>
        <label>Site time<input className="control" type="time" name="siteTime" value={time}
          onChange={e => e.target.value && setTime(e.target.value)} /></label>
      </div>
      <p className="ds-note">The preview uses solar time at this longitude, not your device clock. Changing the time or date won’t change annual output.</p>
      <label className="ds-psh" ref={labelPsh}>
        Peak sun hours (PSH) <strong className="mono">{psh.toFixed(1)} h/day</strong>
        <Slider value={psh} min={0.5} max={9} step={0.1} onChange={n => update({ psh: n })} />
      </label>
      <div className="ds-note">Regional default: 5.0 h/day. Set your annual average manually or fetch NASA data above.</div>
    </section>
    <section className="card" aria-label="Usage and cost settings">
      <h2 className="mono ds-label"><CircleDollarSign size={17} aria-hidden="true" /> Your usage</h2>
      <div className="ds-pair">
        <NumberField label="Annual use (kWh)" value={usageKwh} limits={[0, 10000000]} decimals={0}
          onChange={n => update({ usageKwh: n })} />
        <NumberField label="Rate ($/kWh)" value={rate} limits={[0, 10]} decimals={3} onChange={n => update({ rate: n })} />
      </div>
      <p className="ds-note">Both are optional. Enter your usage to see the share your panels could cover.</p>
      <NumberField label="Installed cost estimate ($/W)" value={costPerWatt} limits={[0, 50]} decimals={2}
        onChange={n => update({ costPerWatt: n })} />
    </section>
  </div>;
}