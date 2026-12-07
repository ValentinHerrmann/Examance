import { describe, it, expect } from "vitest";
import { chooseFiducialSet, registerPage, transformPoint, pdfPointToExpectedPixel } from "../src/lib/grading/omrRegistration";
import { estimateSkew, shouldStraighten, skewFromMarkers } from "../src/lib/scan/straighten";
import { DEFAULT_OMR_PARAMS } from "../src/lib/grading/omrSettings";
import type { OmrFiducialRect, OmrPageTemplate } from "../src/lib/db/schema";

// Corner markers of Schulaufgabe.sty §6b on an odd A4 page (issue #227): 5 mm solid squares centred where the former 8 mm ring targets were.
const MM = 72 / 25.4;
const PAGE_W = 210 * MM;
const PAGE_H = 297 * MM;
const SCALE = 2;
/** Lower-left corners in mm of the 5 mm markers (0=BL, 1=BR, 2=TR beside the cut zone, 3=TL). */
const NEW_MARKERS: [0 | 1 | 2 | 3, number, number][] = [
  [0, 6.5, 6.5],
  [1, 210 - 11.5, 6.5],
  [2, 210 - 52.5, 297 - 18.5],
  [3, 6.5, 297 - 18.5],
];

function fiducials(size: number): OmrFiducialRect[] {
  const pad = (size - 5) / 2;
  return NEW_MARKERS.map(([corner, x, y]) => ({
    corner,
    rect: [(x - pad) * MM, (y - pad) * MM, (x - pad + size) * MM, (y - pad + size) * MM],
  }));
}

function template(size: number): OmrPageTemplate {
  return { pageIndex: 0, pageWidthPt: PAGE_W, pageHeightPt: PAGE_H, fiducials: fiducials(size), bubbles: [] };
}

// Tones vary like paper and toner do: with only 0 and 255 every Otsu threshold ties and the first one (0) marks nothing dark.
const TONE = {
  ink: (px: number, py: number) => 10 + ((px * 5 + py * 11) % 31),
  paper: (px: number, py: number) => 230 + ((px * 7 + py * 3) % 26),
};

class Scan {
  readonly width = Math.round(PAGE_W * SCALE);
  readonly height = Math.round(PAGE_H * SCALE);
  readonly data = new Uint8ClampedArray(this.width * this.height * 4).fill(255);

  constructor() {
    this.fill(0, 0, 210, 297, "paper");
  }

  /** Fills a rect given in mm from the page's lower-left corner, shifted by (dx, dy) mm on the scan. */
  fill(x: number, y: number, w: number, h: number, tone: keyof typeof TONE, dx = 0, dy = 0): void {
    const x0 = Math.max(0, Math.round((x + dx) * MM * SCALE));
    const x1 = Math.min(this.width, Math.round((x + dx + w) * MM * SCALE));
    const y0 = Math.max(0, Math.round((297 - (y + dy) - h) * MM * SCALE));
    const y1 = Math.min(this.height, Math.round((297 - (y + dy)) * MM * SCALE));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const i = (py * this.width + px) * 4;
        this.data[i] = this.data[i + 1] = this.data[i + 2] = TONE[tone](px, py);
      }
    }
  }

  newMarkers(dx = 0, dy = 0): this {
    for (const [, x, y] of NEW_MARKERS) this.fill(x, y, 5, 5, "ink", dx, dy);
    return this;
  }

  /** The former 8 mm target: black square, white ring, black centre. */
  oldMarkers(): this {
    for (const [, x, y] of NEW_MARKERS) {
      this.fill(x - 1.5, y - 1.5, 8, 8, "ink");
      this.fill(x + 0.1, y + 0.1, 4.8, 4.8, "paper");
      this.fill(x + 1.3, y + 1.3, 2.4, 2.4, "ink");
    }
    return this;
  }

  /** Turns everything drawn so far clockwise on screen by *deg* about the image centre (nearest pixel), paper where nothing was. */
  rotate(deg: number): this {
    const src = this.data.slice();
    const [cos, sin] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    const [cx, cy] = [(this.width - 1) / 2, (this.height - 1) / 2];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const sx = Math.round(cos * (x - cx) + sin * (y - cy) + cx);
        const sy = Math.round(-sin * (x - cx) + cos * (y - cy) + cy);
        const o = (y * this.width + x) * 4;
        const inside = sx >= 0 && sy >= 0 && sx < this.width && sy < this.height;
        const i = (sy * this.width + sx) * 4;
        this.data[o] = this.data[o + 1] = this.data[o + 2] = inside ? src[i] : 240;
      }
    }
    return this;
  }

  /** A glued-on reprint's own corner markers: four 5 mm squares at the corners of the given rect (mm from the page's lower left). */
  gluedPiece(x: number, y: number, w: number, h: number): this {
    for (const [px, py] of [[x, y], [x + w - 5, y], [x + w - 5, y + h - 5], [x, y + h - 5]]) this.fill(px, py, 5, 5, "ink");
    return this;
  }

  image(): ImageData {
    return { width: this.width, height: this.height, data: this.data, colorSpace: "srgb" } as ImageData;
  }
}

