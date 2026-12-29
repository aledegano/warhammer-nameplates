import Module, { type CrossSection, type ManifoldToplevel, type SimplePolygon } from "manifold-3d";
import { parse, type Font, type PathCommand } from "opentype.js/dist/opentype.mjs";


/** Every base is this tall, in mm, whatever its size or outline. */
export const BASE_HEIGHT = 4;
/**
 * How far in, in mm, the rim brings the top face's edge from the bottom face's, on every side of every base: the
 * top is 3 mm across less than the bottom, along both axes of an oval base.
 */
export const RIM_INSET = 1.5;
/** The largest base, in mm across the bottom (an oval's long axis), that a nameplate is made for. */
export const MAX_BOTTOM_DIAMETER = 200;

/**
 * Shape of a base, in mm, given by its bottom face: the rim rises BASE_HEIGHT from it and comes in RIM_INSET all
 * round. An oval base is described by its long axis, as the diameter, plus the length of its short axis.
 */
export interface BaseProfile {
  /** Across the bottom face; for an oval base, along its long axis. */
  bottomDiameter: number;
  /** Along the short axis of an oval base's bottom face. Absent for a round base. */
  bottomWidth?: number;
}

/**
 * Every preset's id, smallest round base first and oval bases last. List presets from here rather than with
 * Object.keys(BASE_PRESETS), which puts integer-like keys such as "25" before "28.5" whatever order they were written in.
 */
export const PRESET_IDS = [
  "25", "28.5", "32", "40", "50", "60", "80", "90", "100", "130", "160",
  "75x42", "90x52", "120x92", "150x95", "170x109",
] as const;

export type PresetId = (typeof PRESET_IDS)[number];

/** Standard bases: a round one is named by its diameter, an oval one by its axes. */
export const BASE_PRESETS: Record<PresetId, BaseProfile> = {
  "25": { bottomDiameter: 25 },
  "28.5": { bottomDiameter: 28.5 },
  "32": { bottomDiameter: 32 },
  "40": { bottomDiameter: 40 },
  "50": { bottomDiameter: 50 },
  "60": { bottomDiameter: 60 },
  "80": { bottomDiameter: 80 },
  "90": { bottomDiameter: 90 },
  "100": { bottomDiameter: 100 },
  "130": { bottomDiameter: 130 },
  "160": { bottomDiameter: 160 },
  "75x42": { bottomDiameter: 75, bottomWidth: 42 },
  "90x52": { bottomDiameter: 90, bottomWidth: 52 },
  "120x92": { bottomDiameter: 120, bottomWidth: 92 },
  "150x95": { bottomDiameter: 150, bottomWidth: 95 },
  "170x109": { bottomDiameter: 170, bottomWidth: 109 },
};

export interface NameplateSizes {
  /** Height of the strip, measured along the rim's slope. */
  stripHeight: number;
  /** Height of the capital letters, measured along the rim's slope. */
  capHeight: number;
  /** Thickness of the strip the letters stand on. */
  backing: number;
  /** How far the letters stand out from the backing. */
  relief: number;
  /** Clear space between the text and each end of the strip, along the rim. */
  endPadding: number;
}

export const DEFAULT_SIZES: NameplateSizes = {
  stripHeight: 3.2,
  capHeight: 2.0,
  backing: 0.8,
  relief: 0.4,
  endPadding: 2.0,
};

/**
 * Which axis of an oval base the plate is centred on, where that axis meets the rim: the short axis puts it in the
 * middle of a long side, the long axis on one of the ends. A round base has no such choice and ignores it.
 */
export type CentreOn = "short-axis" | "long-axis";

export const CENTRE_ON: readonly CentreOn[] = ["short-axis", "long-axis"];

