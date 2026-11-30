/** Loads the handwriting font of text marks (issue #361) before a canvas draws them; a canvas never waits for a font, it falls back silently. Browser only. */
import handUrl from './fonts/patrick-hand-latin-400.woff2?url';
import { TEXT_MARK_FONT } from './strokeGeometry';

let loading: Promise<void> | null = null;

/** Resolves once the font is ready (or failed to load: the marks then use the fallback family). */
export function loadMarkFont(): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve();
  loading ??= new FontFace(TEXT_MARK_FONT.face, `url(${handUrl}) format("woff2")`)
    .load()
    .then((face) => {
      document.fonts.add(face);
    })
    .catch(() => undefined);
  return loading;
}
