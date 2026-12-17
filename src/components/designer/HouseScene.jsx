// STUB — replaced by the scene agent's real Three.js renderer.
// Contract (frozen): all props are optional-safe; the component renders a
// sized container and never throws on missing data.
//
//   house    — normalized house config from buildHouse(house).cfg
//   surfaces — full placeable surface list (roof + wall + ground racks + balcony)
//   arrays   — [{ id, surfaceId, kind, count, kw, panels: [layoutArray panels] }]
//   sun      — { altitudeDeg, azimuthDeg }
//   sunArc   — [{ altitudeDeg, azimuthDeg }] day arc (optional)
//   selectedArrayId, onPickSurface(surfaceId|null), onPickArray(arrayId|null)
//   className, style
export default function HouseScene({ house, surfaces = [], arrays = [], className, style }) {
  const roof = surfaces.filter((s) => s.kind === "roof").length;
  return (
    <div className={className} style={{ position: "relative", width: "100%", minHeight: 420, borderRadius: 18, border: "1px solid var(--line)", background: "var(--night)", ...style }}>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "var(--dim)", fontSize: 13 }}>
        3D scene — {house?.roofType} roof · {roof} roof planes · {arrays.reduce((n, a) => n + a.count, 0)} modules
      </div>
    </div>
  );
}