/** Where the homography puts a template point (mm from the lower left), in scan pixels, minus where it should land. */
function errorPx(H: NonNullable<ReturnType<typeof registerPage>["H"]>, xMm: number, yMm: number, dx = 0, dy = 0): number {
  const [tx, ty] = pdfPointToExpectedPixel(xMm * MM, yMm * MM, SCALE, PAGE_H);
  const [sx, sy] = transformPoint(H, tx, ty);
  const [ex, ey] = pdfPointToExpectedPixel((xMm + dx) * MM, (yMm + dy) * MM, SCALE, PAGE_H);
  return Math.hypot(sx - ex, sy - ey);
}

/** Where `Scan.rotate(deg)` moved a page point (mm from the lower left), in scan pixels. */
function rotatedPx(xMm: number, yMm: number, deg: number): [number, number] {
  const [px, py] = pdfPointToExpectedPixel(xMm * MM, yMm * MM, SCALE, PAGE_H);
  const scan = new Scan();
  const [cx, cy] = [(scan.width - 1) / 2, (scan.height - 1) / 2];
  const [cos, sin] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return [cos * (px - cx) - sin * (py - cy) + cx, sin * (px - cx) + cos * (py - cy) + cy];
}

describe("corner marker registration (issue #227)", () => {
  it("finds all four 5 mm solid markers against a 5 mm template", () => {
    const reg = registerPage(new Scan().newMarkers().image(), template(5), SCALE, DEFAULT_OMR_PARAMS);
    expect(reg.fiducialsFound).toBe(4);
    expect(errorPx(reg.H!, 105, 148)).toBeLessThan(1);
  });

  it("follows a shifted scan", () => {
    const reg = registerPage(new Scan().newMarkers(2, -3).image(), template(5), SCALE, DEFAULT_OMR_PARAMS);
    expect(reg.fiducialsFound).toBe(4);
    expect(errorPx(reg.H!, 50, 200, 2, -3)).toBeLessThan(1);
  });

  it("still registers new prints against a template captured with the former 8 mm markers", () => {
    const reg = registerPage(new Scan().newMarkers().image(), template(8), SCALE, DEFAULT_OMR_PARAMS);
    expect(reg.fiducialsFound).toBe(4);
    expect(errorPx(reg.H!, 105, 148)).toBeLessThan(1);
  });

  it("still registers sheets printed with the former 8 mm markers against a 5 mm template", () => {
    const reg = registerPage(new Scan().oldMarkers().image(), template(5), SCALE, DEFAULT_OMR_PARAMS);
    expect(reg.fiducialsFound).toBe(4);
    expect(errorPx(reg.H!, 105, 148)).toBeLessThan(1);
  });

  it("prefers the marker over a marker-sized ink blob near the corner", () => {
    const scan = new Scan().newMarkers();
    scan.fill(20, 20, 5, 5, "ink");
    scan.fill(20, 297 - 30, 4, 6, "ink");
    const reg = registerPage(scan.image(), template(5), SCALE, DEFAULT_OMR_PARAMS);
    expect(reg.fiducialsFound).toBe(4);
    expect(errorPx(reg.H!, 105, 148)).toBeLessThan(1);
  });

  it("picks the page's markers over a glued-on reprint's markers that sit closer to the expected spots", () => {
    // The page is tilted 3°, so its own markers are off the expected spots; the reprint glued on straight has markers right on two of them.
    const scan = new Scan().newMarkers().rotate(3);
    scan.fill(6.5, 6.5, 5, 5, "ink");
    scan.fill(6.5, 297 - 18.5, 5, 5, "ink");
    const reg = registerPage(scan.image(), template(5), SCALE, DEFAULT_OMR_PARAMS);
    expect(reg.fiducialsFound).toBe(4);
    const [tx, ty] = pdfPointToExpectedPixel(105 * MM, 148 * MM, SCALE, PAGE_H);
    const [sx, sy] = transformPoint(reg.H!, tx, ty);
    const [ex, ey] = rotatedPx(105, 148, 3);
    expect(Math.hypot(sx - ex, sy - ey)).toBeLessThan(2);
  });
});

