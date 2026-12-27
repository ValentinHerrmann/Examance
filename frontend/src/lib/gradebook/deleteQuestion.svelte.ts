/** The delete question of a grade item: checks first what else goes, then asks, then deletes. Used by the gradebook's item dialog and an item page's Settings tab. */

import { translate } from '#lib/i18n';
import { errorText } from '#lib/utils/errorText';
import type { DeleteCheck } from './deleteGradeItems';

export class DeleteQuestion {
  open = $state(false);
  busy = $state(false);
  error = $state('');
  check = $state.raw<DeleteCheck>({ endsLinks: false, waiting: 0 });

  /** What the question adds about signed-up teams that are not in the plan yet; empty when none wait. */
  waitingText = $derived(this.check.waiting ? translate('gradebook.signup.waitingDeleted', { count: this.check.waiting }) : '');

  constructor(private readonly load: () => Promise<DeleteCheck>) {}

  /** Opens the question, or shows why it cannot be asked yet. */
  ask = () =>
    this.run(async () => {
      this.check = await this.load();
      this.open = true;
    });

  /** Runs *remove* with the number of waiting teams the teacher confirmed; after a failure the question shows the current one. */
  confirm = (remove: (waiting: number) => Promise<void>) =>
    this.run(async () => {
      try {
        await remove(this.check.waiting);
        this.open = false;
      } catch (err) {
        this.check = await this.load().catch(() => this.check);
        throw err;
      }
    });

  cancel = () => {
    this.open = false;
    this.error = '';
  };

  private async run(job: () => Promise<void>): Promise<void> {
    this.busy = true;
    this.error = '';
    try {
      await job();
    } catch (err) {
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
  }
}