export interface NameplateRequest {
  name: string;
  /** A preset, a measured profile, or a preset with some dimensions overridden. */
  base: { preset?: PresetId } & Partial<BaseProfile>;
  /** Where on an oval base the plate goes; the middle of a long side unless given. */
  centreOn?: CentreOn;
  /** TTF/OTF font file contents. */
  font: ArrayBuffer;
  sizes?: Partial<NameplateSizes>;
}

/**
 * Triangle mesh in mm: base axis is +z, base bottom face at z = 0, plate centred on +x. An oval base lies with the
 * axis the plate is centred on along x: its long axis along y for a plate in the middle of a long side, and along
 * x for a plate on an end.
 */
export interface NameplateMesh {
  positions: Float32Array;
  triangles: Uint32Array;
  /** One entry per triangle: 1 where it belongs to the raised letters (tops and sides), 0 on the strip. */
  letters: Uint8Array;
}

export interface NameplateError {
  kind:
    | "arc-too-large"
    | "invalid-base-profile"
    | "invalid-sizes"
    | "strip-taller-than-rim"
    | "font-unreadable"
    | "missing-glyph";
  message: string;
}

export const MAX_ARC_DEGREES = 180;

export interface NameplateReport extends NameplateSizes {
  /** How far around the rim the plate reaches, in degrees: its share of the rim's centreline, out of 360. */
  arcDegrees: number;
  /** Plate length along the strip's centreline, in mm. */
  length: number;
}

export type NameplateResult =
  | { ok: true; mesh: NameplateMesh; report: NameplateReport }
  | { ok: false; error: NameplateError };

// Mesh edge length used before bending, so flat faces follow the rim's curve closely.
const BEND_EDGE_LENGTH = 0.4;
// Letters are sunk slightly into the backing so the union has no coplanar faces.
const RELIEF_OVERLAP = 0.05;
const CURVE_SEGMENTS = 8;
// Segments per full circle for the rounded ends; the default is visibly faceted at this size.
const END_SEGMENTS = 48;
// Steps in the table of arc length around an oval rim's first quadrant.
const ELLIPSE_STEPS = 4096;

let manifold: Promise<ManifoldToplevel> | undefined;
const loadManifold = (): Promise<ManifoldToplevel> =>
  (manifold ??= Module().then((wasm) => {
    wasm.setup();
    return wasm;
  }));

export async function generateNameplate(request: NameplateRequest): Promise<NameplateResult> {
  const wasm = await loadManifold();
  const problem = checkDimensions(request.base, request.sizes);
  if (problem) return { ok: false, error: problem };
  const sizes = { ...DEFAULT_SIZES, ...request.sizes };
  const profile = resolveProfile(request.base) as BaseProfile;
  const rim = rimGeometry(profile, request.centreOn ?? "short-axis");
  if (sizes.stripHeight > rim.slant) {
    return failure(
      "strip-taller-than-rim",
      `A ${sizes.stripHeight} mm strip doesn't fit on a rim whose slope is ${rim.slant.toFixed(2)} mm.`,
    );
  }
  const font = readFont(request.font);
  if (!font) return failure("font-unreadable", "The font file couldn't be read as a TTF or OTF font.");
  const text = request.name.toUpperCase();
  const missing = [...new Set(text)].filter((c) => c.trim() && font.charToGlyphIndex(c) === 0);
  if (missing.length) {
    return failure("missing-glyph", `The font has no glyph for: ${missing.join(" ")}`);
  }

  const layout = layoutText(font, text, sizes.capHeight);
  // The rounded ends are semicircles, so a plate is never shorter than it is tall.
  const length = Math.max(layout.width + 2 * sizes.endPadding, sizes.stripHeight);
  const arcDegrees = (length / rim.centreline.perimeter) * 360;
  if (arcDegrees > MAX_ARC_DEGREES) {
    return failure(
      "arc-too-large",
      `"${request.name}" needs ${Math.round(arcDegrees)}° of rim but a nameplate may reach at most ` +
        `${MAX_ARC_DEGREES}°. ${arcAdvice(sizes, layout.width, rim.centreline.perimeter)}`,
    );
  }

  const { plate: flat, lettersID } = flatPlate(wasm, layout.contours, length, sizes);
  const bent = flat.refineToLength(BEND_EDGE_LENGTH).warp((vert) => {
    const [u, v, w] = vert;
    // Rim is traced by the centreline at mid-slope; going up the slope moves inwards along its normal.
    const inwards = v * rim.cos - w * rim.sin;
    const [x, y, normalX, normalY] = rim.centreline.at(u);
    vert[0] = x - normalX * inwards;
    vert[1] = y - normalY * inwards;
    vert[2] = (rim.slant / 2 + v) * rim.sin + w * rim.cos;
  });

  const mesh = bent.getMesh();
  const positions = new Float32Array(mesh.numVert * 3);
  for (let i = 0; i < mesh.numVert; i++) {
    positions.set(mesh.vertProperties.subarray(i * mesh.numProp, i * mesh.numProp + 3), i * 3);
  }
  // Triangles come in runs, one per original solid they were cut from; the letters' runs carry their ID.
  const letters = new Uint8Array(mesh.numTri);
  const runIndex = mesh.runIndex!;
  mesh.runOriginalID!.forEach((id, run) => {
    if (id === lettersID) letters.fill(1, runIndex[run]! / 3, runIndex[run + 1]! / 3);
  });
  return {
    ok: true,
    mesh: { positions, triangles: new Uint32Array(mesh.triVerts), letters },
    report: { ...sizes, arcDegrees, length },
  };
}

