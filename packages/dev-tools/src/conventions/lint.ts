/** lint・整形・ループの禁止・git フック・自作のルールの試験 */
import { basename } from 'node:path';

import { matches } from '../architecture/rules';
import { scan } from '../glob';
import {
  commands,
  list,
  PACKAGES,
  readTable,
  readTables,
  strings,
  type Table,
  table,
} from './repo';
import type { Problem, Repo, RuleTests } from './types';

/** ほかの道具の設定。git に入っていれば、使っている */
const OTHER_TOOLS = [
  { rule: 'lint', files: /(?:^|\/)(?:\.eslintrc(?:\..+)?|eslint\.config\.[cm]?[jt]s)$/u },
  { rule: 'format', files: /(?:^|\/)(?:\.prettierrc(?:\..+)?|prettier\.config\.[cm]?[jt]s)$/u },
  { rule: 'lint', files: /(?:^|\/)biome\.jsonc?$/u },
  { rule: 'hooks', files: /(?:^|\/)(?:\.husky\/.+|\.pre-commit-config\.yaml)$/u },
] as const;

const USE = {
  lint: 'lint は bun lint',
  format: '整形は bun fmt',
  hooks: 'git フックは lefthook',
} as const;

/** コマンドの頭（か `&&` などの後ろ、`bunx` の後ろ）にある、ほかの道具 */
const OTHER_COMMAND =
  /(?:^|[;&|(]\s*)(?:(?:bunx|npx)\s+(?:-\S+\s+)*)?(?<tool>eslint|oxlint|biome|prettier|oxfmt)(?![\w/.-])/mu;

/** `bun lint` と `bun fmt` を、mise のタスクか package.json の scripts で動かしているか */
export async function commandProblems(repo: Repo): Promise<Problem[]> {
  const all = await commands(repo);
  const missing = (['lint', 'format'] as const).flatMap((rule): Problem[] => {
    const wanted = rule === 'lint' ? /\bbun lint\b/u : /\bbun fmt\b/u;
    const message = `${USE[rule]}。mise のタスクにも package.json の scripts にも無い`;
    return all.some(({ command }) => wanted.test(command))
      ? []
      : [{ rule, file: 'package.json', message }];
  });
  const others = all.flatMap(({ file, name, command }): Problem[] => {
    const tool = OTHER_COMMAND.exec(command)?.groups?.['tool'];
    if (tool === undefined) return [];
    const rule = tool === 'prettier' || tool === 'oxfmt' ? 'format' : 'lint';
    return [{ rule, file, name, message: `${tool} を動かしている。${USE[rule]}` }];
  });
  const configs = OTHER_TOOLS.flatMap(({ rule, files }) =>
    repo.files
      .filter((file) => files.test(file))
      .map((file): Problem => ({ rule, file, message: `使わない。${USE[rule]}` })),
  );
  return [...missing, ...others, ...configs];
}

const OXLINT = '.oxlintrc.json';
const LOOP_RULE = 'no-restricted-syntax';
const LOOPS = [
  'ForStatement',
  'ForOfStatement',
  'ForInStatement',
  'WhileStatement',
  'DoWhileStatement',
];

/** この設定で、ループの禁止がまだ効くか。共通のルールを書き直すと、共通のほうは消える */
function bansLoops(setting: unknown): boolean {
  const [level, ...options] = list(setting);
  if (level === 'off' || level === 0 || level === 'allow') return false;
  // 強さだけなら、共通の中身が残る
  if (options.length === 0) return true;
  const selectors = options.map((one) =>
    typeof one === 'string' ? one : String(table(one)['selector']),
  );
  return LOOPS.every((loop) =>
    selectors.some((selector) => new RegExp(`\\b${loop}\\b`, 'u').test(selector)),
  );
}

/** 共通のループの禁止が、設定で切られたり、まとめて見逃されたりしていないか */
export async function loopProblems(repo: Repo): Promise<Problem[]> {
  if (!repo.files.includes(OXLINT))
    return [
      {
        rule: 'lint',
        file: OXLINT,
        message: '無い。@aozame/dev-tools/oxlint.json を extends する',
      },
    ];
  const config = await readTable(repo, OXLINT);
  const shared = strings(config['extends']).some((path) => path.endsWith('dev-tools/oxlint.json'));
  const places: [string, Table][] = [
    ['rules', config],
    ...list(config['overrides'])
      .map(table)
      .map((one): [string, Table] => [strings(one['files']).join(', '), one]),
  ];
  const suppressed = await readTables(repo, /^oxlint-suppressions\.json$/u);
  return [
    ...(shared
      ? []
      : [
          {
            rule: 'lint',
            file: OXLINT,
            name: 'extends',
            message: '共通の決まり（@aozame/dev-tools/oxlint.json）を extends していない',
          } satisfies Problem,
        ]),
    ...places.flatMap(([name, place]): Problem[] => {
      const setting = table(place['rules'])[LOOP_RULE];
      const message = `${LOOP_RULE} を書き直して、ループの禁止が消えている。ループのセレクターも書く`;
      return setting === undefined || bansLoops(setting)
        ? []
        : [{ rule: 'loops', file: OXLINT, name, message }];
    }),
    ...suppressed.flatMap(([file, entries]): Problem[] => {
      const count = Object.values(entries).reduce<number>((sum, rules) => {
        const { count: one } = table(table(rules)[LOOP_RULE]);
        return sum + (typeof one === 'number' ? one : 0);
      }, 0);
      const message = `ループ ${String(count)} 件を、理由なしで見逃している。書き換えるか、その場に理由を書く`;
      return count === 0 ? [] : [{ rule: 'loops', file, message }];
    }),
  ];
}

const LEFTHOOK = /^(?:\.config\/)?\.?lefthook\.(?:ya?ml|jsonc?|toml)$/u;

/** lefthook の設定があり、依存に入っているか */
export async function hookProblems(repo: Repo): Promise<Problem[]> {
  const configured = repo.files.some((file) => LEFTHOOK.test(file));
  const packages = await readTables(repo, PACKAGES);
  const root = table(packages.find(([file]) => file === 'package.json')?.[1]);
  const installed = ['dependencies', 'devDependencies'].some((kind) =>
    Object.hasOwn(table(root[kind]), 'lefthook'),
  );
  return [
    ...(configured
      ? []
      : [{ rule: 'hooks', file: 'lefthook.yml', message: `無い。${USE.hooks}` } as const]),
    ...(installed
      ? []
      : [
          {
            rule: 'hooks',
            file: 'package.json',
            name: 'lefthook',
            message: 'devDependencies に lefthook が無い',
          } as const,
        ]),
  ];
}

const escaped = (text: string): string => text.replaceAll(/[\\^$.*+?()[\]{}|]/gu, String.raw`\$&`);

/** 自作のルールのファイルに見えるもの。Stylelint は `createPlugin` で作る */
const STYLELINT_RULE = /\bcreatePlugin\(/u;

async function untested(repo: Repo, { files, tests }: RuleTests): Promise<Problem[]> {
  const [listed, found] = await Promise.all([scan(repo.root, files), scan(repo.root, tests)]);
  // 試験をルールの隣に置くこともある
  const rules = listed.filter((file) => !found.includes(file));
  if (rules.length === 0)
    throw new Error(`conventions.ruleTests の files に合うファイルが無い: ${files.join(', ')}`);
  const texts = await Promise.all(found.map((file) => repo.read(file)));
  return rules.flatMap((file): Problem[] => {
    const name = basename(file).replace(/\.[^.]+$/u, '');
    const word = new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`, 'u');
    return texts.some((text) => word.test(text))
      ? []
      : [
          {
            rule: 'rule-tests',
            file,
            message: `試験に ${name} が出てこない。ユニットテストを書く`,
          },
        ];
  });
}

/** 自作の lint のルールの全部に、試験があるか */
export async function ruleTestProblems(
  repo: Repo,
  ruleTests: readonly RuleTests[],
): Promise<Problem[]> {
  const known = ruleTests.flatMap(({ files, tests }) => [...files, ...tests]);
  const oxlint = repo.files.includes(OXLINT) ? await readTable(repo, OXLINT) : {};
  const plugins = strings(oxlint['jsPlugins']).filter((path) => path.startsWith('.'));
  const sources = repo.files.filter((file) => /\.[cm]?[jt]s$/u.test(file) && !matches(file, known));
  const made = await Promise.all(
    sources.map(async (file) => (STYLELINT_RULE.test(await repo.read(file)) ? [file] : [])),
  );
  const unlisted = [
    ...made.flat(),
    // プラグインの入口はルールではないので、1 つでも書いてあればよい
    ...(ruleTests.length === 0 ? plugins.map((path) => path.replace(/^\.\//u, '')) : []),
  ];
  const checked = await Promise.all(ruleTests.map((one) => untested(repo, one)));
  return [
    ...unlisted.map((file): Problem => {
      const message =
        '自作のルールがある。設定の conventions.ruleTests に、ルールと試験の場所を書く';
      return { rule: 'rule-tests', file, message };
    }),
    ...checked.flat(),
  ];
}
