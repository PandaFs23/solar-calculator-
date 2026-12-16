import useNumberDraft from "../hooks/useNumberDraft.js";

export default function MiniInput({ label, value, min, max, step, onChange }) {
  // Draft-until-blur — see hooks/useNumberDraft.js. No emptyValue: clearing
  // reverts to the previous value, which is the existing behavior here.
  const { displayValue, handlers } = useNumberDraft(value, onChange, { min, max });
  return (
    <label style={{ minWidth: 0 }}>
      <span className="mono" style={{ display: "block", fontSize: 11, color: "var(--dim)", marginBottom: 3 }}>{label}</span>
      <input type="number" className="mono control"
        value={displayValue(value)}
        min={min} max={max} step={step}
        {...handlers}
        style={{ width: 86, paddingInline: 8 }} />
    </label>
  );
}
