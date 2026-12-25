/**
 * ファイルを動かしたあとの、リポジトリ中の書き直し（`dev-tools move`）。
 *
 * 直すのは 2 種類。
 * - **相対の指定子と別名（`#internal/...` など。設定の `aliases`）**: import・`ownPath()`・`mock.module()`・Markdown のリンクなど、文字列で書いた
 *   行き先。動かしたファイルを指すものと、動かしたファイルの中に書いてあるものを、新しい場所から見た形に直す
 * - **根からのパス**（`src/views/list.ts`）: package.json の exports、knip や lint の設定、ワークフロー、コメントや
 *   ドキュメントに書いたもの。拡張子まで書いてあるものだけ直す
 *
 * glob（`src/*\/index.ts`）と、組み立てて作るパスは直せない。動かしたあとの検査で見つける。
 */
import { posix } from 'node:path';

const { dirname, join, normalize, relative } = posix;

/** 指定子で省ける語尾。前のものから試す */
const SUFFIXES = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js'];
const CODE = /\.(?:[cm]?[jt]sx?|svelte|vue|astro|mdx)$/u;
const MARKDOWN = /\.mdx?$/u;
/** Markdown のリンクと画像の行き先 */
const LINK = /\]\((?<spec>\.{0,2}\/?[^)\s#?]+)(?=[)#?\s])/gu;

export type Moves = Map<string, string>;
/** 語尾を省いたパスに合うファイルの語尾。無ければ undefined */
type SuffixOf = (base: string) => string | undefined;
/** 別名の頭 → 指しているフォルダ（`{ '#internal/': 'src/' }`） */
export type Aliases = Readonly<Record<string, string>>;

/** 引用符の中の、相対の指定子か別名 */
const literal = (aliases: Aliases): RegExp => {
  const heads = [String.raw`\.{1,2}\/`, ...Object.keys(aliases).map((head) => RegExp.escape(head))];
  return new RegExp(
    `(?<quote>['"\`])(?<spec>(?:${heads.join('|')})[^'"\`\\n$\\\\]*)\\k<quote>`,
    'gu',
  );
};
const aliasOf = (spec: string, aliases: Aliases): [string, string] | undefined =>
  Object.entries(aliases).find(([head]) => spec.startsWith(head));

/** `spec` が指していたファイル（動かす前の場所）と、省いていた語尾 */
function oldTarget(
  spec: string,
  from: string,
  aliases: Aliases,
  suffixOf: SuffixOf,
): { file: string; suffix: string } | undefined {
  const alias = aliasOf(spec, aliases);
  const base =
    alias === undefined
      ? normalize(join(dirname(from), spec))
      : join(alias[1], spec.slice(alias[0].length));
  if (base.startsWith('..')) return undefined;
  const suffix = suffixOf(base);
  return suffix === undefined ? undefined : { file: base + suffix, suffix };
}

/** `to` を、`from` から見た指定子で書く */
function specifier(
  spec: string,
  from: string,
  to: string,
  suffix: string,
  aliases: Aliases,
): string {
  const short = suffix !== '' && to.endsWith(suffix) ? to.slice(0, -suffix.length) : to;
  const alias = aliasOf(spec, aliases);
  if (alias !== undefined) {
    const [head, folder] = alias;
    return short.startsWith(folder) ? head + short.slice(folder.length) : spec;
  }
  const rel = relative(dirname(from), short);
  if (spec.startsWith('./') || spec.startsWith('../'))
    return rel.startsWith('.') ? rel : `./${rel}`;
  return rel;
}

function rewriteSpecs(
  text: string,
  pattern: RegExp,
  oldFile: string,
  moves: Moves,
  aliases: Aliases,
  suffixOf: SuffixOf,
): string {
  const newFile = moves.get(oldFile) ?? oldFile;
  let out = '';
  let end = 0;
  text.matchAll(pattern).forEach((match) => {
    const spec = match.groups?.['spec'] ?? '';
    const target = oldTarget(spec, oldFile, aliases, suffixOf);
    const moved = target === undefined ? undefined : moves.get(target.file);
    // 動かしていないファイルどうしは触らない。別名は、行き先が動いたときだけ変わる
    const stays =
      moved === undefined && (newFile === oldFile || aliasOf(spec, aliases) !== undefined);
    if (target === undefined || stays) return;
    const next = specifier(spec, newFile, moved ?? target.file, target.suffix, aliases);
    out += text.slice(end, match.index) + match[0].replace(spec, next);
    end = match.index + match[0].length;
  });
  return out + text.slice(end);
}

/** 根からのパス（`src/a.ts`）を、新しい場所に書き換える */
function rewritePaths(text: string, moves: Moves): string {
  let out = text;
  moves.forEach((to, from) => {
    if (!out.includes(from)) return;
    const escaped = from.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
    // `packages/ui/src/a.ts` の中の `src/a.ts` は別のファイル。`./src/a.ts` は根からのパス
    const path = new RegExp(
      String.raw`(?<![\w/.-]|[\w.-]\./)(?<dot>\./)?${escaped}(?![\w-])`,
      'gu',
    );
    out = out.replaceAll(path, (_whole: string, dot: string | undefined) => (dot ?? '') + to);
  });
  return out;
}

/**
 * 動かしたあとの中身。`files` は動かす前の場所 → 中身（文字で読めるファイルだけ）、`tracked` は git が持つ全ファイル。
 * `onDisk` は、git が無視しているもの（`vendor/` など）も含めて、そのファイルが今あるか。動かしたファイルからの import を直すのに要る。
 * 返すのは、中身が変わったファイルだけ（動かす前の場所 → 新しい中身）。
 */
export function rewriteAll(
  files: Map<string, string>,
  tracked: Set<string>,
  moves: Moves,
  aliases: Aliases = {},
  onDisk: (file: string) => boolean = () => false,
): Map<string, string> {
  // git が持つものを先に見る。同じ名前で作り出したファイル（ビルドの結果など）を、元のファイルと取り違えない
  const suffixOf: SuffixOf = (base) =>
    SUFFIXES.find((one) => tracked.has(base + one)) ?? SUFFIXES.find((one) => onDisk(base + one));
  const pattern = literal(aliases);
  const changed = new Map<string, string>();
  files.forEach((text, file) => {
    let next = text;
    if (CODE.test(file)) next = rewriteSpecs(next, pattern, file, moves, aliases, suffixOf);
    if (MARKDOWN.test(file)) next = rewriteSpecs(next, LINK, file, moves, aliases, suffixOf);
    next = rewritePaths(next, moves);
    if (next !== text) changed.set(file, next);
  });
  return changed;
}

/** フォルダごと動かす指定を、ファイルごとの指定に広げる */
export function expandMoves(pairs: [string, string][], tracked: Set<string>): Moves {
  const moves: Moves = new Map();
  pairs.forEach(([from, to]) => {
    const source = normalize(from).replace(/\/$/u, '');
    const target = normalize(to).replace(/\/$/u, '');
    if (tracked.has(source)) {
      moves.set(source, target);
      return;
    }
    const inside = [...tracked].filter((file) => file.startsWith(`${source}/`));
    if (inside.length === 0)
      throw new Error(`${from}: git が持っているファイルでもフォルダでもない`);
    inside.forEach((file) => {
      moves.set(file, target + file.slice(source.length));
    });
  });
  moves.forEach((to, from) => {
    if (tracked.has(to) && !moves.has(to))
      throw new Error(`${from} → ${to}: 行き先にもうファイルがある`);
  });
  return moves;
}
