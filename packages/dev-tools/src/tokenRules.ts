/**
 * CSS を、デザインシステムのトークンに縛る Stylelint のルール。トークンの名前や接頭辞は、使う側が渡す。
 * `tokenRules({ namespace: 'acme', … })` は、次の 4 つのルールを作る。どこに効かせるかは、使う側の `rules`・`overrides`。
 *
 *   acme/token-values     色・文字・余白・角丸・影・重なり順・動きの長さを、値で直に書かせない
 *   acme/known-tokens     無いトークンと、元の値のトークンを使わせない。トークンを上書きさせない
 *   acme/modules-only     ふつうの CSS と :global を書かせない
 *   acme/both-directions  右と左を直に書かせない（アラビア語などでは画面が左右逆になる）
 */
/* oxlint-disable node/no-sync -- Stylelint が設定を読むときに 1 回だけ */
import { readFileSync } from 'node:fs';

import type { Node, Root } from 'postcss';
import stylelint, { type PostcssResult, type Rule } from 'stylelint';

/** 値の種類 → 代わりに使うトークン（知らせる文に出す。`--acme-space-*` など）。書かない種類は見ない */
export type TokenKinds = {
  color?: string;
  fontSize?: string;
  /** まとめて書く `font` */
  font?: string;
  fontWeight?: string;
  fontFamily?: string;
  /** padding・margin・gap など。`1px` は線の太さの分のずらしに使うので通す */
  space?: string;
  radius?: string;
  /** box-shadow。トークンの色を使った輪郭（`0 0 0 3px`）と、inset の線は通す */
  shadow?: string;
  /** z-index */
  layer?: string;
  /** transition・animation の長さ */
  motion?: string;
};

export type TokenRulesOptions = {
  /** ルールの名前の頭（`acme` なら `acme/token-values`） */
  namespace: string;
  /** トークンの名前の頭（`--acme-`） */
  prefix: string;
  /** トークンを宣言している CSS のファイル（絶対パス）。デザインシステムのパッケージが配る CSS でよい */
  tokens: string | string[];
  /** 使い道の無い、元の値のトークンの頭（`--acme-base-`）。どこからも直に使わせない */
  source?: string;
  /** 直に書かせない値の種類と、代わりのトークン */
  use: TokenKinds;
  /** トークンの値を決めている場所（上書きを断る文に出す） */
  decidedIn?: string;
  /** 通す `:global(…)` の書き方（`:global(.sb-unstyled *)` など） */
  globals?: string[];
  /** 決まりの説明がある場所。Stylelint の出力からリンクされる */
  url?: string;
};

const LENGTH = String.raw`-?(?:\d*\.)?\d+(?:px|r?em|ch|ex|pt|vw|vh)`;
const TIME = String.raw`(?:\d*\.)?\d+m?s\b`;
const NUMBER = String.raw`(?<![\w.-])-?(?:\d*\.)?\d+(?![\w.%])`;
const COLOR = String.raw`#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|\b(?:white|black|red|green|blue|gr[ae]y|orange|yellow|purple|pink|brown|silver|gold)\b`;
const COLORS = new RegExp(COLOR, 'giu');

type Limit = { prop: RegExp; raw: string; except?: RegExp };
/** 値の種類 → 見るプロパティと、直に書いてはいけない値 */
const LIMITS: Record<Exclude<keyof TokenKinds, 'color' | 'shadow'>, Limit> = {
  fontSize: {
    prop: /^font-size$/u,
    raw: `${LENGTH}|\\b(?:x{0,3}-?(?:small|large)|medium|smaller|larger)\\b`,
  },
  font: { prop: /^font$/u, raw: `${LENGTH}|\\b(?:bold|[1-9]00)\\b` },
  fontWeight: { prop: /^font-weight$/u, raw: String.raw`\d+|\b(?:bold|bolder|lighter|normal)\b` },
  fontFamily: {
    prop: /^font-family$/u,
    raw: String.raw`["']|\b(?:serif|sans-serif|monospace|system-ui)\b`,
  },
  space: {
    prop: /^(?:padding|margin|gap|row-gap|column-gap|scroll-margin|scroll-padding)(?:-.+)?$/u,
    raw: LENGTH,
    except: /^-?1px$/u,
  },
  radius: { prop: /^border(?:-.+)?-radius$/u, raw: LENGTH },
  layer: { prop: /^z-index$/u, raw: NUMBER },
  motion: { prop: /^(?:transition|animation)(?:-duration|-delay)?$/u, raw: TIME },
};

type Report = (node: Node, message: string) => void;
type Check = (root: Root, report: Report) => void;

