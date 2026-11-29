import { describe, expect, it } from 'vitest';
import { fontIndexOf, TREE_ROOT } from '../src/lib/latex/engine/tree';

// Regression (#357 review): the first name in plain path order won, not the file kpathsea (and so dvipdfmx) reads.
describe('fontIndexOf', () => {
  it('prefers texmf-var, then the kind’s own subtree, then path order', () => {
    const index = fontIndexOf([
      'texmf-dist/fonts/map/dvips/lm/lm-rm.map',
      'texmf-dist/fonts/map/dvipdfmx/lm/lm-rm.map',
      'texmf-dist/fonts/map/pdftex/updmap/pdftex.map',
      'texmf-var/fonts/map/pdftex/updmap/pdftex.map',
      'texmf-dist/fonts/afm/public/x/cmr10.tfm',
      'texmf-dist/fonts/tfm/public/cm/cmr10.tfm',
      'texmf-dist/fonts/enc/dvips/lm/lm-ec.enc',
      'texmf-dist/tex/latex/x/lm-ec.enc',
    ]);
    expect(index.get('lm-rm.map')).toBe(`${TREE_ROOT}/texmf-dist/fonts/map/dvipdfmx/lm/lm-rm.map`);
    expect(index.get('pdftex.map')).toBe(`${TREE_ROOT}/texmf-var/fonts/map/pdftex/updmap/pdftex.map`);
    expect(index.get('cmr10.tfm')).toBe(`${TREE_ROOT}/texmf-dist/fonts/tfm/public/cm/cmr10.tfm`);
    expect(index.get('lm-ec.enc')).toBe(`${TREE_ROOT}/texmf-dist/fonts/enc/dvips/lm/lm-ec.enc`);
  });
});
