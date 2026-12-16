export default function Section({ on, setOn, color, fill, icon, title, children }) {
  return (
    <div className="option-section" style={{ "--accent": color, backgroundColor: on ? fill : "transparent" }}>
      <button onClick={() => setOn(!on)} aria-pressed={on}>
        {icon}{title}<span aria-hidden="true" />
      </button>
      {on && <div style={{ marginTop: 18 }}>{children}</div>}
    </div>
  );
}
