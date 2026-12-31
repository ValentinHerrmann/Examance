/** Fills the demo with the bundled example data (issue #608), under fixed ids so a reload finds the page again. */
import { addExampleData } from '#lib/services/exampleData';
import { translate } from '#lib/i18n';
import { tellUser } from '#lib/stores/appDialogs';
import { SAMPLE_SUBMISSIONS } from './sampleScans';

export async function seedDemo(): Promise<void> {
  try {
    await addExampleData({ keepIds: true, withoutSubmissions: SAMPLE_SUBMISSIONS });
  } catch (err) {
    console.error('[demo] example data', err);
    void tellUser(translate('demo.loadFailed'), { severity: 'error' });
  }
}
