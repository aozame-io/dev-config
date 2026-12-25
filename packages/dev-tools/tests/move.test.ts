/** ファイルの移動（src/move）: 動かしたあとに、何が書き直されるか */
import { expect, test } from 'bun:test';

import { move } from '../src/move/move';
import { expandMoves, rewriteAll } from '../src/move/rewrite';
import { project } from './project';

const ALIASES = { '#internal/': 'src/' };

const files = new Map([
  [
    'src/shots.ts',
    "import { pixels } from './pixels';\nimport { isOk } from './checks';\nimport { ui } from './screens/part';\nexport const shots = [pixels, isOk, ui];\n",
  ],
  ['src/pixels.ts', 'export const pixels = 1;\n'],
  ['src/checks.ts', 'export const isOk = 1;\n'],
  ['src/screens/part.ts', "import { shots } from '../shots';\nexport const ui = shots;\n"],
  ['src/screens/index.ts', 'export {};\n'],
  [
    'src/make.ts',
    "import './screens';\nconst a = ownPath('#internal/shots');\nconst b = ownPath('#internal/checks');\nconst c = await import(`./pixels`);\nconst note = 'read ./nothing and \"./pixels\" here';\n",
  ],
  [
    'tests/shots.test.ts',
    "import { shots } from '../src/shots';\nmock.module('../src/pixels', () => shots);\n",
  ],
  [
    'package.json',
    '{ "exports": { "./shots": "./src/shots.ts" }, "files": ["packages/ui/src/shots.ts", "src/pixels.ts"] }\n',
  ],
  [
    'knip.ts',
    "export default { entry: ['src/shots.ts', 'src/shots.test.ts', 'src/pixels.ts-old'] };\n",
  ],
  [
    'docs/A.md',
    'See [shots](../src/shots.ts#L3), [pixels](../src/pixels.ts) and `src/shots.ts`. Not [x](https://e.com/src/shots.ts).\n',
  ],
]);
const tracked = new Set([...files.keys(), 'packages/ui/src/shots.ts']);

test('動かしたファイル、それを指すファイル、書いてあるパスを全部書き直す', () => {
  const moves = expandMoves(
    [
      ['src/shots.ts', 'src/shots/taken.ts'],
      ['src/pixels.ts', 'src/shots/pixels.ts'],
    ],
    tracked,
  );
  expect(Object.fromEntries(rewriteAll(files, tracked, moves, ALIASES))).toEqual({
    // its own imports, seen from the new folder; a file that moved along stays next to it
    'src/shots.ts':
      "import { pixels } from './pixels';\nimport { isOk } from '../checks';\nimport { ui } from '../screens/part';\nexport const shots = [pixels, isOk, ui];\n",
    'src/screens/part.ts': "import { shots } from '../shots/taken';\nexport const ui = shots;\n",
    // an alias, a dynamic import and a string in a string; what points nowhere is left alone
    'src/make.ts':
      "import './screens';\nconst a = ownPath('#internal/shots/taken');\nconst b = ownPath('#internal/checks');\nconst c = await import(`./shots/pixels`);\nconst note = 'read ./nothing and \"./shots/pixels\" here';\n",
    'tests/shots.test.ts':
      "import { shots } from '../src/shots/taken';\nmock.module('../src/shots/pixels', () => shots);\n",
    // the same path inside a longer one is another file
    'package.json':
      '{ "exports": { "./shots": "./src/shots/taken.ts" }, "files": ["packages/ui/src/shots.ts", "src/shots/pixels.ts"] }\n',
    'knip.ts':
      "export default { entry: ['src/shots/taken.ts', 'src/shots.test.ts', 'src/pixels.ts-old'] };\n",
    'docs/A.md':
      'See [shots](../src/shots/taken.ts#L3), [pixels](../src/shots/pixels.ts) and `src/shots/taken.ts`. Not [x](https://e.com/src/shots.ts).\n',
  });
});

