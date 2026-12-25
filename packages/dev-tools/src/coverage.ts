/**
 * `dev-tools coverage`: `bun test --coverage` が書いた lcov.info を確かめる。
 *
 * `bun test` は試験が読み込んだファイルしか数えないので、どの試験からも読まれていないファイルは、黙って数字から抜ける。
 * 設定に書いた場所の、実行されるコードがあるファイル（型だけのものは除く）を全部並べ、報告に無いものがあれば落とす。
 * ファイルごとの下限もここで見る（bunfig.toml の `coverageThreshold` は、下回るファイルを通すことがあった。Bun 1.5.0）。
 * GitHub Actions では、合計をジョブのまとめにも書く。
 */
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';

import { scan } from './glob';

export type Coverage = {
  /** 数えるはずのファイル */
  files: string[];
  /** 数えないファイル。`bun test` では数えられない理由を、横に書く */
  except?: string[];
  /** ファイルごとの、行と関数の下限（0〜1。既定は 0.9） */
  min?: number;
  /** 報告の場所（既定は coverage/lcov.info） */
  report?: string;
};

type FileStats = { lines: number; linesHit: number; fns: number; fnsHit: number };

function parseLcov(text: string): Map<string, FileStats> {
  // 1 ファイル分が `SF:<場所>` で始まり、`end_of_record` で終わる
  return new Map(
    text.split('end_of_record').flatMap((record): [string, FileStats][] => {
      const values = new Map(
        record.split('\n').map((line): [string, string] => {
          const [tag = '', value = ''] = line.split(':', 2);
          return [tag, value];
        }),
      );
      const file = values.get('SF');
      const count = (tag: string): number => Number(values.get(tag) ?? 0);
      return file === undefined
        ? []
        : [
            [
              file,
              {
                lines: count('LF'),
                linesHit: count('LH'),
                fns: count('FNF'),
                fnsHit: count('FNH'),
              },
            ],
          ];
    }),
  );
}

/** True when the file compiles to nothing (only types and type imports). */
async function typeOnly(path: string, code: string): Promise<boolean> {
  const loader = path.endsWith('.tsx') ? 'tsx' : path.endsWith('.js') ? 'js' : 'ts';
  const js = await new Bun.Transpiler({ loader }).transform(code);
  return js.trim() === '';
}

async function sourceFiles(root: string, config: Coverage): Promise<string[]> {
  const found = await scan(root, config.files);
  const except = (config.except ?? []).map((pattern) => new Bun.Glob(pattern));
  const paths = found
    // *.d.ts は型だけで、実行時に読むものが無い
    .filter((path) => !path.endsWith('.d.ts'))
    .filter((path) => !except.some((glob) => glob.match(path)));
  const runtime = await Promise.all(
    paths.map(async (path) =>
      (await typeOnly(path, await Bun.file(join(root, path)).text())) ? [] : [path],
    ),
  );
  const files = runtime.flat();
  // 違うフォルダで動かすと、何も見つからずに通ってしまう
  if (files.length === 0) throw new Error(`coverage.files に合うファイルが無い（${root}）`);
  return files.toSorted();
}

const pct = (hit: number, total: number): number => (total === 0 ? 1 : hit / total);
const fmt = (ratio: number): string => `${(ratio * 100).toFixed(2)}%`;

/** 合計と、足りないファイルを Markdown で書く */
export async function coverageReport(
  root: string,
  config: Coverage,
): Promise<{ ok: boolean; summary: string }> {
  const min = config.min ?? 0.9;
  const lcov = Bun.file(join(root, config.report ?? 'coverage/lcov.info'));
  if (!(await lcov.exists()))
    throw new Error(`${lcov.name ?? 'lcov.info'} が無い。先に bun test --coverage を動かす`);
  const text = await lcov.text();
  const report = parseLcov(text);
  const sources = await sourceFiles(root, config);
  const missing = sources.filter((f) => !report.has(f));
  const counted = sources.flatMap((f) => {
    const stats = report.get(f);
    return stats === undefined ? [] : [stats];
  });
  const low = sources.flatMap((f) => {
    const s = report.get(f);
    if (s === undefined) return [];
    const l = pct(s.linesHit, s.lines);
    const fn = pct(s.fnsHit, s.fns);
    return l < min || fn < min ? [`- ${f}: lines ${fmt(l)}, functions ${fmt(fn)}`] : [];
  });
  const sum = (key: keyof FileStats): number => counted.reduce((n, s) => n + s[key], 0);
  const lines = pct(sum('linesHit'), sum('lines'));
  const fns = pct(sum('fnsHit'), sum('fns'));

  const summary = [
    `### Coverage (${String(sources.length)} files)`,
    '',
    '| | covered | minimum |',
    '| --- | --- | --- |',
    `| lines | ${fmt(lines)} | ${fmt(min)} per file |`,
    `| functions | ${fmt(fns)} | ${fmt(min)} per file |`,
    '',
    ...(missing.length > 0
      ? ['**Not loaded by any test (counted as 0%):**', '', ...missing.map((f) => `- ${f}`)]
      : []),
    ...(low.length > 0 ? ['', `**Below ${fmt(min)}:**`, '', ...low] : []),
  ].join('\n');

  return { ok: missing.length === 0 && low.length === 0 && lines >= min && fns >= min, summary };
}

/** 結果を書き出し、終了コードを返す */
export async function coverage(
  root: string,
  config: Coverage,
  stepSummary = process.env['GITHUB_STEP_SUMMARY'],
): Promise<number> {
  const { ok, summary } = await coverageReport(root, config);
  console.log(summary);
  if (stepSummary !== undefined && stepSummary !== '')
    await appendFile(stepSummary, `${summary}\n`);
  return ok ? 0 : 1;
}
