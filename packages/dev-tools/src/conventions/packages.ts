/** ライセンス、入れない依存、Node、Bun の版 */
import {
  list,
  MISE,
  PACKAGES,
  readTables,
  strings,
  type Table,
  table,
  usesOf,
  WORKFLOWS,
} from './repo';
import type { Problem, Repo } from './types';

/** 入れない依存と、代わりに使うもの */
const BANNED: Readonly<Record<string, string>> = {
  node: 'Bun で動かす',
  '@types/node': '@types/bun を使う',
  typescript: '型の検査は bun check、型の宣言は bun build --dts',
  '@typescript/typescript6': '型の検査は bun check、型の宣言は bun build --dts',
  '@typescript/native-preview': '型の検査は bun check、型の宣言は bun build --dts',
  eslint: 'lint は bun lint',
  oxlint: 'lint は bun lint',
  '@biomejs/biome': 'lint は bun lint、整形は bun fmt',
  prettier: '整形は bun fmt',
  oxfmt: '整形は bun fmt',
  husky: 'git フックは lefthook',
  'simple-git-hooks': 'git フックは lefthook',
  'pre-commit': 'git フックは lefthook',
};

/** peerDependencies は見ない。使う側が持っているものの範囲で、ここでは入れない */
const DEPENDENCIES = ['dependencies', 'devDependencies', 'optionalDependencies'];

/** `npm:typescript@7.1.2` のような別名の、本当の名前 */
const aliased = (version: unknown): string | undefined =>
  typeof version === 'string'
    ? /^npm:(?<name>@?[^@]+)/u.exec(version)?.groups?.['name']
    : undefined;

function banned(name: string, version?: unknown): string | undefined {
  const real = [name, aliased(version) ?? name].find((one) => Object.hasOwn(BANNED, one));
  return real === undefined ? undefined : BANNED[real];
}

export async function dependencyProblems(repo: Repo): Promise<Problem[]> {
  const packages = await readTables(repo, PACKAGES);
  return packages.flatMap(([file, manifest]) =>
    DEPENDENCIES.flatMap((kind) =>
      Object.entries(table(manifest[kind])).flatMap(([name, version]): Problem[] => {
        const instead = banned(name, version);
        return instead === undefined
          ? []
          : [{ rule: 'dependencies', file, name, message: `依存に入れない。${instead}` }];
      }),
    ),
  );
}

/** mise と GitHub Actions で入れる Node など */
export async function toolProblems(repo: Repo): Promise<Problem[]> {
  const [mise, workflows] = await Promise.all([
    readTables(repo, MISE),
    readTables(repo, WORKFLOWS),
  ]);
  return [
    ...mise.flatMap(([file, { tools }]) =>
      Object.keys(table(tools)).flatMap((name): Problem[] => {
        // `npm:prettier`・`core:node`・`aqua:pre-commit/pre-commit` のように、入れ方が頭に付くことがある
        const plain = name.replace(/^[a-z]+:/u, '');
        const instead = banned(plain) ?? banned(plain.split('/').at(-1) ?? '');
        if (instead === undefined) return [];
        const rule = plain === 'node' ? 'node' : 'dependencies';
        return [{ rule, file, name, message: `mise で入れない。${instead}` }];
      }),
    ),
    ...workflows
      .filter(([, workflow]) => usesOf(workflow, 'actions/setup-node').length > 0)
      .map(([file]): Problem => {
        const message = `CI に Node を入れない。${BANNED['node'] ?? ''}`;
        return { rule: 'node', file, name: 'actions/setup-node', message };
      }),
  ];
}

function licenseProblem(file: string, license: unknown): Problem[] {
  if (license === 'MIT') return [];
  const now = typeof license === 'string' ? `${license} になっている` : '書いていない';
  return [{ rule: 'license', file, message: `license は "MIT"（${now}）` }];
}

