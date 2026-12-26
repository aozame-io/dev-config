/** 共通の決まり（src/conventions）。決まりごとに、通る例と落ちる例を見る */
import { expect, spyOn, test } from 'bun:test';

import {
  applyExceptions,
  checkConventions,
  conventions,
  latestBun,
} from '../src/conventions/check';
import type { Conventions, Exception } from '../src/conventions/types';
import { project } from './project';

const PACKAGE = {
  license: 'MIT',
  packageManager: 'bun@1.5.0',
  devDependencies: { '@types/bun': '1.5.0', lefthook: '2.3.3' },
};
const GOOD = {
  LICENSE: 'MIT License\n\nCopyright (c) 2026 someone\n',
  'package.json': JSON.stringify(PACKAGE),
  'lefthook.yml': 'pre-commit:\n',
  '.oxlintrc.json':
    '{ // 共通の決まり\n "extends": ["./node_modules/@aozame/dev-tools/oxlint.json"] }',
  'mise.toml':
    '[tools]\nbun = "1.5.0"\n[tasks.fmt]\nrun = ["bun fmt ."]\n[tasks]\nlint = "bun lint"\n',
};

async function repo(files: Record<string, string>): Promise<string> {
  const root = await project({ ...GOOD, ...files });
  await Bun.$`git init --quiet`.cwd(root);
  return root;
}
/** 破った所を `決まり ファイル 名前` で並べる */
async function broken(
  files: Record<string, string>,
  config?: Conventions,
  latest?: string,
): Promise<string[]> {
  const problems = await checkConventions(await repo(files), config, latest);
  return problems.map(({ rule, file, name }) => [rule, file, name ?? ''].join(' ').trim());
}
const manifest = (more: object): string => JSON.stringify({ ...PACKAGE, ...more });

test('全部守っていれば、設定が無くても通る', async () => {
  expect(await broken({})).toEqual([]);
});

test.each<[string, Record<string, string>, string[]]>([
  ['LICENSE が MIT でない', { LICENSE: 'Apache License' }, ['license LICENSE']],
  ['LICENSE が空', { LICENSE: '' }, ['license LICENSE']],
  [
    '根の license',
    { 'package.json': manifest({ private: true, license: undefined }) },
    ['license package.json'],
  ],
  [
    '出すパッケージに license が無く、出さないものが MIT でない',
    {
      'packages/a/package.json': '{}',
      'packages/b/package.json': '{ "private": true, "license": "ISC" }',
      'packages/c/package.json': '{ "private": true }',
    },
    ['license packages/a/package.json', 'license packages/b/package.json'],
  ],
  [
    'Cargo.toml',
    {
      'a/Cargo.toml': '[package]\nname = "a"\nlicense = "GPL-3.0"\n',
      'b/Cargo.toml': '[package]\nname = "b"\n',
      'c/Cargo.toml': '[package]\nname = "c"\npublish = false\n',
      'd/Cargo.toml': '[package]\nname = "d"\nlicense.workspace = true\n',
      'e/Cargo.toml': '[workspace]\nmembers = []\n',
      'f/Cargo.toml': '[workspace.package]\nlicense = "ISC"\n',
    },
    ['license a/Cargo.toml', 'license b/Cargo.toml', 'license f/Cargo.toml'],
  ],
])('license: %s', async (_what, files, expected) => {
  expect(await broken(files)).toEqual(expected);
});

test('dependencies: 別の名前で入れたものも見つけ、peerDependencies は見ない', async () => {
  const files = {
    'site/package.json': JSON.stringify({
      private: true,
      dependencies: { ts7: 'npm:typescript@7.1.2', prettier: '4.0.0' },
      devDependencies: { compiler: 'npm:@typescript/typescript6@6.0.2', vue: '3.5.48' },
      optionalDependencies: { husky: '9.0.0' },
      peerDependencies: { typescript: '>=5' },
    }),
  };
  expect(await broken(files)).toEqual([
    'dependencies site/package.json ts7',
    'dependencies site/package.json prettier',
    'dependencies site/package.json compiler',
    'dependencies site/package.json husky',
  ]);
});

const ci = (step: string): string => `jobs:\n  a:\n    steps:\n      - run: ls\n      - ${step}\n`;

