export default function Field({ label, hint, children }) {
  return (
    <div className="field">
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: hint ? 5 : 10 }}>{label}</div>
      {hint && <div style={{ fontSize: 12.5, color: "var(--dim)", lineHeight: 1.55, marginBottom: 10 }}>{hint}</div>}
      {children}
    </div>
  );
}
