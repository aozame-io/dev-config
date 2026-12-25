/** 試験で使う、小さなプロジェクトを一時フォルダに作る */
import { afterAll } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const made: string[] = [];
afterAll(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** `files`（場所 → 中身）を書いたフォルダ */
export async function project(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-tools-')));
  made.push(root);
  await Promise.all(Object.entries(files).map(([file, text]) => Bun.write(join(root, file), text)));
  return root;
}