test('node: mise と GitHub Actions で入れるもの', async () => {
  const files = {
    'mise.toml': `${GOOD['mise.toml']}[tools.node]\nversion = "26"\n[tools."npm:prettier"]\nversion = "4"\n`,
    '.github/workflows/ci.yml': ci('uses: actions/setup-node@abc # v6'),
    '.github/actions/x/action.yml': 'runs:\n  steps:\n    - uses: actions/setup-node@abc\n',
  };
  expect(await broken(files)).toEqual([
    'node mise.toml node',
    'dependencies mise.toml npm:prettier',
    'node .github/actions/x/action.yml actions/setup-node',
    'node .github/workflows/ci.yml actions/setup-node',
  ]);
});

const setupBun = (version: string): string =>
  ci(`uses: oven-sh/setup-bun@abc\n        with:\n          bun-version: ${version}`);

test('bun-version: どこでも同じ、はっきりした版', async () => {
  const workflow = '.github/workflows/ci.yml';
  expect(await broken({ [workflow]: setupBun('1.5.0') })).toEqual([]);
  expect(await broken({ [workflow]: setupBun('1.4.9') })).toEqual([
    `bun-version ${workflow} oven-sh/setup-bun`,
  ]);
  expect(await broken({ [workflow]: setupBun('latest') })).toHaveLength(1);
  // YAML では数になる
  expect(await broken({ [workflow]: setupBun('1.5') })).toHaveLength(1);
  const none = { 'package.json': manifest({ packageManager: undefined }) };
  expect(await broken(none)).toEqual([]);
  const mise = GOOD['mise.toml'].replace('bun = "1.5.0"', '');
  expect(await broken({ ...none, 'mise.toml': mise })).toEqual(['bun-version package.json']);
});

test('bun-version: 最新かどうかは、頼んだときだけ見る', async () => {
  expect(await broken({}, {}, '1.5.0')).toEqual([]);
  expect(await broken({}, {}, '1.10.0')).toEqual([
    'bun-version package.json packageManager',
    'bun-version mise.toml bun',
  ]);
});

test('lint・format: ほかの道具の設定とコマンドを見つけ、bun lint と bun fmt が無ければ落ちる', async () => {
  const scripts = {
    a: 'bunx --bun prettier --write .',
    b: 'bun test && eslint .',
    // 名前が入っているだけのもの
    c: 'rm eslint.txt && bun scripts/oxlint.ts',
  };
  const files = {
    'package.json': manifest({ scripts }),
    'mise.toml': '[tools]\nbun = "1.5.0"\n',
    'site/eslint.config.ts': '',
    '.prettierrc': '',
    'biome.json': '{}',
  };
  expect(await broken(files)).toEqual([
    'lint package.json',
    'format package.json',
    'format package.json a',
    'lint package.json b',
    'lint site/eslint.config.ts',
    'format .prettierrc',
    'lint biome.json',
  ]);
});

const LOOPS = ':is(ForStatement, ForOfStatement, ForInStatement, WhileStatement, DoWhileStatement)';
const oxlint = (more: object): Record<string, string> => ({
  '.oxlintrc.json': JSON.stringify({ extends: ['x/dev-tools/oxlint.json'], ...more }),
});
const syntax = (...setting: unknown[]): object => ({ 'no-restricted-syntax': setting });

test('loops: 禁止を切った所と、書き直して消えた所', async () => {
  expect(await broken(oxlint({ rules: syntax('error', { selector: LOOPS }) }))).toEqual([]);
  expect(await broken(oxlint({ rules: { 'no-restricted-syntax': 'error' } }))).toEqual([]);
  const overrides = [
    { files: ['a/**'], rules: { 'no-restricted-syntax': 'off' } },
    { files: ['b/**'], rules: syntax('error', { selector: 'ForStatement' }, 'WithStatement') },
    { files: ['c/**'], rules: { eqeqeq: 'off' } },
  ];
  expect(await broken(oxlint({ overrides }))).toEqual([
    'loops .oxlintrc.json a/**',
    'loops .oxlintrc.json b/**',
  ]);
});

test('loops: まとめて見逃した分も、理由が無いので落ちる', async () => {
  const suppress = (rule: string): Record<string, string> => ({
    'oxlint-suppressions.json': JSON.stringify({ 'a.ts': { [rule]: { count: 2 } } }),
  });
  expect(await broken(suppress('eqeqeq'))).toEqual([]);
  expect(await broken(suppress('no-restricted-syntax'))).toEqual([
    'loops oxlint-suppressions.json',
  ]);
});

test('lint: 共通の決まりを読んでいない', async () => {
  expect(await broken({ '.oxlintrc.json': '{}' })).toEqual(['lint .oxlintrc.json extends']);
  const root = await repo({});
  await Bun.file(`${root}/.oxlintrc.json`).delete();
  const [problem] = await checkConventions(root);
  expect(problem).toMatchObject({ rule: 'lint', file: '.oxlintrc.json' });
});

