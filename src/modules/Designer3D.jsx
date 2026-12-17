import { useMemo, useState } from "react";
import { Box, BookmarkPlus, Check, House, Plus, RotateCcw, Undo2, X } from "lucide-react";
import ArrayEditor from "../components/designer/ArrayEditor.jsx";
import DesignControls from "../components/designer/DesignControls.jsx";
import { C } from "../data/constants.js";
import { ALL_PANEL_PRODUCTS } from "../data/products.js";
import { DESIGNER_PRESETS } from "../data/designerPresets.js";
import useLocalStorage from "../hooks/useLocalStorage.js";
import { buildHouse, estimateDesign } from "../lib/houseGeometry.js";
import { createDesign, loadDesigns, saveDesigns, upsertDesign } from "../lib/designerStore.js";
import { DEFAULT_DESIGN, fitArray, newArray, placeableSurfaces, previewSun, today } from "../components/designer/design.js";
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
  const [designList, setDesignList] = useState(() => loadDesigns());
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [shelfNote, setShelfNote] = useState("");
  const design = { ...DEFAULT_DESIGN, ...saved };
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
  const est = useMemo(() => estimateDesign({
    surfaces, arrays: placements.map(({ layout }) => layout), panelWatts: panel.watts,
    lat, lon, psh, usageKwh, rate, costPerWatt, taxCredit: 0,
  }), [surfaces, placements, panel, lat, lon, psh, usageKwh, rate, costPerWatt]);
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

  // ---- preset houses + saved designs --------------------------------------

  function saveDesignNow(event) {
    event.preventDefault();
    const name = saveName.trim() || "Untitled design";
    const doc = createDesign({
      name, house: geometry.cfg, arrays,
      settings: { panelProdId, psh, lat, lon, usageKwh, rate, rack, balconyTiltDeg, date, time },
    });
    const next = upsertDesign(designList, doc);
    const ok = saveDesigns(next);
    setDesignList(next);
    setSaveOpen(false);
    setSaveName("");
    setShelfNote(ok ? `Saved “${name}”.` : "Could not save — browser storage is unavailable in this tab.");
  }

  function loadSaved(id) {
    const doc = designList.find(d => d.id === id);
    if (!doc) return;
    const next = {
      ...DEFAULT_DESIGN, house: doc.house, arrays: doc.arrays,
      panelProdId: doc.settings.panelProdId ?? DEFAULT_DESIGN.panelProdId,
      rack: doc.settings.rack ?? DEFAULT_DESIGN.rack,
      balconyTiltDeg: doc.settings.balconyTiltDeg ?? DEFAULT_DESIGN.balconyTiltDeg,
      lat: doc.settings.lat ?? DEFAULT_DESIGN.lat, lon: doc.settings.lon ?? DEFAULT_DESIGN.lon,
      psh: doc.settings.psh ?? DEFAULT_DESIGN.psh, usageKwh: doc.settings.usageKwh ?? DEFAULT_DESIGN.usageKwh,
      rate: doc.settings.rate ?? DEFAULT_DESIGN.rate, costPerWatt: doc.settings.costPerWatt ?? DEFAULT_DESIGN.costPerWatt,
    };
    setUndo({ design, date, time, selectedId });
    setSaved(next);
    if (doc.settings.date) setDate(doc.settings.date);
    if (doc.settings.time) setTime(doc.settings.time);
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
    <div className="ds-shelf glass reveal" role="group" aria-label="Preset houses and saved designs">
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
      <div className="ds-shelf-actions">
        {designList.length > 0 && (
          <select className="control" aria-label="Load saved design" value=""
            onChange={e => loadSaved(e.target.value)}>
            <option value="">Load saved design…</option>
            {designList.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
        {!saveOpen ? (
          <button className="btn" onClick={() => { setSaveOpen(true); setSaveName(`Design ${designList.length + 1}`); }}>
            <BookmarkPlus size={15} aria-hidden="true" /> Save design
          </button>
        ) : (
          <form className="ds-saveform" onSubmit={saveDesignNow}>
            <input className="control" autoFocus maxLength={60} value={saveName} aria-label="Design name"
              onChange={e => setSaveName(e.target.value)}
              onKeyDown={e => { if (e.key === "Escape") setSaveOpen(false); }} />
            <button className="btn" type="submit" disabled={!saveName.trim()}><Check size={15} aria-hidden="true" /> Save</button>
            <button className="btn btn-ghost" type="button" aria-label="Cancel save" onClick={() => setSaveOpen(false)}>
              <X size={15} aria-hidden="true" />
            </button>
          </form>
        )}
      </div>
    </div>
    {shelfNote && <p className="ds-note ds-shelf-note" role="status">{shelfNote}</p>}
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
          surfaces={surfaces} lat={lat} lon={lon} />
      </div>
      <DesignControls design={{ ...design, house: geometry.cfg }} update={update} date={date} time={time}
        setDate={setDate} setTime={setTime} />
      <DesignResults est={est} panel={panel} sun={sunNow} date={date} time={time}
        costPerWatt={costPerWatt} rate={rate} onApplyDesign={onApplyDesign} />
    </div>
  </main>;
}