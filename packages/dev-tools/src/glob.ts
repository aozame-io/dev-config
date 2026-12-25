/** glob に合うファイルを並べる */

/** 中に `/` のある `{a,b/c}` を、1 つずつの glob に分ける。Bun 1.5.0 の scan は、その形に何も返さない（match は合う） */
export function expandBraces(pattern: string): string[] {
  // 一番内側の {…} から分ける
  const found = /\{(?<choices>[^{}]*\/[^{}]*)\}/u.exec(pattern);
  if (found === null) return [pattern];
  const [head, tail] = [
    pattern.slice(0, found.index),
    pattern.slice(found.index + found[0].length),
  ];
  return (found.groups?.['choices'] ?? '')
    .split(',')
    .flatMap((choice) => expandBraces(head + choice + tail));
}

/** `root` の下で `patterns` に合うファイル（根からの相対パス、`/` 区切り、名前順）。node_modules の中は除く */
export async function scan(root: string, patterns: readonly string[]): Promise<string[]> {
  const found = await Promise.all(
    patterns
      .flatMap(expandBraces)
      .map((pattern) => Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: root }))),
  );
  return [...new Set(found.flat().map((file) => file.replaceAll('\\', '/')))]
    .filter((file) => !file.split('/').includes('node_modules'))
    .toSorted();
}
