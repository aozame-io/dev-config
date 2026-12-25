/** 設定に書いた構成の決まりを、まとめて確かめる所（src/architecture/check.ts） */
import { expect, spyOn, test } from 'bun:test';

import { architecture, checkArchitecture } from '../src/architecture/check';
import { project as folder } from './project';

const FILES = {
  'src/a/one.ts': "import '../b/two'; import 'node:fs';",
  'src/b/two.ts': "import '../a/one';",
  'tests/a.test.ts': '',
  'tests/deep/b.test.ts': '',
  'tests/deep/c.test.ts': '',
  'tests/fixtures/x.ts': '',
};

test('設定に書いた決まりを全部まとめて見る', async () => {
  const root = await folder(FILES);
  const { problems, files } = await checkArchitecture(root, {
    code: ['src/**/*.ts'],
    doc: 'docs/A.md',
    browser: { roots: ['src/b/**'] },
    cycles: true,
    forbidden: [{ name: 'a-b', why: 'why', from: ['src/a/**'], to: ['src/b/**'] }],
    only: [{ name: 'b-alone', why: 'why', from: ['src/b/**'], files: ['src/b/**'] }],
    layers: [{ base: 'src', order: ['a', 'b'] }],
    // 中に / のある {…} も読む（Bun の scan は、そのままだと何も返さない）
    folders: [
      {
        files: ['tests/{*,*/*}'],
        except: ['tests/fixtures/**'],
        base: ['tests', 'tests/*'],
        max: 1,
      },
    ],
    places: [{ files: ['tests/*.test.ts'], why: 'why' }],
  });
  expect(files).toBe(2);
  expect(problems.map(({ rule }) => rule)).toEqual([
    'browser',
    'cycles',
    'a-b',
    'b-alone',
    'layers',
    'budgets',
    'places',
  ]);
  expect(problems.find(({ rule }) => rule === 'budgets')?.message).toBe(
    'tests/deep/ に 2 ファイル（上限 1）\n    話題ごとのフォルダに入れる。置き場所は docs/A.md',
  );
});

test('書いていない決まりは見ない。輪は known に書いた import を除いて見る', async () => {
  const root = await folder(FILES);
  const code = ['src/**/*.ts'];
  expect(await checkArchitecture(root, { code })).toEqual({ problems: [], files: 2 });
  const cycles = { known: ['src/b/two.ts -> src/a/one.ts'] };
  expect(await checkArchitecture(root, { code, cycles })).toEqual({ problems: [], files: 2 });
});

test('何にも合わない glob は、通さずに止める', async () => {
  const root = await folder(FILES);
  const nothing = checkArchitecture(root, { code: ['lib/**/*.ts'] });
  await expect(nothing).rejects.toThrow('architecture.code に合うファイルが無い');
  const folders = [{ files: ['test/**'], base: ['test'], max: 1 }];
  const none = checkArchitecture(root, { code: ['src/**/*.ts'], folders });
  await expect(none).rejects.toThrow('architecture.folders に合うファイルが無い: test/**');
});

test('終了コードを返し、破った所と決まりの場所を書き出す', async () => {
  const root = await folder(FILES);
  const code = ['src/**/*.ts'];
  expect(await architecture(root, { code })).toBe(0);
  const said = spyOn(console, 'error').mockImplementation(() => undefined);
  expect(await architecture(root, { code, cycles: true, doc: 'docs/A.md' })).toBe(1);
  const lines = said.mock.calls.flat().join('\n');
  said.mockRestore();
  expect(lines).toContain('✗ cycles: src/a/one.ts ⇄ src/b/two.ts');
  expect(lines).toEndWith('構成の決まりに合わない所が 1 件。決まりは docs/A.md');
});
