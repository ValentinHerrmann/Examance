/** Deleting grade items to the trash, behind every delete button: a criterion sheet's use ends its links first (docs/dev/team_signup.md). */

import type { GradeItemRecord } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { revokeSheetUse } from '#lib/sharing/sheetShare';
import { newTrashGroup } from '#lib/trash/group';
import { failureText } from '#lib/utils/errorText';
import { closeSignup, waitingTeams } from './teamSignupSync';

const useOf = (item: GradeItemRecord) => item.rubricGroup ?? item.id;

async function step<T>(run: Promise<T>, failed: string): Promise<T> {
  try {
    return await run;
  } catch (err) {
    throw new Error(failureText(failed, err), { cause: err });
  }
}

/** What a delete takes besides the columns; the question tells the teacher. */
export interface DeleteCheck {
  /** The last column of a sheet use goes, and its links with it. */
  endsLinks: boolean;
  /** Signed-up teams that are not in the plan yet: they go with the link, never to the trash. */
  waiting: number;
}

const linkOf = (item: GradeItemRecord) => ({ courseId: item.courseId, group: useOf(item) });

/** Before an item with its own page is deleted; throws when the waiting teams cannot be read, so they never go unmentioned. */
export async function checkPageDelete(items: readonly GradeItemRecord[]): Promise<DeleteCheck> {
  if (!items[0]?.rubric) return { endsLinks: false, waiting: 0 };
  return { endsLinks: true, waiting: await step(waitingTeams(linkOf(items[0])), translate('gradebook.signup.waitingFailed')) };
}

/** The last column of its sheet use; an item of the course that cannot be opened may be another one, so it counts. */
async function isLastColumn(item: GradeItemRecord, key: CryptoKey | null): Promise<boolean> {
  if (!item.rubric) return false;
  const others = (await gradeItemRepository.getByCourse(item.courseId, key)).filter((i) => i.id !== item.id);
  return !others.some((i) => i.decryptFailed || (i.rubric && useOf(i) === useOf(item)));
}

/** Before one gradebook column is deleted. */
export async function checkColumnDelete(item: GradeItemRecord, key: CryptoKey | null): Promise<DeleteCheck> {
  return checkPageDelete((await isLastColumn(item, key)) ? [item] : []);
}

/** Ends the result links and the team sign-up link of a sheet use; a failure throws, so nothing is deleted and the teacher can try again. */
async function endLinks(item: GradeItemRecord): Promise<void> {
  await step(revokeSheetUse(item), translate('sharing.errors.revoke'));
  await step(closeSignup(linkOf(item)), translate('gradebook.signup.closeFailed'));
}

/** Deletes every column of an item with its own page as one trash entry. *confirmedWaiting*: the waiting teams the teacher was told about; more of them stop the delete. */
export async function deleteItemPage(items: readonly GradeItemRecord[], courseTitle: string, confirmedWaiting: number): Promise<void> {
  const { endsLinks, waiting } = await checkPageDelete(items);
  if (waiting > confirmedWaiting) throw new Error(translate('gradebook.signup.waitingGrew'));
  if (endsLinks) await endLinks(items[0]);
  const group = newTrashGroup();
  for (const item of items) await gradeItemRepository.delete(item.id, { group }, courseTitle); // NOSONAR: one column at a time, one trash group
}

/** Deletes one gradebook column; the last column of a sheet use takes the use's links with it. */
export async function deleteGradeColumn(item: GradeItemRecord, key: CryptoKey | null, courseTitle: string, confirmedWaiting: number): Promise<void> {
  if (await isLastColumn(item, key)) return deleteItemPage([item], courseTitle, confirmedWaiting);
  await gradeItemRepository.delete(item.id, { group: newTrashGroup() }, courseTitle);
}
