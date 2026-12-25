/** Markdown のリンクの検査（src/markdownLinks.ts） */
import { beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { lint } from 'markdownlint/sync';

import relativeLinks, { anchorsOf, linkProblem } from '../src/markdownLinks';
import { project } from './project';

describe('anchorsOf', () => {
  test('GitHub と同じ id。同じ見出しは 2 つ目から番号が付き、リンクは文字だけになる', () => {
    const text =
      '# Main `config`\n\n## Usage\n\n## Usage\n\n### See [the CLI](./cli.md#a), please\n';
    expect([...anchorsOf(text)]).toEqual(['main-config', 'usage', 'usage-1', 'see-the-cli-please']);
  });

  test('訳の見出しは {#id} だけが id になり、HTML の id も拾う', () => {
    const text = '## 設定 {#configuration}\n\n<a name="old"></a><p class="x" id="para">x</p>\n';
    expect([...anchorsOf(text)]).toEqual(['configuration', 'old', 'para']);
  });

  test('コードブロックの中の # は見出しではない（長い囲みの中の短い囲みも）', () => {
    expect([...anchorsOf('````md\n# A\n```sh\n# B\n```\n# C\n````\n# D\n')]).toEqual(['d']);
  });
});

describe('linkProblem', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await project({ 'guide/page.md': '# Page\n\n## Setup\n', 'my file.png': '' });
  });
  const check = (href: string, page = 'README.md', urls: string[] = []): string | undefined =>
    linkProblem(join(dir, page), href, urls);

  test('ファイルと見出しがあれば通す', () => {
    const right = ['./guide/page.md', 'guide/page.md#setup', 'guide/', 'my%20file.png'];
    expect(right.filter((href) => check(href) !== undefined)).toEqual([]);
    expect(check('../my%20file.png', 'guide/page.md')).toBeUndefined();
  });

  test('ファイルか見出しが無ければ知らせる', () => {
    expect(check('./guide/nope.md')).toBe('リンク先のファイルが無い');
    expect(check('./guide/page.md#nope')).toBe('リンク先に見出しが無い');
    expect(check('nope/')).toBe('リンク先のファイルが無い');
  });

  test('外の URL・同じページの中・サイトの絶対パスは見ない', () => {
    const others = ['https://example.com/x', 'mailto:a@example.com', '#nope', '/logo.svg', ''];
    expect(others.filter((href) => check(href) !== undefined)).toEqual([]);
  });

  test('folder_urls_in に書いた語尾のページだけ、フォルダーへのリンクを配信先の URL とみなす', () => {
    expect(check('../react/', 'guide/Welcome.mdx', ['.mdx'])).toBeUndefined();
    expect(check('../react/', 'guide/Welcome.mdx')).toBe('リンク先のファイルが無い');
    expect(check('../react/', 'guide/page.md', ['.mdx'])).toBe('リンク先のファイルが無い');
    expect(check('./nope.md', 'guide/Welcome.mdx', ['.mdx'])).toBe('リンク先のファイルが無い');
  });

  test('markdownlint の規則として、リンク・画像・参照の定義を行番号つきで知らせる', () => {
    const page = join(dir, 'README.md');
    const text = [
      '# T',
      '',
      'See [ok](./guide/page.md#setup) and [**bad**](./nope.md).',
      '',
      '![shot](./shot.png)',
      '',
      '- [ref][r]',
      '',
      '[r]: ./guide/page.md#gone',
      '',
      '`[code](./in-code.md)`',
    ].join('\n');
    const found = lint({
      strings: { [page]: text },
      customRules: [relativeLinks],
      config: { default: false, 'relative-links': true },
    })[page];
    expect(found?.map((e) => [e.lineNumber, e.errorContext, e.errorDetail])).toEqual([
      [3, './nope.md', 'リンク先のファイルが無い'],
      [5, './shot.png', 'リンク先のファイルが無い'],
      [9, './guide/page.md#gone', 'リンク先に見出しが無い'],
    ]);
  });

  test('markdownlint の設定から folder_urls_in を読み、形の違う設定は止める', () => {
    const page = join(dir, 'guide/Welcome.mdx');
    const problems = (config: unknown): number =>
      lint({
        strings: { [page]: '[a](../react/)\n' },
        customRules: [relativeLinks],
        config: { default: false, 'relative-links': config },
      })[page]?.length ?? 0;
    expect(problems(true)).toBe(1);
    expect(problems({ folder_urls_in: ['.mdx'] })).toBe(0);
    expect(() => problems({ folder_urls_in: '.mdx' })).toThrow('folder_urls_in');
  });
});
