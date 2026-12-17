import { useEffect, useRef } from "react";
import { C } from "../../data/constants";
import { buildHouse } from "../../lib/houseGeometry";
import { createViewer } from "./scene/viewer";

export default function HouseScene({
  house, geometry, surfaces, arrays, sun, sunArc, selectedArrayId,
  onPickSurface, onPickArray, className, style,
}) {
  const container = useRef(null);
  const viewer = useRef(null);
  const fallback = useRef(null);

  useEffect(() => {
    const view = createViewer(container.current);
    viewer.current = view;
    fallback.current.hidden = !!view;
    return () => {
      view?.dispose();
      viewer.current = null;
    };
  }, []);

  useEffect(() => {
    const model = geometry?.roofFaces?.length ? geometry : buildHouse(house ?? {});
    viewer.current?.setModel(model, surfaces ?? [], arrays ?? []);
  }, [house, geometry, surfaces, arrays]);

  // The clock and selection change frequently; neither needs a new house or camera.
  useEffect(() => { viewer.current?.setSun(sun); }, [sun]);
  useEffect(() => { viewer.current?.setArc(sunArc); }, [sunArc]);
  useEffect(() => { viewer.current?.select(selectedArrayId); }, [selectedArrayId]);
  useEffect(() => {
    viewer.current?.setCallbacks(onPickSurface, onPickArray);
  }, [onPickSurface, onPickArray]);

  return (
    <div ref={container} className={className} style={{
      position: "relative", width: "100%", minHeight: 420, aspectRatio: "16 / 10",
      overflow: "hidden", borderRadius: 18, border: `1px solid ${C.line}`, background: C.night, ...style,
    }}>
      <div ref={fallback} hidden role="status" style={{ padding: 24, color: C.dim }}>
        The 3D preview needs WebGL 2. Try enabling hardware acceleration in your browser.
      </div>
    </div>
  );
}
