/**
 * markdownlint の規則「relative-links」: Markdown / MDX の相対リンクと画像の行き先を確かめる（markdownlint の `customRules` に渡す）。
 *
 * - 行き先のファイルがあるか
 * - 行き先が .md で `#…` が付いていれば、その見出しがあるか。見出しの id は、訳のページが書く
 *   `## 設定 {#configuration}` の id か、GitHub と同じ作り方のもの
 *
 * 規則の設定に `{ "folder_urls_in": [".mdx"] }` と書くと、その語尾のページの `../react/` のような `/` で終わるリンクを、
 * フォルダーではなく配信先の URL とみなして見ない（ページがサイトやカタログになって配られるとき）。
 *
 * 同じページの中の `#…` は markdownlint 自身の MD051 が見る。外の URL は、相手の都合で落ちるので見ない。
 */
/* oxlint-disable node/no-sync -- markdownlint は規則を同期で呼ぶ */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import type { MicromarkToken, Rule } from 'markdownlint';

/** 見出しの id。GitHub と同じ作り方 */
const slugify = (heading: string): string =>
  heading
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replaceAll(' ', '-');

/** ページの中で `#…` の行き先になる id */
export function anchorsOf(markdown: string): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  let fence: string | undefined;
  markdown.split(/\r?\n/u).forEach((line) => {
    const mark = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1];
    if (mark !== undefined) {
      if (fence === undefined) fence = mark;
      else if (mark.startsWith(fence)) fence = undefined;
      return;
    }
    if (fence !== undefined) return;
    line.matchAll(/<[a-z][^>]*\s(?:id|name)="([^"]+)"/giu).forEach(([, id = '']) => {
      anchors.add(id);
    });
    const heading = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/u.exec(line)?.[1];
    if (heading === undefined) return;
    const explicit = /\{#([^}\s]+)\}$/u.exec(heading)?.[1];
    if (explicit !== undefined) {
      anchors.add(explicit);
      return;
    }
    // リンクは文字だけが id になる
    const slug = slugify(heading.replaceAll(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1'));
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${String(count)}`);
  });
  return anchors;
}

/** `page`（絶対パス）に書いたリンク `href` の悪いところ。問題が無ければ undefined */
export function linkProblem(
  page: string,
  href: string,
  folderUrlsIn: readonly string[] = [],
): string | undefined {
  // URL・同じページの中・サイトの絶対パス（サイトが配る画像など）は見ない
  if (href === '' || /^(?:[a-z][a-z\d+.-]*:|[/#])/iu.test(href)) return undefined;
  const [path = '', hash = ''] = href.split('#');
  if (path.endsWith('/') && folderUrlsIn.some((end) => page.endsWith(end))) return undefined;
  const target = resolve(dirname(page), decodeURIComponent(path.replace(/\?.*$/u, '')));
  if (!existsSync(target)) return 'リンク先のファイルが無い';
  if (hash === '' || !target.endsWith('.md')) return undefined;
  return anchorsOf(readFileSync(target, 'utf8')).has(decodeURIComponent(hash))
    ? undefined
    : 'リンク先に見出しが無い';
}

const DESTINATIONS = new Set(['resourceDestinationString', 'definitionDestinationString']);

function destinations(tokens: readonly MicromarkToken[]): MicromarkToken[] {
  return tokens.flatMap((token) => [
    ...(DESTINATIONS.has(token.type) ? [token] : []),
    ...destinations(token.children),
  ]);
}

/** 規則の設定。書き間違いは黙って効かなくなるので、形が違えば止める */
function folderUrls(config: unknown): string[] {
  const value: unknown =
    typeof config === 'object' && config !== null && 'folder_urls_in' in config
      ? config.folder_urls_in
      : [];
  if (Array.isArray(value) && value.every((end): end is string => typeof end === 'string'))
    return value;
  throw new Error('relative-links: folder_urls_in は [".mdx"] のように書く');
}

const relativeLinks: Rule = {
  names: ['relative-links'],
  description: 'Relative links should point to an existing file and heading',
  tags: ['links'],
  parser: 'micromark',
  function: ({ config, name, parsers }, onError) => {
    const urls = folderUrls(config);
    destinations(parsers.micromark.tokens).forEach(({ startLine, text }) => {
      const problem = linkProblem(resolve(name), text, urls);
      if (problem !== undefined) {
        onError({ lineNumber: startLine, detail: problem, context: text });
      }
    });
  },
};

export default relativeLinks;
