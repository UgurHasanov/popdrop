import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { PLYExporter } from 'three/examples/jsm/exporters/PLYExporter.js';

export type Model3dFormat = 'glb' | 'gltf' | 'obj' | 'stl' | 'ply' | 'svg' | 'png';

export interface Parsed3dModel {
  object: THREE.Object3D;
  vertices: number;
  triangles: number;
}

export async function parse3dModel(blob: Blob, fileName: string): Promise<Parsed3dModel> {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  const buf = await blob.arrayBuffer();
  let object: THREE.Object3D;

  if (ext === 'glb' || ext === 'gltf') {
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((res, rej) =>
      loader.parse(buf, '', res, rej)
    );
    object = gltf.scene;
  } else if (ext === 'obj') {
    const loader = new OBJLoader();
    object = loader.parse(new TextDecoder().decode(buf));
  } else if (ext === 'stl') {
    const loader = new STLLoader();
    const geom = loader.parse(buf);
    geom.computeVertexNormals();
    object = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({ color: 0x6366f1, roughness: 0.45, metalness: 0.15 })
    );
  } else if (ext === 'ply') {
    const loader = new PLYLoader();
    const geom = loader.parse(buf);
    geom.computeVertexNormals();
    object = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({ color: 0x6366f1, roughness: 0.45, metalness: 0.15 })
    );
  } else {
    throw new Error(`Unsupported 3D format: .${ext}`);
  }

  let vertices = 0;
  let triangles = 0;
  object.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      const g = mesh.geometry;
      if (g) {
        const pos = g.getAttribute('position');
        if (pos) vertices += pos.count;
        triangles += g.index ? g.index.count / 3 : (pos ? pos.count / 3 : 0);
        if (!mesh.material) {
          mesh.material = new THREE.MeshStandardMaterial({ color: 0x6366f1 });
        }
      }
    }
  });

  return { object, vertices, triangles: Math.round(triangles) };
}

function projectSilhouetteSvg(object: THREE.Object3D): string {
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = 220 / maxDim;

  const polygons: string[] = [];
  let count = 0;
  const maxFaces = 1800;

  object.traverse((child) => {
    if (count >= maxFaces) return;
    if ((child as THREE.Mesh).isMesh) {
      const geom = (child as THREE.Mesh).geometry;
      const pos = geom.getAttribute('position');
      if (!pos) return;
      const idx = geom.index;
      const faceTotal = idx ? idx.count / 3 : pos.count / 3;
      const step = Math.max(1, Math.floor(faceTotal / maxFaces));

      for (let f = 0; f < faceTotal && count < maxFaces; f += step) {
        const i0 = idx ? idx.getX(f * 3) : f * 3;
        const i1 = idx ? idx.getX(f * 3 + 1) : f * 3 + 1;
        const i2 = idx ? idx.getX(f * 3 + 2) : f * 3 + 2;

        const pts = [i0, i1, i2].map((i) => {
          const x = (pos.getX(i) - center.x) * scale + 150;
          const y = 150 - (pos.getY(i) - center.y) * scale;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        polygons.push(`<polygon points="${pts.join(' ')}" />`);
        count++;
      }
    }
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
  <rect width="300" height="300" rx="24" fill="#EEF2FF"/>
  <g fill="#6366F1" fill-opacity="0.85" stroke="#4F46E5" stroke-width="0.4">
    ${polygons.join('\n    ')}
  </g>
</svg>`;
}

export async function renderTurntablePng(object: THREE.Object3D): Promise<Blob> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(512, 512);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#EEF2FF');
  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const dir = new THREE.DirectionalLight(0xffffff, 1.4);
  dir.position.set(5, 8, 6);
  scene.add(dir);

  const clone = object.clone();
  const box = new THREE.Box3().setFromObject(clone);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  clone.position.sub(center);
  scene.add(clone);

  const dist = Math.max(size.x, size.y, size.z, 1) * 1.9;
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, dist * 20);
  camera.position.set(dist * 0.8, dist * 0.65, dist);
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);

  const blob = await new Promise<Blob>((res) =>
    renderer.domElement.toBlob((b) => res(b!), 'image/png')
  );
  renderer.dispose();
  return blob;
}

export async function convert3dModel(
  blob: Blob,
  fileName: string,
  target: Model3dFormat,
  onProgress?: (pct: number, label: string) => void
): Promise<Blob> {
  onProgress?.(20, 'Loading 3D mesh...');
  const { object } = await parse3dModel(blob, fileName);

  onProgress?.(65, `Exporting ${target.toUpperCase()}...`);
  if (target === 'svg') {
    const svg = projectSilhouetteSvg(object);
    onProgress?.(100, 'Done');
    return new Blob([svg], { type: 'image/svg+xml' });
  }
  if (target === 'png') {
    const png = await renderTurntablePng(object);
    onProgress?.(100, 'Done');
    return png;
  }
  if (target === 'obj') {
    const text = new OBJExporter().parse(object);
    onProgress?.(100, 'Done');
    return new Blob([text], { type: 'text/plain' });
  }
  if (target === 'stl') {
    const buf = new STLExporter().parse(object, { binary: true }) as DataView;
    onProgress?.(100, 'Done');
    return new Blob([buf.buffer as ArrayBuffer], { type: 'model/stl' });
  }
  if (target === 'ply') {
    const result = await new Promise<ArrayBuffer | string>((res) =>
      new PLYExporter().parse(object, (out) => res(out), { binary: false })
    );
    onProgress?.(100, 'Done');
    return new Blob([result], { type: 'application/octet-stream' });
  }

  // GLB or GLTF
  const binary = target === 'glb';
  const exported = await new Promise<ArrayBuffer | Record<string, unknown>>((res, rej) =>
    new GLTFExporter().parse(object, res, rej, { binary })
  );
  onProgress?.(100, 'Done');
  if (exported instanceof ArrayBuffer) {
    return new Blob([exported], { type: 'model/gltf-binary' });
  }
  return new Blob([JSON.stringify(exported, null, 2)], { type: 'model/gltf+json' });
}
