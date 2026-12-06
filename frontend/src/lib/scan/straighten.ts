/** Straightening tilted scan pages (docs/dev/omr.md "Straightening"): the tilt read from the corner markers without a template (extra sheets included) and the page turned back for the upload's QR and OMR passes. The stored page is turned only by `straightenPage` (`scan/scanPdf.ts`). Angles are clockwise on screen (image y points down). */
import { binarize, squareBlobs } from '#lib/grading/omrRegistration';

/** Below this a tilt is invisible and the page is left as scanned. */
export const STRAIGHTEN_MIN_DEG = 0.3;
/** Above this the reading is not trusted: no scanner turns a page that far by accident. */
export const STRAIGHTEN_MAX_DEG = 10;

/** True for a tilt worth turning back. */
export function shouldStraighten(deg: number | null | undefined): deg is number {
  return typeof deg === 'number' && Math.abs(deg) >= STRAIGHTEN_MIN_DEG && Math.abs(deg) <= STRAIGHTEN_MAX_DEG;
}

const PT_PER_MM = 72 / 25.4;
// Mirrored from FIDUCIAL in lib/qr/cutCorner.ts (Schulaufgabe.sty §6b); not imported, as that module pulls PDF helpers into the OMR worker.
/** Marker side, and the centre lines of the bottom (6.5 mm inset) and top (13.5 mm from the top) markers on A4. */
const MARKER_MM = 5;
const ROW_GAP_MM = 297 - (6.5 + MARKER_MM / 2) - (13.5 + MARKER_MM / 2);
/** Scanners scale a page by a few percent at most. */
const GAP_TOLERANCE = 0.05;
/** Markers of one row are at least this far apart (the top row's are about 130 mm, the bottom row's about 190 mm). */
const MIN_PAIR_MM = 100;
/** The two rows of a printed page are parallel. */
const PARALLEL_DEG = 1;
/** A top marker lies above the bottom row's span, give or take. */
const SPAN_SLACK_MM = 5;

type Point = [number, number];

/** The page's tilt and how many corner markers agree on it. */
export interface SkewEstimate {
  deg: number;
  markers: 3 | 4;
}

interface Row {
  a: Point;
  b: Point;
  deg: number;
  length: number;
}

function rowOf(a: Point, b: Point): Row {
  const [l, r] = a[0] <= b[0] ? [a, b] : [b, a];
  return { a: l, b: r, deg: (Math.atan2(r[1] - l[1], r[0] - l[0]) * 180) / Math.PI, length: Math.hypot(r[0] - l[0], r[1] - l[1]) };
}

/** Pairs of points far enough apart and level enough to be one row of corner markers. */
function rowsOf(points: readonly Point[], pxPerMm: number): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const row = rowOf(points[i], points[j]);
      if (row.length >= MIN_PAIR_MM * pxPerMm && Math.abs(row.deg) <= STRAIGHTEN_MAX_DEG) rows.push(row);
    }
  }
  return rows;
}

/** *p* sits on the other marker row of *row*: one row gap away on the side *side* (-1 above, 1 below) and within the row's span. */
function onOtherRow(row: Row, p: Point, side: -1 | 1, pxPerMm: number): boolean {
  const r = (row.deg * Math.PI) / 180;
  const [vx, vy] = [p[0] - row.a[0], p[1] - row.a[1]];
  const along = vx * Math.cos(r) + vy * Math.sin(r);
  const across = -vx * Math.sin(r) + vy * Math.cos(r);
  const gap = ROW_GAP_MM * pxPerMm;
  const slack = SPAN_SLACK_MM * pxPerMm;
  return Math.abs(across - side * gap) <= gap * GAP_TOLERANCE && along >= -slack && along <= row.length + slack;
}

/** The best reading from marker candidates near the bottom and near the top: the most markers, then the widest set (a glued-on piece's markers sit inside the page's), then the most parallel rows. */
export function skewFromMarkers(bottom: readonly Point[], top: readonly Point[], pxPerMm: number): SkewEstimate | null {
  const options: { est: SkewEstimate; span: number; mismatch: number }[] = [];
  for (const [rows, others, side] of [[bottom, top, -1], [top, bottom, 1]] as const) {
    for (const row of rowsOf(rows, pxPerMm)) {
      const matched = others.filter((p) => onOtherRow(row, p, side, pxPerMm));
      if (!matched.length) continue;
      const pairs = rowsOf(matched, pxPerMm).filter((o) => Math.abs(o.deg - row.deg) <= PARALLEL_DEG);
      for (const other of pairs) options.push({ est: { deg: (row.deg + other.deg) / 2, markers: 4 }, span: row.length + other.length, mismatch: Math.abs(row.deg - other.deg) });
      if (!pairs.length) options.push({ est: { deg: row.deg, markers: 3 }, span: row.length, mismatch: 0 });
    }
  }
  options.sort((x, y) => y.est.markers - x.est.markers || (Math.abs(x.span - y.span) > 1 ? y.span - x.span : x.mismatch - y.mismatch));
  return options[0]?.est ?? null;
}

/** The page's tilt from its printed corner markers, or null when no consistent set of at least three is found. *scanScale* is pixels per PDF point, as everywhere in OMR. */
export function estimateSkew(imageData: ImageData, scanScale: number): SkewEstimate | null {
  const pxPerMm = scanScale * PT_PER_MM;
  const { width, height } = imageData;
  const blobs = squareBlobs(binarize(imageData).dark, width, height, (MARKER_MM * pxPerMm) ** 2);
  return skewFromMarkers(blobs.filter((p) => p[1] > height * 0.6), blobs.filter((p) => p[1] < height * 0.4), pxPerMm);
}

/** The page turned back by *tiltDeg* about its centre (bilinear), white where nothing was scanned; same size as *img*. */
export function untiltImage(img: ImageData, tiltDeg: number): ImageData {
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(data.length).fill(255);
  const r = (tiltDeg * Math.PI) / 180;
  const [cos, sin] = [Math.cos(r), Math.sin(r)];
  const [cx, cy] = [(w - 1) / 2, (h - 1) / 2];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // The straight page at (x, y) is the scan at the same point turned by the tilt.
      const sx = cos * (x - cx) - sin * (y - cy) + cx;
      const sy = sin * (x - cx) + cos * (y - cy) + cy;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) continue;
      const [fx, fy] = [sx - x0, sy - y0];
      const i00 = (y0 * w + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + w * 4;
      const i11 = i01 + 4;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = data[i00 + c] * (1 - fx) + data[i10 + c] * fx;
        const bottom = data[i01 + c] * (1 - fx) + data[i11 + c] * fx;
        out[o + c] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return { width: w, height: h, data: out, colorSpace: img.colorSpace } as ImageData;
}
