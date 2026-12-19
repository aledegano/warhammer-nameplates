import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { BASE_HEIGHT, RIM_INSET, type BaseProfile, type CentreOn, type NameplateMesh } from "../../src/nameplate";

// Painted look: a stone-grey strip with gold raised letters.
const PLATE_COLOUR = 0x828b8f;
const LETTER_COLOUR = 0xdecdaa;
const BASE_COLOUR = 0x464a50;
const BASE_SEGMENTS = 160;

interface Props {
  mesh: NameplateMesh | undefined;
  base: BaseProfile;
  /** Which axis of an oval base the plate is centred on, so the base can be turned to meet it. */
  centreOn: CentreOn;
  /** Which base preset is chosen; picking another one resets the view to fit it. */
  preset: string;
}

/**
 * A stand-in base standing on z with its bottom face at z = 0: a frustum whose top is inset evenly from its
 * bottom, with an elliptical outline for an oval base. The plate sits on +x, so an oval lies with the axis the
 * plate is centred on along x, as the core builds it.
 */
function frustumGeometry({ bottomDiameter, bottomWidth = bottomDiameter }: BaseProfile, centreOn: CentreOn) {
  const [alongX, alongY] = centreOn === "long-axis" ? [bottomDiameter, bottomWidth] : [bottomWidth, bottomDiameter];
  const [positions, index]: [number[], number[]] = [[], []];
  const ring = (z: number, shrink: number) => {
    for (let i = 0; i < BASE_SEGMENTS; i++) {
      const angle = (i / BASE_SEGMENTS) * 2 * Math.PI;
      positions.push((alongX / 2 - shrink) * Math.cos(angle), (alongY / 2 - shrink) * Math.sin(angle), z);
    }
  };
  // Own vertices for the side and each cap, so the side shades smoothly and the edges stay crisp.
  ring(0, 0);
  ring(BASE_HEIGHT, RIM_INSET);
  for (let i = 0; i < BASE_SEGMENTS; i++) {
    const next = (i + 1) % BASE_SEGMENTS;
    index.push(i, next, BASE_SEGMENTS + next, i, BASE_SEGMENTS + next, BASE_SEGMENTS + i);
  }
  const cap = (z: number, shrink: number, facesUp: boolean) => {
    const first = positions.length / 3;
    ring(z, shrink);
    positions.push(0, 0, z);
    for (let i = 0; i < BASE_SEGMENTS; i++) {
      const [a, b] = [first + i, first + ((i + 1) % BASE_SEGMENTS)];
      index.push(first + BASE_SEGMENTS, ...(facesUp ? [a, b] : [b, a]));
    }
  };
  cap(BASE_HEIGHT, RIM_INSET, true);
  cap(0, 0, false);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The nameplate on a stand-in base, seen from the plate's side (+x) and slightly above. Base axis is +z. */
export function Preview({ mesh, base, centreOn, preset }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const scene = useRef<{ plate: THREE.Mesh; base: THREE.Mesh; frame: (diameter: number) => void }>(undefined);

  useEffect(() => {
    const element = container.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    element.appendChild(renderer.domElement);

    const world = new THREE.Scene();
    world.background = new THREE.Color(0xf2f0eb);
    world.add(new THREE.HemisphereLight(0xffffff, 0x80786c, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(40, 25, 60);
    world.add(sun);

    const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);
    camera.up.set(0, 0, 1);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    // Material 0 paints the strip, material 1 the letters; the geometry's groups say which triangles are which.
    const plate = new THREE.Mesh(new THREE.BufferGeometry(), [
      new THREE.MeshStandardMaterial({ color: PLATE_COLOUR, flatShading: true, roughness: 0.85 }),
      new THREE.MeshStandardMaterial({ color: LETTER_COLOUR, flatShading: true, roughness: 0.45, metalness: 0.3 }),
    ]);
    const baseMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: BASE_COLOUR, roughness: 0.8 }),
    );
    world.add(plate, baseMesh);

    // Points the camera at the plate's side from a distance that fits the base, stepping back in narrow views.
    const frame = (diameter: number) => {
      const distance = diameter * Math.max(1, 1.3 / camera.aspect);
      camera.position.set(distance * 1.9, 0, distance * 0.9);
      controls.target.set(0, 0, 1.5);
      controls.update();
    };

    const resize = () => {
      const { clientWidth, clientHeight } = element;
      renderer.setSize(clientWidth, clientHeight);
      camera.aspect = clientWidth / Math.max(clientHeight, 1);
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();

    renderer.setAnimationLoop(() => {
      controls.update();
      renderer.render(world, camera);
    });
    scene.current = { plate, base: baseMesh, frame };

    return () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      renderer.dispose();
      plate.geometry.dispose();
      (plate.material as THREE.Material[]).forEach((material) => material.dispose());
      baseMesh.geometry.dispose();
      element.removeChild(renderer.domElement);
      scene.current = undefined;
    };
  }, []);

  useEffect(() => {
    const plate = scene.current?.plate;
    if (!plate) return;
    plate.visible = !!mesh;
    if (!mesh) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
    // Strip triangles first, then the letters', so each part is one draw group.
    const stripCount = mesh.letters.length - mesh.letters.reduce((sum, isLetter) => sum + isLetter, 0);
    const index = new Uint32Array(mesh.triangles.length);
    let [nextStrip, nextLetter] = [0, stripCount];
    mesh.letters.forEach((isLetter, t) => {
      const slot = isLetter ? nextLetter++ : nextStrip++;
      index.set(mesh.triangles.subarray(t * 3, t * 3 + 3), slot * 3);
    });
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.addGroup(0, stripCount * 3, 0);
    geometry.addGroup(stripCount * 3, Infinity, 1);
    plate.geometry.dispose();
    plate.geometry = geometry;
  }, [mesh]);

  useEffect(() => {
    const current = scene.current;
    // An impossible profile is refused by the core; keep showing the last drawable base.
    if (!current || !(base.bottomDiameter > 2 * RIM_INSET && (base.bottomWidth ?? base.bottomDiameter) > 2 * RIM_INSET)) {
      return;
    }
    const geometry = frustumGeometry(base, centreOn);
    current.base.geometry.dispose();
    current.base.geometry = geometry;
  }, [base.bottomDiameter, base.bottomWidth, centreOn]);

  // Frame on the first drawable base and again whenever another preset is picked; other settings changes, measured
  // dimensions included, keep the reader's orbit and zoom.
  const diameter = useRef(0);
  if (base.bottomDiameter > 0) diameter.current = base.bottomDiameter;
  const framedFor = useRef<string>(undefined);
  useEffect(() => {
    if (framedFor.current === preset || !scene.current || !(diameter.current > 0)) return;
    scene.current.frame(diameter.current);
    framedFor.current = preset;
  });

  return (
    <div className="viewport" ref={container}>
      <button type="button" className="secondary reset-view" onClick={() => scene.current?.frame(diameter.current)}>
        Reset view
      </button>
    </div>
  );
}