test('hooks: lefthook の設定と依存', async () => {
  const files = { 'package.json': manifest({ devDependencies: {} }), '.husky/pre-commit': '' };
  const root = await repo(files);
  await Bun.file(`${root}/lefthook.yml`).delete();
  const problems = await checkConventions(root);
  expect(problems.map(({ rule, file }) => `${rule} ${file}`)).toEqual([
    'hooks .husky/pre-commit',
    'hooks lefthook.yml',
    'hooks package.json',
  ]);
});

test('rule-tests: 試験に名前の出てこないルールと、設定に書いていないルール', async () => {
  const files = {
    'lint/no-a.js': '',
    'lint/no-a-b.js': '',
    'tests/lint.test.ts': "run('no-a-b')",
    'css/rule.ts': 'export default stylelint.createPlugin(name, run);',
  };
  const lint = { files: ['lint/*.js'], tests: ['tests/*.test.ts'] };
  expect(await broken(files, { ruleTests: [lint] })).toEqual([
    'rule-tests css/rule.ts',
    'rule-tests lint/no-a.js',
  ]);
  const css = { files: ['css/*.ts'], tests: ['css/*.test.ts'] };
  const tested = { 'tests/lint.test.ts': "run('no-a'); run('no-a-b')", 'css/a.test.ts': '"rule"' };
  expect(await broken({ ...files, ...tested }, { ruleTests: [lint, css] })).toEqual([]);
  const plugin = oxlint({ jsPlugins: ['./lint/index.js', '@soroe/eslint-plugin'] });
  expect(await broken(plugin)).toEqual(['rule-tests lint/index.js']);
  const nothing = { files: ['nope/*.js'], tests: [] };
  await expect(broken({}, { ruleTests: [nothing] })).rejects.toThrow('nope/*.js');
});

test('except: 理由と一緒に書いた所だけ外れ、要らなくなったら落ちる', async () => {
  const problem = {
    rule: 'dependencies',
    file: 'e2e/a/package.json',
    name: 'typescript',
    message: 'm',
  } as const;
  const one: Exception = { rule: 'dependencies', file: 'e2e/**', why: '使う人の代わり' };
  expect(applyExceptions([problem], [one])).toEqual([]);
  expect(applyExceptions([problem], [{ ...one, name: 'typescript' }])).toEqual([]);
  const other = applyExceptions([problem], [{ ...one, name: 'eslint' }]);
  expect(other).toEqual([
    problem,
    {
      rule: 'dependencies',
      file: 'e2e/**',
      name: 'eslint',
      message: 'もう破っていない。conventions.except から消す',
    },
  ]);
  expect(applyExceptions([], [one])).toHaveLength(1);
  expect(() => applyExceptions([problem], [{ ...one, why: ' ' }])).toThrow('理由（why）が無い');
  const misspelled = { ...one, rule: 'dependency' as 'dependencies' };
  expect(() => applyExceptions([problem], [misspelled])).toThrow('無い決まり: dependency');
});

test('読めない設定と、package.json の無いフォルダは、通さずに止める', async () => {
  await expect(broken({ 'a/package.json': '{' })).rejects.toThrow('a/package.json を読めない');
  const root = await project({ 'a.txt': '' });
  await Bun.$`git init --quiet`.cwd(root);
  await expect(checkConventions(root)).rejects.toThrow('package.json が無い');
});

test('終了コードを返し、破った所を書き出す。--latest は npm を見る', async () => {
  const said = spyOn(console, 'error').mockImplementation(() => undefined);
  const get = spyOn(globalThis, 'fetch');
  get.mockImplementation((() =>
    Promise.resolve(Response.json({ version: '1.6.0' }))) as unknown as typeof fetch);
  const root = await repo({});
  expect(await conventions(root, [])).toBe(0);
  expect(get).not.toHaveBeenCalled();
  expect(await conventions(root, ['--latest'])).toBe(1);
  expect(said.mock.calls.flat().join('\n')).toContain('最新は 1.6.0');
  get.mockImplementation((() =>
    Promise.resolve(new Response('', { status: 503 }))) as unknown as typeof fetch);
  await expect(latestBun()).rejects.toThrow('503');
  get.mockImplementation((() => Promise.resolve(Response.json({}))) as unknown as typeof fetch);
  await expect(latestBun()).rejects.toThrow('読めない');
  get.mockRestore();
  said.mockRestore();
});
