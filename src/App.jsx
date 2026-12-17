import { lazy, Suspense, useState, useRef } from "react";
import { Sun, House, Building2, Plug, Boxes } from "lucide-react";
import { C } from "./data/constants.js";
import ResidentialCalculator from "./modules/ResidentialCalculator.jsx";
import CommercialCalculator from "./modules/CommercialCalculator.jsx";
import BalconyCalculator from "./modules/BalconyCalculator.jsx";
import { decodeSnapshot } from "./lib/scenarios.js";
import { importScenario } from "./hooks/useScenarios.js";
import { decodeDesign, loadDesigns, saveDesigns, upsertDesign } from "./lib/designerStore.js";
import { stateFromDesignDoc } from "./components/designer/design.js";

// A share link carries one scenario in the hash (#scenario=<base64url>). Import
// it before the first render so ScenarioBar mounts with the new chip already
// in its list, then drop the hash so a refresh doesn't re-import a duplicate.
{
  const match = window.location.hash.match(/^#scenario=([A-Za-z0-9_-]+)$/);
  if (match) {
    importScenario(decodeSnapshot(match[1]));
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
}

// A 3D-design share link (#design=<base64url>): load the design into the
// designer's persisted state before it mounts, and keep a copy in the user's
// saved designs so they can return to what they had before.
{
  const match = window.location.hash.match(/^#design=([A-Za-z0-9_-]+)$/);
  if (match) {
    const doc = decodeDesign(match[1]);
    if (doc) {
      try {
        window.localStorage.setItem("sc.designer.v1", JSON.stringify(stateFromDesignDoc(doc)));
        saveDesigns(upsertDesign(loadDesigns(), doc));
      } catch { /* storage unavailable — the link still resolves */ }
    }
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
}

const Designer3D = lazy(() => import("./modules/Designer3D.jsx"));
const palette = Object.fromEntries(Object.entries(C).map(([key, value]) => [`--${key}`, value]));
const modes = [
  { id: "residential", label: "Residential", Icon: House, Calculator: ResidentialCalculator },
  { id: "commercial", label: "Commercial", Icon: Building2, Calculator: CommercialCalculator },
  { id: "balcony", label: "Balcony", Icon: Plug, Calculator: BalconyCalculator },
  { id: "designer", label: "3D Designer", Icon: Boxes, Calculator: Designer3D },
];

function ModeSwitch({ mode, setMode }) {
  const index = modes.findIndex(({ id }) => id === mode);
  function navigate(event) {
    const next = {
      ArrowRight: (index + 1) % modes.length,
      ArrowLeft: (index + modes.length - 1) % modes.length,
      Home: 0, End: modes.length - 1,
    }[event.key];
    if (next == null) return;
    event.preventDefault();
    event.currentTarget.children[next].focus();
    setMode(modes[next].id);
  }
  return (
    <div role="tablist" aria-label="Calculator mode" className="mode-switch glass" onKeyDown={navigate}
      style={{ "--count": modes.length, "--index": index }}>
      {modes.map(({ id, label, Icon }) => (
        <button key={id} role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`}
          tabIndex={mode === id ? 0 : -1} aria-selected={mode === id} onClick={() => setMode(id)}>
          <Icon size={16} aria-hidden="true" />{label}
        </button>
      ))}
    </div>
  );
}

export default function App() {
  const [appMode, setAppMode] = useState("residential");
  const [visited, setVisited] = useState(() => new Set(["residential"]));
  const [handoff, setHandoff] = useState(null);
  const switchMode = (id) => {
    setVisited((prev) => prev.has(id) ? prev : new Set(prev).add(id));
    setAppMode(id);
  };
  const applyDesign = (d) => {
    setHandoff({ ...d, nonce: Date.now() });
    setAppMode("residential");
  };

  // OSM property-type suggestion plumbing: modules report the located address
  // and show a hint banner when OSM tags it as the other mode's type. Manual
  // mode choice always wins — picking a mode via the pill suppresses the
  // banner for the currently-located address.
  const [suppressed, setSuppressed] = useState(() => new Set());
  const lastLocatedAddr = useRef(null);
  const suppressAddress = (addr) => setSuppressed((p) => new Set(p).add(addr));
  const onLocated = (addr) => { lastLocatedAddr.current = addr; };
  const setModeManually = (m) => {
    if (lastLocatedAddr.current) suppressAddress(lastLocatedAddr.current);
    switchMode(m);
  };
  const moduleProps = {
    onSwitchMode: switchMode, onLocated, suppressedAddresses: suppressed, suppressAddress,
    onApplyDesign: applyDesign, handoff,
  };

  return (
    <div className="app-root" style={palette}>
      <header className="app-screen worksheet-header">
        <div className="wordmark mono">
          <span><Sun size={24} aria-hidden="true" /></span>SOLAR SIZING WORKSHEET
        </div>
        <ModeSwitch mode={appMode} setMode={setModeManually} />
      </header>
      {/* Defer the scene until first use, then keep all drafts mounted and hide inactive reports. */}
      {modes.filter(({ id }) => id !== "designer" || visited.has(id)).map(({ id, label, Calculator }) => (
        <div key={id} role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`}
          style={{ display: appMode === id ? "block" : "none" }}>
          <Suspense fallback={<div className="app-screen mode-loading" role="status">Loading {label}…</div>}>
            <Calculator {...moduleProps} />
          </Suspense>
        </div>
      ))}
    </div>
  );
}
