// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../src/lib/api/client', async (original) => ({ ...(await original<object>()), api }));

import { ApiError } from '../src/lib/api/client';
import { sendHeldWrites } from '../src/lib/courses/heldCourseWrites';
import { decryptCourse, decryptGradeItem, encryptCourse, encryptGradeItem } from '../src/lib/db/dbEncryption';
import type { CourseRecord, GradeItemRecord, SeatingPlan } from '../src/lib/db/schema';
import { sealedApi } from '../src/lib/repositories/rosterRepository';
import { mapApiToCourse, mapApiToGradeItem, type CourseApi, type ItemApi } from '../src/lib/repositories/sealedMapping';
import { clearOfflineQueue, enqueueRequest, flushOfflineQueue, heldWritesCount, offlineQueue } from '../src/lib/services/offlineQueue';
import { sessionStore } from '../src/lib/stores/session';
import { workspaceIdStore, workspaceStatusStore } from '../src/lib/stores/workspaceState';
import { hkdfMasterKey } from './helpers/keys';

const plan: SeatingPlan = { id: 'p', name: 'Raum', cols: 2, rows: 2, front: 'top', cells: ['0,0', '1,0', '0,1'], seats: { '0,0': 'anna', '1,0': 'ben', '0,1': 'neu' }, dayChange: { date: '2026-10-01', seats: { '0,0': 'anna' } } };
const course: CourseRecord = { id: 'c', title: '10a', seatingPlans: [plan], seatNames: { anna: 'Anni', ben: 'Benni' } };
const item: GradeItemRecord = { id: 'i', courseId: 'c', title: 'Referat', teams: [{ id: 't', name: 'A', memberIds: ['anna', 'ben'] }], examRowPicks: { anna: 'row' } } as GradeItemRecord;
let key: CryptoKey;

describe('held changes to seats and teams, sent by the teacher', () => {
  beforeEach(async () => {
    Object.values(api).forEach((fn) => fn.mockReset().mockResolvedValue(undefined));
    key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(4), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12), email: 'a@b.de' });
    workspaceIdStore.set('w');
    workspaceStatusStore.set({ state: 'ok' });
    await flushOfflineQueue();
    await clearOfflineQueue();

    const since = async () => {
      throw new ApiError(409, 'ERR_ERASED_SINCE', 'A student was deleted.');
    };
    api.patch.mockImplementation(since);
    api.put.mockImplementation(since);
    enqueueRequest('/courses/c', 'PATCH', { title: '10a', details: sealedApi(await encryptCourse(course, key)) });
    enqueueRequest('/gradebook/items/i', 'PUT', { ...sealedApi(await encryptGradeItem(item, key)), course_id: 'c' });
    await flushOfflineQueue();
    expect(get(heldWritesCount)).toBe(2);
    api.patch.mockReset().mockResolvedValue(undefined);
    api.put.mockReset().mockResolvedValue(undefined);
  });

  it('keep the students of the roster and those whose own row still waits', async () => {
    enqueueRequest('/roster/students/neu', 'PUT', {});
    api.get.mockResolvedValue([{ id: 'ben' }]);
    await sendHeldWrites();

    const sentCourse = await decryptCourse(mapApiToCourse({ id: 'c', ...(api.patch.mock.calls[0][1] as Omit<CourseApi, 'id'>) }), key);
    expect(sentCourse).toMatchObject({ title: '10a', seatNames: { ben: 'Benni' } });
    expect(sentCourse.seatingPlans?.[0]).toMatchObject({ seats: { '1,0': 'ben', '0,1': 'neu' }, dayChange: { seats: {} } });
    const sentItem = await decryptGradeItem(mapApiToGradeItem({ id: 'i', ...(api.put.mock.calls[0][1] as Omit<ItemApi, 'id'>) }), key);
    expect(sentItem).toMatchObject({ courseId: 'c', title: 'Referat', teams: [{ memberIds: ['ben'] }] });
    expect(sentItem.examRowPicks).toBeUndefined();
    expect(get(offlineQueue)).toEqual([]);
  });

  it('stay as they are while the roster cannot be read', async () => {
    api.get.mockRejectedValue(new ApiError(0, 'ERR_NETWORK', 'No response.'));
    const before = get(offlineQueue);
    await expect(sendHeldWrites()).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    expect(get(offlineQueue)).toEqual(before);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('go out unchanged when everyone is still there', async () => {
    const [change] = get(offlineQueue);
    api.get.mockResolvedValue([{ id: 'anna' }, { id: 'ben' }, { id: 'neu' }]);
    await sendHeldWrites();
    expect(api.patch.mock.calls[0][1]).toEqual(change.body);
  });
});
