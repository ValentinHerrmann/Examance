/** `students:read`: who sat the exam, with only what grading and talking to the teacher need (name, fallback code, class position, version); never e-mail, student number, Mebis/Artemis ids, time extensions or pseudonyms. */
import { z } from 'zod';
import { findVersion, hasSeveralVersions, versionIdOf } from '#lib/exam/versions';
import { loadExam, loadStudents, loadSubmissions, studentName } from '../results';
import { buildSubmissionMapWith } from '#lib/utils/submissionJoin';
import { answer, READ_TOOL } from './common';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';

export function registerStudentTools(ctx: StudentContext): void {
  if (!ctx.requested.has('students:read')) return;
  ctx.server.registerTool(
    'students_list',
    {
      title: 'List an exam\'s students',
      description: `Display name, fallback code, class position, exam version and the submission id once scanned. Contact data and ids stay out on purpose. ${LOCAL_ONLY}`,
      inputSchema: { exam_id: z.string() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'students_list', async () => {
        requireStudentScope(ctx, 'students:read');
        const [{ exam }, submissions, students, keys] = await Promise.all([loadExam(ctx, args.exam_id), loadSubmissions(ctx, args.exam_id), loadStudents(ctx, ctx.keys, args.exam_id), ctx.keys.get()]);
        const map = await buildSubmissionMapWith(keys.master, submissions, students ?? []);
        const several = hasSeveralVersions(exam);
        return (students ?? []).map((st) => {
          const sub = map.get(st.pseudonymHmac);
          return {
            name: studentName(st),
            fallback_code: st.fallbackCode,
            class_position: st.classPosition,
            version: several ? findVersion(exam, versionIdOf(sub ?? st, exam)).label : undefined,
            submission_id: sub?.id,
            unreadable: st.decryptFailed ? true : undefined,
          };
        });
      }),
  );
}
