export default function Stat({ icon, label, value, sub, accent }) {
  return (
    <div className="card lift reveal" style={{ padding: 20, overflowWrap: "anywhere" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        {icon}
        <span className="mono" style={{ fontSize: 11, letterSpacing: 1.5, color: "var(--dim)", textTransform: "uppercase" }}>{label}</span>
      </div>
      <div style={{ fontSize: 26, letterSpacing: "-.025em", fontWeight: 700, color: accent || "var(--text)" }}>{value}</div>
      <div style={{ fontSize: 12.5, color: "var(--dim)", marginTop: 6, lineHeight: 1.5 }}>{sub}</div>
    </div>
  );
}