const failure = (kind: NameplateError["kind"], message: string): NameplateResult => ({
  ok: false,
  error: { kind, message },
});

/**
 * Why the core would refuse these dimensions outright, as an invalid base profile or invalid sizes, without
 * building anything. Undefined when they're usable; the plate may still be refused for other reasons.
 */
export function checkDimensions(
  base: NameplateRequest["base"],
  sizes: Partial<NameplateSizes> = {},
): NameplateError | undefined {
  const profile = resolveProfile(base);
  if (typeof profile === "string") {
    return { kind: "invalid-base-profile", message: `Invalid base profile: ${profile}.` };
  }
  const sizeProblem = checkSizes({ ...DEFAULT_SIZES, ...sizes });
  if (sizeProblem) return { kind: "invalid-sizes", message: `Invalid sizes: ${sizeProblem}.` };
  return undefined;
}

/** The preset's profile with any measured dimensions applied, or why it isn't a usable base. */
function resolveProfile({ preset, ...overrides }: NameplateRequest["base"]): BaseProfile | string {
  const { bottomDiameter, bottomWidth } = { ...(preset ? BASE_PRESETS[preset] : {}), ...overrides };
  if (bottomDiameter === undefined) return "give a preset or a bottom diameter";
  if (!(bottomDiameter > 0 && (bottomWidth === undefined || bottomWidth > 0))) return "dimensions must be positive";
  if (Math.max(bottomDiameter, bottomWidth ?? 0) > MAX_BOTTOM_DIAMETER) {
    return `it doesn't make sense for a base to be larger than ${MAX_BOTTOM_DIAMETER} mm across`;
  }
  if (bottomDiameter <= 2 * RIM_INSET) return `the rim's slope leaves no top face on a ${bottomDiameter} mm base`;
  if (bottomWidth === undefined) return { bottomDiameter };
  if (bottomWidth > bottomDiameter) {
    return "the bottom width must not exceed the bottom diameter, which is the long axis of an oval base";
  }
  if (bottomWidth <= 2 * RIM_INSET) return "the rim's slope leaves no top face on the short axis";
  return { bottomDiameter, bottomWidth };
}

