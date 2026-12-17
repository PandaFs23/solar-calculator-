import * as THREE from "three";
import { C } from "../../../data/constants";
import { facade, photovoltaic, standingSeam } from "./finishes";
import { solid, texture } from "./resources";

const vec = (xyz) => new THREE.Vector3(...xyz);
const standard = (color, options) => new THREE.MeshStandardMaterial({ color, ...options });
const point = (s, u, v) => vec(s.origin).addScaledVector(vec(s.u), u).addScaledVector(vec(s.v), v);
const corners = (s) => s.polygon.map(([u, v]) => point(s, u, v));

// All contract polygons are convex. Orient each triangle independently of the
// source winding; wall UVs use the entire face, roof seams use metres.
function face(points, normal, uv) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const indices = [];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i].clone().sub(points[0]);
    const b = points[i + 1].clone().sub(points[0]);
    if (a.cross(b).dot(normal) > 0) indices.push(0, i, i + 1);
    else indices.push(0, i + 1, i);
  }
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  if (uv) geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv.flat(), 2));
  return geometry;
}

function beam(parent, a, b, thickness, material) {
  const mesh = solid(parent, new THREE.BoxGeometry(thickness, a.distanceTo(b), thickness), material);
  mesh.position.lerpVectors(a, b, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return mesh;
}

// Extrude vertically at the eaves, so adjacent hip slabs share their edges.
function slab(parent, points, offset, material, id) {
  const bottom = points.map((p) => p.clone().add(offset));
  const vertices = [];
  points.forEach((a, i) => {
    const j = (i + 1) % points.length;
    vertices.push(a, points[j], bottom[j], a, bottom[j], bottom[i]);
    if (i > 1) vertices.push(bottom[0], bottom[i - 1], bottom[i]);
  });
  const geometry = new THREE.BufferGeometry().setFromPoints(vertices);
  geometry.computeVertexNormals();
  const mesh = solid(parent, geometry, material);
  mesh.userData.surfaceId = id;
  return mesh;
}

function addBalcony(root, balcony, alloy) {
  const { widthM: w, depthM: d, rail, center, normal } = balcony;
  const group = new THREE.Group();
  group.position.copy(vec(center));
  group.rotation.y = Math.atan2(normal[0], normal[2]);
  root.add(group);
  const cap = standard("#dca857", { metalness: 0.42 });
  const glass = standard("#5695ac", { transparent: true, opacity: 0.38, roughness: 0.22, depthWrite: false });
  function box(material, x, y, z, a, b, c) {
    const mesh = solid(group, new THREE.BoxGeometry(a, b, c), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = material !== glass;
  }
  const h = rail.heightM;
  const y = rail.center[1] - balcony.floorY;
  box(alloy, 0, -0.09, 0, w + 0.12, 0.18, d);
  box(cap, 0, y + h / 2, d / 2 - 0.04, w, 0.048, 0.065);
  const bays = Math.ceil(rail.widthM / 1.35);
  for (let i = 0; i <= bays; i++) box(alloy, w * (i / bays - 0.5), y, d / 2 - 0.05, 0.06, h + 0.05, 0.06);
  for (const side of [-w / 2, w / 2]) {
    box(cap, side, y + h / 2, 0, 0.06, 0.048, d);
    box(glass, side, y, 0, 0.022, h - 0.08, d);
  }
}

function addRack(root, surface, points, alloy) {
  const { widthM, heightM } = surface;
  const back = vec(surface.normal).multiplyScalar(-0.065);
  points.forEach((p, i) => beam(root, p, points[(i + 1) % points.length], 0.045, alloy));
  for (const v of [0.17 * heightM, 0.83 * heightM]) {
    beam(root, point(surface, 0, v), point(surface, widthM, v), 0.027, alloy);
  }
  const count = Math.ceil(widthM / 3);
  for (let i = 0; i <= count; i++) {
    const u = widthM * (0.08 + 0.84 * i / count);
    const a = point(surface, u, heightM * 0.17).add(back);
    const b = point(surface, u, heightM * 0.83).add(back);
    const foot = a.clone().setY(0);
    beam(root, a, foot, 0.085, alloy);
    beam(root, b, b.clone().setY(0), 0.085, alloy);
    beam(root, foot, b, 0.052, alloy);
  }
}

// On very shallow, rotated roofs the supplied horizontal u can have a
// component along the normal. Recover depth along the missing axis, keeping
// BOTH supplied UV projections and the first polygon vertex fixed.
function planeCorrection(roof, points) {
  const u = vec(roof.u), n = vec(roof.normal);
  if (Math.abs(n.dot(u)) < 0.002) return null;
  const axis = u.cross(vec(roof.v));
  axis.divideScalar(n.dot(axis));
  const distance = n.dot(points[0]);
  return (p) => p.addScaledVector(axis, distance - n.dot(p));
}

function addPanels(root, targets, arrays, corrections) {
  const maps = new Map();
  for (const array of arrays) {
    if (!array?.panels?.length) continue;
    const { id, surfaceId, panels } = array;
    const landscape = panels[0].wM > panels[0].hM;
    if (!maps.has(landscape)) maps.set(landscape, photovoltaic(landscape));
    const frame = standard("#adbbca", { metalness: 0.48, roughness: 0.38 });
    const map = maps.get(landscape);
    const pv = standard("#ffffff", {
      map, metalness: 0.24, roughness: 0.4, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 0.18,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3,
    });
    const frames = new THREE.InstancedMesh(new THREE.BoxGeometry(), frame, panels.length);
    const cells = new THREE.InstancedMesh(new THREE.PlaneGeometry().rotateX(-Math.PI / 2), pv, panels.length);
    panels.forEach((panel, i) => {
      const { wM, hM } = panel;
      const center = vec(panel.center);
      const n = vec(panel.normal);
      // Some shed faces have an inward normal. Mirror the contract's 35 mm
      // stand-off in that case so modules are not buried in the roof slab.
      const correct = corrections.get(surfaceId);
      if (correct) correct(center.addScaledVector(n, -0.035)).addScaledVector(n, 0.035);
      if (n.y < 0) center.addScaledVector(n.negate(), 0.07);
      // v points down. The rotated cell plane's texture +Y maps to -v;
      // use a right-handed box basis (instances cannot have negative scale).
      const u = vec(panel.u);
      if (!correct && Math.abs(n.dot(u)) > 0.002) n.crossVectors(vec(panel.v), u).normalize();
      const z = u.clone().cross(n).normalize();
      if (z.dot(vec(panel.v)) < 0) z.negate();
      const basis = new THREE.Matrix4().makeBasis(n.clone().cross(z), n, z);
      basis.setPosition(center);
      frames.setMatrixAt(i, basis.clone().scale(new THREE.Vector3(wM, 0.04, hM)));
      basis.setPosition(center.addScaledVector(n, 0.021));
      cells.setMatrixAt(i, basis.scale(new THREE.Vector3(wM - 0.04, 1, hM - 0.04)));
    });
    frames.castShadow = cells.receiveShadow = true;
    frames.userData = { arrayId: id, surfaceId };
    root.add(frames, cells);
    targets.push(frames);
  }
}

export function createModel(geometry, surfaces, arrays) {
  const { walls, gables, roofFaces, balcony, cfg } = geometry;
  const root = new THREE.Group();
  const targets = [];
  const contours = [];
  const alloy = standard("#718299", { metalness: 0.42, roughness: 0.58, side: THREE.DoubleSide });
  const fascia = standard("#273140", { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetUnits: -2 });
  const seam = standingSeam();
  let radius = 0;
  function surface(id, points, normal, material, uv) {
    const mesh = solid(root, face(points, normal, uv), material);
    mesh.userData.surfaceId = id;
    targets.push(mesh);
    for (const p of points) radius = Math.max(radius, Math.hypot(p.x, p.z));
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(points.map(p => p.clone().addScaledVector(normal, 0.012))),
      new THREE.LineBasicMaterial({ color: C.goldBright, toneMapped: false, transparent: true }),
    );
    line.userData.surfaceId = id;
    root.add(line);
    contours.push(line);
    return mesh;
  }
  for (const wall of walls) {
    const uv = wall.polygon.map(([u, v]) => [u / wall.widthM, 1 - v / wall.heightM]);
    surface(wall.id, corners(wall), vec(wall.normal), standard("#ffffff", { map: facade(wall), roughness: 0.92 }), uv);
  }
  for (const gable of gables) {
    surface(gable.id.replace("gable-", "wall-"), gable.pts.map(vec), vec(gable.normal), standard("#e7dfcf"));
  }
  // The shed's rear wall stops at eave height, below the high ends of both gables.
  if (cfg.roofType === "shed") {
    const rear = walls.find(w => w.id === "wall-back");
    const [a, b] = corners(rear);
    const high = Math.max(...gables.flatMap(gable => gable.pts.map(p => p[1])));
    surface(rear.id, [a, b, b.clone().setY(high), a.clone().setY(high)], vec(rear.normal), standard("#e7dfcf"));
  }
  const corrections = new Map();
  for (const roof of roofFaces) {
    let points = corners(roof);
    const correction = planeCorrection(roof, points);
    if (correction) {
      points.forEach(correction);
      corrections.set(roof.id, correction);
    }
    const normal = vec(roof.normal);
    if (normal.y < 0) normal.negate();
    if (!normal.lengthSq() && cfg.roofType === "hip") {
      // Pyramid: coincident ridge endpoints can collapse the front/back UV
      // basis. Close the triangle visually, retaining its original surface ID.
      const front = roof.id === "roof-front";
      const wall = walls.find(w => w.id === (front ? "wall-front" : "wall-back"));
      const eave = cfg.wallHeightM - cfg.overhangM * Math.tan(THREE.MathUtils.degToRad(cfg.pitchDeg));
      points = [vec(geometry.ridge.a), ...[-cfg.overhangM, wall.widthM + cfg.overhangM].map(u =>
        point(wall, u, 0).addScaledVector(vec(wall.normal), cfg.overhangM).setY(eave))];
      normal.crossVectors(points[2].clone().sub(points[0]), points[1].clone().sub(points[0])).normalize();
      if (normal.y < 0) normal.negate();
    }
    const across = Math.abs(normal.y) > 0.999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(normal.z, 0, -normal.x).normalize();
    const uv = points.map(p => [p.dot(across), p.y]);
    surface(roof.id, points, normal, standard("#ffffff", { map: seam, metalness: 0.22, roughness: 0.6 }), uv);
    targets.push(slab(root, points, new THREE.Vector3(0, -0.16, 0), fascia, roof.id));
  }
  if (balcony) addBalcony(root, balcony, alloy);
  for (const s of surfaces) {
    if (s?.kind !== "ground" && s?.kind !== "balcony") continue;
    const points = corners(s);
    const normal = vec(s.normal);
    const rack = s.kind === "ground";
    const material = rack ? standard("#384b5d") : standard("#5796ae", { transparent: true, opacity: 0.26, depthWrite: false });
    material.side = THREE.DoubleSide;
    surface(s.id, points, normal, material).castShadow = rack;
    if (rack) {
      addRack(root, s, points, alloy);
      targets.push(slab(root, points, normal.multiplyScalar(-0.08), alloy, s.id));
    }
  }
  const contact = texture(256, 256, (ctx) => {
    ctx.filter = "blur(12px)";
    ctx.fillRect(23, 23, 210, 210);
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(cfg.widthM * 1.3, cfg.depthM * 1.3),
    new THREE.MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false, opacity: 0.94 }));
  shadow.rotation.set(-Math.PI / 2, geometry.rotationY, 0, "YXZ");
  shadow.position.y = 0.008;
  root.add(shadow);
  addPanels(root, targets, arrays, corrections);

  function highlight(selected, hover) {
    const host = arrays.find(a => a?.id === selected)?.surfaceId;
    for (const mesh of targets) {
      const { arrayId, surfaceId } = mesh.userData;
      const { material } = mesh;
      if (arrayId != null) {
        const active = selected === arrayId || hover?.arrayId === arrayId;
        material.color.set(active ? C.goldBright : "#adbbca");
        material.emissive.set(active ? C.gold : 0);
      } else if (material !== fascia && material !== alloy) {
        material.emissive.set(C.gold);
        material.emissiveIntensity = hover?.surfaceId === surfaceId ? 0.24 : host === surfaceId ? 0.045 : 0;
      }
    }
    for (const line of contours) {
      const id = line.userData.surfaceId;
      line.visible = hover?.surfaceId === id || host === id;
      line.material.opacity = hover?.surfaceId === id ? 1 : 0.58;
    }
  }
  return { root, targets, highlight, radius: radius + 0.85, height: geometry.bounds.maxY };
}
