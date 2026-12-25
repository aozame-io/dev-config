/** 構成の決まり（src/architecture）。小さなプロジェクトで、破った所だけを知らせるか */
import { expect, test } from 'bun:test';

import { type Graph, readGraph } from '../src/architecture/graph';
import {
  browserProblems,
  budgetProblems,
  cycleProblems,
  forbiddenProblems,
  layerProblems,
  onlyProblems,
  placeProblems,
  type Problem,
} from '../src/architecture/rules';
import { project as folder } from './project';

/** `files` でできたプロジェクトの import のグラフ */
async function project(files: Record<string, string>): Promise<Graph> {
  const root = await folder({
    'package.json': JSON.stringify({ name: 'p', imports: { '#internal/*': './src/*' } }),
    ...files,
  });
  return readGraph(root, ['src/**/*.{ts,tsx}', 'packages/**/*.ts']);
}

/** The first line of each problem: what was found, without the advice. */
const found = (problems: Problem[]): string[] =>
  problems.map((p) => p.message.split('\n')[0] ?? '');

test('実行時に残る import を別名も通して読み、型だけの import は分けて持つ', async () => {
  const graph = await project({
    'src/a.tsx': `import type { T } from './types';
import { type U, b } from '#internal/b';
import './a.css';
import { join } from 'node:path';
import react from 'react';
// Bun.file is only named in a comment
export const a = async (t: T, u: U) => [b, join, react, <i />, await import('./lazy'), t, u];`,
    'src/b.ts': 'export const b = typeof Bun === "undefined" ? 1 : Bun.version; export type U = 1;',
    'src/types.ts': 'export type T = 1;',
    'src/lazy.ts': 'export {};',
    'src/a.css': 'a { color: red }',
  });
  expect(graph.get('src/a.tsx')).toEqual({
    edges: [
      { to: 'src/b.ts', spec: '#internal/b', dynamic: false },
      { to: 'src/a.css', spec: './a.css', dynamic: false },
      { to: 'src/lazy.ts', spec: './lazy', dynamic: true },
    ],
    externals: ['node:path', 'react'],
    types: { edges: [{ to: 'src/types.ts', spec: './types', dynamic: false }], externals: [] },
    usesBun: false,
  });
  expect(graph.get('src/b.ts')?.usesBun).toBe(true);
  expect([...graph.keys()]).toEqual(['src/a.tsx', 'src/b.ts', 'src/lazy.ts', 'src/types.ts']);
});

test('browser: ブラウザーのコードから、いくつ挟んでも Node や Bun を使うファイルに届かない', async () => {
  const graph = await project({
    'src/client/main.ts': "import '../shared';",
    'src/shared.ts': "import './disk'; import './bunny';",
    'src/disk.ts': "import { readFile } from 'node:fs/promises'; export { readFile };",
    'src/bunny.ts': 'export const text = Bun.file("a").text();',
    'src/dev/server.ts': "import 'node:http'; import './disk';",
  });
  const roots = ['src/client/**'];
  expect(found(browserProblems(graph, { roots, known: [] })).toSorted()).toEqual([
    'src/bunny.ts <- src/shared.ts <- src/client/main.ts',
    'src/disk.ts <- src/shared.ts <- src/client/main.ts',
  ]);
  const known = ['src/disk.ts <- src/shared.ts <- src/client/main.ts', 'src/gone.ts <- src/a.ts'];
  expect(found(browserProblems(graph, { roots, known }))).toEqual([
    'src/bunny.ts <- src/shared.ts <- src/client/main.ts',
    'src/gone.ts <- src/a.ts',
  ]);
});

test('cycles: 輪を見つける。import() と型だけの import は輪に数えない', async () => {
  const graph = await project({
    'src/a.ts': "import { b } from './b'; export const a = () => b;",
    'src/b.ts': "import { c } from './c'; export const b = () => c;",
    'src/c.ts': "import { a } from './a'; export const c = () => a;",
    'src/d.ts': "import type { E } from './e'; export const d = (e: E) => e;",
    'src/e.ts': "import { d } from './d'; export type E = 1; export const e = d;",
    'src/f.ts': "import { g } from './g'; export const f = g;",
    'src/g.ts': "export const g = () => import('./f');",
  });
  expect(found(cycleProblems(graph, []))).toEqual(['src/a.ts ⇄ src/b.ts ⇄ src/c.ts']);
  expect(cycleProblems(graph, ['src/c.ts -> src/a.ts'])).toEqual([]);
  expect(found(cycleProblems(graph, ['src/c.ts -> src/a.ts', 'src/x.ts -> src/y.ts']))).toEqual([
    'src/x.ts -> src/y.ts',
  ]);
});

