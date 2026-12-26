/**
 * npm に出す形に固めた @aozame/dev-tools を別のプロジェクトに置き、リポジトリの設定だけで動くかを試す。
 * 1 つずつ、違反を書いて落ち、直して通ることを見る。決まりの細かい所は packages/dev-tools/tests。
 */
import { afterAll, beforeAll, expect, test } from 'bun:test';

import { type App, appWith } from './app';

let app: App;
const tool = (...args: string[]): ReturnType<App['run']> =>
  app.run('bun', 'node_modules/@aozame/dev-tools/dist/cli.js', ...args);

beforeAll(async () => {
  app = await appWith('dev-tools');
  await app.write(
    'dev-tools.config.ts',
    `import type { DevToolsConfig } from '@aozame/dev-tools';

export default {
  architecture: { code: ['src/**/*.ts'], layers: [{ base: 'src', order: ['base', 'screen'] }] },
  coverage: { files: ['src/**/*.ts'] },
  cssModules: { styles: ['src/**/*.module.css'], code: ['src/**/*.ts'] },
} satisfies DevToolsConfig;
`,
  );
  await app.write('src/base/a.ts', 'export const a = 1;\n');
  await app.write('src/screen/b.ts', "import { a } from '../base/a';\nexport const b = a;\n");
});
afterAll(() => app.remove());

test('architecture', async () => {
  expect(await tool('architecture')).toMatchObject({ code: 0 });
  await app.write('src/base/up.ts', "import { b } from '../screen/b';\nexport const up = b;\n");
  const { code, out } = await tool('architecture');
  expect(code).toBe(1);
  expect(out).toContain('base -> screen');
  await app.write('src/base/up.ts', 'export const up = 1;\n');
});

test('coverage', async () => {
  const lcov = (files: string[]): string =>
    files.map((file) => `SF:${file}\nFNF:1\nFNH:1\nLF:1\nLH:1\nend_of_record`).join('\n');
  const files = ['src/base/a.ts', 'src/base/up.ts'];
  await app.write('coverage/lcov.info', lcov(files));
  const { code, out } = await tool('coverage');
  expect(code).toBe(1);
  expect(out).toContain('- src/screen/b.ts');
  await app.write('coverage/lcov.info', lcov([...files, 'src/screen/b.ts']));
  expect(await tool('coverage')).toMatchObject({ code: 0 });
});

test('css-modules', async () => {
  await app.write('src/screen/b.module.css', '.title { top: 0 }\n');
  const code = (name: string): string =>
    `import s from './b.module.css';\nexport const b = s['${name}'];\n`;
  await app.write('src/screen/b.ts', code('tilte'));
  const { code: failed, out } = await tool('css-modules');
  expect(failed).toBe(1);
  expect(out).toContain('.tilte が無い');
  await app.write('src/screen/b.ts', code('title'));
  expect(await tool('css-modules')).toMatchObject({ code: 0 });
});

test('conventions は、設定に項目が無くても動く', async () => {
  const { code, out } = await tool('conventions');
  expect(code).toBe(1);
  expect(out).toContain('✗ hooks: lefthook.yml');
  expect(out).toContain('✗ license: LICENSE');
});

test('rust・retry・move は、設定に項目が無くても動く', async () => {
  expect(await tool('rust', 'lint')).toEqual({ code: 0, out: '' });
  expect(await tool('retry', '5', '1', 'bun', '--version')).toMatchObject({ code: 0 });
  await app.run('git', 'add', '.');
  expect(await tool('move', 'src/base/a.ts', 'src/base/b.ts', '--dry')).toMatchObject({ code: 0 });
});

