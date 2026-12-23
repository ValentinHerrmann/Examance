/** Sends the changes that wait for the teacher (`HeldWritesBanner.svelte`); seats and teams go out with the students of the roster only (docs/dev/trash.md, "Changes that arrive after an erasure"). */
import { get } from 'svelte/store';
import { decryptCourse, decryptGradeItem, encryptCourse, encryptGradeItem } from '#lib/db/dbEncryption';
import type { QueuedRequest } from '#lib/db/schema';
import { studentsInTeams, withoutTeamMember } from '#lib/gradebook/teams';
import { seatedStudents, seatingWithout } from '#lib/participation/seating';
import { rosterServerReads, sealedApi } from '#lib/repositories/rosterRepository';
import { mapApiToCourse, mapApiToGradeItem, type CourseApi, type ItemApi } from '#lib/repositories/sealedMapping';
import { heldReasons, offlineQueue, releaseHeldWrites, rewriteQueued, withQueueHeld } from '#lib/services/offlineQueue';
import { sessionStore } from '#lib/stores/session';
import { workspaceIdStore } from '#lib/stores/workspaceState';

type Known = (studentId: string) => boolean;

/** The course change with seats and seat names of known students only; null when it names nobody else or does not open. */
async function courseBody(id: string, body: Partial<CourseApi>, isKnown: Known, key: CryptoKey): Promise<unknown> {
  if (!body.details) return null;
  const course = await decryptCourse(mapApiToCourse({ title: '', ...body, id }), key);
  const gone = new Set([...seatedStudents(course)].filter((student) => !isKnown(student)));
  if (course.decryptFailed || gone.size === 0) return null;
  return { ...body, details: sealedApi(await encryptCourse({ ...course, ...seatingWithout(course, gone) }, key)) };
}

/** The same for a grade item's teams. */
async function itemBody(id: string, body: ItemApi, isKnown: Known, key: CryptoKey): Promise<unknown> {
  const item = await decryptGradeItem(mapApiToGradeItem({ ...body, id }), key);
  const gone = [...studentsInTeams(item)].filter((student) => !isKnown(student));
  if (item.decryptFailed || gone.length === 0) return null;
  const next = gone.reduce((kept, student) => withoutTeamMember(kept, student) ?? kept, item);
  return { ...body, ...sealedApi(await encryptGradeItem(next, key)) };
}

function strippedBody(req: QueuedRequest, isKnown: Known, key: CryptoKey): Promise<unknown> | null {
  if (!req.held || req.method === 'DELETE' || !req.body) return null;
  const course = /^\/courses\/([^/?]+)$/.exec(req.url);
  if (course) return courseBody(course[1], req.body as Partial<CourseApi>, isKnown, key);
  const item = /^\/gradebook\/items\/([^/?]+)$/.exec(req.url);
  return item ? itemBody(item[1], req.body as ItemApi, isKnown, key) : null;
}

/** Takes students who are no longer in the roster out of the held seats and teams. @throws when the roster cannot be read; nothing changed then. */
async function keepRosterStudentsOnly(key: CryptoKey): Promise<void> {
  const roster = new Set((await rosterServerReads.students()).map((student) => student.id));
  await withQueueHeld(async () => {
    const workspaceId = get(workspaceIdStore) ?? undefined;
    const waiting = get(offlineQueue).filter((req) => req.workspaceId === workspaceId);
    // A student entered on this device whose own row still waits here is not on the server yet.
    waiting.filter((req) => req.method === 'PUT' && req.url.startsWith('/roster/students/')).forEach((req) => roster.add(req.url.split('/')[3]));
    const bodies = new Map<string, unknown>();
    for (const req of waiting) {
      const body = await strippedBody(req, (id) => roster.has(id), key); // NOSONAR: one change at a time
      if (body) bodies.set(req.id, body);
    }
    rewriteQueued((req) => (bodies.has(req.id) ? { url: req.url, body: bodies.get(req.id) } : null));
  });
}

/** Sends everything held. @throws when changes to seats or teams need the roster and it cannot be read; everything stays held then. */
export async function sendHeldWrites(): Promise<void> {
  const key = get(sessionStore).sessionKey;
  if (get(heldReasons).erasure && key) await keepRosterStudentsOnly(key);
  await releaseHeldWrites();
}
