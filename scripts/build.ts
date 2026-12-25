/**
 * packages/dev-tools の dist/ を作る（`mise run build`）。npm に出すのは JS と型の宣言。
 *
 * TypeScript のまま配ると、使う側の tsc がソースを「使う側の tsconfig」で検査する（skipLibCheck が飛ばすのは .d.ts だけ）。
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

const names = Object.values(ENTRIES)
  .flat()
  .filter((name) => name !== 'cli')
  .map((name) => `src/${name}.ts`);
await Bun.$`bunx --bun tsc --ignoreConfig --declaration --emitDeclarationOnly --strict --exactOptionalPropertyTypes --skipLibCheck --target ES2026 --module preserve --moduleResolution bundler --types bun --rootDir src --outDir dist ${names}`.cwd(
  PACKAGE,
);
// 使う側の moduleResolution が nodenext でも読めるように、相対の指定子に拡張子を付ける
const declarations = await Array.fromAsync(
  new Bun.Glob('**/*.d.ts').scan({ cwd: DIST, absolute: true }),
);
await Promise.all(
  declarations.map(async (path) => {
    const file = Bun.file(path);
    const text = await file.text();
    await file.write(text.replaceAll(/(?<=from ['"])(\.{1,2}\/[^'"]+)(?=['"])/gu, '$1.js'));
  }),
);
