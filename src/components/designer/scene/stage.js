import * as THREE from "three";
import { C } from "../../../data/constants";
import { disposeTree, texture } from "./resources";

const rad = THREE.MathUtils.degToRad;
const sunRadius = 136;
function direction(altitude, azimuth) {
  const a = rad(altitude), b = rad(azimuth);
  return new THREE.Vector3(Math.cos(a) * Math.sin(b), Math.sin(a), -Math.cos(a) * Math.cos(b));
}

function skyDome() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { lightDir: { value: new THREE.Vector3() }, daylight: { value: 1 } },
    vertexShader: `
      varying vec3 ray;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        ray = world.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform float daylight;
      uniform vec3 lightDir;
      void main() {
        vec3 d = normalize(ray);
        float h = abs(d.y);
        vec3 sky = mix(vec3(.024,.062,.133), vec3(.002,.005,.018), 1.0 - exp(-5.5*h));
        sky *= .48 + .52*daylight;
        float along = max(0.0, dot(d, lightDir));
        sky += vec3(.52,.19,.058) * daylight * exp(-8.0*h) * (.12 + pow(along, 6.0));
        sky += vec3(1.0,.64,.23) * pow(along, 95.0) * daylight;
        gl_FragColor = vec4(sky, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(370, 48, 24), material);
  dome.renderOrder = -1;
  return dome;
}

function groundPlane() {
  // A repeating 5 m tile keeps the metre grid crisp without a huge site map.
  const map = texture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#243848";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i++) {
      const p = Math.round(w * i / 5);
      ctx.fillStyle = i ? "#395466" : "#496473";
      ctx.fillRect(p, 0, 2, h);
      ctx.fillRect(0, p, w, 2);
    }
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const geometry = new THREE.RingGeometry(0, 1, 100, 32);
  const colors = [];
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const r = Math.hypot(position.getX(i), position.getY(i));
    const value = 1 - 0.68 * THREE.MathUtils.smoothstep(r, 0.2, 0.72);
    colors.push(value, value, value, 1 - THREE.MathUtils.smoothstep(r, 0.48, 1));
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    map, roughness: 1, vertexColors: true, transparent: true,
  }));
  mesh.renderOrder = -1;
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

function sprite(map, size, glow = false) {
  const material = new THREE.SpriteMaterial({
    map, transparent: true, depthWrite: false, toneMapped: false, fog: false,
    blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const obj = new THREE.Sprite(material);
  obj.scale.setScalar(size);
  return obj;
}

function compass() {
  const group = new THREE.Group();
  const ticks = [], rings = [];
  for (let angle = 0; angle < 360; angle++) {
    const d = direction(0, angle);
    if (angle % 3 === 0) {
      const length = angle % 30 === 0 ? 0.047 : angle % 15 === 0 ? 0.027 : 0.013;
      ticks.push(d.clone().multiplyScalar(1 - length), d);
    }
    for (const r of [1, 1.022]) rings.push(d.clone().multiplyScalar(r), direction(0, angle + 1).multiplyScalar(r));
  }
  for (const [points, opacity] of [[ticks, 0.78], [rings, 0.36]]) {
    group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: C.goldBright, transparent: true, opacity, toneMapped: false, depthWrite: false })));
  }
  ["N", "E", "S", "W"].forEach((label, i) => {
    const map = texture(128, 128, (ctx) => {
      ctx.fillStyle = C.goldBright;
      ctx.font = "bold 76px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = C.night;
      ctx.shadowBlur = 9;
      ctx.fillText(label, 64, 66);
    });
    const letter = sprite(map, 1);
    letter.material.sizeAttenuation = false;
    letter.position.copy(direction(0, i * 90)).multiplyScalar(1.112).setY(0.038);
    group.add(letter);
  });
  group.position.y = 0.018;
  return group;
}

export function createStage(scene) {
  const sky = skyDome();
  const dial = compass();
  const floor = groundPlane();
  const ambient = new THREE.HemisphereLight("#d1e6ff", "#bbafb0", 2);
  const rim = new THREE.DirectionalLight("#9ed6ff", 1.2);
  rim.position.set(5, 6, -9);
  const key = new THREE.DirectionalLight();
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.00016;
  key.shadow.normalBias = 0.018;
  key.shadow.radius = 2.4;
  scene.fog = new THREE.Fog(C.slate, 26, 58);
  scene.add(sky, floor, dial, ambient, rim, key);

  const halo = texture(256, 256, (ctx) => {
    const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, "#ffffea");
    gradient.addColorStop(0.14, "#ffdc83bb");
    gradient.addColorStop(0.42, "#ff9f4044");
    gradient.addColorStop(1, "#ff963200");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
  });
  const sun = new THREE.Mesh(new THREE.SphereGeometry(2.8, 32, 16),
    new THREE.MeshBasicMaterial({ color: "#ffffee", toneMapped: false, fog: false }));
  sun.add(sprite(halo, 38, true));
  scene.add(sun);
  // Project the bearing onto the dial too: the actual sun is frequently
  // behind the orbit camera or above the top edge of the viewport.
  const bearing = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 12),
    new THREE.MeshBasicMaterial({ color: C.goldBright, toneMapped: false }));
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), new THREE.MeshBasicMaterial({
    map: halo, transparent: true, blending: THREE.AdditiveBlending, toneMapped: false, depthWrite: false,
  }));
  glow.rotation.x = -Math.PI / 2;
  bearing.add(glow);
  dial.add(bearing);
  let arc;
  return {
    fit(radius, height, viewportHeight, fov) {
      dial.scale.setScalar(radius);
      // Constant screen-size labels remain legible on the far side and mobile.
      const pixels = THREE.MathUtils.clamp(viewportHeight * 0.06, 30, 52);
      const labelSize = 2 * Math.tan(rad(fov / 2)) * pixels / viewportHeight;
      for (const item of dial.children) if (item.isSprite) item.scale.setScalar(labelSize / radius);
      const extent = Math.max(17.5, radius * 1.55, height + radius);
      Object.assign(key.shadow.camera, { left: -extent, right: extent, bottom: -extent, top: extent, near: 0.1, far: 180 });
      key.shadow.camera.updateProjectionMatrix();
      const size = radius * 3.3;
      floor.scale.setScalar(size);
      floor.material.map.repeat.setScalar(2 * size / 5);
      floor.material.map.offset.setScalar(-size / 5);
    },
    setSun(position) {
      const altitude = position?.altitudeDeg ?? 38;
      const azimuth = position?.azimuthDeg ?? 210;
      const dir = direction(altitude, azimuth);
      const day = THREE.MathUtils.smoothstep(altitude, 0, 18);
      key.position.copy(dir).multiplyScalar(85);
      key.intensity = day * 3.35;
      key.color.set("#ffa562").lerp(new THREE.Color("#fff3d8"), THREE.MathUtils.smoothstep(altitude, 0, 45));
      ambient.intensity = 1.45 + day * 0.58;
      ambient.color.set("#89baff").lerp(new THREE.Color("#d1e6ff"), day);
      rim.intensity = 1 + day * 0.28;
      sun.visible = bearing.visible = altitude > 0;
      sun.position.copy(dir).multiplyScalar(sunRadius);
      bearing.position.copy(direction(0, azimuth)).setY(0.019);
      sky.material.uniforms.lightDir.value.copy(dir);
      sky.material.uniforms.daylight.value = day;
    },
    setArc(samples) {
      if (arc) disposeTree(arc);
      arc = null;
      const path = samples?.filter(p => p?.altitudeDeg >= 0 && Number.isFinite(p.azimuthDeg));
      if (!path || path.length < 2) return;
      const points = path.map(p => direction(p.altitudeDeg, p.azimuthDeg).multiplyScalar(sunRadius));
      arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineDashedMaterial({
        color: C.goldBright, dashSize: 1.45, gapSize: 1.1, transparent: true, opacity: 0.62,
        depthWrite: false, toneMapped: false, fog: false,
      }));
      arc.computeLineDistances();
      scene.add(arc);
    },
  };
}
