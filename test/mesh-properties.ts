import { readFileSync } from "node:fs";
import type { NameplateMesh } from "../src/nameplate.js";

export const cinzel = (): ArrayBuffer => {
  const bytes = readFileSync(new URL("../fonts/cinzel/Cinzel.ttf", import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

export const vertices = (mesh: NameplateMesh): [number, number, number][] => {
  const out: [number, number, number][] = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    out.push([mesh.positions[i]!, mesh.positions[i + 1]!, mesh.positions[i + 2]!]);
  }
  return out;
};

/** Angular extent around the base axis, in degrees, for a plate centred on +x. */
export const angularExtent = (mesh: NameplateMesh): number => {
  const angles = vertices(mesh).map(([x, y]) => Math.atan2(y, x));
  return ((Math.max(...angles) - Math.min(...angles)) * 180) / Math.PI;
};

/**
 * Each vertex in rim coordinates for a base with the given dimensions:
 * `out` is the signed distance outward from the rim's cone, `up` the distance up the slope from the bottom edge.
 */
export const rimCoordinates = (
  mesh: NameplateMesh,
  base: { bottomDiameter: number; topDiameter: number; height: number },
) => {
  const bottomRadius = base.bottomDiameter / 2;
  const inset = (base.bottomDiameter - base.topDiameter) / 2;
  const slant = Math.hypot(inset, base.height);
  return vertices(mesh).map(([x, y, z]) => {
    const r = Math.hypot(x, y);
    return {
      out: ((r - bottomRadius) * base.height + z * inset) / slant,
      up: ((bottomRadius - r) * inset + z * base.height) / slant,
    };
  });
};

/** The rim of a base as a surface: signed distance outward from it, and its outward unit normal, at a point. */
export type RimSurface = (x: number, y: number, z: number) => { out: number; outward: [number, number, number] };

/** A round base's rim: a cone frustum around the z axis. */
export const roundRim = (base: { bottomDiameter: number; topDiameter: number; height: number }): RimSurface => {
  const bottomRadius = base.bottomDiameter / 2;
  const inset = (base.bottomDiameter - base.topDiameter) / 2;
  const slant = Math.hypot(inset, base.height);
  return (x, y, z) => {
    const r = Math.hypot(x, y);
    const angle = Math.atan2(y, x);
    return {
      out: ((r - bottomRadius) * base.height + z * inset) / slant,
      // Horizontal part height/slant, vertical part inset/slant.
      outward: [(Math.cos(angle) * base.height) / slant, (Math.sin(angle) * base.height) / slant, inset / slant],
    };
  };
};

/**
 * An oval base's rim, lying with its long axis along y: at each height, an ellipse inset evenly from the bottom
 * one. Distances are first-order, which is exact on the surface and accurate to a few hundredths of a millimetre
 * within a millimetre or so of it.
 */
export const ovalRim = (base: {
  bottomDiameter: number;
  topDiameter: number;
  bottomWidth: number;
  height: number;
}): RimSurface => {
  const inset = (base.bottomDiameter - base.topDiameter) / 2;
  const slant = Math.hypot(inset, base.height);
  const [sin, cos] = [base.height / slant, inset / slant];
  return (x, y, z) => {
    const short = base.bottomWidth / 2 - (z / base.height) * inset;
    const long = base.bottomDiameter / 2 - (z / base.height) * inset;
    const ratio = Math.hypot(x / short, y / long);
    const [gradX, gradY] = [x / short ** 2, y / long ** 2];
    const gradient = Math.hypot(gradX, gradY) / ratio;
    const horizontal = Math.hypot(gradX, gradY);
    return {
      out: ((ratio - 1) / gradient) * sin,
      outward: [(gradX / horizontal) * sin, (gradY / horizontal) * sin, cos],
    };
  };
};

/**
 * Outward distance from the rim of every vertex on the back face: the triangles facing into the base,
 * i.e. whose normal points against the rim's outward normal.
 */
export const backFaceDistancesOn = (mesh: NameplateMesh, rim: RimSurface): number[] =>
  backFaceVertices(mesh, rim).map(([x, y, z]) => rim(x, y, z).out);

/** Every vertex of every triangle on the back face, as often as it's used. */
export const backFaceVertices = (mesh: NameplateMesh, rim: RimSurface): [number, number, number][] => {
  const verts = vertices(mesh);
  const t = mesh.triangles;
  const found: [number, number, number][] = [];
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [verts[t[i]!]!, verts[t[i + 1]!]!, verts[t[i + 2]!]!];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const { outward } = rim((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3);
    const facing = (n[0]! * outward[0] + n[1]! * outward[1] + n[2]! * outward[2]) / Math.hypot(n[0]!, n[1]!, n[2]!);
    if (facing < -0.99) found.push(a, b, c);
  }
  return found;
};

export const backFaceDistances = (
  mesh: NameplateMesh,
  base: { bottomDiameter: number; topDiameter: number; height: number },
): number[] => backFaceDistancesOn(mesh, roundRim(base));

// Every directed edge must appear exactly once, and its reverse exactly once.
export const isWatertight = (mesh: NameplateMesh): boolean => {
  const directed = new Map<string, number>();
  const t = mesh.triangles;
  for (let i = 0; i < t.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const key = `${t[i + k]}>${t[i + ((k + 1) % 3)]}`;
      directed.set(key, (directed.get(key) ?? 0) + 1);
    }
  }
  for (const [key, count] of directed) {
    const [a, b] = key.split(">");
    if (count !== 1 || directed.get(`${b}>${a}`) !== 1) return false;
  }
  return directed.size > 0;
};

export const componentCount = (mesh: NameplateMesh): number => {
  const parent = Array.from({ length: mesh.positions.length / 3 }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const t = mesh.triangles;
  for (let i = 0; i < t.length; i += 3) {
    parent[find(t[i]!)] = find(t[i + 1]!);
    parent[find(t[i + 1]!)] = find(t[i + 2]!);
  }
  const used = new Set<number>();
  for (const v of t) used.add(find(v));
  return used.size;
};
