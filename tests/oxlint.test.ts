/** 固めたパッケージの oxlint の設定が、別のプロジェクトで効くかを試す（ほかの道具は settings.test.ts） */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { type App, appWith } from './app';

const IN_MODULES = 'node_modules/@aozame/dev-tools';
let app: App;
beforeAll(async () => {
  app = await appWith('dev-tools');
});
afterAll(() => app.remove());
const run: App['run'] = (...command) => app.run(...command);
const write: App['write'] = (path, text) => app.write(path, text);

test('oxlint', async () => {
  await write('.oxlintrc.json', `{ "extends": ["./${IN_MODULES}/oxlint.json"] }`);
  await write('src/a.ts', 'export const a = (x: number): void => {\n  return;\n};\n');
  const { out } = await run('bun', 'lint', '--no-script', 'src');
  expect(out).toContain('no-useless-return');
});

test('oxlint。README の書き方で、要らなくなった無効化コメントを止める', async () => {
  const readme = await Bun.file(new URL('../packages/dev-tools/README.md', import.meta.url)).text();
  const config = /^### oxlint .+?```json\n(?<json>.+?)```/msu.exec(readme)?.groups?.['json'] ?? '';
  await write('.oxlintrc.json', config);
  await write(
    'unused/a.ts',
    '// oxlint-disable-next-line no-debugger -- 理由\nexport const a = 1;\n',
  );
  const { out } = await run('bun', 'lint', '--no-script', 'unused');
  expect(out).toContain('Unused oxlint-disable directive');
});

test('oxlint は、npm のパッケージへの export * を止めない。重なりは TypeScript が見つける', async () => {
  await write('.oxlintrc.json', `{ "extends": ["./${IN_MODULES}/oxlint.json"] }`);
  const pack = async (name: string): Promise<void> => {
    await write(
      `node_modules/${name}/package.json`,
      `{ "name": "${name}", "type": "module", "exports": { ".": { "types": "./i.d.ts", "default": "./i.js" } } }`,
    );
    await write(`node_modules/${name}/i.d.ts`, 'export declare const same: number;\n');
    await write(`node_modules/${name}/i.js`, 'export const same = 1;\n');
  };
  await Promise.all([pack('star-a'), pack('star-b')]);
  await write('star/one.ts', "export * from 'star-a';\nvar seen = 1;\n");
  const { out } = await run('bun', 'lint', '--no-script', 'star');
  // 設定を読めなかったときも「指摘なし」に見えるので、共有の設定だけが止める var で確かめる
  expect(out).toContain('eslint(no-var)');
  expect(out).not.toContain('import(export)');
  await write('star/two.ts', "export * from 'star-a';\nexport * from 'star-b';\n");
  await write(
    'star/tsconfig.json',
    '{ "extends": "@aozame/dev-tools/tsconfig.json", "include": ["*.ts"] }',
  );
  const types = await run('bun', 'check', '--no-script', '-p', 'star');
  expect(types.out).toContain("already exported a member named 'same'");
});

test('oxlint の拡張子の決まりは、overrides でフォルダごとに外せる', async () => {
  const rule = 'eslint(no-restricted-imports)';
  await write('node-run/a.ts', "import { b } from './b.ts';\n\nexport const a = b;\n");
  await write('.oxlintrc.json', `{ "extends": ["./${IN_MODULES}/oxlint.json"] }`);
  const before = await run('bun', 'lint', '--no-script', 'node-run');
  expect(before.out).toContain(rule);
  await write(
    '.oxlintrc.json',
    `{ "extends": ["./${IN_MODULES}/oxlint.json"], "overrides": [{ "files": ["node-run/**"], "rules": { "no-restricted-imports": "off" } }] }`,
  );
  const after = await run('bun', 'lint', '--no-script', 'node-run');
  expect(after.out).not.toContain(rule);
});

