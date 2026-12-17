import { useMemo, useState } from "react";
import { Box, Check, House, Plus, RotateCcw, Undo2 } from "lucide-react";
import ArrayEditor from "../components/designer/ArrayEditor.jsx";
import DesignControls from "../components/designer/DesignControls.jsx";
import DesignerLibrary from "../components/designer/DesignerLibrary.jsx";
import { C } from "../data/constants.js";
import { ALL_PANEL_PRODUCTS } from "../data/products.js";
import { DESIGNER_PRESETS } from "../data/designerPresets.js";
import useLocalStorage from "../hooks/useLocalStorage.js";
import { buildHouse, estimateDesign } from "../lib/houseGeometry.js";
import { arrayShadeLoss } from "../lib/solarAccess.js";
import { DEFAULT_DESIGN, fitArray, newArray, normalizeDesignState, placeableSurfaces, previewSun, stateFromDesignDoc, today } from "../components/designer/design.js";
import HouseScene from "../components/designer/HouseScene.jsx";
import DesignResults from "../components/designer/DesignResults.jsx";
import "../components/designer/designer.css";

function designFromPreset(design, preset) {
  return {
    ...design, house: preset.house, arrays: [],
    usageKwh: preset.settings?.usageKwh ?? design.usageKwh,
    balconyTiltDeg: preset.settings?.balconyTiltDeg ?? design.balconyTiltDeg,
  };
}

const defaultPanel = ALL_PANEL_PRODUCTS.find(p => p.id === DEFAULT_DESIGN.panelProdId);