test('forbidden: フォルダの向き、サーバー側だけ、入口からなら通す', async () => {
  const graph = await project({
    'src/client/preview/p.ts': "import '../manager/m'; import '../shared';",
    'src/client/manager/m.ts': 'export {};',
    'src/client/shared.ts': 'export {};',
    'src/build.ts': "import 'node:fs'; import './client/shared';",
    'src/pure.ts': "import './client/shared';",
    'src/api.ts': 'export {};',
    'packages/x/a.ts': "import '#internal/api'; import '../../src/api';",
  });
  const rule = { why: 'why', known: [] };
  const preview = {
    ...rule,
    name: 'a',
    from: ['src/client/preview/**'],
    to: ['src/client/manager/**'],
  };
  expect(forbiddenProblems(graph, [preview])).toEqual([
    { rule: 'a', message: 'src/client/preview/p.ts -> src/client/manager/m.ts\n    why' },
  ]);
  const server = { ...rule, name: 'b', from: ['src/**'], to: ['src/client/**'], fromServer: true };
  expect(found(forbiddenProblems(graph, [server]))).toEqual([
    'src/build.ts -> src/client/shared.ts',
  ]);
  const entry = { ...rule, name: 'c', from: ['packages/**'], to: ['src/**'], allowSpec: /^#/u };
  expect(found(forbiddenProblems(graph, [entry]))).toEqual(['packages/x/a.ts -> src/api.ts']);
  const except = { ...server, fromServer: false, exceptFrom: ['src/client/**', 'src/pure.ts'] };
  expect(found(forbiddenProblems(graph, [except]))).toEqual([
    'src/build.ts -> src/client/shared.ts',
  ]);
  const entries = { ...server, fromServer: false, exceptTo: ['src/client/shared.ts'] };
  expect(found(forbiddenProblems(graph, [entries]))).toEqual([
    'src/client/preview/p.ts -> src/client/manager/m.ts',
  ]);
  // a listed place passes, and a listed place that is gone is reported
  const known = ['src/client/preview/p.ts -> src/client/manager/m.ts', 'src/old.ts -> src/gone.ts'];
  expect(found(forbiddenProblems(graph, [{ ...preview, known }]))).toEqual([
    'src/old.ts -> src/gone.ts',
  ]);
});

test('layers: 前に書いたフォルダだけを import する', async () => {
  const graph = await project({
    'src/csf/read.ts': "import '../guards'; import '../story/run';",
    'src/story/run.ts':
      "import '../csf/read'; import '../client/manager/ui'; import '../client/channel';",
    'src/client/channel.ts': 'export {};',
    'src/client/manager/ui.ts':
      "import '../channel'; export const lazy = () => import('../../tools/t');",
    'src/tools/t.ts': "import '../story/run';",
    'src/guards.ts': "import './tools/t';",
  });
  const layers = { base: 'src', nested: ['client'], known: [] };
  const order = ['csf', 'client', 'story', 'client/manager', 'tools'];
  expect(found(layerProblems(graph, { ...layers, order }))).toEqual([
    'csf -> story（src/csf/read.ts -> src/story/run.ts）',
    'story -> client/manager（src/story/run.ts -> src/client/manager/ui.ts）',
  ]);
  const known = ['csf -> story', 'story -> client/manager', 'csf -> tools'];
  expect(found(layerProblems(graph, { ...layers, order, known }))).toEqual(['csf -> tools']);
  // a folder that is not in the order, and a name in the order that has no files
  expect(
    found(layerProblems(graph, { ...layers, order: ['old', 'csf', 'client', 'story', 'tools'] })),
  ).toEqual([
    'src/client/manager/ が層の並びに無い',
    'src/old/ はもう無い',
    'csf -> story（src/csf/read.ts -> src/story/run.ts）',
  ]);
});

test('layers: 分け合うファイルは下からも読め、入口のファイルは上を読める', async () => {
  const graph = await project({
    'src/csf/read.ts': "import '../addons/themes/shared'; import '../addons/themes/panel';",
    'src/addons/themes/shared.ts': 'export {};',
    'src/addons/themes/panel.ts': 'export {};',
    'src/vite/worker.ts': "import '../config/load';",
    'src/vite/plugin.ts': "import '../config/load'; import './used';",
    'src/vite/used.ts': 'export {};',
    'src/config/load.ts': 'export {};',
  });
  const layers = {
    base: 'src',
    nested: [],
    order: ['csf', 'vite', 'config', 'addons'],
    known: [],
    shared: ['src/addons/*/shared.ts'],
  };
  expect(found(layerProblems(graph, { ...layers, entries: ['src/vite/worker.ts'] }))).toEqual([
    'csf -> addons（src/csf/read.ts -> src/addons/themes/panel.ts）',
    'vite -> config（src/vite/plugin.ts -> src/config/load.ts）',
  ]);
  // an entry that is gone, and one that something imports
  const entries = ['src/vite/gone.ts', 'src/vite/used.ts'];
  expect(found(layerProblems(graph, { ...layers, entries })).slice(2)).toEqual([
    'src/vite/gone.ts はもう無い',
    'src/vite/used.ts は入口なのに import されている',
  ]);
});

test('folders: ファイルの数の上限と、もう要らない天井', () => {
  const files = [
    'src/a.ts',
    'src/b.ts',
    'src/c.ts',
    'src/x/a.ts',
    'src/x/b.ts',
    'tests/a.ts',
    'top.ts',
  ];
  const budgets = { base: ['src', 'src/**'], max: 2, over: {} };
  expect(found(budgetProblems(files, budgets))).toEqual(['src/ に 3 ファイル（上限 2）']);
  expect(budgetProblems(files, { ...budgets, over: { src: 3 } })).toEqual([]);
  expect(found(budgetProblems(files, { ...budgets, over: { src: 3, 'src/x': 9 } }))).toEqual([
    'src/x/ はもう 2 ファイル以下（上限 9 は要らない）',
  ]);
});

test('places: 置いてはいけない場所のファイルを、決まりと一緒に知らせる', () => {
  const places = [{ files: ['tests/*.test.{ts,tsx}'], why: 'into a topic folder' }];
  const files = ['tests/a.test.ts', 'tests/dom.ts', 'tests/dev/b.test.ts', 'tests/c.test.tsx'];
  expect(placeProblems(files, places)).toEqual([
    { rule: 'places', message: 'tests/a.test.ts\n    into a topic folder' },
    { rule: 'places', message: 'tests/c.test.tsx\n    into a topic folder' },
  ]);
});

test('only: 書いたファイルとパッケージのほかは読まない。型だけの import も見る', async () => {
  const graph = await project({
    'src/core/a.ts':
      "import './b'; import { x } from '../ui/u'; import { m } from 'math/tex'; export const a = [x, m];",
    'src/core/b.ts':
      "import type { T } from 'react';\nexport type { U } from '../ui/u';\nexport type B = T;",
    'src/core/skip.ts': "import 'react';",
    'src/ui/u.ts': 'export const x = 1; export type U = 1;',
  });
  const rule = {
    name: 'core',
    why: 'why',
    from: ['src/core/**'],
    exceptFrom: ['src/core/skip.ts'],
    files: ['src/core/**'],
  };
  expect(found(onlyProblems(graph, [rule])).toSorted()).toEqual([
    'src/core/a.ts -> math/tex',
    'src/core/a.ts -> src/ui/u.ts',
    'src/core/b.ts -> react',
    'src/core/b.ts -> src/ui/u.ts',
  ]);
  const open = { ...rule, files: ['src/**'], packages: ['math', 'react'] };
  expect(onlyProblems(graph, [open])).toEqual([]);
  expect(found(onlyProblems(graph, [{ ...rule, types: false }])).toSorted()).toEqual([
    'src/core/a.ts -> math/tex',
    'src/core/a.ts -> src/ui/u.ts',
  ]);
});

test('only: パッケージは、名前が同じものとその中のファイルだけを通す', async () => {
  const graph = await project({
    'src/a.ts':
      "import 'node:fs/promises'; import '@acme/x/y'; import 'react-dom'; import './gone'; import 'react/jsx-runtime';",
  });
  const rule = { name: 'a', why: 'why', from: ['src/**'], files: [] };
  const packages = ['node:*', '@acme/*', 'react'];
  expect(found(onlyProblems(graph, [{ ...rule, packages }]))).toEqual([
    'src/a.ts -> react-dom',
    'src/a.ts -> ./gone',
  ]);
});

test('文字列とコメントの中の import は、型だけの import に数えない', async () => {
  const graph = await project({
    'src/a.ts': "// import type { A } from 'one';\nexport const s = \"import type B from 'two'\";",
  });
  expect(graph.get('src/a.ts')?.types).toEqual({ edges: [], externals: [] });
});
