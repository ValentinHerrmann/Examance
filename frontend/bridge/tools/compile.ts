/** Compile tools: an exercise (stored or a draft body) or one sheet of an exam, through `../compile.ts`. */
import { z } from 'zod';
import { compileExam, compileExercise, type CompileDeps } from '../compile';
import { answer, has, WRITES_NEW_FILES, type ToolContext } from './common';

const output = {
  solution: z.boolean().optional().describe('Compile the solution sheet instead of the task sheet.'),
  save_pdf: z.boolean().optional().describe('Write the PDF into the cache folder and return its path; the next compile of the same document replaces it.'),
  pdf_path: z.string().optional().describe('A new .pdf file under the working directory (implies save_pdf); an existing file is never replaced.'),
};

export function registerCompileTools(ctx: ToolContext, deps: CompileDeps): void {
  if (has(ctx, 'exercises:read')) {
    ctx.server.registerTool(
      'compile_exercise',
      {
        title: 'Compile an exercise',
        description: 'Compiles a stored exercise or a draft LaTeX body exactly like the app and reports LaTeX errors. Use it before exercise_create/exercise_update.',
        inputSchema: { exercise_id: z.string().optional(), latex_body: z.string().optional(), name: z.string().optional(), ...output },
        annotations: WRITES_NEW_FILES,
      },
      (args) => answer(ctx, 'compile_exercise', () => compileExercise(deps, { exerciseId: args.exercise_id, latexBody: args.latex_body, name: args.name, solution: args.solution, savePdf: args.save_pdf, pdfPath: args.pdf_path })),
    );
  }
  // An exam compiles its exercises' resources and library MC members, which are read with exercises:read.
  if (has(ctx, 'exams:read') && has(ctx, 'exercises:read')) {
    ctx.server.registerTool(
      'compile_exam',
      {
        title: 'Compile an exam',
        description: 'Compiles the task sheet (or the solution) of one exam version and reports LaTeX errors.',
        inputSchema: { exam_id: z.string(), version: z.string().optional().describe('Version id or label, e.g. "B".'), ...output },
        annotations: WRITES_NEW_FILES,
      },
      (args) => answer(ctx, 'compile_exam', () => compileExam(deps, { examId: args.exam_id, version: args.version, solution: args.solution, savePdf: args.save_pdf, pdfPath: args.pdf_path })),
    );
  }
}