test('rust。固めたパッケージの中の設定で、本物の rustfmt と clippy が動く', async () => {
  await app.installRust();
  await app.write(
    'crate/Cargo.toml',
    '[package]\nname = "a"\nversion = "0.0.0"\nedition = "2024"\n',
  );
  // edition 2015 では async のブロックが読めない。共通の rustfmt.toml が渡っていれば通る
  await app.write('crate/src/lib.rs', 'pub fn a() {\n    drop(async { 1 });\n}\n');
  await app.run('cargo', 'generate-lockfile', '--manifest-path', 'crate/Cargo.toml');
  expect(await tool('rust', 'fmt:check')).toMatchObject({ code: 0 });
  expect(await tool('rust', 'lint')).toMatchObject({ code: 0 });
  // 桁が落ちる `as` は、clippy の既定では通る
  await app.write('crate/src/lib.rs', '#[must_use]\npub fn a(x: u64) -> u32 {\n  x as u32\n}\n');
  const format = await tool('rust', 'fmt:check');
  expect(format.code).toBe(1);
  expect(format.out).toContain('Diff in');
  const lint = await tool('rust', 'lint');
  expect(lint.code).not.toBe(0);
  expect(lint.out).toContain('may truncate the value');
}, 180_000);

test('知らないコマンドと、書き間違えた設定は落ちる', async () => {
  const { code, out } = await tool('architectur');
  expect(code).toBe(2);
  expect(out).toContain('使い方: dev-tools <コマンド>');
  const right = await app.file('dev-tools.config.ts').text();
  await app.write('dev-tools.config.ts', 'export default { architecture: { cod: [] } };\n');
  const wrong = await tool('architecture');
  expect(wrong).toEqual({
    code: 1,
    out: 'dev-tools architecture: dev-tools.config.ts に無い項目: architecture.cod\n',
  });
  await app.write('dev-tools.config.ts', 'export default {};\n');
  const none = await tool('coverage');
  expect(none.out).toContain('dev-tools.config.ts に coverage が無い');
  await app.write('dev-tools.config.ts', right);
});

test('token-rules', async () => {
  await app.write('tokens.css', ':root { --acme-space-s: 4px }\n');
  await app.write(
    'stylelint.config.ts',
    `import tokenRules from '@aozame/dev-tools/token-rules';

const tokens = new URL('tokens.css', import.meta.url).pathname;
export default {
  plugins: tokenRules({ namespace: 'acme', prefix: '--acme-', tokens, use: { space: '--acme-space-*' } }),
  rules: { 'acme/token-values': true, 'acme/known-tokens': true },
};
`,
  );
  await app.write(
    'x.css',
    '.a { gap: 3px; margin: var(--acme-nope); padding: var(--acme-space-s) }\n',
  );
  const { code, out } = await app.run('bunx', '--bun', 'stylelint', 'x.css');
  expect(code).toBe(2);
  expect(out).toContain('--acme-space-* を使う');
  expect(out).toContain('--acme-nope は無い');
  expect(out).toContain('2 problems');
});

test('markdown-links', async () => {
  await app.write(
    '.markdownlint-cli2.jsonc',
    '{ "customRules": ["@aozame/dev-tools/markdown-links"], "config": { "default": false, "relative-links": { "folder_urls_in": [".mdx"] } } }',
  );
  await app.write('a.md', '[x](./nope.md)\n');
  await app.write('b.mdx', '[x](../page/)\n');
  const { code, out } = await app.run('bunx', '--bun', 'markdownlint-cli2', 'a.md', 'b.mdx');
  expect(code).toBe(1);
  expect(out).toContain('a.md:1 error relative-links');
  expect(out).not.toContain('b.mdx:1');
});

test('型の宣言は、使う側の nodenext でも読める', async () => {
  await app.write(
    'tsconfig.json',
    '{ "compilerOptions": { "noEmit": true, "strict": true, "module": "nodenext", "types": ["bun"], "skipLibCheck": false } }',
  );
  const check = (file: string): ReturnType<App['run']> =>
    app.run('bun', 'check', '--no-script', file);
  await app.write(
    'types.ts',
    `import type { DevToolsConfig, Only } from '@aozame/dev-tools';
import tokenRules from '@aozame/dev-tools/token-rules';
import links from '@aozame/dev-tools/markdown-links';
const only: Only = { name: 'a', why: 'b', from: [], files: [] };
export const config: DevToolsConfig = { architecture: { code: [], only: [only] } };
export const used = [tokenRules, links];
`,
  );
  expect(await check('types.ts')).toMatchObject({ code: 0 });
  await app.write(
    'wrong.ts',
    "import type { Only } from '@aozame/dev-tools';\nexport const a: Only = 1;\n",
  );
  const wrong = await check('wrong.ts');
  expect(wrong.out).toContain('wrong.ts');
});
