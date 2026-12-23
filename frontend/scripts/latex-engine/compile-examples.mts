// Every exercise of the in-app example data (static/example-data/) must compile, as task sheet and as solution, without a TeX error.
// Usage: npm run latex:examples   (tree: TEXLIVE_ROOT)
import fs from 'node:fs';
import path from 'node:path';
import type { ExerciseRecord } from '#lib/db/schema';
import { extractSourceMap } from '#lib/latex/sourceMap';
import { openLocalCompiler } from './localCompile.mts';
import { exerciseDoc } from './samples';

const { exercises } = JSON.parse(fs.readFileSync(path.resolve('static/example-data/example.json'), 'utf8')) as { exercises: ExerciseRecord[] };
const { compile } = await openLocalCompiler();
let failed = 0;
for (const exercise of exercises) {
  const name = exercise.name ?? '';
  for (const solution of [false, true]) {
    const { errors } = await compile(extractSourceMap(exerciseDoc({ name, body: exercise.latexBody }, solution)).tex); // NOSONAR: one after another on one tree
    if (errors.length > 0) failed++;
    console.log(`${name}${solution ? ' (solution)' : ''}: ${errors.join('; ') || 'ok'}`);
  }
}
if (exercises.length === 0 || failed > 0) process.exitCode = 1;
