/**
 * `dev-tools rust <fmt | fmt:check | lint | test>`: リポジトリの Rust を整形・検査・試験する。
 * Rust のファイルが無ければ何もせず、何も入れない。最初の `.rs` か `Cargo.toml` を置いた時点で全部が効く。
 */
import { dirname, join, relative, resolve } from 'node:path';

/** この道具が要る crate。手元に無ければ CI に任せる */
type Need = {
  /** crate（かワークスペース）の Cargo.toml。根からの glob */
  manifests: string[];
  /** 確かめるコマンド。0 で終われば、ある */
  command: string[];
  /** この OS でだけ確かめる（`linux` など）。ほかの OS では、あるとみなす */
  platform?: string;
  /** 無いときに出す理由 */
  why: string;
};

export type Rust = {
  /** 既定に足す clippy の決まり。既定のものは外せない */
  lints?: string[];
  needs?: Need[];
};

/** このパッケージの根。`src/` で動かしても、固めた `dist/` で動かしても、1 つ上にある */
const PACKAGE = resolve(import.meta.dir, '..');

/**
 * clippy の既定のほかに落とすもの（パッケージの clippy.args。1 行に 1 つ）。各 Cargo.toml の `[lints]` ではなく
 * ここで渡すので、新しい crate が書き忘れることは無い。
 */
async function sharedLints(): Promise<string[]> {
  const text = await Bun.file(join(PACKAGE, 'clippy.args')).text();
  return text.split('\n').filter((line) => line !== '');
}

/** rustfmt に渡す設定。根に自分の設定を置いたリポジトリでは、それを rustfmt が読む */
async function formatConfig(root: string): Promise<string[]> {
  const own = await Promise.all(
    ['rustfmt.toml', '.rustfmt.toml'].map((name) => Bun.file(join(root, name)).exists()),
  );
  return own.includes(true) ? [] : ['--config-path', join(PACKAGE, 'rustfmt.toml')];
}

/** `Cargo.lock` は、コミットしてあって最新であること（CI の bun.lock と同じ） */
const EVERYTHING = ['--workspace', '--all-features', '--locked'];

const TASKS = ['fmt', 'fmt:check', 'lint', 'test'];

/** 途中で止める。`code` は、落ちたコマンドの終了コード */
class StopError extends Error {
  override name = 'StopError';
  readonly code: number;
  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}

type Env = Readonly<Record<string, string | undefined>>;

/** リポジトリのファイル。git に足していないものも入り、.gitignore のものは入らない */
async function rustFiles(root: string): Promise<string[]> {
  const list =
    await Bun.$`git ls-files -z --cached --others --exclude-standard -- '*.rs' 'Cargo.toml' '**/Cargo.toml'`
      .cwd(root)
      .text();
  // 消したがまだコミットしていないファイルも、一覧には残っている
  const files = list.split('\0').filter((file) => file !== '');
  const there = await Promise.all(files.map((file) => Bun.file(`${root}/${file}`).exists()));
  return files.filter((_, index) => there[index] === true);
}

/** フォルダか、その上のどこかに Cargo.toml がある */
function inCrate(folder: string, crates: ReadonlySet<string>): boolean {
  return crates.has(folder) || (folder !== '.' && inCrate(dirname(folder), crates));
}

async function check(root: string, task: string, config: Rust, env: Env): Promise<void> {
  const run = async (command: readonly string[]): Promise<void> => {
    const code = await Bun.spawn([...command], {
      cwd: root,
      env,
      stdio: ['ignore', 'inherit', 'inherit'],
    }).exited;
    if (code !== 0) throw new StopError('', code);
  };

  if (!TASKS.includes(task))
    throw new StopError(`使い方: dev-tools rust <${TASKS.join(' | ')}>`, 2);
  const files = await rustFiles(root);
  if (files.length === 0) return;

  const sources = files.filter((file) => file.endsWith('.rs'));
  const manifests = files.filter((file) => !file.endsWith('.rs'));
  const crates = new Set(manifests.map((manifest) => dirname(manifest)));
  // cargo が読まないファイルは、検査も試験も黙って抜ける
  const outside = sources.filter((file) => !inCrate(dirname(file), crates));
  if (outside.length > 0)
    throw new StopError(`Cargo.toml の無い所に .rs があります: ${outside.join(', ')}`);

  if (Bun.which('rustup', { PATH: env['PATH'] ?? '' }) === null)
    throw new StopError(
      'rustup が要ります（https://rustup.rs）。版と道具は rust-toolchain.toml から入ります',
    );
  await run(['rustup', 'toolchain', 'install']);

  if (task === 'fmt' || task === 'fmt:check') {
    // `cargo fmt` は mod で辿れるファイルしか見ないので、一覧を渡す
    const only = task === 'fmt:check' ? ['--check'] : [];
    if (sources.length > 0)
      await run(['rustfmt', ...only, ...(await formatConfig(root)), ...sources]);
    return;
  }

  /** ワークスペースごとに 1 つの Cargo.toml（crate がいくつあっても） */
  const roots = await Promise.all(
    manifests.map(async (manifest) => {
      const found =
        await Bun.$`cargo locate-project --workspace --message-format plain --manifest-path ${manifest}`
          .cwd(root)
          .env({ ...env })
          .text();
      return found.trim();
    }),
  );
  const lints = [...(await sharedLints()), ...(config.lints ?? []).map((name) => `--deny=${name}`)];
  // oxlint-disable-next-line no-restricted-syntax -- 順に: cargo は 1 つで全部のコアを使う。落ちたら抜ける
  for (const manifest of [...new Set(roots)].toSorted()) {
    // oxlint-disable-next-line no-await-in-loop -- 一瞬で終わる
    const missing = await lacks(root, manifest, config.needs ?? [], env);
    if (missing !== undefined) {
      console.warn(`rust: ${missing}ので ${manifest} は CI に任せます`);
      continue;
    }
    const where = ['--manifest-path', manifest, ...EVERYTHING];
    const command =
      task === 'lint' ? ['clippy', ...where, '--all-targets', '--', ...lints] : ['test', ...where];
    // oxlint-disable-next-line no-await-in-loop -- 順に: cargo は 1 つで全部のコアを使う
    await run(['cargo', ...command]);
  }
}

/** 要る道具が手元に無ければ、その理由。CI では無くても飛ばさない（だれも見ないままになる） */
async function lacks(
  root: string,
  manifest: string,
  needs: readonly Need[],
  env: Env,
): Promise<string | undefined> {
  if (env['CI'] !== undefined) return undefined;
  const file = relative(root, manifest).replaceAll('\\', '/');
  // oxlint-disable-next-line no-restricted-syntax -- 無いものが 1 つ見つかったら抜ける
  for (const need of needs) {
    if (need.platform !== undefined && need.platform !== process.platform) continue;
    if (!need.manifests.some((pattern) => new Bun.Glob(pattern).match(file))) continue;
    const [program = ''] = need.command;
    if (Bun.which(program, { PATH: env['PATH'] ?? '' }) === null) return need.why;
    const child = Bun.spawn(need.command, {
      cwd: root,
      env,
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    // oxlint-disable-next-line no-await-in-loop -- 一瞬で終わる
    if ((await child.exited) !== 0) return need.why;
  }
  return undefined;
}

/** 終了コードを返す */
export async function rust(
  root: string,
  task: string,
  config: Rust = {},
  env: Env = process.env,
): Promise<number> {
  try {
    await check(root, task, config, env);
    return 0;
  } catch (error) {
    if (!(error instanceof StopError)) throw error;
    if (error.message !== '') console.error(`rust: ${error.message}`);
    return error.code;
  }
}