test('フォルダは中身ごと動き、index は短い形のまま', () => {
  const moves = expandMoves([['src/screens/', 'src/views']], tracked);
  expect([...moves]).toEqual([
    ['src/screens/part.ts', 'src/views/part.ts'],
    ['src/screens/index.ts', 'src/views/index.ts'],
  ]);
  const changed = rewriteAll(files, tracked, moves, ALIASES);
  expect(changed.get('src/make.ts')).toContain("import './views';");
  expect(changed.get('src/shots.ts')).toContain("from './views/part'");
  // seen from the new folder, the same file is still one level up
  expect(changed.has('src/screens/part.ts')).toBe(false);
});

test('git に無いものと、行き先がふさがっているものは断る', () => {
  expect(() => expandMoves([['src/nope.ts', 'src/a.ts']], tracked)).toThrow('src/nope.ts');
  expect(() => expandMoves([['src/pixels.ts', 'src/checks.ts']], tracked)).toThrow('行き先');
  // swapping two files is fine
  expect(
    expandMoves(
      [
        ['src/pixels.ts', 'src/checks.ts'],
        ['src/checks.ts', 'src/pixels.ts'],
      ],
      tracked,
    ).size,
  ).toBe(2);
});

test('設定に無い別名は触らない', () => {
  const moves = expandMoves([['src/pixels.ts', 'lib/pixels.ts']], tracked);
  const code = new Map([
    ['src/make.ts', "a('#internal/pixels'); b('#lib/pixels'); import './pixels';"],
  ]);
  const changed = rewriteAll(code, tracked, moves, { '#lib/': 'src/' });
  // 別名の指すフォルダの外に出たものは、別名では書けないのでそのまま残る
  expect(changed.get('src/make.ts')).toBe(
    "a('#internal/pixels'); b('#lib/pixels'); import '../lib/pixels';",
  );
});

async function repository(): Promise<string> {
  const root = await project({
    'src/a.ts': "import './b';\n",
    'src/b.ts': 'export {};\n',
    'copied/a.ts': "import '../src/b';\n",
    'map.json': '{ "src/b.ts": "src/deep/b.ts" }',
  });
  await Bun.$`git init -q && git add .`.cwd(root);
  return root;
}
const text = (root: string, file: string): Promise<string> => Bun.file(`${root}/${file}`).text();

test('git の中で動かし、except のファイルは書き直さない', async () => {
  const root = await repository();
  const config = { except: ['copied/**'] };
  expect(await move(root, ['src/b.ts', 'src/deep/b.ts'], config)).toBe(0);
  expect(await text(root, 'src/a.ts')).toBe("import './deep/b';\n");
  expect(await text(root, 'copied/a.ts')).toBe("import '../src/b';\n");
  expect(await Bun.$`git ls-files src`.cwd(root).text()).toBe('src/a.ts\nsrc/deep/b.ts\n');
});

test('git が無視しているファイルへの import も、動かした所から見た形に直す', async () => {
  const root = await project({
    '.gitignore': 'vendor/\nsrc/shape.js\n',
    'vendor/lib.js': 'export {};\n',
    'src/shape.ts': 'export {};\n',
    'src/shape.js': 'export {};\n',
    'src/a.ts':
      "import '../vendor/lib.js';\nimport '../vendor/lib';\nimport './shape';\nimport '../vendor';\nimport '../vendor/nope';\n",
  });
  await Bun.$`git init -q && git add .`.cwd(root);
  expect(await move(root, ['src/a.ts', 'src/deep/a.ts', 'src/shape.ts', 'src/form.ts'])).toBe(0);
  // フォルダだけの指定と、どこにも無いものは、行き先が分からないのでそのまま残る
  expect(await text(root, 'src/deep/a.ts')).toBe(
    "import '../../vendor/lib.js';\nimport '../../vendor/lib';\nimport '../form';\nimport '../vendor';\nimport '../vendor/nope';\n",
  );
});

test('--dry は何も変えず、--map は表で動かす。数の合わない指定は断る', async () => {
  const root = await repository();
  expect(await move(root, ['--map', 'map.json', '--dry'])).toBe(0);
  expect(await text(root, 'src/a.ts')).toBe("import './b';\n");
  expect(await move(root, ['--map', 'map.json'])).toBe(0);
  expect(await text(root, 'src/a.ts')).toBe("import './deep/b';\n");
  expect(await move(root, ['src/a.ts'])).toBe(2);
  expect(await move(root, [])).toBe(2);
});