function checkSizes(sizes: NameplateSizes): string | undefined {
  const { stripHeight, capHeight, backing, relief, endPadding } = sizes;
  if (!(stripHeight > 0 && capHeight > 0 && backing > 0 && relief > 0)) {
    return "strip height, cap height, backing and relief must be positive";
  }
  if (!(endPadding >= 0)) return "end padding can't be negative";
  if (capHeight > stripHeight) return "the cap height must not exceed the strip height";
  return undefined;
}

/**
 * How to bring an over-long plate within the arc limit: the largest cap height whose text, scaled down
 * proportionally, fits, or less end padding when the padding alone leaves too little room.
 */
function arcAdvice(sizes: NameplateSizes, textWidth: number, perimeter: number): string {
  const maxLength = (MAX_ARC_DEGREES / 360) * perimeter;
  const roomForText = maxLength - 2 * sizes.endPadding;
  const capHeight = (sizes.capHeight * roomForText) / textWidth;
  if (capHeight < 0.5) {
    const padding = (maxLength - textWidth) / 2;
    return padding > 0
      ? `Reduce the end padding below ${padding.toFixed(2)} mm or shorten the name.`
      : "Reduce the end padding and cap height, or shorten the name.";
  }
  return `Try a cap height of ${capHeight.toFixed(2)} mm or less.`;
}

function readFont(bytes: ArrayBuffer): Font | undefined {
  try {
    return parse(bytes);
  } catch {
    return undefined;
  }
}

/**
 * The rim as a frustum, parametrised by s, the distance up the slope from the bottom edge. sin and cos are of the
 * slope angle measured from the horizontal. The centreline is the rim's outline halfway up the slope: a circle
 * for a round base, an ellipse for an oval one.
 */
function rimGeometry(profile: BaseProfile, centreOn: CentreOn) {
  const slant = Math.hypot(RIM_INSET, BASE_HEIGHT);
  const sin = BASE_HEIGHT / slant;
  const cos = RIM_INSET / slant;
  const halfway = (slant / 2) * cos;
  // The ellipse's semi-axes: p along x, q along y. The plate sits on +x, the end of the axis it is centred on.
  const short = (profile.bottomWidth ?? profile.bottomDiameter) / 2 - halfway;
  const long = profile.bottomDiameter / 2 - halfway;
  const [p, q] = centreOn === "long-axis" ? [long, short] : [short, long];
  return { slant, sin, cos, centreline: ellipseCentreline(p, q) };
}

/**
 * A closed curve (p cos t, q sin t) in the xy plane, measured by arc length u from its +x vertex, the middle of the
 * plate. `at` gives the point and the outward unit normal there, [x, y, normalX, normalY], for a u within a quarter
 * of the perimeter either way.
 */
function ellipseCentreline(p: number, q: number) {
  if (p === q) {
    return {
      perimeter: 2 * Math.PI * p,
      at(u: number): [number, number, number, number] {
        const [cos, sin] = [Math.cos(u / p), Math.sin(u / p)];
        return [p * cos, p * sin, cos, sin];
      },
    };
  }
  // Arc length has no closed form here: tabulate it over the first quadrant and invert by interpolation.
  const step = Math.PI / 2 / ELLIPSE_STEPS;
  const speed = (t: number) => Math.hypot(p * Math.sin(t), q * Math.cos(t));
  const lengthTo = new Float64Array(ELLIPSE_STEPS + 1);
  for (let i = 1; i <= ELLIPSE_STEPS; i++) {
    lengthTo[i] = lengthTo[i - 1]! + ((speed((i - 1) * step) + speed(i * step)) / 2) * step;
  }
  const quarter = lengthTo[ELLIPSE_STEPS]!;
  return {
    perimeter: 4 * quarter,
    at(u: number): [number, number, number, number] {
      const along = Math.abs(u);
      if (along > quarter * (1 + 1e-9)) throw new RangeError("the plate reaches past a quarter of the rim");
      let [low, high] = [0, ELLIPSE_STEPS];
      while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (lengthTo[mid]! <= along) low = mid;
        else high = mid;
      }
      const t = Math.sign(u) * (low + (along - lengthTo[low]!) / (lengthTo[low + 1]! - lengthTo[low]!)) * step;
      const [cos, sin] = [Math.cos(t), Math.sin(t)];
      const normal = Math.hypot(q * cos, p * sin);
      return [p * cos, q * sin, (q * cos) / normal, (p * sin) / normal];
    },
  };
}

