/** カバレッジの下限と、数えられていないファイル（src/coverage.ts） */
import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { coverage, coverageReport } from '../src/coverage';
import { project } from './project';

type Counts = [lines: number, linesHit: number, functions: number, functionsHit: number];

/** `counts` に書いたファイルだけが載った報告のあるプロジェクト */
async function tested(counts: Record<string, Counts>, files: Record<string, string> = {}) {
  const lcov = Object.entries(counts).map(
    ([file, [lf, lh, fnf, fnh]]) =>
      `TN:\nSF:${file}\nFNF:${String(fnf)}\nFNH:${String(fnh)}\nDA:1,1\nLF:${String(lf)}\nLH:${String(lh)}\nend_of_record`,
  );
  const sources = Object.fromEntries(
    Object.keys(counts).map((file) => [file, 'export const a = 1;']),
  );
  return project({ ...sources, ...files, 'coverage/lcov.info': lcov.join('\n') });
}
const FILES = ['src/**/*.{ts,tsx,js}'];

test('どのファイルも下限に届いていれば通る', async () => {
  const root = await tested({ 'src/a.ts': [100, 90, 10, 9], 'src/b.tsx': [10, 10, 0, 0] });
  const { ok, summary } = await coverageReport(root, { files: FILES });
  expect(ok).toBe(true);
  expect(summary).toContain('### Coverage (2 files)');
  expect(summary).toContain('| lines | 90.91% | 90.00% per file |');
  expect(summary).not.toContain('Below');
});

test.each<[string, Counts]>([
  ['行', [100, 89, 10, 10]],
  ['関数', [100, 100, 10, 8]],
])('合計が足りていても、%sが下限より低いファイルがあれば落ちる', async (_what, low) => {
  const root = await tested({ 'src/a.ts': low, 'src/big.ts': [9000, 9000, 900, 900] });
  const { ok, summary } = await coverageReport(root, { files: FILES });
  expect(ok).toBe(false);
  expect(summary).toContain('**Below 90.00%:**\n\n- src/a.ts: lines ');
  // 下限は、リポジトリごとに変えられる
  const lower = await coverageReport(root, { files: FILES, min: 0.8 });
  expect(lower.ok).toBe(true);
});

test('試験がどれも読まないファイルは落ち、型だけのファイルと except は数えない', async () => {
  const root = await tested(
    { 'src/a.ts': [1, 1, 1, 1] },
    {
      'src/forgotten.ts': 'export const b = 1;',
      'src/entry.ts': 'console.log(1);',
      'src/types.ts': "import type { X } from './x'; export type Y = X;",
      'src/z.d.ts': 'declare const z: 1; export default z;',
    },
  );
  const { ok, summary } = await coverageReport(root, { files: FILES, except: ['src/entry.*'] });
  expect(ok).toBe(false);
  expect(summary).toEndWith('**Not loaded by any test (counted as 0%):**\n\n- src/forgotten.ts');
});

test('報告が無いときと、glob に何も合わないときは、通さずに止める', async () => {
  const root = await tested({ 'src/a.ts': [1, 1, 1, 1] });
  await expect(coverageReport(root, { files: ['lib/**'] })).rejects.toThrow('coverage.files');
  await expect(coverageReport(root, { files: FILES, report: 'x.info' })).rejects.toThrow(
    'x.info が無い',
  );
});

test('終了コードを返し、GitHub Actions のまとめにも書く', async () => {
  const good = await tested({ 'src/a.ts': [1, 1, 1, 1] });
  const summary = join(good, 'summary.md');
  expect(await coverage(good, { files: FILES }, summary)).toBe(0);
  expect(await Bun.file(summary).text()).toContain('### Coverage (1 files)');
  const bad = await tested({ 'src/a.ts': [2, 1, 1, 1] });
  expect(await coverage(bad, { files: FILES }, '')).toBe(1);
});