describe('oxlint。ループの文は、理由を書いたときだけ通す', () => {
  const LOOP = 'eslint(no-restricted-syntax)';
  const REASON = 'bun(no-restricted-text)';
  const NAME = 'unicorn(no-abusive-eslint-disable)';
  const loop = 'for (const x of [1]) f(x);';
  beforeAll(() => write('.oxlintrc.json', `{ "extends": ["./${IN_MODULES}/oxlint.json"] }`));
  /** 3 つの決まりのうち、止めたものの名前を返す（ほかの決まりの指摘は見ない） */
  const lint = async (code: string): Promise<string[]> => {
    await write(
      'loop/a.ts',
      `declare const f: (x: unknown) => boolean;\nexport {};\nvar shared = 1;\n${code}\n`,
    );
    const { out } = await run('bun', 'lint', '--no-script', 'loop');
    // 設定を読めなかったときも「指摘なし」に見えるので、共有の設定だけが止める var で確かめる
    expect(out).toContain('eslint(no-var)');
    return [LOOP, REASON, NAME].filter((rule) => out.includes(rule));
  };

  test.each([
    ['for', 'for (let i = 0; i < 3; i += 1) f(i);'],
    ['for…of', loop],
    ['for await…of', 'for await (const x of [1]) f(x);'],
    ['for…in', 'for (const key in { a: 1 }) f(key);'],
    ['while', 'while (f(1)) f(2);'],
    ['do…while', 'do f(1); while (f(2));'],
  ])('%s は止める', async (_, code) => {
    expect(await lint(code)).toEqual([LOOP]);
  });

  test.each([
    ['直前の行', `// oxlint-disable-next-line no-restricted-syntax -- 理由\n${loop}`],
    ['同じ行', `${loop} // oxlint-disable-line no-restricted-syntax -- 理由`],
    ['ファイル全体', `/* oxlint-disable no-restricted-syntax -- 理由 */\n${loop}`],
    ['eslint- の綴り', `// eslint-disable-next-line no-restricted-syntax -- 理由\n${loop}`],
    [
      'ほかのルールと一緒',
      `// oxlint-disable-next-line no-await-in-loop, no-restricted-syntax -- 理由\n${loop}`,
    ],
  ])('理由があれば通す: %s', async (_, code) => {
    expect(await lint(code)).toEqual([]);
  });

  test.each([
    ['直前の行', `// oxlint-disable-next-line no-restricted-syntax\n${loop}`],
    ['同じ行', `${loop} // oxlint-disable-line no-restricted-syntax`],
    ['ファイル全体', `/* oxlint-disable no-restricted-syntax */\n${loop}`],
    ['eslint- の綴り', `// eslint-disable-next-line no-restricted-syntax\n${loop}`],
    ['eslint/ を付けた名前', `// oxlint-disable-next-line eslint/no-restricted-syntax\n${loop}`],
    [
      'ほかのルールと一緒',
      `// oxlint-disable-next-line no-await-in-loop, no-restricted-syntax\n${loop}`,
    ],
    ['-- だけ', `// oxlint-disable-next-line no-restricted-syntax --\n${loop}`],
    ['-- だけのブロック', `/* oxlint-disable-next-line no-restricted-syntax -- */\n${loop}`],
  ])('理由が無ければ止める: %s', async (_, code) => {
    expect(await lint(code)).toEqual([REASON]);
  });

  test.each([
    ['理由も無い', '// oxlint-disable-next-line'],
    ['理由だけある', '// oxlint-disable-next-line -- 理由'],
  ])('ルール名の無い無効化は止める: %s', async (_, comment) => {
    expect(await lint(`${comment}\n${loop}`)).toEqual([NAME]);
  });

  // README.md に書いた形。await の違反は await の行に出るので、ループの前のコメントでは外れない
  test('ループの中の await は、await の前にも理由が要る', async () => {
    const code = (inner: string): string =>
      `// oxlint-disable-next-line no-restricted-syntax, no-await-in-loop -- 理由\nfor (const x of [1]) {\n${inner}  await f(x);\n}`;
    await lint(code(''));
    const without = await run('bun', 'lint', '--no-script', 'loop');
    expect(without.out).toContain('eslint(no-await-in-loop)');
    await lint(code('  // oxlint-disable-next-line no-await-in-loop -- 理由\n'));
    const { out } = await run('bun', 'lint', '--no-script', 'loop');
    expect(out).not.toContain('eslint(no-await-in-loop)');
  });

  test.each([
    ['ほかのルールの無効化', '// oxlint-disable-next-line no-console'],
    ['ルール名に触れただけの説明', '// no-restricted-syntax を外すときは理由を書く'],
    [
      'ほかのルールの理由に名前が出る',
      '// oxlint-disable-next-line no-console -- no-restricted-syntax とは別',
    ],
  ])('関係の無いコメントは止めない: %s', async (_, comment) => {
    expect(await lint(`${comment}\nf(1);`)).toEqual([]);
  });
});
