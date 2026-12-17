import * as THREE from "three";

export function texture(width, height, paint) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext("2d"), width, height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// A subtree owns its resources. Geometry, materials and textures can be shared
// within it (e.g. one PV texture for every array), but not between subtrees.
export function disposeTree(root) {
  const resources = new Set();
  root.traverse((node) => {
    if (node.isInstancedMesh) resources.add(node);
    if (node.geometry && !node.isSprite) resources.add(node.geometry);
    if (node.material) {
      resources.add(node.material);
      if (node.material.map) resources.add(node.material.map);
    }
    if (node.shadow) resources.add(node.shadow);
  });
  resources.forEach((resource) => resource.dispose());
  root.removeFromParent();
}

export function solid(parent, geometry, material) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
