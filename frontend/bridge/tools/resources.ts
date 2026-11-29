/** Resource-file tools (`exercises:read`, `exercises:write`): the images and PDFs an exercise includes, moved between the library and local files under the working directory or the cache (`../files.ts`). Like the app's editor, a file change edits the exercise's current version in place. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { localFile } from '../files';
import { answer, has, idPart, type ToolContext } from './common';

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.pdf': 'application/pdf' };
const EXTS = Object.keys(TYPES);
const MAX_BYTES = 5 * 1024 * 1024;

async function resourceId(ctx: ToolContext, exerciseId: string, filename: string): Promise<string> {
  const rows = await ctx.api.get<{ id: string; filename: string }[]>(`/exercises/${idPart(exerciseId)}/resources`);
  const row = rows.find((r) => r.filename === filename);
  if (!row) throw new Error(`Exercise ${exerciseId} has no file '${filename}'. Its files: ${rows.map((r) => r.filename).join(', ') || 'none'}.`);
  return row.id;
}

export function registerResourceTools(ctx: ToolContext): void {
  const { server, api, config } = ctx;
  if (has(ctx, 'exercises:read')) {
    server.registerTool(
      'exercise_resource_download',
      { title: 'Download an exercise file', description: `Saves one of an exercise's files to a local ${EXTS.join('/')} path under the working directory.`, inputSchema: { exercise_id: z.string(), filename: z.string(), path: z.string() } },
      (args) =>
        answer(ctx, 'exercise_resource_download', async () => {
          const target = localFile(config, args.path, EXTS, 'path');
          const id = await resourceId(ctx, args.exercise_id, args.filename);
          const { bytes } = await api.bytes(`/exercises/${idPart(args.exercise_id)}/resources/${idPart(id)}`);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.writeFile(target, bytes);
          return { path: target, bytes: bytes.length };
        }),
    );
  }
  if (!has(ctx, 'exercises:write')) return;
  server.registerTool(
    'exercise_resource_add',
    {
      title: 'Attach a file to an exercise',
      description: String.raw`Uploads a local PNG, JPG or PDF (at most 5 MB, under the working directory) to an exercise, for \includegraphics{<filename>}. A file with the same name is replaced. Edits the current version in place, as the app's editor does.`,
      inputSchema: { exercise_id: z.string(), file_path: z.string(), filename: z.string().optional().describe('Name in the exercise; default: the local file name.') },
    },
    (args) =>
      answer(ctx, 'exercise_resource_add', async () => {
        const source = localFile(config, args.file_path, EXTS, 'file_path');
        if ((await fs.stat(source)).size > MAX_BYTES) throw new Error('The file is larger than 5 MB.');
        const content = await fs.readFile(source);
        const filename = args.filename ?? path.basename(source);
        const row = await api.post<{ filename: string; byte_size: number }>(`/exercises/${idPart(args.exercise_id)}/resources`, {
          filename,
          mime_type: TYPES[path.extname(filename).toLowerCase()] ?? TYPES[path.extname(source).toLowerCase()],
          content_b64: content.toString('base64'),
        });
        return { filename: row.filename, bytes: row.byte_size };
      }),
  );
  server.registerTool(
    'exercise_resource_rename',
    { title: 'Rename an exercise file', description: 'Renames a file of an exercise. Update the \\includegraphics names in its LaTeX too (exercise_update).', inputSchema: { exercise_id: z.string(), filename: z.string(), new_filename: z.string() } },
    (args) =>
      answer(ctx, 'exercise_resource_rename', async () => {
        const id = await resourceId(ctx, args.exercise_id, args.filename);
        return api.patch(`/exercises/${idPart(args.exercise_id)}/resources/${idPart(id)}`, { filename: args.new_filename }).then((r: any) => ({ filename: r.filename }));
      }),
  );
  server.registerTool(
    'exercise_resource_delete',
    { title: 'Delete an exercise file', description: 'Removes a file from an exercise.', inputSchema: { exercise_id: z.string(), filename: z.string() }, annotations: { destructiveHint: true } },
    (args) =>
      answer(ctx, 'exercise_resource_delete', async () => {
        await api.delete(`/exercises/${idPart(args.exercise_id)}/resources/${idPart(await resourceId(ctx, args.exercise_id, args.filename))}`);
        return 'Deleted.';
      }),
  );
}
