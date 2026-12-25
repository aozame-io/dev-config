/**
 * `dev-tools css-modules`: CSS Modules のクラスと、それを読むコードを突き合わせる。
 *
 * 書き間違えたクラスや消したクラスは、コードの中では `undefined` になるだけで、エラーにならず見た目が抜ける。
 * コードが読むクラスは CSS にあること、CSS のクラスはどこかで読まれていることを確かめる。
 * 読み方は `s['name']`・`s.name`・`` s[`is-${tone}`] ``（この形は、頭が合うクラスを全部使ったとみなす）を見る。
 */
import { join, posix } from 'node:path';

import { scan } from './glob';

export type CssModules = {
  /** 見る CSS Modules（`src/**\/*.module.css` など） */
  styles: string[];
  /** クラスを読むコード */
  code: string[];
};

const CLASS = /\.(?<name>-?[a-z_][\w-]*)/giu;

/** CSS のセレクターに書いてあるクラス（コメントと宣言の中、`:global(…)` の中は除く） */
export function classNames(css: string): Set<string> {
  const selectors = css
    .replaceAll(/\/\*[\s\S]*?\*\//gu, '')
    .replaceAll(/@import[^;]+;/gu, '')
    .replaceAll(/\{[^{}]*\}/gu, '{}')
    .replaceAll(/:global\([^)]*\)/gu, '');
  return new Set(Array.from(selectors.matchAll(CLASS), (m) => m.groups?.['name'] ?? ''));
}

type Uses = { names: string[]; heads: string[] };

const IMPORT =
  /(?:\bimport (?<name>\w+)|\bdefault as (?<alias>\w+) \}) from (?<quote>['"])(?<spec>[^'"\n]+\.module\.css)\k<quote>/gu;

/** `code` の中の指定子 `spec` が、CSS のファイル `file` を指しているか。別名（`#ui/a.module.css`）は、名前だけで見る */
const pointsAt = (spec: string, code: string, file: string): boolean =>
  spec.startsWith('.')
    ? posix.join(posix.dirname(code), spec) === file
    : posix.basename(spec) === posix.basename(file);

/** `text` が、`name` という名前で読んだ CSS のクラス */
function usesOf(name: string, text: string): Uses {
  const of = (pattern: string): string[] =>
    Array.from(
      text.matchAll(new RegExp(`(?<![\\w$.'"])${name}${pattern}`, 'gu')),
      (m) => m.groups?.['used'] ?? '',
    );
  return {
    names: [
      ...of(String.raw`(?:\?\.)?\[(?<quote>['"])(?<used>[^'"]+)\k<quote>\]`),
      // （コメントの中の `button.module.css` は、クラスではなくファイルの名前）
      ...of(String.raw`\??\.(?!module\.css)(?<used>[A-Za-z_]\w*)`),
    ],
    heads: of('(?:\\?\\.)?\\[`(?<used>[^$`]+)\\$\\{'),
  };
}

/** 食い違いの一覧。どちらも、ファイルの場所 → 中身 */
export function cssModuleProblems(
  styles: ReadonlyMap<string, string>,
  code: ReadonlyMap<string, string>,
): string[] {
  const everything = [...code.values()].join('\n');
  const imports = [...code].flatMap(([from, text]) =>
    Array.from(text.matchAll(IMPORT), ({ groups }) => ({
      from,
      spec: groups?.['spec'] ?? '',
      // 別の名前で出し直したもの（`export { default as x } from …`）は、その名前を使う全部のコードを見る
      uses:
        groups?.['alias'] === undefined
          ? usesOf(groups?.['name'] ?? '', text)
          : usesOf(groups['alias'], everything),
    })),
  );
  return [...styles].flatMap(([file, css]) => {
    const uses = imports.filter(({ from, spec }) => pointsAt(spec, from, file));
    const names = new Set(uses.flatMap((one) => one.uses.names));
    const heads = uses.flatMap((one) => one.uses.heads);
    const defined = classNames(css);
    const missing = [...names]
      .filter((name) => !defined.has(name))
      .map((name) => `${file}: コードが読む .${name} が無い`);
    const unread = [...defined]
      .filter((name) => !names.has(name) && !heads.some((head) => name.startsWith(head)))
      .map((name) => `${file}: .${name} をどこも読んでいない`);
    return [missing, unread].flat();
  });
}

async function read(root: string, patterns: readonly string[]): Promise<Map<string, string>> {
  const files = await scan(root, patterns);
  const texts = await Promise.all(files.map((file) => Bun.file(join(root, file)).text()));
  return new Map(files.map((file, at) => [file, texts[at] ?? '']));
}

/** 結果を書き出し、終了コードを返す */
export async function cssModules(root: string, config: CssModules): Promise<number> {
  const [styles, code] = await Promise.all([read(root, config.styles), read(root, config.code)]);
  if (styles.size === 0) throw new Error(`cssModules.styles に合うファイルが無い（${root}）`);
  const problems = cssModuleProblems(styles, code);
  problems.forEach((problem) => {
    console.error(`✗ ${problem}`);
  });
  if (problems.length > 0) return 1;
  console.log(`CSS Modules: ${String(styles.size)} ファイルのクラスを確かめた`);
  return 0;
}
