#!/usr/bin/env bun
/** `dev-tools <コマンド>`。設定は、動かした所の dev-tools.config.ts から読む */
import { architecture } from './architecture/check';
import { CONFIG_FILE, type DevToolsConfig, loadConfig } from './config';
import { conventions } from './conventions/check';
import { coverage } from './coverage';
import { cssModules } from './cssModules';
import { move } from './move/move';
import { retry } from './retry';
import { rust } from './rust';

const USAGE = `使い方: dev-tools <コマンド>
  architecture                         構成の決まり（import の向き・輪・層・置き場所・ファイルの数）
  conventions [--latest]               aozame-io の共通の決まり（MIT・Bun・lefthook など。--latest は Bun が最新かも見る）
  coverage                             bun test --coverage の結果（ファイルごとの下限と、読まれていないファイル）
  css-modules                          CSS Modules のクラスの書き間違いと使い残し
  rust <fmt | fmt:check | lint | test>   Rust の整形・検査・試験（Rust が無ければ何もしない）
  move <今の場所> <新しい場所> [...]       ファイルを動かし、指している所を書き直す（--map <file.json>・--dry）
  retry <秒> <回数> <コマンド> [引数...]    時間の上限をつけて動かし、落ちたらやり直す
設定は ${CONFIG_FILE}`;

const root = process.cwd();
const [command = '', ...args] = process.argv.slice(2);

async function section<K extends keyof DevToolsConfig>(
  key: K,
): Promise<NonNullable<DevToolsConfig[K]>> {
  const config = await loadConfig(root);
  const value = config[key];
  if (value === undefined) throw new Error(`${CONFIG_FILE} に ${key} が無い`);
  return value;
}

const COMMANDS: Record<string, () => Promise<number>> = {
  architecture: async () => architecture(root, await section('architecture')),
  conventions: async () => {
    const config = await loadConfig(root);
    return conventions(root, args, config.conventions);
  },
  coverage: async () => coverage(root, await section('coverage')),
  'css-modules': async () => cssModules(root, await section('cssModules')),
  rust: async () => {
    const config = await loadConfig(root);
    return rust(root, args[0] ?? '', config.rust);
  },
  move: async () => {
    const config = await loadConfig(root);
    return move(root, args, config.move);
  },
  // 設定を読まない（依存を入れる前後や、設定の無い所でも動くように）
  retry: () => retry(args),
};

const run = COMMANDS[command];
if (run === undefined) {
  console.error(USAGE);
  process.exit(2);
}
try {
  process.exitCode = await run();
} catch (error) {
  console.error(`dev-tools ${command}: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
