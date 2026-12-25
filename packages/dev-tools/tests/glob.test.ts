/** glob（src/glob.ts） */
import { expect, test } from 'bun:test';

import { expandBraces, scan } from '../src/glob';
import { project } from './project';

test('中に / のある {…} だけを分ける', () => {
  expect(expandBraces('src/*.{ts,tsx}')).toEqual(['src/*.{ts,tsx}']);
  expect(expandBraces('t/{*,*/*}.ts')).toEqual(['t/*.ts', 't/*/*.ts']);
  expect(expandBraces('{a/b,c}/{d,e/f}')).toEqual(['a/b/d', 'a/b/e/f', 'c/d', 'c/e/f']);
  expect(expandBraces('{a,{b/c,d}}/x')).toEqual(['{a,b/c}/x', '{a,d}/x'].flatMap(expandBraces));
});

test('合うファイルを 1 回ずつ名前順に返し、node_modules の中は除く', async () => {
  const root = await project({
    'b.ts': '',
    'a/a.ts': '',
    'a/b/c.ts': '',
    'a/node_modules/x/i.ts': '',
    'a/a.css': '',
  });
  expect(await scan(root, ['**/*.ts', 'a/*.ts'])).toEqual(['a/a.ts', 'a/b/c.ts', 'b.ts']);
  expect(await scan(root, ['{*,*/*}.ts'])).toEqual(['a/a.ts', 'b.ts']);
  expect(await scan(root, ['nope/**'])).toEqual([]);
});
