/** The info posters from `docs/posters/` (issue #119), bundled at build time like the release notes: every build ships the PDFs committed in the repo, served from our own origin (never fetched from GitHub). */
import infoPdf from '../../../../docs/posters/examance-info.pdf?url';
import uiPdf from '../../../../docs/posters/examance-ui.pdf?url';
import sonntagPdf from '../../../../docs/posters/examance-story-sonntag.pdf?url';
import schuljahrPdf from '../../../../docs/posters/examance-story-schuljahr.pdf?url';
import stimmenPdf from '../../../../docs/posters/examance-story-stimmen.pdf?url';

export type PosterId = 'info' | 'ui' | 'sonntag' | 'schuljahr' | 'stimmen';

export interface Poster {
  id: PosterId;
  url: string;
  fileName: string;
}

export const POSTERS: readonly Poster[] = [
  { id: 'info', url: infoPdf, fileName: 'examance-info.pdf' },
  { id: 'ui', url: uiPdf, fileName: 'examance-ui.pdf' },
  // Promotional A2 posters, three variants until the owner picks (docs/concept_pitch.md).
  { id: 'sonntag', url: sonntagPdf, fileName: 'examance-story-sonntag.pdf' },
  { id: 'schuljahr', url: schuljahrPdf, fileName: 'examance-story-schuljahr.pdf' },
  { id: 'stimmen', url: stimmenPdf, fileName: 'examance-story-stimmen.pdf' },
];

export function posterById(id: string | null | undefined): Poster {
  return POSTERS.find((p) => p.id === id) ?? POSTERS[0];
}