describe("choosing the set of corner markers", () => {
  const expected: [number, number][] = [[0, 100], [80, 100], [80, 0], [0, 0]];
  const hit = (x: number, y: number, dist: number) => ({ x, y, dist });

  it("keeps the nearest candidate when every corner has one", () => {
    expect(chooseFiducialSet(expected, [[hit(1, 101, 1)], [hit(81, 101, 1)], [hit(81, 1, 1)], [hit(1, 1, 1)]])).toEqual([0, 0, 0, 0]);
  });

  it("rejects a nearer candidate that does not fit the page's rectangle", () => {
    const pick = chooseFiducialSet(expected, [[hit(10, 92, 12), hit(2, 102, 3)], [hit(82, 102, 3)], [hit(82, 2, 3)], [hit(2, 2, 3)]]);
    expect(pick).toEqual([1, 0, 0, 0]);
  });

  it("keeps all four markers when only a slight stretch spoils the fit", () => {
    // 2 % taller than wide, as scanners do, with a decoy near the top-left corner: three markers would fit better, four still win.
    const pick = chooseFiducialSet(expected, [[hit(0, 102, 0)], [hit(80, 102, 0)], [hit(80, 0, 0)], [hit(0, 0, 0), hit(6, 6, 8)]]);
    expect(pick).toEqual([0, 0, 0, 0]);
  });

  it("rejects a set at the wrong scale", () => {
    // A small glued-on piece: all four of its markers form a rectangle, but at half the page's size.
    const pick = chooseFiducialSet(expected, [
      [hit(20, 75, 1), hit(0, 100, 5)],
      [hit(60, 75, 1), hit(80, 100, 5)],
      [hit(60, 25, 1), hit(80, 0, 5)],
      [hit(20, 25, 1), hit(0, 0, 5)],
    ]);
    expect(pick).toEqual([1, 1, 1, 1]);
  });
});

describe("tilted pages", () => {
  it("reads a page's tilt from its corner markers", () => {
    expect(Math.abs(estimateSkew(new Scan().newMarkers().image(), SCALE)!.deg)).toBeLessThan(0.1);
    const tilted = estimateSkew(new Scan().newMarkers().rotate(4).image(), SCALE)!;
    // The turn moves the bottom-left marker off the image: three are enough.
    expect(tilted.markers).toBe(3);
    expect(tilted.deg).toBeCloseTo(4, 0);
    expect(estimateSkew(new Scan().newMarkers().rotate(1.5).image(), SCALE)).toMatchObject({ markers: 4, deg: expect.closeTo(1.5, 0) });
    expect(estimateSkew(new Scan().newMarkers().rotate(-2.5).image(), SCALE)!.deg).toBeCloseTo(-2.5, 0);
  });

  it("reads three markers of a page with page codes whatever corner is lost, on odd and even pages", () => {
    // Marker centres in mm (y down): bottom row 9 mm from both sides, the cut-side top marker 70 mm from its side (page codes).
    const turn = (deg: number) => ([x, y]: [number, number]): [number, number] => {
      const r = (deg * Math.PI) / 180;
      return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
    };
    const odd = { bottom: [[201, 288]] as [number, number][], top: [[9, 16], [140, 16]] as [number, number][] };
    const even = { bottom: [[9, 288]] as [number, number][], top: [[70, 16], [201, 16]] as [number, number][] };
    for (const page of [odd, even]) {
      const est = skewFromMarkers(page.bottom.map(turn(3)), page.top.map(turn(3)), 1);
      expect(est).toMatchObject({ markers: 3, deg: expect.closeTo(3, 1) });
    }
  });

  it("ignores the markers of a straight reprint glued onto a tilted page", () => {
    const scan = new Scan().newMarkers().rotate(4).gluedPiece(30, 120, 150, 90);
    expect(estimateSkew(scan.image(), SCALE)!.deg).toBeCloseTo(4, 0);
  });

  it("finds no tilt on a page without markers", () => {
    expect(estimateSkew(new Scan().image(), SCALE)).toBeNull();
  });

  it("offers only tilts between 0.3° and 10°", () => {
    expect([0.1, 0.3, -4, 10, 12, null].map(shouldStraighten)).toEqual([false, true, true, true, false, false]);
  });
});
