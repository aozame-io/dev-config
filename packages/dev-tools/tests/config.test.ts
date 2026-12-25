/** 設定の読み方（src/config.ts） */
import { expect, test } from 'bun:test';

import { loadConfig, unknownKeys } from '../src/config';
import { project } from './project';

test('設定が無ければ空、あれば export default を読む', async () => {
  expect(await loadConfig(await project({}))).toEqual({});
  const root = await project({
    'dev-tools.config.ts': 'export default { rust: { lints: ["a"] } };',
  });
  expect(await loadConfig(root)).toEqual({ rust: { lints: ['a'] } });
});

test('書き間違えた項目は、黙って飛ばさずに落とす', async () => {
  expect(unknownKeys({ architecture: { code: [], layer: [] }, rusty: {} })).toEqual([
    'architecture.layer',
    'rusty',
  ]);
  const root = await project({ 'dev-tools.config.ts': 'export default { coverage: { mim: 1 } };' });
  await expect(loadConfig(root)).rejects.toThrow('coverage.mim');
});

test('export default の無い設定は落とす', async () => {
  const root = await project({ 'dev-tools.config.ts': 'export const config = {};' });
  await expect(loadConfig(root)).rejects.toThrow('export default');
});
