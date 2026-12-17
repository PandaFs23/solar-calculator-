import { RepeatWrapping } from "three";
import { texture } from "./resources";

export function photovoltaic(landscape) {
  return texture(landscape ? 768 : 384, landscape ? 384 : 768, (ctx) => {
    if (landscape) {
      ctx.translate(768, 0);
      ctx.rotate(Math.PI / 2);
    }
    const glass = ctx.createLinearGradient(40, 0, 344, 768);
    glass.addColorStop(0, "#245088");
    glass.addColorStop(0.43, "#102c58");
    glass.addColorStop(1, "#081833");
    ctx.fillStyle = "#99bad5";
    ctx.fillRect(0, 0, 384, 768);
    ctx.fillStyle = glass;
    for (let x = 0; x < 384; x += 64) {
      for (let y = 0; y < 768; y += 64) {
        ctx.beginPath();
        ctx.roundRect(x + 1, y + 1, 62, 62, 6);
        ctx.fill();
      }
    }
    ctx.fillStyle = "#afcde859";
    for (let x = 8; x < 384; x += 16) ctx.fillRect(x, 0, 1, 768);
    ctx.fillStyle = "#081325";
    ctx.fillRect(0, 381, 384, 6);
  });
}

export function standingSeam() {
  const map = texture(128, 8, (ctx) => {
    const band = ctx.createLinearGradient(0, 0, 128, 0);
    band.addColorStop(0, "#161e2b");
    band.addColorStop(0.08, "#384659");
    band.addColorStop(0.89, "#42546a");
    band.addColorStop(0.95, "#223044");
    band.addColorStop(1, "#8a9ba9");
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, 128, 8);
  });
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.x = 1 / 0.44;
  return map;
}

// Paint architectural details flush with the wall, not as extra obstructions
// or pick targets. All dimensions in this drawing are in wall-local metres.
export function facade({ id, widthM: w, heightM: h }) {
  return texture(Math.min(1536, Math.round(w * 128)), Math.round(h * 128), (ctx, width, height) => {
    ctx.scale(width / w, height / h);
    const rect = (color, x, y, a, b) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, a, b);
    };
    const stucco = ctx.createLinearGradient(0, 0, 0, h);
    stucco.addColorStop(0, "#e7dfcf");
    stucco.addColorStop(0.84, "#f6f0df");
    stucco.addColorStop(1, "#afa493");
    rect(stucco, 0, 0, w, h);
    rect("#455162", 0, h - 0.15, w, 0.15);
    const floors = Math.max(1, Math.round(h / 3));
    const bays = Math.max(2, Math.floor((w - 0.5) / 2.5));
    const bay = (w - 0.5) / bays;
    const floor = h / floors;
    for (let i = 0; i < floors; i++) {
      for (let j = 0; j < bays; j++) {
        const door = i === 0 && id === "wall-front" && j === Math.floor(bays / 2);
        const a = door ? 1.14 : Math.min(bay * 0.65, 2.2);
        const b = Math.min(floor * 0.7, 2.25) - (door ? 0 : 0.55);
        const x = 0.25 + (j + 0.5) * bay - a / 2;
        const y = h - i * floor - (door ? 0.1 : 0.65) - b;
        rect("#51433835", x - 0.07, y, a + 0.14, b + 0.14);
        rect("#202632", x - 0.055, y - 0.055, a + 0.11, b + 0.11);
        if (door) {
          rect("#986343", x, y, a, b);
          for (let k = 0; k < a; k += 0.09) rect("#5f382b", x + k, y, 0.012, b);
          rect("#342a29", x + 0.14, y + 0.64, 0.05, 0.8);
          rect("#efcc8a", x + 0.14, y + 0.64, 0.024, 0.8);
        } else {
          const glass = ctx.createLinearGradient(x, y, x + b * 0.24, y + b);
          glass.addColorStop(0, "#162439");
          glass.addColorStop(0.58, "#47637c");
          glass.addColorStop(0.6, "#24384b");
          glass.addColorStop(1, "#111f35");
          rect(glass, x, y, a, b);
          rect("#bacad926", x + 0.07, y, a * 0.17, b);
          rect("#171f2c", x + a * 0.63, y, 0.05, b);
          rect("#0e1b2e", x - 0.11, y + b + 0.04, a + 0.22, 0.05);
        }
      }
    }
  });
}
