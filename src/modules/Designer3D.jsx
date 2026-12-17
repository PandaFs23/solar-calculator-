// STUB — replaced by the designer-UI agent's full 3D Designer module.
import { C } from "../data/constants.js";
import { DEFAULT_HOUSE, buildHouse } from "../lib/houseGeometry.js";
import HouseScene from "../components/designer/HouseScene.jsx";

export default function Designer3D() {
  const geometry = buildHouse(DEFAULT_HOUSE);
  return (
    <div className="app-screen" style={{ fontSize: 14, lineHeight: 1.5, maxWidth: 1040, margin: "0 auto", padding: "0 20px 72px", color: C.text }}>
      <header className="reveal" style={{ margin: "12px 0 24px" }}>
        <span className="mono" style={{ display: "inline-block", fontSize: 11.5, letterSpacing: 1.6, color: C.gold, background: C.goldSoft, border: `1px solid ${C.gold}44`, borderRadius: 99, padding: "5px 12px" }}>
          3D DESIGNER
        </span>
        <h1 className="text-gradient" style={{ width: "fit-content", fontSize: "clamp(32px, 4vw, 46px)", fontWeight: 700, letterSpacing: "-0.04em", margin: "14px 0 10px", lineHeight: 1.1 }}>
          Model the house. Place the arrays.
        </h1>
      </header>
      <HouseScene house={geometry.cfg} surfaces={geometry.surfaces} arrays={[]} sun={{ altitudeDeg: 45, azimuthDeg: 180 }} />
    </div>
  );
}
