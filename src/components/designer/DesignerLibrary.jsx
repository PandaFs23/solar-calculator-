import { useEffect, useRef, useState } from "react";
import { BookmarkPlus, Check, Download, FolderOpen, Link2, Trash2, Upload, X } from "lucide-react";
import {
  LIMIT, createDesign, designToJSON, encodeDesign, loadDesigns, parseDesignJSON, removeDesign, saveDesigns, upsertDesign,
} from "../../lib/designerStore.js";
import "./designerLibrary.css";

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

function settingsFor({ panelProdId, psh, lat, lon, usageKwh, rate, rack, balconyTiltDeg, date, time, costPerWatt }) {
  return {
    panelProdId, psh, lat, lon, usageKwh, rate, rack, balconyTiltDeg,
    ...(typeof date === "string" && { date }),
    ...(typeof time === "string" && { time }),
    ...(Number.isFinite(costPerWatt) && { costPerWatt }),
  };
}

function CopyLink({ doc, setStatus }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    const code = encodeDesign(doc);
    if (!code) return setStatus("Could not create a link for this design.");
    const url = `${window.location.origin}${window.location.pathname}#design=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
      window.prompt("Copy this design link:", url);
    }
  }

  const Icon = copied ? Check : Link2;
  return <button className="btn ds-library-copy" type="button" onClick={copy} data-copied={copied}
    aria-live="polite" title="The link includes the site coordinates and design settings.">
    <Icon size={16} aria-hidden="true" /> {copied ? "Copied" : "Copy link"}
  </button>;
}

function downloadDesign(doc) {
  const json = designToJSON(doc);
  if (!json) throw new TypeError("Invalid design");
  const slug = doc.name.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "untitled";
  const link = document.createElement("a");
  link.download = `design-${slug}.json`;
  link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  try {
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
  }
}

export default function DesignerLibrary({ design, onLoad }) {
  const [list, setList] = useState(loadDesigns);
  const [form, setForm] = useState(null);
  const [name, setName] = useState("");
  const [json, setJson] = useState("");
  const [status, setStatus] = useState("");
  const trigger = useRef(null);
  const rows = useRef(null);

  function toggleForm(kind, button) {
    trigger.current = button;
    if (kind === "save") {
      let n = list.length + 1;
      while (list.some(doc => doc.name === `Design ${n}`)) n++;
      setName(`Design ${n}`);
    }
    setStatus("");
    setForm(form === kind ? null : kind);
  }

  function closeForm() {
    setForm(null);
    setStatus("");
    trigger.current?.focus();
  }

  function persist(next, message) {
    const saved = saveDesigns(next);
    setList(next);
    setStatus(saved ? message : "Storage unavailable. Changes last only in this tab.");
  }

  function submit(event) {
    event.preventDefault();
    let doc;
    if (form === "import") {
      doc = parseDesignJSON(json);
      if (!doc) return setStatus("That is not a valid design file.");
    } else {
      if (!name.trim()) return;
      try {
        doc = createDesign({ name, house: design.house, arrays: design.arrays, settings: settingsFor(design) });
      } catch {
        return setStatus("Could not save this design. Check the name and design settings.");
      }
    }
    closeForm();
    persist(upsertDesign(list, doc), `${form === "import" ? "Imported" : "Saved"} “${doc.name}”.`);
    if (rows.current) rows.current.scrollTop = 0;
    if (form === "import") {
      setJson("");
      onLoad(doc);
    }
  }

  function load(doc) {
    onLoad(doc);
    setStatus(`Loaded “${doc.name}”.`);
  }

  function exportDesign(doc) {
    try {
      downloadDesign(doc);
      setStatus(`Exported “${doc.name}”.`);
    } catch {
      setStatus("Could not export this design.");
    }
  }

  return <div className="ds-library glass" role="group" aria-label="Saved designs">
    <div className="ds-library-head">
      <span className="mono ds-shelf-label">SAVED DESIGNS <span className="chip">{list.length} / {LIMIT}</span></span>
      <div className="ds-shelf-actions">
        <button className="btn btn-gold" type="button" aria-expanded={form === "save"}
          onClick={event => toggleForm("save", event.currentTarget)}>
          <BookmarkPlus size={16} aria-hidden="true" /> Save design
        </button>
        <button className="btn" type="button" aria-expanded={form === "import"}
          onClick={event => toggleForm("import", event.currentTarget)}>
          <Upload size={16} aria-hidden="true" /> Import design
        </button>
      </div>
    </div>
    {form && <form className="ds-saveform" onSubmit={submit}
      onKeyDown={event => { if (event.key === "Escape") closeForm(); }}>
      {form === "save" ? (
        <input className="control" aria-label="Design name" autoFocus maxLength={60} value={name}
          onFocus={event => event.target.select()} onChange={event => setName(event.target.value)} />
      ) : (
        <textarea className="control" aria-label="Design JSON" placeholder="Paste design JSON here" autoFocus
          rows={4} spellCheck={false} value={json} onChange={event => setJson(event.target.value)} />
      )}
      <button className="btn" type="submit" disabled={form === "save" && !name.trim()}>
        <Check size={16} aria-hidden="true" /> {form === "save" ? "Save" : "Import"}
      </button>
      <button className="btn btn-ghost" type="button" aria-label={`Cancel ${form}`} onClick={closeForm}>
        <X size={16} aria-hidden="true" />
      </button>
      {list.length === LIMIT && <span className="ds-note">Adding a new design replaces the oldest one.</span>}
    </form>}
    <p className="ds-note" role="status" aria-live="polite">{status}</p>
    {list.length === 0 ? <p className="ds-note">No saved designs yet.</p> : (
      <ul className="ds-library-list" ref={rows}>
        {list.map(doc => {
          const { roofType, widthM, depthM } = doc.house;
          return <li key={doc.id}>
            <div className="ds-library-info">
              <strong>{doc.name}</strong>
              <div className="ds-note">
                {roofType[0].toUpperCase() + roofType.slice(1)} · {widthM}×{depthM} m
                <time dateTime={new Date(doc.updatedAt).toISOString()}>{shortDate.format(doc.updatedAt)}</time>
              </div>
            </div>
            <div className="ds-library-actions" role="group" aria-label={doc.name}>
              <button className="btn" type="button" onClick={() => load(doc)}><FolderOpen size={16} aria-hidden="true" /> Load</button>
              <CopyLink doc={doc} setStatus={setStatus} />
              <button className="btn" type="button" onClick={() => exportDesign(doc)}><Download size={16} aria-hidden="true" /> Export</button>
              <button className="btn btn-ghost" type="button" onClick={() => persist(removeDesign(list, doc.id), `Deleted “${doc.name}”.`)}>
                <Trash2 size={16} aria-hidden="true" /> Delete
              </button>
            </div>
          </li>;
        })}
      </ul>
    )}
  </div>;
}
