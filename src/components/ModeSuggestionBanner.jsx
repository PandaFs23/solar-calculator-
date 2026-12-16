// Dismissible hint shown under the aerial view when OSM tags the located
// property as the other mode's type. Deliberately soft language: OSM building
// tags are community-sourced and often missing or stale — this is a hint, not
// a verdict, and the header mode toggle always wins.
export default function ModeSuggestionBanner({ osmLabel, targetMode, onSwitch, onDismiss }) {
  const targetName = targetMode === "commercial" ? "Commercial" : "Residential";
  return (
    <div className="reveal" style={{
      display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 10,
      padding: 16, borderRadius: 16, background: "var(--goldSoft)", border: "1px solid var(--gold)",
    }}>
      <span style={{ fontSize: 12.5, color: "var(--text)", lineHeight: 1.5, flex: "1 1 240px" }}>
        OpenStreetMap tags this property as <b style={{ color: "var(--gold)" }}>{targetMode}{osmLabel ? ` (${osmLabel})` : ""}</b> — switch to {targetName} mode?
        <span className="mono" style={{ display: "block", fontSize: 10.5, color: "var(--dim)", marginTop: 3 }}>
          Community-sourced tag — may be missing or wrong. Your mode choice always wins.
        </span>
      </span>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button className="btn btn-gold" onClick={onSwitch}>
          Switch to {targetName}
        </button>
        <button className="btn btn-ghost" onClick={onDismiss} aria-label="Dismiss suggestion" title="Dismiss">
          ✕
        </button>
      </div>
    </div>
  );
}
