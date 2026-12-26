/** `dev-tools conventions` の設定と、確かめる所どうしで使う形 */

/** 確かめる決まり */
export const RULES = [
  'license',
  'dependencies',
  'node',
  'bun-version',
  'lint',
  'format',
  'loops',
  'hooks',
  'rule-tests',
] as const;

export type ConventionRule = (typeof RULES)[number];

export type Exception = {
  rule: ConventionRule;
  /** ファイル。根からの glob */
  file: string;
  /** 依存の名前など、ファイルの中の 1 つだけを外すとき。書かなければ、そのファイルの全部 */
  name?: string;
  /** 外す理由。空では通らない */
  why: string;
};

export type RuleTests = {
  /** 自作の lint のルール。1 ファイルに 1 つで、ファイルの名前（拡張子を除く）がルールの名前 */
  files: string[];
  /** その試験。どれかのファイルに、ルールの名前が出てくること */
  tests: string[];
};

export type Conventions = {
  /** 決まりから外す所。もう破っていないものが残っていると落ちる */
  except?: Exception[];
  /** 自作の lint のルールと、その試験の場所 */
  ruleTests?: RuleTests[];
};

export type Problem = {
  rule: ConventionRule;
  file: string;
  name?: string;
  message: string;
};

/** 読んだリポジトリ */
export type Repo = {
  root: string;
  /** git が見ているファイル。根からの相対パス */
  files: readonly string[];
  read: (file: string) => Promise<string>;
};
