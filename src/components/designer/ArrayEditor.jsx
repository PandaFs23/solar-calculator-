import { memo, useState } from "react";
import { Grid2X2, Minus, Plus, Sparkles, Trash2 } from "lucide-react";
import Toggle from "../Toggle.jsx";
import { ALL_PANEL_PRODUCTS } from "../../data/products.js";
import { PANEL_H_M, PANEL_W_M } from "../../lib/houseGeometry.js";
import { autoDesign, autoDesignForOffset } from "../../lib/autoDesign.js";

const PanelOptions = memo(function PanelOptions() {
  return ALL_PANEL_PRODUCTS.map(p => <option key={p.id} value={p.id}>
    {p.mfr} · {p.name}{p.discontinued ? " (discontinued)" : ""}
  </option>);
});

function Limit({ label, name, value, max, setValue }) {
  const current = value ?? max;
  const description = `${label.toLowerCase()} for ${name}`;
  return <div className="ds-limit" role="group" aria-label={`${label} for ${name}`}>
    <div>{label}</div>
    <div className="ds-stepper">
      <button aria-label={`Decrease ${description}`} disabled={current <= 1}
        onClick={() => setValue(current - 1)}><Minus size={16} aria-hidden="true" /></button>
      <button aria-label={`Auto ${description}`} title="Reset to automatic fit" disabled={value == null}
        onClick={() => setValue(null)}>{value ?? "Auto"}</button>
      <button aria-label={`Increase ${description}`} disabled={current >= max}
        onClick={() => setValue(current + 1 === max ? null : current + 1)}><Plus size={16} aria-hidden="true" /></button>
    </div>
  </div>;
}

function ArrayRow({ placement, kw, selected, select, edit, remove }) {
  const { array, surface, layout, capacity } = placement;
  const { name, tiltDeg, azimuthDeg } = surface;
  const { count } = layout;
  const capped = array.rows != null || array.cols != null || array.count != null;
  return <article className="ds-array" id={`designer-${array.id}`} data-selected={selected} aria-label={`${name} array`}>
    <div className="ds-array-head">
      <button className="ds-select" aria-pressed={selected} aria-label={`Select ${name} array`} onClick={select}>
        <strong>{name}</strong>
        <span>{tiltDeg}° tilt · {azimuthDeg}° azimuth</span>
      </button>
      <div className="ds-count">
        <strong>{kw} kW</strong>
        <span>{capped ? `${count} of ${capacity.count} fit` : `${count} ${count === 1 ? "panel" : "panels"}`}</span>
      </div>
      <button className="btn btn-ghost ds-remove" aria-label={`Remove ${name} array`} onClick={remove}>
        <Trash2 size={16} aria-hidden="true" />
      </button>
    </div>
    <div className="ds-orientation" role="group" aria-label={`Orientation for ${name}`}>
      <Toggle active={array.orientation === "portrait"} onClick={() => edit({ orientation: "portrait" })}>Portrait</Toggle>
      <Toggle active={array.orientation === "landscape"} onClick={() => edit({ orientation: "landscape" })}>Landscape</Toggle>
    </div>
    <div className="ds-limits">
      <Limit label="Rows" name={name} value={array.rows} max={capacity.rows} setValue={rows => edit({ rows })} />
      <Limit label="Columns" name={name} value={array.cols} max={capacity.cols} setValue={cols => edit({ cols })} />
    </div>
    {!count && <p role="status" className="ds-warning">No panels fit. {surface.areaM2 === 0
      ? "This roof face has no usable area in the model. Try increasing the house width or changing the roof type."
      : `Try ${array.orientation === "portrait" ? "landscape" : "portrait"}, increase the surface size or reset the grid to Auto.`}</p>}
  </article>;
}

