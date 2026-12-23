/** Local files of the connector: only real files inside the working folder or the cache, new files unless the connector names them itself, owner-only temporary folders. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileExercise, type CompileDeps } from '../bridge/compile';
import type { BridgeConfig } from '../bridge/config';
import { privateTempDir, readLocalFile, sweepStaleTempDirs, writeLocalFile } from '../bridge/files';

const PDF = ['.pdf'];
const bytes = new TextEncoder().encode('new');
let base: string;
let work: string;
let outside: string;
let config: BridgeConfig;

beforeEach(async () => {
  base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'bridge-files-')));
  work = path.join(base, 'work');
  outside = path.join(base, 'outside');
  await fs.mkdir(work);
  await fs.mkdir(outside);
  config = { cacheDir: path.join(base, 'cache') } as BridgeConfig;
  vi.spyOn(process, 'cwd').mockReturnValue(work);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(base, { recursive: true, force: true });
});

describe('local files of the connector', () => {
  it('writes a new file with its folders for the owner only', async () => {
    const file = await writeLocalFile(config, path.join(work, 'out', 'a.pdf'), PDF, 'pdf_path', bytes);
    expect(await fs.readFile(file, 'utf8')).toBe('new');
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    expect((await fs.stat(path.dirname(file))).mode & 0o777).toBe(0o700);
  });

  it('refuses an existing file and leaves it as it is', async () => {
    const file = path.join(work, 'a.pdf');
    await fs.writeFile(file, 'old');
    await expect(writeLocalFile(config, file, PDF, 'pdf_path', bytes)).rejects.toThrow(/exists already/);
    expect(await fs.readFile(file, 'utf8')).toBe('old');
    await writeLocalFile(config, file, PDF, 'pdf_path', bytes, { overwrite: true });
    expect(await fs.readFile(file, 'utf8')).toBe('new');
  });

  it('names a missing file', async () => {
    const file = path.join(work, 'none.pdf');
    await expect(readLocalFile(config, file, PDF, 'pdf_path', 100)).rejects.toThrow(`${file} does not exist.`);
  });

  it('works through a linked working folder', async () => {
    const link = path.join(base, 'link');
    await fs.symlink(work, link);
    vi.mocked(process.cwd).mockReturnValue(link);
    expect(await writeLocalFile(config, path.join(link, 'a.pdf'), PDF, 'pdf_path', bytes)).toBe(path.join(work, 'a.pdf'));
  });

  it.each([false, true])('refuses a linked file for reading and writing (overwrite: %s)', async (overwrite) => {
    const target = path.join(outside, 'a.pdf');
    await fs.writeFile(target, 'old');
    const link = path.join(work, 'a.pdf');
    await fs.symlink(target, link);
    await expect(readLocalFile(config, link, PDF, 'file_path', 100)).rejects.toThrow(/symbolic link/);
    await expect(writeLocalFile(config, link, PDF, 'pdf_path', bytes, { overwrite })).rejects.toThrow(/symbolic link/);
    expect(await fs.readFile(target, 'utf8')).toBe('old');
  });

  it('refuses a linked folder that leads outside', async () => {
    await fs.writeFile(path.join(outside, 'a.pdf'), 'old');
    await fs.symlink(outside, path.join(work, 'dir'));
    await expect(readLocalFile(config, path.join(work, 'dir', 'a.pdf'), PDF, 'file_path', 100)).rejects.toThrow(/must be a/);
    await expect(writeLocalFile(config, path.join(work, 'dir', 'sub', 'b.pdf'), PDF, 'pdf_path', bytes)).rejects.toThrow(/must be a/);
    expect(await fs.readdir(outside)).toEqual(['a.pdf']);
  });

  it('refuses a linked folder whose target does not exist', async () => {
    await fs.symlink(path.join(outside, 'later'), path.join(work, 'dir'));
    await expect(writeLocalFile(config, path.join(work, 'dir', 'b.pdf'), PDF, 'pdf_path', bytes)).rejects.toThrow();
    expect(await fs.readdir(outside)).toEqual([]);
  });

  it('reads a file inside the working folder', async () => {
    await fs.writeFile(path.join(work, 'a.pdf'), 'mine');
    expect((await readLocalFile(config, path.join(work, 'a.pdf'), PDF, 'file_path', 100)).content.toString()).toBe('mine');
  });
});

describe('compile output', () => {
  const engine = { compile: vi.fn(async () => ({ success: true, pdfBytes: bytes, missingGraphics: [], log: '' })) };
  const deps = () => ({ api: {}, config, engine, packages: () => [], serverAllowed: false }) as unknown as CompileDeps;

  it('refuses a taken pdf_path before it compiles, and replaces its own file in the cache', async () => {
    const pdfPath = path.join(work, 'draft.pdf');
    expect((await compileExercise(deps(), { latexBody: 'x', pdfPath })).pdf_path).toBe(pdfPath);
    engine.compile.mockClear();
    await expect(compileExercise(deps(), { latexBody: 'x', pdfPath })).rejects.toThrow(/exists already.*Nothing was compiled/);
    await expect(compileExercise(deps(), { latexBody: 'x', pdfPath: path.join(outside, 'a.pdf') })).rejects.toThrow(/must be a/);
    await expect(compileExercise(deps(), { latexBody: 'x', pdfPath: path.join(work, 'new', 'a.txt') })).rejects.toThrow(/must be a/);
    expect(engine.compile).not.toHaveBeenCalled();
    expect(await fs.readdir(work)).toEqual(['draft.pdf']);
    const first = await compileExercise(deps(), { latexBody: 'x', name: 'Draft', savePdf: true });
    expect((await compileExercise(deps(), { latexBody: 'x', name: 'Draft', savePdf: true })).pdf_path).toBe(first.pdf_path);
  });
});

describe('temporary folders for student files', () => {
  it('names the running connector, stays while it runs and goes once its process ended', async () => {
    vi.spyOn(os, 'tmpdir').mockReturnValue(base);
    const ended = spawnSync(process.execPath, ['-e', '']).pid;
    const old = path.join(base, `examance-scans-${ended}-abc`);
    const running = path.join(base, `examance-scans-${process.ppid}-abc`);
    const unnamed = path.join(base, 'examance-scans-abcdef');
    for (const dir of [old, running, unnamed]) await fs.mkdir(dir);
    const longAgo = new Date(Date.now() - 24 * 3600_000);
    await fs.utimes(running, longAgo, longAgo);
    await sweepStaleTempDirs();
    expect((await fs.readdir(base)).filter((n) => n.startsWith('examance-scans-'))).toEqual([path.basename(running), path.basename(unnamed)].sort((a, b) => a.localeCompare(b)));
    expect(path.basename(await privateTempDir())).toMatch(new RegExp(String.raw`^examance-scans-${process.pid}-`));
  });
});
