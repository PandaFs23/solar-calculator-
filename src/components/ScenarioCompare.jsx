import { useEffect, useId, useRef, useState } from "react";
import { Check, Link2, X } from "lucide-react";
import { C } from "../data/constants.js";
import { bestValue, encodeSnapshot, LIMIT, metricRowsFor, metricValue } from "../lib/scenarios.js";
import "./scenarios.css";

const theme = {
  "--sc-night": C.night, "--sc-card": C.slate, "--sc-line": C.line, "--sc-dim": C.dim,
  "--sc-gold": C.gold, "--sc-highlight": C.goldSoft, color: C.text,
};

function format(row, value, delta = false) {
  if (!Number.isFinite(value)) return "—";
  const digits = { kw: 2, yrs: 1, pct: 1 }[row.format] ?? 0;
  const number = value.toLocaleString("en-US", {
    maximumFractionDigits: digits, signDisplay: delta ? "exceptZero" : "auto",
    ...(row.format === "usd" && { style: "currency", currency: "USD", minimumFractionDigits: 0 }),
  });
  if (row.format === "pct") return number + (delta ? " pp" : "%");
  return row.unit && row.format !== "usd" ? `${number} ${row.unit}` : number;
}

function MetricRow({ row, items, winner }) {
  const values = items.map(item => metricValue(row, item));
  const max = Math.max(0, ...values);
  return (
    <tr>
      <th scope="row">{row.label}</th>
      {items.map(({ id }, i) => (
        <td key={id} className={winner === i ? "sc-best" : undefined}>
          <strong className="mono">{format(row, values[i])}</strong>
          {row.bar && max > 0 && <div className="sc-track" aria-hidden>
            <div style={{ width: `${Math.max(0, values[i]) / max * 100}%`, background: winner === i ? C.gold : C.teal }} />
          </div>}
          {winner === i && <span className="sc-badge">best</span>}
          {i > 0 && values[i] !== null && values[0] !== null && (
            <small className="mono">{format(row, values[i] - values[0], true)}</small>
          )}
        </td>
      ))}
    </tr>
  );
}

export default function ScenarioCompare({ open, onClose, items, onRemove, onClear }) {
  const dialog = useRef(null);
  const close = useRef(null);
  const title = useId();
  const [copiedId, setCopiedId] = useState(null);
  async function share(item) {
    const code = encodeSnapshot(item);
    if (!code) return;
    const url = `${window.location.origin}${window.location.pathname}#scenario=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(id => (id === item.id ? null : id)), 1600);
    } catch {
      window.prompt("Copy this scenario link:", url);
    }
  }
  useEffect(() => {
    if (!open) return;
    const node = dialog.current;
    const previous = document.body.style.overflow;
    node.showModal();
    document.body.style.overflow = "hidden";
    close.current.focus();
    return () => {
      node.close();
      document.body.style.overflow = previous;
    };
  }, [open]);

  const columns = items.slice(0, LIMIT);
  const rows = metricRowsFor(columns);
  const winners = bestValue(rows, columns);
  return (
    <dialog ref={dialog} role="dialog" aria-modal="true" aria-labelledby={title} className="sc-dialog" style={theme}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      {open && <div className="sc-panel">
        <header>
          <div>
            <h2 id={title}>Compare scenarios</h2>
            <small>Estimates · Changes relative to the first column</small>
          </div>
          <button type="button" ref={close} aria-label="Close comparison" onClick={onClose}><X size={20} /></button>
        </header>
        <div className="sc-scroll" tabIndex={0} role="region" aria-label="Scenario metrics">
          <table>
            <thead><tr>
              <th scope="col">Metric</th>
              {columns.map(item => (
                <th scope="col" key={item.id}>
                  <div className="sc-name">
                    <span>{item.label}</span>
                    <button type="button" aria-label={`Copy link for ${item.label}`} title="Copy a share link for this scenario" onClick={() => share(item)}>
                      {copiedId === item.id ? <Check size={15} color={C.green} /> : <Link2 size={15} />}
                    </button>
                    <button type="button" aria-label={`Remove ${item.label}`} onClick={() => {
                      onRemove(item.id);
                      if (columns.length <= 2) onClose();
                      else close.current.focus();
                    }}><X size={16} /></button>
                  </div>
                  <span className="sc-badge" style={{ color: C.teal, background: C.tealSoft }}>{item.module}</span>
                  <small>{new Date(item.createdAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}</small>
                </th>
              ))}
            </tr></thead>
            <tbody>{rows.map(row => <MetricRow key={row.key} row={row} items={columns} winner={winners[row.key]} />)}</tbody>
          </table>
        </div>
        <footer>
          <button type="button" onClick={() => { onClear(); onClose(); }}>Clear all</button>
          <button type="button" onClick={onClose} style={{ background: C.gold, color: C.night }}>Close</button>
        </footer>
      </div>}
    </dialog>
  );
}