// The other shared mode props are for geocoding; here the user sets coordinates directly.
export default function Designer3D({ onApplyDesign }) {
  const [saved, setSaved] = useLocalStorage("sc.designer.v1", DEFAULT_DESIGN);
  const [undo, setUndo] = useState(null);
  const [selected, setSelected] = useState(null);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("12:00");
  const [shelfNote, setShelfNote] = useState("");
  // Never let a foreign/corrupt draft ({ arrays: null }, old shapes) crash the render.
  const design = useMemo(() => normalizeDesignState(saved), [saved]);
  const { house, rack, arrays, panelProdId, balconyTiltDeg, lat, lon, psh, usageKwh, rate, costPerWatt } = design;
  const panel = ALL_PANEL_PRODUCTS.find(p => p.id === panelProdId) ?? defaultPanel;
  const geometry = useMemo(() => buildHouse(house), [house]);
  const surfaces = useMemo(() => placeableSurfaces(geometry, rack, balconyTiltDeg), [geometry, rack, balconyTiltDeg]);
  const { sunNow, sunArc } = useMemo(() => previewSun(lat, lon, date, time), [lat, lon, date, time]);
  const placements = useMemo(() => arrays.flatMap(array => {
    const surface = surfaces.find(s => s.id === array.surfaceId);
    return surface ? [fitArray(surface, array)] : [];
  }), [arrays, surfaces]);
  const selectedId = placements.some(p => p.array.id === selected) ? selected : null;
  // Hourly sun-path ray cast against the modeled house (roof, walls, gables).
  const shade = useMemo(() => {
    if (!placements.length) return null;
    return arrayShadeLoss({
      geometry,
      placements: placements.map(({ surface, layout }) => ({ surfaceId: surface.id, panels: layout.panels })),
      lat, lon,
    }).bySurface;
  }, [geometry, placements, lat, lon]);
  const est = useMemo(() => estimateDesign({
    surfaces, arrays: placements.map(({ layout }) => layout), panelWatts: panel.watts,
    lat, lon, psh, usageKwh, rate, costPerWatt, taxCredit: 0, shade,
  }), [surfaces, placements, panel, lat, lon, psh, usageKwh, rate, costPerWatt, shade]);
  const sceneArrays = useMemo(() => placements.map(({ array, layout, surface }) => ({
    id: array.id, surfaceId: surface.id, kind: surface.kind, count: layout.count, panels: layout.panels,
    kw: est.arrays.find(a => a.surfaceId === surface.id)?.kw ?? 0,
  })), [placements, est]);

  function update(change) {
    const next = { ...design, ...change };
    // Drop missing surfaces in the same edit so restoring a roof later cannot
    // silently restore panels. No post-render state sync or transient estimate.
    if (change.house || change.rack) {
      const model = buildHouse(next.house);
      next.house = model.cfg;
      const valid = placeableSurfaces(model, next.rack, next.balconyTiltDeg);
      next.arrays = next.arrays.filter(a => valid.some(s => s.id === a.surfaceId));
    }
    setUndo(next.arrays.length < arrays.length ? { design, date, time, selectedId } : null);
    if (!next.arrays.some(a => a.id === selectedId)) setSelected(null);
    setSaved(next);
  }

  function reset() {
    setUndo({ design, date, time, selectedId });
    setSaved(DEFAULT_DESIGN);
    setDate(today());
    setTime("12:00");
    setSelected(null);
  }

  function restore() {
    setSaved(undo.design);
    setDate(undo.date);
    setTime(undo.time);
    setSelected(undo.selectedId);
    setUndo(null);
  }

  function pickArray(id) {
    setSelected(id);
    if (id) document.getElementById(`designer-${id}`)?.scrollIntoView({ block: "nearest" });
  }

  // Saved design / imported JSON → designer state (from DesignerLibrary).
  function loadDesignDoc(doc) {
    const next = stateFromDesignDoc(doc);
    if (!next) return;
    setUndo({ design, date, time, selectedId });
    setSaved(next);
    if (doc.settings?.date) setDate(doc.settings.date);
    if (doc.settings?.time) setTime(doc.settings.time);
    setSelected(null);
    setShelfNote(`Loaded “${doc.name}”.`);
  }

  function pickSurface(surfaceId) {
    const surface = surfaces.find(s => s.id === surfaceId);
    if (!surface) return pickArray(null);
    const existing = sceneArrays.find(a => a.surfaceId === surface.id);
    if (existing) return pickArray(existing.id);
    const array = newArray(surface);
    update({ arrays: [...arrays, array] });
    setSelected(array.id);
  }

  return <main className="app-screen designer">
    <header className="reveal">
      <div className="ds-heading">
        <span className="chip mono" style={{ color: C.gold, background: C.goldSoft, borderColor: `${C.gold}44`, letterSpacing: 1.6 }}>3D DESIGNER</span>
        <div className="ds-actions">
          {undo && <button className="btn" onClick={restore}><Undo2 size={15} aria-hidden="true" /> Undo</button>}
          <button className="btn btn-ghost" onClick={reset}><RotateCcw size={15} aria-hidden="true" /> Reset design</button>
        </div>
      </div>
      <h1 className="text-gradient">Model the house. Place the arrays.</h1>
      <p>Design a rooftop, wall, ground-mount or balcony array on a house you model yourself.</p>
    </header>
    <div className="ds-shelf glass reveal" role="group" aria-label="Preset houses">
      <div className="ds-presets">
        <span className="mono ds-shelf-label">START FROM</span>
        {DESIGNER_PRESETS.map(p => (
          <button key={p.id} className="btn" title={p.blurb}
            onClick={() => {
              const next = designFromPreset(design, p);
              setUndo({ design, date, time, selectedId });
              setSaved(next);
              setSelected(null);
              setShelfNote(`Loaded the “${p.name}” preset.`);
            }}>{p.name}</button>
        ))}
      </div>
    </div>
    {shelfNote && <p className="ds-note ds-shelf-note" role="status">{shelfNote}</p>}
    <DesignerLibrary design={{ ...design, date, time }} onLoad={loadDesignDoc} />
    <nav className="glass ds-shortcuts" aria-label="Design shortcuts">
      <a href="#designer-preview"><Box size={15} aria-hidden="true" />Preview</a>
      <a href="#designer-house"><House size={15} aria-hidden="true" />House</a>
      <a href="#designer-results">{est.kw > 0 && <strong>{est.kw} kW</strong>} Estimate</a>
    </nav>
    <div className="ds-workspace">
      <div className="ds-model">
        <section className="card reveal ds-stage" id="designer-preview" aria-label="House preview and placement">
          <div className="ds-scene">
            <HouseScene house={geometry.cfg} surfaces={surfaces} arrays={sceneArrays} sun={sunNow} sunArc={sunArc}
              selectedArrayId={selectedId} onPickSurface={pickSurface} onPickArray={pickArray} />
          </div>
          <div className="ds-placement">
            <h2 className="mono ds-label">Place an array</h2>
            <div className="ds-chips">
              {surfaces.map(s => {
                const placed = sceneArrays.find(a => a.surfaceId === s.id);
                const Icon = placed ? Check : Plus;
                return <button key={s.id} className="btn" aria-pressed={!!placed && selectedId === placed.id}
                  onClick={() => pickSurface(s.id)}>
                  <Icon size={15} color={placed ? C.green : C.dim} aria-hidden="true" />{s.name}
                </button>;
              })}
            </div>
          </div>
        </section>
        <ArrayEditor placements={placements} sceneArrays={sceneArrays} panel={panel}
          selectedId={selectedId} pickArray={setSelected} update={update}
          surfaces={surfaces} lat={lat} lon={lon} psh={psh} usageKwh={usageKwh} />
      </div>
      <DesignControls design={{ ...design, house: geometry.cfg }} update={update} date={date} time={time}
        setDate={setDate} setTime={setTime} />
      <DesignResults est={est} panel={panel} sun={sunNow} date={date} time={time}
        costPerWatt={costPerWatt} rate={rate} onApplyDesign={onApplyDesign} />
    </div>
  </main>;
}