/**
 * Glyph outlines in plate coordinates: u along the rim (text centred on u = 0, reading towards +u),
 * v up the slope (cap height centred on v = 0).
 */
function layoutText(font: Font, text: string, capHeight: number) {
  const capUnits = font.tables.os2?.sCapHeight || font.charToGlyph("H").getBoundingBox().y2;
  const fontSize = (capHeight * font.unitsPerEm) / capUnits;
  const width = font.getAdvanceWidth(text, fontSize);
  const toPlate = (x: number, y: number): [number, number] => [x - width / 2, -y - capHeight / 2];
  return { width, contours: flattenPath(font.getPath(text, 0, 0, fontSize).commands, toPlate) };
}

function flattenPath(
  commands: PathCommand[],
  toPlate: (x: number, y: number) => [number, number],
): SimplePolygon[] {
  const contours: SimplePolygon[] = [];
  let contour: [number, number][] = [];
  let x = 0;
  let y = 0;
  const close = () => {
    const first = contour[0];
    const last = contour[contour.length - 1];
    if (first && last && first[0] === last[0] && first[1] === last[1]) contour.pop();
    if (contour.length >= 3) contours.push(contour.map(([px, py]) => toPlate(px, py)));
    contour = [];
  };
  for (const c of commands) {
    if (c.type === "M") {
      close();
      contour.push([(x = c.x), (y = c.y)]);
    } else if (c.type === "L") {
      contour.push([(x = c.x), (y = c.y)]);
    } else if (c.type === "Q") {
      for (let i = 1; i <= CURVE_SEGMENTS; i++) {
        const t = i / CURVE_SEGMENTS;
        const a = (1 - t) ** 2, b = 2 * (1 - t) * t, d = t ** 2;
        contour.push([a * x + b * c.x1 + d * c.x, a * y + b * c.y1 + d * c.y]);
      }
      x = c.x;
      y = c.y;
    } else if (c.type === "C") {
      for (let i = 1; i <= CURVE_SEGMENTS; i++) {
        const t = i / CURVE_SEGMENTS;
        const a = (1 - t) ** 3, b = 3 * (1 - t) ** 2 * t, e = 3 * (1 - t) * t ** 2, d = t ** 3;
        contour.push([
          a * x + b * c.x1 + e * c.x2 + d * c.x,
          a * y + b * c.y1 + e * c.y2 + d * c.y,
        ]);
      }
      x = c.x;
      y = c.y;
    } else if (c.type === "Z") {
      close();
    }
  }
  close();
  return contours;
}

/**
 * The unbent plate: u along the rim, v up the slope, w outward from the rim (back face at w = 0),
 * with the original ID that marks faces of the letters.
 */
function flatPlate(wasm: ManifoldToplevel, glyphs: SimplePolygon[], length: number, sizes: NameplateSizes) {
  const { CrossSection } = wasm;
  const radius = sizes.stripHeight / 2;
  const endCentre = length / 2 - radius;
  const outline: CrossSection = CrossSection.hull([
    CrossSection.circle(radius, END_SEGMENTS).translate([-endCentre, 0]),
    CrossSection.circle(radius, END_SEGMENTS).translate([endCentre, 0]),
  ]);
  const backing = outline.extrude(sizes.backing);
  const letters = new CrossSection(glyphs, "NonZero")
    .extrude(sizes.relief + RELIEF_OVERLAP)
    .translate([0, 0, sizes.backing - RELIEF_OVERLAP])
    .asOriginal();
  return { plate: backing.add(letters), lettersID: letters.originalID() };
}
