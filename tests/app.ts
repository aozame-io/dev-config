/** npm に出す形に固めたパッケージを置いた、試すためのプロジェクト */
import { mkdir, mkdtemp, readdir, rename, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '..');

export type App = {
  /** コマンドを動かし、終了コードと、色を外した出力を返す */
  run: (...command: string[]) => Promise<{ code: number; out: string }>;
  write: (path: string, text: string) => Promise<number>;
  file: (path: string) => Bun.BunFile;
  /** rust-toolchain.toml の版を入れる。もうあれば一瞬で終わる */
  installRust: () => Promise<void>;
  remove: () => Promise<void>;
};

/** `name` は packages/ の中のフォルダ。files に書き忘れたものは、ここで無くなる */
export async function appWith(name: string): Promise<App> {
  const app = await mkdtemp(join(tmpdir(), `${name}-`));
  const modules = join(app, 'node_modules');
  await mkdir(join(modules, '@aozame'), { recursive: true });
  const installed = await readdir(join(REPO, 'node_modules'));
  await Promise.all(
    installed
      .filter((one) => one !== '@aozame')
      .map((one) => symlink(join(REPO, 'node_modules', one), join(modules, one))),
  );
  await Bun.$`bun pm pack --destination ${app} --quiet`.cwd(join(REPO, 'packages', name)).quiet();
  const packed = await readdir(app);
  await Bun.$`tar -xzf ${packed.filter((one) => one.endsWith('.tgz'))}`.cwd(app).quiet();
  await rename(join(app, 'package'), join(modules, '@aozame', name));

  const run: App['run'] = async (...command) => {
    const child = Bun.spawn(command, { cwd: app, stdout: 'pipe', stderr: 'pipe' });
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, out: Bun.stripANSI(out + err) };
  };
  const write: App['write'] = (path, text) => Bun.write(join(app, path), text);
  await write(
    'package.json',
    '{ "name": "app", "version": "1.0.0", "type": "module", "devDependencies": { "knip": "^6.0.0" } }',
  );
  await run('git', 'init', '--quiet');
  return {
    run,
    write,
    file: (path) => Bun.file(join(app, path)),
    installRust: async () => {
      await write('rust-toolchain.toml', await Bun.file(join(REPO, 'rust-toolchain.toml')).text());
      const { code, out } = await run('rustup', 'toolchain', 'install');
      if (code !== 0) throw new Error(out);
    },
    remove: () => rm(app, { recursive: true, force: true }),
  };
}
