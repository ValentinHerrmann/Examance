/** Tilted scan pages (docs/dev/omr.md "Tilted pages"): the tilt read from the corner markers without a template (extra sheets included). Nothing is turned unasked: the upload notes tilted pages, the teacher confirms each in `scanning/StraightenPagesDialog`, and only `straightenPage` (`scan/scanPdf.ts`) turns the stored page. Angles are clockwise on screen (image y points down). */
import { binarize, squareBlobs } from '#lib/grading/omrRegistration';

/** Below this a tilt is invisible: the straighten dialog does not offer the page. */
export const STRAIGHTEN_MIN_DEG = 0.3;
/** From this tilt the upload names the scan and the dialog ticks the page. */
export const TILT_NOTICE_DEG = 1;
/** Above this the reading is not trusted: no scanner turns a page that far by accident. */
export const STRAIGHTEN_MAX_DEG = 10;

/** True for a tilt the dialog offers to turn back. */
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
/** The bottom row reaches up to this far past the top row's cut-side end (the cut-side top marker sits 47.5 mm, with page codes 67.5 mm, from its side; right on odd pages, left on even ones), so a page with a lost corner still matches on three. Mirrors `FIDUCIAL.cutSideWithCodes - FIDUCIAL.inset` in lib/qr/cutCorner.ts. */
const BOTTOM_OVERHANG_MM = 67.5 - 6.5;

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
  const reach = side === 1 ? BOTTOM_OVERHANG_MM * pxPerMm : 0;
  return Math.abs(across - side * gap) <= gap * GAP_TOLERANCE && along >= -reach - slack && along <= row.length + reach + slack;
}

/** The best reading from marker candidates near the bottom and near the top: the most markers, then the widest set (a glued-on piece's markers sit inside the page's), then the most parallel rows. */
export function skewFromMarkers(bottom: readonly Point[], top: readonly Point[], pxPerMm: number): SkewEstimate | null {
  type Option = { est: SkewEstimate; span: number; mismatch: number };
  const options: Option[] = [];
  // Spans in whole millimetres, so a pixel of noise never outranks parallel rows.
  const consider = (est: SkewEstimate, spanPx: number, mismatch: number) => options.push({ est, span: Math.round(spanPx / pxPerMm), mismatch });
  for (const [rows, others, side] of [[bottom, top, -1], [top, bottom, 1]] as const) {
    for (const row of rowsOf(rows, pxPerMm)) {
      const matched = others.filter((p) => onOtherRow(row, p, side, pxPerMm));
      if (!matched.length) continue;
      const pairs = rowsOf(matched, pxPerMm).filter((o) => Math.abs(o.deg - row.deg) <= PARALLEL_DEG);
      for (const other of pairs) consider({ deg: (row.deg + other.deg) / 2, markers: 4 }, row.length + other.length, Math.abs(row.deg - other.deg));
      if (!pairs.length) consider({ deg: row.deg, markers: 3 }, row.length, 0);
    }
  }
  // Lexicographic on integers and one float: a total order, so the sort is well defined.
  options.sort((x, y) => y.est.markers - x.est.markers || y.span - x.span || x.mismatch - y.mismatch);
  return options[0]?.est ?? null;
}

/** The page's tilt from its printed corner markers, or null when no consistent set of at least three is found. *scanScale* is pixels per PDF point, as everywhere in OMR. */
export function estimateSkew(imageData: ImageData, scanScale: number): SkewEstimate | null {
  const pxPerMm = scanScale * PT_PER_MM;
  const { width, height } = imageData;
  const blobs = squareBlobs(binarize(imageData).dark, width, height, (MARKER_MM * pxPerMm) ** 2);
  return skewFromMarkers(blobs.filter((p) => p[1] > height * 0.6), blobs.filter((p) => p[1] < height * 0.4), pxPerMm);
}
