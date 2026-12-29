import { describe, expect, it } from "vitest";
import { DEFAULT_SIZES, generateNameplate, PRESET_IDS } from "../src/nameplate.js";
import {
  angularExtent,
  backFaceDistances,
  backFaceDistancesOn,
  backFaceVertices,
  cinzel,
  componentCount,
  isWatertight,
  ovalRim,
  rimCoordinates,
  vertices,
} from "./mesh-properties.js";

const kantor = { name: "Pedro Kantor", base: { preset: "32" as const }, font: cinzel() };

describe("generateNameplate", () => {
  it("produces a single watertight solid for Pedro Kantor on a 32 mm base", async () => {
    const result = await generateNameplate(kantor);

    if (!result.ok) throw new Error(result.error.message);
    expect(isWatertight(result.mesh)).toBe(true);
    expect(componentCount(result.mesh)).toBe(1);
  });

  it("reports an arc angle that matches the plate's extent around the rim", async () => {
    const result = await generateNameplate(kantor);

    if (!result.ok) throw new Error(result.error.message);
    expect(result.report).toMatchObject({ stripHeight: 3.2, capHeight: 2.0, backing: 0.8, relief: 0.4 });
    // "PEDRO KANTOR" at 2 mm caps is roughly 25 mm of plate on a ~96 mm rim.
    expect(result.report.arcDegrees).toBeGreaterThan(70);
    expect(result.report.arcDegrees).toBeLessThan(120);
    expect(angularExtent(result.mesh)).toBeCloseTo(result.report.arcDegrees, 1);
  });

  it("reports the true extent of a plate whose name is shorter than its rounded ends", async () => {
    const result = await generateNameplate({ ...kantor, name: "I", sizes: { endPadding: 0 } });

    if (!result.ok) throw new Error(result.error.message);
    expect(result.report.length).toBeGreaterThanOrEqual(DEFAULT_SIZES.stripHeight);
    expect(angularExtent(result.mesh)).toBeCloseTo(result.report.arcDegrees, 1);
  });

  it("marks the raised letters' faces apart from the strip's, split at the backing's front face", async () => {
    const result = await generateNameplate(kantor);

    if (!result.ok) throw new Error(result.error.message);
    const { triangles, letters } = result.mesh;
    expect(letters.length).toBe(triangles.length / 3);
    const out = rimCoordinates(result.mesh, 32).map((p) => p.out);
    const letterOut: number[] = [];
    const stripOut: number[] = [];
    letters.forEach((isLetter, t) => {
      for (let k = 0; k < 3; k++) (isLetter ? letterOut : stripOut).push(out[triangles[t * 3 + k]!]!);
    });
    expect(letterOut.length).toBeGreaterThan(0);
    expect(Math.min(...letterOut)).toBeGreaterThan(DEFAULT_SIZES.backing - 1e-3);
    expect(Math.max(...letterOut)).toBeCloseTo(DEFAULT_SIZES.backing + DEFAULT_SIZES.relief, 3);
    expect(Math.max(...stripOut)).toBeLessThan(DEFAULT_SIZES.backing + 1e-3);
  });

  it("lengthens the arc by the extra end padding over the strip's centreline radius", async () => {
    const short = await generateNameplate({ ...kantor, sizes: { endPadding: 2 } });
    const long = await generateNameplate({ ...kantor, sizes: { endPadding: 3 } });

    if (!short.ok || !long.ok) throw new Error("expected both plates to generate");
    // 32 mm preset: centreline radius (16 + 14.5) / 2 = 15.25 mm; 2 mm extra → 7.514°.
    expect(long.report.arcDegrees - short.report.arcDegrees).toBeCloseTo(7.514, 2);
  });

  it.each(PRESET_IDS)("produces a single watertight solid on the %s preset", async (preset) => {
    const result = await generateNameplate({ ...kantor, base: { preset } });

    if (!result.ok) throw new Error(result.error.message);
    expect(isWatertight(result.mesh)).toBe(true);
    expect(componentCount(result.mesh)).toBe(1);
  });

  describe.each([
    { label: "25 mm preset", base: { preset: "25" as const }, bottomDiameter: 25 },
    { label: "32 mm preset", base: { preset: "32" as const }, bottomDiameter: 32 },
    { label: "40 mm preset", base: { preset: "40" as const }, bottomDiameter: 40 },
    { label: "measured profile", base: { bottomDiameter: 50 }, bottomDiameter: 50 },
    { label: "preset with a measured bottom diameter", base: { preset: "32" as const, bottomDiameter: 32.4 }, bottomDiameter: 32.4 },
  ])("on a $label", ({ base, bottomDiameter }) => {
    it("sits flush on the rim without cutting into the base", async () => {
      const result = await generateNameplate({ ...kantor, base });

      if (!result.ok) throw new Error(result.error.message);
      const rim = rimCoordinates(result.mesh, bottomDiameter);
      expect(Math.min(...rim.map((p) => p.out))).toBeGreaterThan(-1e-3);
      const back = backFaceDistances(result.mesh, bottomDiameter);
      expect(back.length).toBeGreaterThan(100);
      expect(Math.max(...back.map(Math.abs))).toBeLessThan(1e-3);
    });

    it("is centred on the rim's slope", async () => {
      const result = await generateNameplate({ ...kantor, base });

      if (!result.ok) throw new Error(result.error.message);
      const up = rimCoordinates(result.mesh, bottomDiameter).map((p) => p.up);
      const slant = Math.hypot(1.5, 4);
      expect((Math.min(...up) + Math.max(...up)) / 2).toBeCloseTo(slant / 2, 3);
    });
  });

  describe("on the 75 × 42 mm oval base", () => {
    const dims = { bottomDiameter: 75, bottomWidth: 42 };
    const onOval = { ...kantor, base: { preset: "75x42" as const } };
    // The centreline halfway up the slope: semi-axes 21 - 0.75 across (x) and 37.5 - 0.75 along (y).
    const [centreX, centreY] = [20.25, 36.75];

    it("produces a single watertight solid", async () => {
      const result = await generateNameplate(onOval);

      if (!result.ok) throw new Error(result.error.message);
      expect(isWatertight(result.mesh)).toBe(true);
      expect(componentCount(result.mesh)).toBe(1);
    });

    it("sits flush on the rim without cutting into the base", async () => {
      const result = await generateNameplate(onOval);

      if (!result.ok) throw new Error(result.error.message);
      const rim = ovalRim(dims);
      expect(Math.min(...vertices(result.mesh).map(([x, y, z]) => rim(x, y, z).out))).toBeGreaterThan(-0.02);
      const back = backFaceDistancesOn(result.mesh, rim);
      expect(back.length).toBeGreaterThan(100);
      expect(Math.max(...back.map(Math.abs))).toBeLessThan(0.02);
    });

    it("is centred on the middle of a long side and on the rim's slope", async () => {
      const result = await generateNameplate(onOval);

      if (!result.ok) throw new Error(result.error.message);
      const verts = vertices(result.mesh);
      const y = verts.map((v) => v[1]);
      expect(Math.min(...y) + Math.max(...y)).toBeCloseTo(0, 3);
      expect(Math.min(...verts.map((v) => v[0]))).toBeGreaterThan(0);
      // The base is 21 mm from its axis at the middle of a long side and 37.5 mm at an end.
      expect(Math.max(...verts.map((v) => v[0]))).toBeLessThan(21 + 1.2);
      // The back face runs from z = 2 ± 1.6 sin(slope), so it's centred halfway up the 4 mm rim.
      const z = backFaceVertices(result.mesh, ovalRim(dims)).map((v) => v[2]);
      expect((Math.min(...z) + Math.max(...z)) / 2).toBeCloseTo(2, 3);
    });

    it("measures the plate's length along the rim's centreline", async () => {
      const result = await generateNameplate(onOval);

      if (!result.ok) throw new Error(result.error.message);
      // Mid-height vertices on the back face lie on the centreline; the furthest one is the plate's tip.
      const tips = vertices(result.mesh)
        .filter(([x, y, z]) => Math.abs(z - 2) < 1e-4 && Math.abs(Math.hypot(x / centreX, y / centreY) - 1) < 1e-4)
        .map(([x, y]) => Math.abs(Math.atan2(y / centreY, x / centreX)));
      expect(tips.length).toBeGreaterThan(2);
      expect(ellipseArc(centreX, centreY, Math.max(...tips))).toBeCloseTo(result.report.length / 2, 2);
    });

    it("reports its arc as its share of the centreline's perimeter", async () => {
      const result = await generateNameplate(onOval);

      if (!result.ok) throw new Error(result.error.message);
      // Ramanujan's approximation of an ellipse's perimeter.
      const [a, b] = [centreX, centreY];
      const perimeter = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
      expect(result.report.arcDegrees).toBeCloseTo((result.report.length / perimeter) * 360, 2);
    });

    it("builds the same plate on a round base and on an oval one that is round", async () => {
      const round = await generateNameplate({ ...kantor, base: { preset: "40" } });
      const circular = await generateNameplate({ ...kantor, base: { preset: "40", bottomWidth: 40 } });

      if (!round.ok || !circular.ok) throw new Error("expected both plates to generate");
      expect(circular.mesh.positions).toEqual(round.mesh.positions);
    });

    it("refuses a name that would reach more than 180° around the rim", async () => {
      const result = await generateNameplate({ ...onOval, name: "Pedro Kantor, Chapter Master of the Crimson Fists of Rynn" });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.kind).toBe("arc-too-large");
      expect(result.error.message).toMatch(/cap height/i);
    });

    describe("centred on the long axis", () => {
      const onEnd = { ...onOval, centreOn: "long-axis" as const };

      it("produces a single watertight solid", async () => {
        const result = await generateNameplate(onEnd);

        if (!result.ok) throw new Error(result.error.message);
        expect(isWatertight(result.mesh)).toBe(true);
        expect(componentCount(result.mesh)).toBe(1);
      });

      it("sits flush on the rim of the turned base without cutting into it", async () => {
        const result = await generateNameplate(onEnd);

        if (!result.ok) throw new Error(result.error.message);
        const rim = ovalRim(dims, "long-axis");
        // Up the slope, the plate's back face follows a curve parallel to the centreline, while the rim at each
        // height is an ellipse with both axes inset by the same amount. The two part most where the oval curves
        // tightest, at its ends: by about 0.02 mm here, a fraction of a print layer.
        expect(Math.min(...vertices(result.mesh).map(([x, y, z]) => rim(x, y, z).out))).toBeGreaterThan(-0.03);
        const back = backFaceDistancesOn(result.mesh, rim);
        expect(back.length).toBeGreaterThan(100);
        expect(Math.max(...back.map(Math.abs))).toBeLessThan(0.03);
      });

      it("is centred on an end, where the long axis meets the rim", async () => {
        const result = await generateNameplate(onEnd);

        if (!result.ok) throw new Error(result.error.message);
        const verts = vertices(result.mesh);
        const y = verts.map((v) => v[1]);
        expect(Math.min(...y) + Math.max(...y)).toBeCloseTo(0, 3);
        // The end of the base is 37.5 mm from its axis, well past the 21 mm of a long side.
        expect(Math.max(...verts.map((v) => v[0]))).toBeGreaterThan(37.5 - 1.5);
        expect(Math.max(...verts.map((v) => v[0]))).toBeLessThan(37.5 + 1.2);
      });

      it("measures the plate's length along the same centreline as on a long side", async () => {
        const [onSide, end] = await Promise.all([generateNameplate(onOval), generateNameplate(onEnd)]);

        if (!onSide.ok || !end.ok) throw new Error("expected both plates to generate");
        expect(end.report.length).toBeCloseTo(onSide.report.length, 6);
        expect(end.report.arcDegrees).toBeCloseTo(onSide.report.arcDegrees, 6);
        // Mid-height vertices on the back face lie on the turned centreline; the furthest one is the plate's tip.
        const tips = vertices(end.mesh)
          .filter(([x, y, z]) => Math.abs(z - 2) < 1e-4 && Math.abs(Math.hypot(x / centreY, y / centreX) - 1) < 1e-4)
          .map(([x, y]) => Math.abs(Math.atan2(y / centreX, x / centreY)));
        expect(tips.length).toBeGreaterThan(2);
        expect(ellipseArc(centreY, centreX, Math.max(...tips))).toBeCloseTo(end.report.length / 2, 2);
      });
    });

    it("ignores the axis on a round base", async () => {
      const [onShort, onLong] = await Promise.all([
        generateNameplate({ ...kantor, centreOn: "short-axis" }),
        generateNameplate({ ...kantor, centreOn: "long-axis" }),
      ]);

      if (!onShort.ok || !onLong.ok) throw new Error("expected both plates to generate");
      expect(onLong.mesh.positions).toEqual(onShort.mesh.positions);
    });

    it.each([
      { problem: "a width longer than the diameter", base: { preset: "75x42" as const, bottomWidth: 80 } },
      { problem: "a zero width", base: { preset: "75x42" as const, bottomWidth: 0 } },
      { problem: "a rim that leaves no top face across the width", base: { preset: "75x42" as const, bottomWidth: 2.5 } },
    ])("an oval base with $problem", async ({ base }) => {
      const result = await generateNameplate({ ...kantor, base });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.kind).toBe("invalid-base-profile");
    });
  });

  it("produces identical output for identical requests", async () => {
    const first = await generateNameplate(kantor);
    const second = await generateNameplate(kantor);

    if (!first.ok || !second.ok) throw new Error("expected both plates to generate");
    expect(second.mesh.positions).toEqual(first.mesh.positions);
    expect(second.mesh.triangles).toEqual(first.mesh.triangles);
  });

  describe("refuses", () => {
    it("a name that would reach more than 180° around the rim", async () => {
      const result = await generateNameplate({ ...kantor, name: "Pedro Kantor, Chapter Master of the Crimson Fists" });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.kind).toBe("arc-too-large");
      expect(result.error.message).toMatch(/\d+° .*180°/);
      expect(result.error.message).toMatch(/cap height/i);
    });

    it("a plate whose end padding alone exceeds 180°, suggesting less padding", async () => {
      // 32 mm preset: 180° of the centreline is π × 15.25 ≈ 47.9 mm, less than 2 × 25 mm of padding.
      const result = await generateNameplate({ ...kantor, sizes: { endPadding: 25 } });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.kind).toBe("arc-too-large");
      expect(result.error.message).toMatch(/end padding/i);
      expect(result.error.message).not.toMatch(/-\d/);
    });

    it.each([
      { problem: "a diameter that leaves no top face", base: { bottomDiameter: 3 } },
      { problem: "a negative diameter", base: { bottomDiameter: -32 } },
      { problem: "no diameter and no preset", base: { bottomWidth: 32 } },
      { problem: "a diameter over 200 mm", base: { bottomDiameter: 200.1 } },
      { problem: "an oval long axis over 200 mm", base: { bottomDiameter: 201, bottomWidth: 100 } },
    ])("a base profile with $problem", async ({ base }) => {
      const result = await generateNameplate({ ...kantor, base });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.kind).toBe("invalid-base-profile");
    });

    it("says why a base over 200 mm is refused", async () => {
      const result = await generateNameplate({ ...kantor, base: { bottomDiameter: 250 } });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.message).toMatch(/doesn't make sense.*200 mm/);
    });

    it("a strip taller than the rim's slope", async () => {
      // Every rim's slope is hypot(1.5, 4) ≈ 4.27 mm.
      const result = await generateNameplate({ ...kantor, sizes: { stripHeight: 4.5 } });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.kind).toBe("strip-taller-than-rim");
      expect(result.error.message).toMatch(/4\.27/);
    });

    it.each([
      { problem: "capitals taller than the strip", sizes: { capHeight: 3.5 } },
      { problem: "no backing", sizes: { backing: 0 } },
      { problem: "negative relief", sizes: { relief: -0.4 } },
      { problem: "negative end padding", sizes: { endPadding: -1 } },
    ])("sizes with $problem", async ({ sizes }) => {
      const result = await generateNameplate({ ...kantor, sizes });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.kind).toBe("invalid-sizes");
    });

    it("a font file it can't read", async () => {
      const result = await generateNameplate({ ...kantor, font: new TextEncoder().encode("not a font").buffer });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.kind).toBe("font-unreadable");
    });

    it("a name with characters the font has no glyph for", async () => {
      const result = await generateNameplate({ ...kantor, name: "Pedro 漢 Kantor" });

      if (result.ok) throw new Error("expected an error");
      expect(result.error.kind).toBe("missing-glyph");
      expect(result.error.message).toContain("漢");
    });
  });

  it("accepts a base of exactly 200 mm", async () => {
    const result = await generateNameplate({ ...kantor, base: { bottomDiameter: 200 } });

    expect(result.ok).toBe(true);
  });

  it("has the requested strip height, backing and relief", async () => {
    const result = await generateNameplate({
      ...kantor,
      sizes: { stripHeight: 3.6, capHeight: 2.2, backing: 1.0, relief: 0.3 },
    });

    if (!result.ok) throw new Error(result.error.message);
    const rim = rimCoordinates(result.mesh, 32);
    const up = rim.map((p) => p.up);
    expect(Math.max(...up) - Math.min(...up)).toBeCloseTo(3.6, 3);
    expect(Math.max(...rim.map((p) => p.out))).toBeCloseTo(1.3, 3);
    // The backing's outer face is the most common outward distance after the back face.
    expect(rim.filter((p) => Math.abs(p.out - 1.0) < 1e-3).length).toBeGreaterThan(100);
  });
});

/** Length of the ellipse (p cos t, q sin t) from t = 0 to t = end, by Simpson's rule. */
function ellipseArc(p: number, q: number, end: number): number {
  const steps = 2000;
  const speed = (t: number) => Math.hypot(p * Math.sin(t), q * Math.cos(t));
  let sum = speed(0) + speed(end);
  for (let i = 1; i < steps; i++) sum += speed((i * end) / steps) * (i % 2 ? 4 : 2);
  return (sum * end) / steps / 3;
}
