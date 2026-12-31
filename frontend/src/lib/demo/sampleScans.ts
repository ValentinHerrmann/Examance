/** The two booklets of the example exam a visitor imports themselves (issue #608): left out of the seed, offered on its scan page. */
export const SAMPLE_EXAM_ID = 'daaafa06-78f1-45b7-89f0-6a803e0f6630';
export const SAMPLE_SUBMISSIONS: ReadonlySet<string> = new Set(['ce0d8c12-e53f-4608-b145-ace1e70aa276', '3084c6ba-a77f-4c4b-a646-1a8921fc944a']);
/** Papers the example exam has once both are in. */
export const SAMPLE_MISSING_BELOW = 8;
export const SAMPLE_FILES = ['07.pdf', '08.pdf'].map((name) => ({ name: `Beispielscan-${name}`, url: `/example-data/scans/${name}` }));

export async function loadSampleScans(): Promise<File[]> {
  return Promise.all(SAMPLE_FILES.map(async ({ name, url }) => new File([await (await fetch(url)).blob()], name, { type: 'application/pdf' })));
}
