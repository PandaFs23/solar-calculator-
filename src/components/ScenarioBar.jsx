import { useRef, useState } from "react";
import { BookmarkPlus, Columns3, X } from "lucide-react";
import { C } from "../data/constants.js";
import useScenarios from "../hooks/useScenarios.js";
import { LIMIT } from "../lib/scenarios.js";
import ScenarioCompare from "./ScenarioCompare.jsx";

function resultMetrics(r, module) {
  const residential = module === "residential";
  return {
    systemKw: r.actualKw, panels: r.nPanels, offsetPct: r.offsetPct,
    annualProdKwh: residential ? r.newProd + r.existProd : r.production,
    netCost: r.netCost, payback: r.payback > 0 ? r.payback : null, savings25: r.savings25,
    usageKwh: residential ? r.sizingUsage : r.usageKwh,
  };
}

export default function ScenarioBar({ module, result, metrics, inputs, items: supplied,
  onSave, onRemove, onClear, onOpenCompare, onImport }) {
  const store = useScenarios(module);
  const items = supplied ?? store.items;
  const remove = onRemove ?? store.remove;
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(null);
  const [error, setError] = useState(false);
  const trigger = useRef(null);
  const full = items.length >= LIMIT;
  const editing = label !== null;
  function cancel() {
    setLabel(null);
    setError(false);
    trigger.current?.focus();
  }
  function submit(event) {
    event.preventDefault();
    if (!label.trim()) return;
    try {
      const data = { label: label.trim(), metrics: metrics ?? (result && resultMetrics(result, module)), inputs };
      (onSave ?? store.save)(data);
      cancel();
    } catch { setError(true); }
  }
  function start() {
    if (editing) return cancel();
    let n = items.length + 1;
    while (items.some(item => item.label === `Scenario ${n}`)) n++;
    setLabel(`Scenario ${n}`);
  }
  return (
    <section aria-label="Saved scenarios" className="sc-bar" style={{ background: C.slate, color: C.text, border: `1px solid ${C.line}` }}>
      <button type="button" ref={trigger} onClick={start} aria-expanded={editing}
        disabled={!metrics && !result && !onSave} style={{ color: C.gold }}>
        <BookmarkPlus size={17} aria-hidden /> Save scenario
      </button>
      {items.map(item => (
        <span className="sc-chip" key={item.id} style={{ background: C.night }}>
          <span title={item.label}>{item.label}</span>
          <button type="button" aria-label={`Remove ${item.label}`} onClick={() => remove(item.id)}><X size={16} /></button>
        </span>
      ))}
      {onImport && <button type="button" onClick={() => onImport()}>Import</button>}
      <button type="button" disabled={items.length < 2} onClick={() => onOpenCompare ? onOpenCompare() : setOpen(true)}
        style={{ marginLeft: "auto", background: C.gold, color: C.night }}>
        <Columns3 size={16} aria-hidden /> Compare ({items.length})
      </button>
      {editing && (
        <form className="sc-editor" onSubmit={submit} onKeyDown={event => { if (event.key === "Escape") cancel(); }}>
          <input autoFocus onFocus={event => event.target.select()} aria-label="Scenario label" maxLength={60}
            value={label} onChange={event => setLabel(event.target.value)} style={{ background: C.night, color: C.text, border: `1px solid ${C.cellLit}` }} />
          <button type="submit" disabled={!label.trim()} style={{ background: C.gold, color: C.night }}>{full ? "Replace oldest" : "Save"}</button>
          <button type="button" onClick={cancel}>Cancel</button>
          {full && <small role="status">All three slots are full. Saving replaces “{items[0].label}”.</small>}
          {error && <small role="alert">Could not save this design. Check the calculator values.</small>}
        </form>
      )}
      {!supplied && !store.persistent && <small role="status">Storage unavailable. Changes last only in this tab.</small>}
      {!onOpenCompare && <ScenarioCompare open={open} items={items} onRemove={remove}
        onClear={onClear ?? store.clear} onClose={() => setOpen(false)} />}
    </section>
  );
}
