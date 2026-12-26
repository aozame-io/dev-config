/**
 * `dev-tools conventions`: aozame-io のリポジトリで共通の決まりを、守れているか確かめる。
 * 決まりから外す所は、理由と一緒に設定の `conventions.except` に書く。
 */
import { parseArgs } from 'node:util';

import { commandProblems, hookProblems, loopProblems, ruleTestProblems } from './lint';
import { bunProblems, dependencyProblems, licenseProblems, toolProblems } from './packages';
import { openRepo, table } from './repo';
import { type Conventions, type Exception, type Problem, RULES } from './types';

const covers = ({ rule, file, name }: Exception, problem: Problem): boolean =>
  rule === problem.rule &&
  new Bun.Glob(file).match(problem.file) &&
  (name === undefined || name === problem.name);

/** 外す所を引いた残り。書き方の誤りと、もう要らないものは落とす */
export function applyExceptions(
  problems: readonly Problem[],
  except: readonly Exception[],
): Problem[] {
  const wrong = except.find(({ rule, why }) => !RULES.includes(rule) || why.trim() === '');
  if (wrong !== undefined)
    throw new Error(
      RULES.includes(wrong.rule)
        ? `conventions.except の ${wrong.rule}（${wrong.file}）に理由（why）が無い`
        : `conventions.except に無い決まり: ${wrong.rule}（あるのは ${RULES.join('・')}）`,
    );
  const unused = except.filter((one) => !problems.some((problem) => covers(one, problem)));
  return [
    ...problems.filter((problem) => !except.some((one) => covers(one, problem))),
    ...unused.map(({ rule, file, name }): Problem => {
      const message = 'もう破っていない。conventions.except から消す';
      return name === undefined ? { rule, file, message } : { rule, file, name, message };
    }),
  ];
}

export async function checkConventions(
  root: string,
  config: Conventions = {},
  latest?: string,
): Promise<Problem[]> {
  const repo = await openRepo(root);
  if (!repo.files.includes('package.json')) throw new Error(`package.json が無い（${root}）`);
  const found = await Promise.all([
    licenseProblems(repo),
    dependencyProblems(repo),
    toolProblems(repo),
    bunProblems(repo, latest),
    commandProblems(repo),
    loopProblems(repo),
    hookProblems(repo),
    ruleTestProblems(repo, config.ruleTests ?? []),
  ]);
  return applyExceptions(found.flat(), config.except ?? []);
}

/** npm にある Bun の最新の版 */
export async function latestBun(registry = 'https://registry.npmjs.org'): Promise<string> {
  const response = await fetch(`${registry}/bun/latest`);
  if (!response.ok) throw new Error(`Bun の最新の版を読めない（${String(response.status)}）`);
  const { version } = table(await response.json());
  if (typeof version !== 'string') throw new Error('Bun の最新の版を読めない');
  return version;
}

/** 結果を書き出し、終了コードを返す */
export async function conventions(
  root: string,
  args: string[],
  config: Conventions = {},
): Promise<number> {
  const { values } = parseArgs({ args, options: { latest: { type: 'boolean', default: false } } });
  const latest = values.latest ? await latestBun() : undefined;
  const problems = await checkConventions(root, config, latest);
  problems.forEach(({ rule, file, name, message }) => {
    console.error(`✗ ${rule}: ${file}${name === undefined ? '' : `（${name}）`}\n    ${message}\n`);
  });
  if (problems.length > 0) {
    console.error(
      `共通の決まりに合わない所が ${String(problems.length)} 件。外すなら、理由と一緒に dev-tools.config.ts の conventions.except に書く`,
    );
    return 1;
  }
  console.log('共通の決まり: 全部守れている');
  return 0;
}
