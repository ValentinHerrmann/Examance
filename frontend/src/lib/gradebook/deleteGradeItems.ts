/** Deleting grade items to the trash, behind every delete button: a criterion sheet's use ends its links first (docs/dev/team_signup.md). */

import type { GradeItemRecord } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { revokeSheetUse } from '#lib/sharing/sheetShare';
import { newTrashGroup } from '#lib/trash/group';
import { failureText } from '#lib/utils/errorText';
import { closeSignup } from './teamSignupSync';

const useOf = (item: GradeItemRecord) => item.rubricGroup ?? item.id;

async function step(run: Promise<void>, failed: string): Promise<void> {
  try {
    await run;
  } catch (err) {
    throw new Error(failureText(failed, err), { cause: err });
  }
}

/** Ends the result links and the team sign-up link of a sheet use; a failure throws, so nothing is deleted and the teacher can try again. */
async function endLinks(item: GradeItemRecord): Promise<void> {
  await step(revokeSheetUse(item), translate('sharing.errors.revoke'));
  await step(closeSignup({ courseId: item.courseId, group: useOf(item) }), translate('gradebook.signup.closeFailed'));
}

/** Deletes every column of an item with its own page as one trash entry. */
export async function deleteItemPage(items: readonly GradeItemRecord[], courseTitle: string): Promise<void> {
  if (items[0]?.rubric) await endLinks(items[0]);
  const group = newTrashGroup();
  for (const item of items) await gradeItemRepository.delete(item.id, { group }, courseTitle); // NOSONAR: one column at a time, one trash group
}

/** Deletes one gradebook column; the last column of a sheet use takes the use's links with it. */
export async function deleteGradeColumn(item: GradeItemRecord, key: CryptoKey | null, courseTitle: string): Promise<void> {
  if (item.rubric) {
    const others = (await gradeItemRepository.getByCourse(item.courseId, key)).filter((i) => i.id !== item.id && i.rubric && useOf(i) === useOf(item));
    if (!others.length) return deleteItemPage([item], courseTitle);
  }
  await gradeItemRepository.delete(item.id, { group: newTrashGroup() }, courseTitle);
}
