import useCountUp from "../hooks/useCountUp.js";

export default function AnimatedNumber({ value, format, duration }) {
  const shown = useCountUp(value, duration);
  const text = !Number.isFinite(value) ? String(value ?? "—")
    : format ? format(shown) : shown === value ? value : Math.round(shown);
  return <span style={{ fontVariantNumeric: "tabular-nums" }}>{text}</span>;
}
