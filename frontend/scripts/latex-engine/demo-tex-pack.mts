// Builds the demo's TeX files (issue #608, docs/dev/demo.md): what the template, the example data, the editor's snippets and every lazy subject package read, plus the rest of each package touched, as one ZIP
// laid out like the API (`texlive/…`, `latex-assets/…`, each with its index.json).
// Usage: npm run demo:tex-pack -- <out.zip>   or   npm run demo:tex-pack -- --tag   (prints the release tag, no TeX Live needed). Tree: TEXLIVE_ROOT.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import type { ExerciseRecord } from '#lib/db/schema';
import { SHARED_EXERCISES } from '#lib/demo/sharedLibrary';
import { extractSourceMap } from '#lib/latex/sourceMap';
import { LAZY_PACKAGES } from '#lib/latex/packages';
import { SUBJECT_SNIPPETS } from '#lib/latex/subjectSnippets';
import { compareCodeUnits } from '#lib/utils/compare';
import { openLocalCompiler } from './localCompile.mts';
import { assetFiles, localFile, localManifest, localSource } from './localTree.mts';
import { exerciseDoc, SUBJECT_TASKS, TEMPLATE_SAMPLES, type SampleExercise } from './samples';

/** The files whose change asks for a new pack; the tag is their hash, never the archive's (a dumped format differs on every install). */
const INPUTS = [
  '../backend/latex-assets',
  '../backend/latex-texlive',
  '../backend/app/services/latex_package_rules.json',
  '../docs/demo-instance/data/library.json',
  'scripts/latex-engine/demo-tex-pack.mts',
  'scripts/latex-engine/samples.ts',
  'src/lib/latex/subjectSnippets.ts',
  'src/lib/latex/engine/templateFiles.json',
  'static/example-data/example.json',
];

const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

function filesUnder(entry: string): string[] {
  if (fs.statSync(entry).isFile()) return [entry];
  return (fs.readdirSync(entry, { recursive: true }) as string[]).map((rel) => path.join(entry, rel)).filter((f) => fs.statSync(f).isFile()).sort(compareCodeUnits);
}

function releaseTag(): string {
  const snapshot = /^ARG TL_SNAPSHOT=(.+)$/m.exec(fs.readFileSync('../backend/Dockerfile', 'utf8'))?.[1] ?? '';
  const parts = INPUTS.flatMap(filesUnder).map((file) => `${file}\0${sha256(fs.readFileSync(file))}`);
  return `demo-tex-${sha256([snapshot, ...parts].join('\n')).slice(0, 12)}`;
}

/** The package or font family a tree file belongs to (`texmf-dist/tex/latex/listings/`, `texmf-dist/fonts/opentype/public/lm/`), so another option or a bold word finds its file too; anything else stands alone. */
function packageDir(file: string): string | null {
  return /^texmf-dist\/(?:tex\/[^/]+|fonts\/(?:opentype|type1|tfm)\/public)\/[^/]+\//.exec(file)?.[0] ?? null;
}

/** The editor's subject snippets, one document per subject. */
function snippets(): SampleExercise[] {
  return [...new Set(SUBJECT_SNIPPETS.map((macro) => macro.category))].map((category) => ({
    name: `Bausteine ${category}`,
    body: SUBJECT_SNIPPETS.filter((macro) => macro.category === category).map((macro) => macro.preview).join('\n\n'),
  }));
}

function exercises(): SampleExercise[] {
  const example = JSON.parse(fs.readFileSync('static/example-data/example.json', 'utf8')) as { exercises: ExerciseRecord[] };
  return [
    ...example.exercises.map((ex) => ({ name: ex.name ?? '', body: ex.latexBody })),
    ...SHARED_EXERCISES.map((ex) => ({ name: ex.name, body: ex.latex })),
    ...SUBJECT_TASKS,
    ...snippets(),
    // Triggers of the packages no sample task uses still load them.
    { name: 'Pakete', body: LAZY_PACKAGES.map((lazy) => `% ${lazy.triggers[0]}`).join('\n') },
  ];
}

async function recordFiles(): Promise<Set<string>> {
  const read = new Set<string>(JSON.parse(fs.readFileSync('src/lib/latex/engine/templateFiles.json', 'utf8')) as string[]);
  const { compile } = await openLocalCompiler(localSource((rel) => read.add(rel)));
  const documents = [
    ...TEMPLATE_SAMPLES.map((sample) => ({ name: sample.id, tex: sample.build(sample.exercises) })),
    ...exercises().map((ex) => ({ name: ex.name, tex: exerciseDoc(ex, true) })),
  ];
  for (const { name, tex } of documents) {
    const { errors } = await compile(extractSourceMap(tex).tex); // NOSONAR: one after another on one tree
    if (errors.length > 0) throw new Error(`${name}: ${errors.join('; ')}`);
    console.log(`${name}: ${read.size} files so far`);
  }
  return read;
}

const arg = process.argv[2];
if (arg === '--tag') {
  console.log(releaseTag());
} else {
  if (!arg) throw new Error('usage: demo-tex-pack.mts <out.zip> | --tag');
  const read = await recordFiles();
  const dirs = new Set([...read].map(packageDir).filter((dir) => dir !== null));
  const all = localManifest().files;
  const kept = Object.keys(all).filter((file) => read.has(file) || dirs.has(packageDir(file) ?? '')).sort(compareCodeUnits);
  const zip: Zippable = {};
  for (const file of kept) zip[`texlive/${file}`] = localFile(file);
  const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  zip['texlive/index.json'] = json({ version: releaseTag(), files: Object.fromEntries(kept.map((file) => [file, all[file]])) });
  const assets = assetFiles();
  for (const { path: file, content } of assets) zip[`latex-assets/${file}`] = content;
  zip['latex-assets/index.json'] = json({ files: assets.map(({ path: file, content }) => ({ path: file, sha256: sha256(content) })) });
  const bytes = zipSync(zip, { level: 9 });
  fs.writeFileSync(arg, bytes);
  console.log(`${arg}: ${read.size} files read, ${kept.length} packed, ${(kept.reduce((sum, file) => sum + all[file], 0) / 2 ** 20).toFixed(1)} MiB, zipped ${(bytes.length / 2 ** 20).toFixed(1)} MiB, sha256 ${sha256(bytes)}`);
}
