/**
 * packages/dev-tools の dist/ を作る（`mise run build`）。npm に出すのは JS と型の宣言。
 *
 * TypeScript のまま配ると、使う側の型の検査がソースを「使う側の tsconfig」で検査する（skipLibCheck が飛ばすのは .d.ts だけ）。
 * Stylelint と markdownlint は Node でも動くので、その 2 つの入口は Node 向けに書き出す。
 */
import { chmod, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const PACKAGE = resolve(import.meta.dir, '../packages/dev-tools');
const DIST = join(PACKAGE, 'dist');
const ENTRIES = { bun: ['cli', 'index'], node: ['tokenRules', 'markdownLinks'] } as const;

await rm(DIST, { recursive: true, force: true });
await Promise.all(
  (['bun', 'node'] as const).map((target) =>
    Bun.build({
      entrypoints: ENTRIES[target].map((name) => join(PACKAGE, `src/${name}.ts`)),
      outdir: DIST,
      target,
      packages: 'external',
    }),
  ),
);
await chmod(join(DIST, 'cli.js'), 0o755);

// 型の宣言は、まとめて 1 回で作る（JS と一緒に作ると、使わない .aot.ts も dist/ に出る）。型の誤りがあれば、ここで落ちる
const typed = await Bun.build({
  entrypoints: Object.values(ENTRIES)
    .flat()
    .filter((name) => name !== 'cli')
    .map((name) => join(PACKAGE, `src/${name}.ts`)),
  root: join(PACKAGE, 'src'),
  target: 'bun',
  packages: 'external',
  dts: true,
});
await Promise.all(
  typed.outputs
    .filter(({ kind }) => kind === 'declaration')
    .map((file) => Bun.write(join(DIST, file.path), file)),
);