/** var(--x) は、トークンの名前だけを残して外す（名前の中の数字を値と取り違えない） */
const withoutVars = (value: string): string => value.replaceAll(/var\(\s*--[\w-]+/gu, 'var(');

/** 空白で並んだ値を 1 つずつに分ける。calc(1px + 2px) の中では分けない */
const valuesOf = (value: string): string[] =>
  value.match(/(?:[^\s(]|\((?:[^()]|\([^()]*\))*\))+/gu) ?? [];

/** CSS が宣言しているトークン（元の値は除く） */
export function declaredTokens(css: string, prefix: string, source?: string): Set<string> {
  const declared = css
    .replaceAll(/\/\*[\s\S]*?\*\//gu, '')
    .matchAll(new RegExp(String.raw`(?<![\w-])(?<name>${RegExp.escape(prefix)}[\w-]+)\s*:`, 'gu'));
  return new Set(
    Array.from(declared, (m) => m.groups?.['name'] ?? '').filter(
      (name) => source === undefined || !name.startsWith(source),
    ),
  );
}

function tokenValues({ use }: TokenRulesOptions): Check {
  // LIMITS に無い種類（色と影）は、下で別に見る
  const limits = Object.entries(use).flatMap(([kind, token]) => {
    const limit = Object.entries(LIMITS).find(([name]) => name === kind)?.[1];
    return limit === undefined ? [] : [{ ...limit, token }];
  });
  return (root, report) => {
    root.walkDecls((decl) => {
      // トークンに無い変数（部品の中だけの --dot など）にも色は書かせない
      const value = withoutVars(decl.value);
      if (use.color !== undefined)
        value.matchAll(COLORS).forEach(([found]) => {
          report(decl, `色「${found}」を直に書かない。${use.color ?? ''} を使う`);
        });
      limits.forEach(({ prop, raw, token, except }) => {
        if (!prop.test(decl.prop)) return;
        value.matchAll(new RegExp(raw, 'giu')).forEach(([found]) => {
          if (except?.test(found) !== true && !/^-?0(?:px|s)?$/u.test(found))
            report(decl, `${decl.prop} に「${found}」を直に書かない。${token} を使う`);
        });
      });
      if (
        use.shadow !== undefined &&
        decl.prop === 'box-shadow' &&
        /\d+px\s+[1-9]\d*px|[1-9]\d*px\s+\d+px\s+\d+px\s+var/u.test(value) &&
        !/^inset\b|^0 0 0 \d+px/u.test(value)
      )
        report(decl, `影を直に書かない。${use.shadow} を使う`);
    });
  };
}

function knownTokens(options: TokenRulesOptions): Check {
  const { prefix, source, decidedIn } = options;
  const files = [options.tokens].flat();
  const known = new Set(
    files.flatMap((file) => [...declaredTokens(readFileSync(file, 'utf8'), prefix, source)]),
  );
  if (known.size === 0) throw new Error(`${prefix}* の宣言が無い: ${files.join(', ')}`);
  const isSource = (name: string): boolean => source !== undefined && name.startsWith(source);
  const named = new RegExp(String.raw`(?<![\w-])${RegExp.escape(prefix)}[\w-]+`, 'gu');
  const where = decidedIn === undefined ? '' : `。値は ${decidedIn} で決める`;
  return (root, report) => {
    root.walkDecls((decl) => {
      if (known.has(decl.prop) || isSource(decl.prop))
        report(decl, `トークン ${decl.prop} をここで上書きしない${where}`);
      decl.value.matchAll(named).forEach(([name]) => {
        if (isSource(name)) report(decl, `元の値 ${name} を直に使わない。使い道のトークンを使う`);
        else if (!known.has(name)) report(decl, `トークン ${name} は無い`);
      });
    });
  };
}

const modulesOnly =
  ({ globals = [] }: TokenRulesOptions): Check =>
  (root, report) => {
    const { first } = root;
    if (!(root.source?.input.file ?? '').endsWith('.module.css') && first !== undefined)
      report(first, 'スタイルは CSS Modules（*.module.css）に書く');
    root.walkRules((node) => {
      const rest = globals.reduce((text, allowed) => text.replaceAll(allowed, ''), node.selector);
      if (/:global\b/u.test(rest)) report(node, ':global を使わない。部品に引数かクラスを足す');
    });
  };

/** 右と左のある書き方 → 文字の向きに合わせて入れ替わる書き方 */
const SIDES: [RegExp, string][] = [
  [
    /^(?:margin|padding|border|scroll-margin|scroll-padding)-(?:left|right)\b/u,
    '-inline-start・-inline-end',
  ],
  [/^(?:left|right)$/u, 'inset-inline-start・inset-inline-end'],
  [/^border-(?:top|bottom)-(?:left|right)-radius$/u, 'border-start-start-radius など'],
];
/** 上・右・下・左の 4 つを並べて書けるもの */
const FOUR =
  /^(?:margin|padding|inset|border-width|border-style|border-color|scroll-margin|scroll-padding)$/u;

const bothDirections: Check = (root, report) => {
  root.walkDecls((decl) => {
    const side = SIDES.find(([prop]) => prop.test(decl.prop));
    if (side !== undefined)
      report(decl, `${decl.prop} は右から左の言葉で逆にならない。${side[1]} を使う`);
    if (/^(?:text-align|float|clear)$/u.test(decl.prop) && /^(?:left|right)$/u.test(decl.value))
      report(
        decl,
        `${decl.prop} に「${decl.value}」を書かない。文字の向きに合う書き方（start・end など）を使う`,
      );
    const [, right, , left] = FOUR.test(decl.prop) ? valuesOf(decl.value) : [];
    if (left !== undefined && left !== right)
      report(decl, `${decl.prop} の右と左を別の値にしない。-block と -inline に分けて書く`);
  });
};

/** Stylelint の `plugins` に渡すルール */
export default function tokenRules(options: TokenRulesOptions): stylelint.Plugin[] {
  const rule = (name: string, check: Check): stylelint.Plugin => {
    const ruleName = `${options.namespace}/${name}`;
    const run: Rule = (primary: unknown) => (root: Root, result: PostcssResult) => {
      if (primary !== true) return;
      check(root, (node, message) => {
        stylelint.utils.report({ ruleName, result, node, message: `${message} (${ruleName})` });
      });
    };
    run.ruleName = ruleName;
    run.messages = {};
    if (options.url !== undefined) run.meta = { url: options.url };
    return stylelint.createPlugin(ruleName, run);
  };
  return [
    rule('token-values', tokenValues(options)),
    rule('known-tokens', knownTokens(options)),
    rule('modules-only', modulesOnly(options)),
    rule('both-directions', bothDirections),
  ];
}
