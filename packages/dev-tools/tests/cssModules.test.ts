/** CSS Modules のクラスの突き合わせ（src/cssModules.ts） */
import { expect, test } from 'bun:test';

import { classNames, cssModuleProblems, cssModules } from '../src/cssModules';
import { project } from './project';

const problems = (css: string, code: Record<string, string>): string[] =>
  cssModuleProblems(new Map([['src/a.module.css', css]]), new Map(Object.entries(code)));

test('クラスは、セレクターに書いてあるものだけ', () => {
  const css = `@import './x.module.css';
/* .comment */
.box:hover > .item-2 { background: url(a.png); }
@media (width > 1.5px) { .in-media { top: 0 } }
:global(.outside) .is-on { top: 0 }`;
  expect([...classNames(css)]).toEqual(['box', 'item-2', 'in-media', 'is-on']);
});

test.each([
  ["s['a']", '角かっこ'],
  ['s.a', '点'],
  ['s?.a', '?. と点'],
  ["s?.['a']", '?. と角かっこ'],
  [`s[\`a\${x}\`]`, '頭だけ書いて組み立てるもの'],
])('%s はクラスを読む（%s）', (use) => {
  const code = `import s from './a.module.css';\nexport const x = ${use};`;
  expect(problems('.a { top: 0 }', { 'src/a.tsx': code })).toEqual([]);
});

test('書き間違いと使い残しを、両方知らせる', () => {
  const code = `import s from './a.module.css';\nexport const x = [s['tilte'], s.body];`;
  expect(problems('.title { top: 0 } .body { top: 0 }', { 'src/a.tsx': code })).toEqual([
    'src/a.module.css: コードが読む .tilte が無い',
    'src/a.module.css: .title をどこも読んでいない',
  ]);
});

test('似ているだけのものは、読んだうちに入れない', () => {
  const code = `import s from './a.module.css';
// see s.module.css
export const x = [props.s.other, this$s.no, 'it.s.text', s['a']];`;
  expect(problems('.a { top: 0 }', { 'src/a.tsx': code })).toEqual([]);
});

test('同じ名前の CSS が別のフォルダにあっても、取り違えない', () => {
  const styles = new Map([
    ['src/a/style.module.css', '.one { top: 0 }'],
    ['src/b/style.module.css', '.two { top: 0 }'],
  ]);
  const read = (name: string): string =>
    `import s from './style.module.css';\nexport const x = s.${name};`;
  const right = new Map([
    ['src/a/a.ts', read('one')],
    ['src/b/b.ts', read('two')],
  ]);
  expect(cssModuleProblems(styles, right)).toEqual([]);
  const swapped = new Map([
    ['src/a/a.ts', read('two')],
    ['src/b/b.ts', read('one')],
  ]);
  expect(cssModuleProblems(styles, swapped)).toHaveLength(4);
});

test('別名の指定子と、別の名前で出し直したものも追う', () => {
  expect(
    problems('.a { top: 0 } .b { top: 0 }', {
      'src/names.ts': "export { default as ui } from './a.module.css';",
      'src/use.ts': "import { ui } from './names';\nexport const x = ui['a'];",
      'lib/alias.ts': "import s from '#src/a.module.css';\nexport const y = s.b;",
    }),
  ).toEqual([]);
});

test('終了コードを返す。CSS が 1 つも無ければ、通さずに止める', async () => {
  const root = await project({
    'src/a.module.css': '.a { top: 0 }',
    'src/a.ts': "import s from './a.module.css';\nexport const x = s.a;",
    'src/b.module.css': '.b { top: 0 }',
  });
  const code = ['src/**/*.ts'];
  expect(await cssModules(root, { styles: ['src/a.module.css'], code })).toBe(0);
  expect(await cssModules(root, { styles: ['src/*.module.css'], code })).toBe(1);
  await expect(cssModules(root, { styles: ['lib/**'], code })).rejects.toThrow('cssModules.styles');
});
