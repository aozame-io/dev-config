/** トークンの Stylelint のルール（src/tokenRules.ts） */
import { beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import stylelint from 'stylelint';

import tokenRules, { declaredTokens, type TokenRulesOptions } from '../src/tokenRules';
import { project } from './project';

const TOKENS = `/* --acme-in-comment: 1; */
:root { --acme-base-gray: #888; --acme-text: var(--acme-base-gray); --acme-text-m: 14px; --acme-font: sans-serif; }
:root{--acme-space-s:4px;--acme-soft:#eee;--acme-fast:.1s;--acme-menu:20;--my--acme-other:1}`;

let options: TokenRulesOptions;
beforeAll(async () => {
  const root = await project({ 'tokens.css': TOKENS, 'more.css': ':root { --acme-more: 1px }' });
  options = {
    namespace: 'acme',
    prefix: '--acme-',
    source: '--acme-base-',
    tokens: join(root, 'tokens.css'),
    decidedIn: 'tokens.css',
    globals: [':global(.plain *)'],
    url: 'https://example.com/rules',
    use: {
      color: '--acme-*',
      fontSize: '--acme-text-*',
      font: '--acme-font',
      fontWeight: '--acme-weight-*',
      fontFamily: '--acme-font',
      space: '--acme-space-*',
      radius: '--acme-radius-*',
      shadow: '--acme-shadow-*',
      layer: '--acme-layer-*',
      motion: '--acme-motion-*',
    },
  };
});

const RULES = ['token-values', 'known-tokens', 'modules-only', 'both-directions'];

async function warnings(
  css: string,
  changes: Partial<TokenRulesOptions> = {},
  codeFilename = '/x/a.module.css',
) {
  const all = { ...options, ...changes };
  const { results } = await stylelint.lint({
    code: css,
    codeFilename,
    config: {
      plugins: tokenRules(all),
      rules: Object.fromEntries(RULES.map((name) => [`${all.namespace}/${name}`, true])),
    },
  });
  expect(results.flatMap((result) => result.invalidOptionWarnings)).toEqual([]);
  return results.flatMap((result) => result.warnings);
}

/** `css` を知らせたルール（問題 1 つに 1 つ） */
async function reported(...args: Parameters<typeof warnings>): Promise<string[]> {
  const found = await warnings(...args);
  return found.map(({ rule }) => rule);
}

describe('token-values', () => {
  test.each([
    'color: #fff',
    'background: rgb(0 0 0 / 10%)',
    'border: 1px solid red',
    '--dot: #123456',
    'font-size: 11px',
    'font-size: small',
    'font: 700 var(--acme-text-m) var(--acme-font)',
    'font-weight: 600',
    'font-family: monospace',
    'padding: 3px 0',
    'margin-top: -8px',
    'gap: 0.5rem',
    'border-radius: 3px',
    'z-index: 10',
    'transition: color 0.2s',
    'animation-delay: 100ms',
    'box-shadow: 0 4px 16px var(--acme-soft)',
  ])('直に書いた値を断る: %s', async (declaration) => {
    expect(await reported(`.a { ${declaration} }`)).toEqual(['acme/token-values']);
  });

  test.each([
    'color: var(--acme-text)',
    'color: inherit',
    'background: color-mix(in srgb, var(--acme-text) 30%, transparent)',
    'padding: 0 var(--acme-space-s)',
    'margin: -1px auto 0',
    'width: min(360px, calc(100vw - 2 * var(--acme-space-s)))',
    'border: 1px solid var(--acme-soft)',
    'border-radius: 50%',
    'z-index: var(--acme-menu)',
    'transition: color var(--acme-fast)',
    'box-shadow: 0 0 0 3px var(--acme-soft)',
    'box-shadow: inset 0 -2px 0 var(--acme-soft)',
    'font: var(--acme-text-m) / 1.45 var(--acme-font)',
  ])('トークンと、置き方の大きさは通す: %s', async (declaration) => {
    expect(await reported(`.a { ${declaration} }`)).toEqual([]);
  });

  test('代わりのトークンの名前を、使う側が書いたとおりに知らせる', async () => {
    const [warning] = await warnings('.a { padding: 3px }');
    expect(warning?.text).toBe(
      'padding に「3px」を直に書かない。--acme-space-* を使う (acme/token-values)',
    );
  });

  test('use に書いていない種類は見ない', async () => {
    const css =
      '.a { color: #fff; padding: 3px; z-index: 3; box-shadow: 0 4px 9px var(--acme-soft) }';
    expect(await reported(css, { use: {} })).toEqual([]);
    expect(await reported(css, { use: { layer: '--acme-layer-*' } })).toHaveLength(1);
  });
});

describe('known-tokens', () => {
  test.each([
    ['color: var(--acme-base-gray)', '元の値'],
    ['color: var(--acme-nope)', '無い'],
    ['color: var(--acme-in-comment)', '無い'],
    ['--acme-text: var(--acme-soft)', '上書き'],
    ['--acme-base-gray: var(--acme-soft)', '上書き'],
  ])('無いもの・元の値・上書きを断る: %s', async (declaration, why) => {
    const found = await warnings(`.a { ${declaration} }`);
    expect(found.map(({ rule }) => rule)).toEqual(['acme/known-tokens']);
    expect(found[0]?.text).toContain(why);
  });

  test('ほかの接頭辞と、部品の中だけの変数は見ない', async () => {
    const css = '.a { --dot: var(--acme-text); color: var(--other-text); top: var(--my--acme-x) }';
    expect(await reported(css)).toEqual([]);
  });

  test('トークンの CSS は、いくつでも渡せる', async () => {
    const more = join(options.tokens as string, '../more.css');
    const css = '.a { width: var(--acme-more); color: var(--acme-text) }';
    expect(await reported(css)).toEqual(['acme/known-tokens']);
    expect(await reported(css, { tokens: [options.tokens as string, more] })).toEqual([]);
  });

  test('元の値を分けていなければ、宣言してあるものは全部使える', async () => {
    const { source: _source, ...rest } = options;
    const [, known] = tokenRules(rest);
    const { results } = await stylelint.lint({
      code: '.a { color: var(--acme-base-gray) }',
      config: { plugins: known === undefined ? [] : [known], rules: { 'acme/known-tokens': true } },
    });
    expect(results[0]?.warnings).toEqual([]);
  });

  test('トークンが 1 つも見つからなければ、設定を読む時に止める', () => {
    expect(() => tokenRules({ ...options, prefix: '--nope-' })).toThrow('--nope-* の宣言が無い');
    expect(() => tokenRules({ ...options, tokens: '/nope.css' })).toThrow('ENOENT');
  });

  test('宣言だけを拾う（1 行にまとめた CSS からも）', () => {
    expect([...declaredTokens(TOKENS, '--acme-', '--acme-base-')]).toEqual([
      '--acme-text',
      '--acme-text-m',
      '--acme-font',
      '--acme-space-s',
      '--acme-soft',
      '--acme-fast',
      '--acme-menu',
    ]);
  });
});

test('modules-only: ふつうの CSS と、許していない :global を断る', async () => {
  expect(await reported('.a { top: 0 }', {}, '/x/a.css')).toEqual(['acme/modules-only']);
  expect(await reported(':global(.a) { top: 0 }')).toEqual(['acme/modules-only']);
  const allowed = '.a:not(:global(.plain *)) { top: 0 }';
  expect(await reported(allowed)).toEqual([]);
  expect(await reported(allowed, { globals: [] })).toEqual(['acme/modules-only']);
});

describe('both-directions', () => {
  test.each([
    'margin-left: 0',
    'border-right: 0',
    'left: 0',
    'text-align: right',
    'float: left',
    'border-top-left-radius: 0',
    'padding: 0 var(--acme-space-s) 0 calc(var(--acme-space-s) + 1px)',
  ])('右と左を断る: %s', async (declaration) => {
    expect(await reported(`.a { ${declaration} }`)).toEqual(['acme/both-directions']);
  });
  test.each(['margin-inline-start: 0', 'text-align: end', 'padding: 0 1px 1px 1px', 'top: 0'])(
    'どちらの向きにも合うものは通す: %s',
    async (declaration) => {
      expect(await reported(`.a { ${declaration} }`)).toEqual([]);
    },
  );
});

test('true のほか（null など）では動かず、説明の場所が付く', async () => {
  const plugins = tokenRules(options);
  const { results } = await stylelint.lint({
    code: '.a { color: #fff }',
    config: { plugins, rules: { 'acme/token-values': null, 'acme/both-directions': true } },
  });
  expect(results[0]?.warnings).toEqual([]);
  const metas = plugins.map((plugin) => ('rule' in plugin ? plugin.rule.meta?.url : undefined));
  expect(metas).toEqual(Array.from({ length: 4 }, () => 'https://example.com/rules'));
});
