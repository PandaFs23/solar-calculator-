import { C } from "../data/constants.js";

export default function Toggle({ active, onClick, children, color = C.gold, small }) {
  return (
    <button className="btn toggle" onClick={onClick} aria-pressed={active}
      style={{
        flex: small ? "0 1 auto" : 1, padding: small ? "7px 12px" : "9px 4px",
        fontSize: small ? 12.5 : 13.5, "--accent": color,
      }}>
      {children}
    </button>
  );
}
