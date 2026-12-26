/** リポジトリのファイルを読む */
import { join } from 'node:path';

import type { Repo } from './types';

/** git に足していないものも入り、.gitignore のものは入らない */
export async function openRepo(root: string): Promise<Repo> {
  const list = await Bun.$`git ls-files -z --cached --others --exclude-standard`
    .cwd(root)
    .quiet()
    .text();
  const files = [...new Set(list.split('\0'))].filter((file) => file !== '').toSorted();
  // 消したがまだコミットしていないファイルも、一覧には残っている
  const there = await Promise.all(files.map((file) => Bun.file(join(root, file)).exists()));
  return {
    root,
    files: files.filter((_, index) => there[index] === true),
    read: (file) => Bun.file(join(root, file)).text(),
  };
}

export type Table = Readonly<Record<string, unknown>>;

const isTable = (value: unknown): value is Table =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 表でなければ、空の表 */
export const table = (value: unknown): Table => (isTable(value) ? value : {});

/** 配列でなければ、1 つだけの配列。無ければ空 */
export const list = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : value === undefined ? [] : [value];

export const strings = (value: unknown): string[] =>
  list(value).filter((one) => typeof one === 'string');

const PARSERS: readonly [RegExp, (text: string) => unknown][] = [
  [/\.toml$/u, (text) => Bun.TOML.parse(text)],
  [/\.ya?ml$/u, (text) => Bun.YAML.parse(text)],
  [/\.jsonc?$/u, (text) => Bun.JSONC.parse(text)],
];

/** 設定のファイルを読む。読めないものは、黙って飛ばさずに止める */
export async function readTable(repo: Repo, file: string): Promise<Table> {
  const parse = PARSERS.find(([pattern]) => pattern.test(file))?.[1];
  if (parse === undefined) throw new Error(`${file} の読み方が分からない`);
  const text = await repo.read(file);
  try {
    return table(parse(text));
  } catch (error) {
    throw new Error(`${file} を読めない`, { cause: error });
  }
}

/** `pattern` に合うファイルを全部読む */
export function readTables(repo: Repo, pattern: RegExp): Promise<[string, Table][]> {
  return Promise.all(
    repo.files
      .filter((file) => pattern.test(file))
      .map(async (file): Promise<[string, Table]> => [file, await readTable(repo, file)]),
  );
}

export const PACKAGES = /(?:^|\/)package\.json$/u;
export const MISE = /^(?:\.config\/)?\.?mise(?:\/config)?\.toml$/u;
export const WORKFLOWS = /^\.github\/(?:workflows\/[^/]+|actions\/.+)\.ya?ml$/u;

/** ワークフローの手順のうち、`uses` が `action` のものの `with` */
export function usesOf(workflow: Table, action: string): Table[] {
  const jobs = [...Object.values(table(workflow['jobs'])), workflow['runs']];
  return jobs
    .flatMap((job) => list(table(job)['steps']))
    .map(table)
    .filter(({ uses }) => typeof uses === 'string' && uses.split('@')[0] === action)
    .map((step) => table(step['with']));
}

export type Command = { file: string; name: string; command: string };

/** mise のタスクと package.json の scripts に書いたコマンド */
export async function commands(repo: Repo): Promise<Command[]> {
  const [mise, packages] = await Promise.all([readTables(repo, MISE), readTables(repo, PACKAGES)]);
  return [
    ...mise.flatMap(([file, { tasks }]) =>
      Object.entries(table(tasks)).flatMap(([name, task]) => {
        const run = typeof task === 'string' || Array.isArray(task) ? task : table(task)['run'];
        return strings(run).map((command) => ({ file, name, command }));
      }),
    ),
    ...packages.flatMap(([file, { scripts }]) =>
      Object.entries(table(scripts)).flatMap(([name, run]) =>
        strings(run).map((command) => ({ file, name, command })),
      ),
    ),
  ];
}
