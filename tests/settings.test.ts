/**
 * npm に出す形に固めたものを別のプロジェクトに置き、違反を 1 つ書いて、道具が見つけるかを試す。
 * 設定が読めなくても、黙って既定のまま通る道具がある（Stylelint の report*、oxfmt の JSON の extends など）。
 */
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

test('oxfmt', async () => {
  await write(
    'oxfmt.config.ts',
    "import shared from '@aozame/dev-tools/oxfmt';\n\nexport default { ...shared };\n",
  );
  await write('src/b.ts', 'export const b = "二重引用符";\n');
  await run('bun', 'fmt', '--no-script', 'src/b.ts');
  expect(await app.file('src/b.ts').text()).toBe("export const b = '二重引用符';\n");
});

test('TypeScript。設定のファイルも、使う側の型の検査を通る', async () => {
  await write(
    'tsconfig.json',
    '{ "extends": "@aozame/dev-tools/tsconfig.json", "include": ["*.ts", "types"] }',
  );
  await write(
    'all.ts',
    ['oxfmt', 'stylelint', 'markdownlint', 'knip', 'syncpack']
      .map((name) => `export { default as ${name} } from '@aozame/dev-tools/${name}';\n`)
      .join(''),
  );
  expect(await run('bun', 'check', '--no-script', '-p', '.')).toMatchObject({ code: 0 });
  await write('types/c.ts', 'const list: number[] = [];\nexport const c: number = list[0];\n');
  const { code, out } = await run('bun', 'check', '--no-script', '-p', '.');
  expect(code).not.toBe(0);
  expect(out).toContain("'number | undefined'");
});

test('Stylelint。訳の無い無効化も止める', async () => {
  await write(
    'stylelint.config.js',
    "import shared from '@aozame/dev-tools/stylelint';\n\nexport default { ...shared };\n",
  );
  await write(
    'a.css',
    '.Card {\n  color: red;\n}\n\n/* stylelint-disable-next-line color-named */\n.b {\n  color: red;\n}\n',
  );
  const { out } = await run('bunx', '--bun', 'stylelint', 'a.css');
  expect(out).toContain('クラス名はケバブケースにする: .Card');
  expect(out).toContain('--report-descriptionless-disables');
});

test('markdownlint', async () => {
  await write(
    '.markdownlint-cli2.mjs',
    "import config from '@aozame/dev-tools/markdownlint';\n\nexport default { globs: ['*.md'], config };\n",
  );
  await write('a.md', '# 見出し\n\n<b>通る</b>\n\n### 段飛ばし\n');
  const { out } = await run('bunx', '--bun', 'markdownlint-cli2');
  expect(out).toContain('MD001');
  expect(out).not.toContain('MD033');
});

test('knip は `bun lint` を無いコマンドと言わない', async () => {
  await write('mise.toml', '[tasks.lint]\nrun = "bun lint"\n');
  const without = await run('bunx', '--bun', 'knip', '--include', 'binaries');
  expect(without.out).toContain('Unlisted binaries');
  await write(
    'knip.js',
    "import shared from '@aozame/dev-tools/knip';\n\nexport default { ...shared };\n",
  );
  const { out } = await run('bunx', '--bun', 'knip', '--include', 'binaries');
  expect(out).not.toContain('Unlisted binaries');
});

test('syncpack', async () => {
  await write('.syncpackrc.ts', "export { default } from '@aozame/dev-tools/syncpack';\n");
  const { code, out } = await run('bunx', 'syncpack', 'lint');
  expect(code).not.toBe(0);
  expect(out).toContain('^6.0.0 → 6.0.0');
});

test('gitleaks', async () => {
  await write('.gitleaks.toml', `[extend]\npath = "${IN_MODULES}/gitleaks.toml"\n`);
  const check = (): Promise<{ code: number; out: string }> =>
    run('gitleaks', 'dir', 'secret.txt', '--redact', '--no-banner', '--config', '.gitleaks.toml');
  await write('secret.txt', 'なにも無い\n');
  const clean = await check();
  expect(clean.code).toBe(0);
  // 続けて書くと、このファイルが鍵として止められる
  const key = ['ghp', 'x8Kq2LmZ7RtW4vYb9NcD3fGh6JsP1aQeU5oT'].join('_');
  await write('secret.txt', `token = "${key}"\n`);
  const { code, out } = await check();
  expect(code).toBe(1);
  expect(out).toContain('leaks found: 1');
});

test('lefthook', async () => {
  await write('lefthook.yml', `extends:\n  - ${IN_MODULES}/lefthook.yml\n`);
  const { out } = await run('bunx', '--bun', 'lefthook', 'dump');
  expect(out).toContain('mise run secrets:staged');
  expect(out).toContain('mise run check:push');
  const rc = /^rc: (?<path>.+)$/mu.exec(out)?.groups?.['path'] ?? '';
  expect(await app.file(rc).exists()).toBe(true);
});

test('rustfmt。edition は 2024 として読む', async () => {
  await app.installRust();
  const check = (): Promise<{ code: number; out: string }> =>
    run('rustfmt', '--check', '--config-path', `${IN_MODULES}/rustfmt.toml`, 'a.rs');
  // 2015 では async のブロックが、2021 までは let の続く if が読めない
  await write(
    'a.rs',
    'fn main() {\n    let _ = async { 1 };\n    if let Some(a) = Some(1)\n        && a > 0\n    {}\n}\n',
  );
  expect(await check()).toEqual({ code: 0, out: '' });
  await write('a.rs', 'fn main() {\n  let _ = 1;\n}\n');
  const { code, out } = await check();
  expect(code).toBe(1);
  expect(out).toContain('Diff in');
}, 180_000);

test('clippy。RUSTFLAGS があっても、足した決まりが全部効く', async () => {
  await app.installRust();
  await write('crate/Cargo.toml', '[package]\nname = "a"\nversion = "0.0.0"\nedition = "2024"\n');
  // README.md に書いた呼び方
  const lint = (): Promise<{ code: number; out: string }> =>
    run(
      'sh',
      '-c',
      `RUSTFLAGS=-Copt-level=1 xargs cargo clippy --manifest-path crate/Cargo.toml --all-targets -- < ${IN_MODULES}/clippy.args`,
    );
  await write(
    'crate/src/lib.rs',
    '#[must_use]\npub fn whole(x: u64) -> u32 {\n    u32::try_from(x).unwrap_or(0)\n}\n',
  );
  expect(await lint()).toMatchObject({ code: 0 });
  await write(
    'crate/src/lib.rs',
    `fn unused() {}
#[must_use]
pub fn cut(x: u64) -> u32 {
    x as u32
}
#[allow(clippy::must_use_candidate)]
pub fn first(x: &[u8]) -> u8 {
    unsafe { *x.as_ptr() }
}
`,
  );
  const { code, out } = await lint();
  expect(code).not.toBe(0);
  expect(out).toContain('function `unused` is never used');
  expect(out).toContain('casting `u64` to `u32` may truncate the value');
  expect(out).toContain('unsafe block missing a safety comment');
  expect(out).toContain('#[allow] attribute found');
  expect(out).toContain('`allow` attribute without specifying a reason');
}, 180_000);
