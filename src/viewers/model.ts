import { tr } from "../i18n";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { ColladaLoader } from "three/examples/jsm/loaders/ColladaLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { extension } from "../kinds";
import { formatInt, formatSize, h } from "../ui";
import { MB, type Viewer } from "../viewer";

interface Loaded {
  object: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

async function parse(ext: string, bytes: Uint8Array<ArrayBuffer>): Promise<Loaded> {
  const text = () => new TextDecoder().decode(bytes);
  const plain = (geometry: THREE.BufferGeometry): Loaded => {
    if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
    const vertexColors = geometry.hasAttribute("color");
    const color = vertexColors ? 0xffffff : 0x9aa7b8;
    // PLY без граней — облако точек.
    const points = ext === "ply" && !geometry.index;
    const object = points
      ? new THREE.Points(geometry, new THREE.PointsMaterial({ color, vertexColors, size: 2, sizeAttenuation: false }))
      : new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, vertexColors, side: THREE.DoubleSide }));
    return { object, clips: [] };
  };
  switch (ext) {
    case "glb":
    case "gltf": {
      const gltf = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(bytes.buffer, "")
        .catch((e: unknown) => {
          const reason = String(e);
          if (reason.includes("DRACO")) throw new Error(tr("Модель сжата Draco: его декодеру нужны воркеры, а IDE их плагинам не даёт.", "The model uses Draco compression; its decoder needs workers, which the IDE does not allow in plugins."));
          if (ext === "gltf") throw new Error(tr("Похоже, .gltf ссылается на соседние файлы (.bin), а плагину доступен только открытый файл. Откройте .glb.", "This .gltf seems to refer to other files (.bin), but the plugin can read only the open file. Use a .glb."));
          throw e;
        });
      return { object: gltf.scene, clips: gltf.animations };
    }
    case "fbx": {
      const object = new FBXLoader().parse(bytes.buffer, "");
      return { object, clips: object.animations };
    }
    case "dae": {
      const dae = new ColladaLoader().parse(text(), "");
      if (!dae) throw new Error(tr("Файл повреждён.", "The file is damaged."));
      return { object: dae.scene, clips: dae.scene.animations };
    }
    case "obj":
      return { object: new OBJLoader().parse(text()), clips: [] };
    case "stl":
      return plain(new STLLoader().parse(bytes.buffer));
    default:
      return plain(new PLYLoader().parse(bytes.buffer));
  }
}

const model: Viewer = async (ctx) => {
  const { root, signal, src } = ctx;
  const { object, clips } = await parse(extension(src.name), await ctx.load(60 * MB, 400 * MB));
  signal.throwIfAborted();
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) throw new Error(tr("В файле нет геометрии.", "The file has no geometry."));
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = size.length() / 2 || 1;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, radius / 1000, radius * 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  const light = new THREE.DirectionalLight(0xffffff, 2);
  light.position.set(1, 2, 3);
  camera.add(light);
  const grid = new THREE.GridHelper(radius * 4, 20, 0x888888, 0x888888);
  grid.position.set(center.x, box.min.y, center.z);
  (grid.material as THREE.Material).opacity = 0.3;
  (grid.material as THREE.Material).transparent = true;
  scene.add(object, grid, camera, new THREE.HemisphereLight(0xffffff, 0x667788, 2));

  let triangles = 0;
  const materials = new Set<THREE.Material>();
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.getAttribute("position")?.count ?? 0) / 3;
    for (const m of [mesh.material].flat()) materials.add(m);
  });

  const render = () => renderer.render(scene, camera);
  const fit = () => {
    controls.target.copy(center);
    camera.position.copy(center).add(new THREE.Vector3(0.6, 0.45, 1).normalize().multiplyScalar(radius * 2.8));
    controls.update();
    render();
  };
  controls.addEventListener("change", render);

  const mixer = new THREE.AnimationMixer(object);
  const clock = new THREE.Clock();
  // Кадры рисуются постоянно, только пока играет анимация.
  const play = (clip: THREE.AnimationClip | undefined) => {
    mixer.stopAllAction();
    renderer.setAnimationLoop(null);
    if (clip) {
      mixer.clipAction(clip).play();
      clock.getDelta();
      renderer.setAnimationLoop(() => {
        mixer.update(clock.getDelta());
        render();
      });
    } else render();
  };
  const bar = h("div", { className: "bar" }, h("button", { textContent: tr("Вписать", "Fit"), onclick: fit }));
  const toggle = (text: string, on: boolean, set: (on: boolean) => void) => {
    const b = h("button", {
      textContent: text,
      className: on ? "on" : "",
      onclick: () => {
        set(b.classList.toggle("on"));
        render();
      },
    });
    bar.append(b);
  };
  toggle(tr("Каркас", "Wireframe"), false, (on) => materials.forEach((m) => "wireframe" in m && (m.wireframe = on)));
  toggle(tr("Сетка", "Grid"), true, (on) => (grid.visible = on));
  if (clips.length) {
    const select = h("select", { onchange: () => play(clips[Number(select.value)]) });
    select.append(h("option", { value: "-1", textContent: tr("Без анимации", "No animation") }));
    clips.forEach((c, i) => select.append(h("option", { value: String(i), textContent: c.name || tr(`Анимация ${i + 1}`, `Animation ${i + 1}`) })));
    bar.append(select);
  }
  const host = h("div", { className: "three" }, renderer.domElement);
  root.append(bar, host);
  const observer = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: hh } = host;
    if (!w || !hh) return;
    renderer.setPixelRatio(devicePixelRatio);
    renderer.setSize(w, hh);
    camera.aspect = w / hh;
    camera.updateProjectionMatrix();
    render();
  });
  observer.observe(host);
  signal.addEventListener("abort", () => {
    observer.disconnect();
    renderer.setAnimationLoop(null);
    controls.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  });
  fit();
  // Текстуры FBX и DAE догружаются после разбора.
  setTimeout(() => !signal.aborted && render(), 500);
  const dims = [size.x, size.y, size.z].map((v) => Number(v.toPrecision(4))).join(" × ");
  ctx.status(tr(`Треугольников: ${formatInt(Math.round(triangles))} · габариты ${dims} · ${formatSize(src.size)}`, `Triangles: ${formatInt(Math.round(triangles))} · dimensions ${dims} · ${formatSize(src.size)}`));
};
export default model;
