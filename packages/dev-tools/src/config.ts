/** リポジトリの設定（根の dev-tools.config.ts）の形と、読み方 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Architecture } from './architecture/types';
import type { Conventions } from './conventions/types';
import type { Coverage } from './coverage';
import type { CssModules } from './cssModules';
import type { Move } from './move/move';
import type { Rust } from './rust';

export type DevToolsConfig = {
  /** `dev-tools architecture` */
  architecture?: Architecture;
  /** `dev-tools conventions`（無くても動く） */
  conventions?: Conventions;
  /** `dev-tools coverage` */
  coverage?: Coverage;
  /** `dev-tools css-modules` */
  cssModules?: CssModules;
  /** `dev-tools move`（無くても動く） */
  move?: Move;
  /** `dev-tools rust`（無くても動く） */
  rust?: Rust;
};

export const CONFIG_FILE = 'dev-tools.config.ts';

/** 項目ごとに書ける名前。書き間違えた決まりは、黙って効かなくなるので落とす */
const KEYS: Record<keyof DevToolsConfig, readonly string[]> = {
  architecture: [
    'code',
    'doc',
    'browser',
    'cycles',
    'forbidden',
    'only',
    'layers',
    'folders',
    'places',
  ],
  conventions: ['except', 'ruleTests'],
  coverage: ['files', 'except', 'min', 'report'],
  cssModules: ['styles', 'code'],
  move: ['aliases', 'except'],
  rust: ['lints', 'needs'],
};

/** 設定に無い名前が書いてあれば、その名前（`architecture.layer` など） */
export function unknownKeys(config: object): string[] {
  return Object.entries(config).flatMap(([section, value]: [string, unknown]) => {
    const known = Object.entries(KEYS).find(([name]) => name === section)?.[1];
    if (known === undefined) return [section];
    return typeof value === 'object' && value !== null
      ? Object.keys(value)
          .filter((key) => !known.includes(key))
          .map((key) => `${section}.${key}`)
      : [];
  });
}

/** 設定を読む。ファイルが無ければ空の設定 */
export async function loadConfig(root: string): Promise<DevToolsConfig> {
  const path = join(root, CONFIG_FILE);
  if (!(await Bun.file(path).exists())) return {};
  const loaded: unknown = await import(pathToFileURL(path).href);
  const config: unknown =
    typeof loaded === 'object' && loaded !== null && 'default' in loaded
      ? loaded.default
      : undefined;
  if (typeof config !== 'object' || config === null)
    throw new Error(`${CONFIG_FILE} は、設定を export default する`);
  const unknown = unknownKeys(config);
  if (unknown.length > 0) throw new Error(`${CONFIG_FILE} に無い項目: ${unknown.join('、')}`);
  return config;
}
