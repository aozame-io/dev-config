/**
 * `dev-tools move <今の場所> <新しい場所> [<今の場所> <新しい場所> …]`: ファイルかフォルダを動かし、
 * それを指している所をリポジトリ中で書き直す（import、別名、package.json の exports、設定、ドキュメント）。
 *
 * `--map <file.json>` なら、`{ "今の場所": "新しい場所" }` の表でまとめて動かす。`--dry` は、動かさずに数だけ出す。
 * 直せないもの（glob や、組み立てて作るパス）は、あとの整形と検査で見つける。
 */
import { existsSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import { type Aliases, expandMoves, rewriteAll } from './rewrite';

export type Move = {
  /** 別名の頭 → 指しているフォルダ。package.json の `"#internal/*": "./src/*"` なら `{ '#internal/': 'src/' }` */
  aliases?: Aliases;
  /** 中身を書き直さないファイル（外から写したもの、作り直すもの） */
  except?: string[];
};

/** 文字として読み、書き直すファイル */
const TEXT =
  /\.(?:[cm]?[jt]sx?|svelte|vue|astro|mdx?|json|jsonc|toml|ya?ml|css)$|(?:^|\/)\.[\w.-]+rc$/u;

async function readPairs(
  root: string,
  map: string | undefined,
  positionals: readonly string[],
): Promise<[string, string][]> {
  const table: unknown = map === undefined ? {} : await Bun.file(join(root, map)).json();
  return [
    ...Object.entries(table ?? {}).filter(
      (pair): pair is [string, string] => typeof pair[1] === 'string',
    ),
    ...positionals.flatMap((from, at): [string, string][] =>
      at % 2 === 0 ? [[from, positionals[at + 1] ?? '']] : [],
    ),
  ];
}

/** 終了コードを返す */
export async function move(root: string, args: string[], config: Move = {}): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    options: { map: { type: 'string' }, dry: { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const pairs = await readPairs(root, values.map, positionals);
  if (positionals.length % 2 !== 0 || pairs.length === 0) {
    console.error(
      '使い方: dev-tools move <今の場所> <新しい場所> [...]（または --map <file.json>）',
    );
    return 2;
  }

  const listed = await Bun.$`git ls-files -z`.cwd(root).quiet().text();
  const tracked = new Set(listed.split('\0').filter((file) => file !== ''));
  const moves = expandMoves(pairs, tracked);
  const except = (config.except ?? []).map((pattern) => new Bun.Glob(pattern));

  const files = new Map<string, string>();
  await Promise.all(
    [...tracked]
      .filter((file) => TEXT.test(file) && !except.some((glob) => glob.match(file)))
      .map(async (file) => {
        const source = Bun.file(join(root, file));
        if (await source.exists()) files.set(file, await source.text());
      }),
  );
  const onDisk = (file: string): boolean => {
    const path = join(root, file);
    // oxlint-disable-next-line node/no-sync -- 文字の置き換えの中から、1 つずつ確かめる
    return existsSync(path) && statSync(path).isFile();
  };
  const changed = rewriteAll(files, tracked, moves, config.aliases, onDisk);

  console.log(`動かす: ${String(moves.size)} ファイル、書き直す: ${String(changed.size)} ファイル`);
  if (values.dry) return 0;

  // oxlint-disable-next-line no-restricted-syntax -- git の索引は、同時に書き換えられない
  for (const [from, to] of moves) {
    // oxlint-disable-next-line no-await-in-loop -- git の索引を 1 つずつ書き換える
    await mkdir(dirname(join(root, to)), { recursive: true });
    // oxlint-disable-next-line no-await-in-loop -- 同上
    await Bun.$`git mv ${from} ${to}`.cwd(root).quiet();
  }
  await Promise.all(
    [...changed].map(([file, text]) => Bun.write(join(root, moves.get(file) ?? file), text)),
  );
  console.log('終わり。続けて、整形と検査を回す');
  return 0;
}