export async function licenseProblems(repo: Repo): Promise<Problem[]> {
  const [packages, crates] = await Promise.all([
    readTables(repo, PACKAGES),
    readTables(repo, /(?:^|\/)Cargo\.toml$/u),
  ]);
  const text = repo.files.includes('LICENSE') ? await repo.read('LICENSE') : '';
  return [
    ...(/^\s*(?:The )?MIT License/iu.test(text)
      ? []
      : [
          {
            rule: 'license',
            file: 'LICENSE',
            message: text === '' ? '無い。MIT の全文を置く' : 'MIT License で始まっていない',
          } satisfies Problem,
        ]),
    // 外に出さないものは書かなくてよいが、書くなら MIT。根はリポジトリの顔なので、いつも書く
    ...packages.flatMap(([file, manifest]) =>
      file !== 'package.json' && manifest['private'] === true && manifest['license'] === undefined
        ? []
        : licenseProblem(file, manifest['license']),
    ),
    ...crates.flatMap(([file, manifest]) => {
      const crate = table(manifest['package'] ?? table(manifest['workspace'])['package']);
      const { license } = crate;
      const unpublished = manifest['package'] === undefined || crate['publish'] === false;
      // `license.workspace = true` は、ワークスペースの根に書いたものを見る
      if (table(license)['workspace'] === true) return [];
      return license === undefined && unpublished ? [] : licenseProblem(file, license);
    }),
  ];
}

type Pin = { file: string; name: string; version: string };

const miseVersion = (tool: unknown): string[] =>
  list(tool).flatMap((one) => (typeof one === 'string' ? one : strings(table(one)['version'])));

function packagePins([file, manifest]: [string, Table]): Pin[] {
  const manager = manifest['packageManager'];
  return typeof manager === 'string'
    ? [{ file, name: 'packageManager', version: manager.replaceAll(/^bun@|\+.*$/gu, '') }]
    : [];
}

/** リポジトリが Bun の版を書いている所 */
async function bunPins(repo: Repo): Promise<Pin[]> {
  const [packages, mise, workflows] = await Promise.all([
    readTables(repo, /^package\.json$/u),
    readTables(repo, MISE),
    readTables(repo, WORKFLOWS),
  ]);
  return [
    ...packages.flatMap(packagePins),
    ...mise.flatMap(([file, { tools }]) =>
      miseVersion(table(tools)['bun']).map((version) => ({ file, name: 'bun', version })),
    ),
    ...workflows.flatMap(([file, workflow]) =>
      usesOf(workflow, 'oven-sh/setup-bun')
        // 書いていなければ、package.json の packageManager を読む
        .filter((step) => step['bun-version-file'] === undefined)
        // 引用符の無い 1.5 は、YAML では数になる
        .map((step) => step['bun-version'])
        .flatMap((version) => strings(typeof version === 'number' ? String(version) : version))
        .map((version) => ({ file, name: 'oven-sh/setup-bun', version })),
    ),
  ];
}

/**
 * Bun の版が、どこでも同じ 1 つに決まっているか。`latest` を渡したときは、それが最新かも見る。
 * 最新かどうかはコードを変えなくても変わるので、いつもの検査では見ない（ある日から急に CI が落ちる）
 */
export async function bunProblems(repo: Repo, latest?: string): Promise<Problem[]> {
  const pins = await bunPins(repo);
  const [first] = pins;
  if (first === undefined)
    return [
      {
        rule: 'bun-version',
        file: 'package.json',
        message: 'Bun の版がどこにも無い。packageManager に "bun@x.y.z" と書く',
      },
    ];
  return pins.flatMap(({ file, name, version }): Problem[] => {
    const problem = (message: string): Problem[] => [{ rule: 'bun-version', file, name, message }];
    if (!/^\d+\.\d+\.\d+$/u.test(version))
      return problem(`Bun の版を x.y.z で書く（${version} になっている）`);
    if (version !== first.version)
      return problem(
        `Bun ${version}。${first.file} の ${first.name} の ${first.version} とそろえる`,
      );
    return latest !== undefined && Bun.semver.order(version, latest) < 0
      ? problem(`Bun ${version}。最新は ${latest}`)
      : [];
  });
}