function AutoFill({ surfaces, panelWatts, lat, lon, psh, usageKwh, update, pickArray }) {
  const [mode, setMode] = useState("kw");
  const [target, setTarget] = useState(6);
  const [note, setNote] = useState("");
  function fill(event) {
    event.preventDefault();
    const value = Number(target);
    if (!(value > 0)) { setNote("Enter a target above 0."); return; }
    let plan;
    if (mode === "offset") {
      if (!(usageKwh > 0)) { setNote("Enter your annual kWh under Your usage first."); return; }
      plan = autoDesignForOffset({ surfaces, usageKwh, offsetPct: value, psh, panelWatts, lat, lon, marginM: 0.25 });
    } else {
      plan = autoDesign({ surfaces, targetKw: value, panelWatts, lat, lon, marginM: 0.25 });
    }
    const arrays = plan.arrays.map(a => ({
      id: `array-${a.surfaceId}`, surfaceId: a.surfaceId, orientation: a.orientation,
      rows: a.rows, cols: a.cols, count: a.count,
    }));
    if (!arrays.length) { setNote(plan.notes.join(" · ") || "Nothing fits on the current surfaces."); return; }
    update({ arrays });
    pickArray(arrays[0].id);
    const spread = `${arrays.length} surface${arrays.length === 1 ? "" : "s"}`;
    if (mode === "offset") {
      setNote(plan.remainingKwh > 0.5
        ? `Capacity limited: ${plan.achievedPct.toFixed(0)}% of a ${value}% target covered with ${plan.panels} panels across ${spread}.`
        : `Covers ${Math.round(plan.achievedPct)}% of annual use with ${plan.panels} panels across ${spread}.`);
    } else {
      setNote(plan.remainingKw > 0.001
        ? `Capacity limited: placed ${plan.achievedKw.toFixed(2)} kW of ${value} kW across ${spread}.`
        : `Placed ${plan.panels} panels across ${spread}.`);
    }
  }
  const offset = mode === "offset";
  return <form className="ds-autofill" onSubmit={fill}>
    <div className="ds-autofill-modes" role="group" aria-label="Auto-fill target type">
      <button type="button" aria-pressed={!offset} onClick={() => { setMode("kw"); setTarget(6); }}>System size (kW)</button>
      <button type="button" aria-pressed={offset} onClick={() => { setMode("offset"); setTarget(100); }}>Offset of usage (%)</button>
    </div>
    <label htmlFor="ds-autofill-target">{offset ? "Cover this share of your annual electricity use" : "Auto-fill to a target system size"}</label>
    <div className="ds-autofill-row">
      <input id="ds-autofill-target" className="control mono" type="number" inputMode="decimal"
        min={offset ? 1 : 0.1} max={offset ? 1000 : 500} step="any"
        value={target} onChange={e => setTarget(e.target.value)} />
      <span className="mono">{offset ? "%" : "kW"}</span>
      <button className="btn" type="submit"><Sparkles size={15} aria-hidden="true" /> Fill best surfaces</button>
    </div>
    {note && <p className="ds-note" role="status">{note}</p>}
  </form>;
}

export default function ArrayEditor({ placements, sceneArrays, selectedId, panel, pickArray, update, surfaces = [], lat, lon, psh, usageKwh }) {
  const arrays = placements.map(p => p.array);
  function edit(target, change) {
    // Any manual grid/orientation edit drops an auto-fill count cap.
    update({ arrays: arrays.map(a => a === target ? { ...a, count: null, ...change } : a) });
    pickArray(target.id);
  }
  return <section className="card ds-editor" aria-label="Array settings">
    <h2 className="mono ds-label"><Grid2X2 size={16} aria-hidden="true" /> Arrays · {arrays.length}</h2>
    <label className="ds-product">
      Panel model
      <select name="panelProdId" className="control" value={panel.id} onChange={e => update({ panelProdId: e.target.value })}>
        <PanelOptions />
      </select>
    </label>
    <p className="ds-note">{panel.watts} W per panel. All models use a typical {PANEL_W_M} × {PANEL_H_M} m footprint for placement.</p>
    <AutoFill surfaces={surfaces} panelWatts={panel.watts} lat={lat} lon={lon} psh={psh} usageKwh={usageKwh} update={update} pickArray={pickArray} />
    {!arrays.length ? <p className="ds-hint">Pick a surface on the house or use a button above to fill it with panels.</p>
      : <div className="ds-note">Auto fills the available space. Use − to set a limit and tap the number to return to Auto.</div>}
    {placements.map((placement, i) => <ArrayRow key={placement.array.id} placement={placement} kw={sceneArrays[i].kw}
      selected={placement.array.id === selectedId} select={() => pickArray(placement.array.id)}
      edit={change => edit(placement.array, change)} remove={() => update({ arrays: arrays.filter(a => a !== placement.array) })} />)}
  </section>;
}