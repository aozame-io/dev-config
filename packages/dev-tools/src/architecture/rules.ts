/**
 * 構成の決まりを import のグラフで確かめる（`dev-tools architecture`）。決まりの中身は、使う側の設定に書く。
 *
 * どの決まりも「いま破っている所」を `known` に書いて凍らせられる。新しく破ると落ち、直したのに `known` に
 * 残っていても落ちる（直した分だけ一覧が短くなり、戻らない）。
 */
import type { Graph } from './graph';
import type { Browser, Folders, Forbidden, Layers, Only, Place } from './types';

/** 知らせる文の中で、直す場所として指す設定 */
const CONFIG = 'dev-tools.config.ts の architecture';

export type Problem = { rule: string; message: string };

const matchers = new Map<string, Bun.Glob>();
export function matches(file: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => {
    let glob = matchers.get(pattern);
    if (glob === undefined) {
      glob = new Bun.Glob(pattern);
      matchers.set(pattern, glob);
    }
    return glob.match(file);
  });
}

/** Node か Bun でしか動かない（`node:*`・`bun`・`Bun.*` を使う） */
function isServer(graph: Graph, file: string): boolean {
  const module = graph.get(file);
  if (module === undefined) return false;
  return module.usesBun || module.externals.some((spec) => /^(?:node:|bun:|bun$)/u.test(spec));
}

/** `known` と照らす。新しく破った所と、もう破っていないのに残っている `known` を返す */
function againstKnown(
  rule: string,
  why: string,
  found: readonly string[],
  known: readonly string[] = [],
): Problem[] {
  const allowed = new Set(known);
  const seen = new Set(found);
  return [
    ...[...seen]
      .filter((item) => !allowed.has(item))
      .map((item) => ({ rule, message: `${item}\n    ${why}` })),
    ...known
      .filter((item) => !seen.has(item))
      .map((item) => ({
        rule,
        message: `${item}\n    もう破っていない。${CONFIG} の known から消す`,
      })),
  ];
}

/** ブラウザーで動く入口（`roots`）から辿れるファイルは、Node や Bun の API を使わない */
export function browserProblems(graph: Graph, browser: Browser): Problem[] {
  const cameFrom = new Map<string, string | undefined>();
  const queue = [...graph.keys()].filter((file) => matches(file, browser.roots));
  queue.forEach((root) => {
    cameFrom.set(root, undefined);
  });
  // oxlint-disable-next-line no-restricted-syntax -- 辿るうちに行き先が増える。再帰だと、長い import の列で呼び出しが深くなる
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const found = (graph.get(file)?.edges ?? []).filter(({ to }) => !cameFrom.has(to));
    const from = file;
    found.forEach(({ to }) => {
      cameFrom.set(to, from);
    });
    queue.push(...new Set(found.map(({ to }) => to)));
  }
  const found = [...cameFrom.keys()]
    .filter((file) => isServer(graph, file))
    .map((file) => {
      const chain = [file];
      // oxlint-disable-next-line no-restricted-syntax -- 入口まで遡る。長さは辿るまで分からない
      for (let at = cameFrom.get(file); at !== undefined; at = cameFrom.get(at)) chain.push(at);
      return chain.join(' <- ');
    });
  return againstKnown(
    'browser',
    'ブラウザーで動くコードから辿れるファイルは、node:*・bun・Bun.* を使わない。サーバー側の処理は別のファイルに分ける',
    found,
    browser.known,
  );
}

export function forbiddenProblems(graph: Graph, rules: readonly Forbidden[]): Problem[] {
  return rules.flatMap((rule) => {
    const found = [...graph]
      .filter(([file]) => matches(file, rule.from) && !matches(file, rule.exceptFrom ?? []))
      .filter(([file]) => rule.fromServer !== true || isServer(graph, file))
      .flatMap(([file, module]) =>
        module.edges
          .filter(({ to }) => matches(to, rule.to) && !matches(to, rule.exceptTo ?? []))
          .filter(({ spec }) => rule.allowSpec?.test(spec) !== true)
          .map(({ to }) => `${file} -> ${to}`),
      );
    return againstKnown(rule.name, rule.why, found, rule.known);
  });
}

/** 指定子が `packages` のどれか（かその中のファイル）を指している */
function isFrom(spec: string, packages: readonly string[]): boolean {
  const parts = spec.split('/');
  return parts.some((_, at) => matches(parts.slice(0, at + 1).join('/'), packages));
}

/** `from` のファイルが import してよいのは、`files` のファイルと `packages` のパッケージだけ */
export function onlyProblems(graph: Graph, rules: readonly Only[]): Problem[] {
  return rules.flatMap((rule) => {
    const found = [...graph]
      .filter(([file]) => matches(file, rule.from) && !matches(file, rule.exceptFrom ?? []))
      .flatMap(([file, module]) => {
        const typed = rule.types === false ? { edges: [], externals: [] } : module.types;
        return [
          ...[...module.edges, ...typed.edges]
            .map(({ to }) => to)
            .filter((to) => !matches(to, rule.files)),
          ...[...module.externals, ...typed.externals].filter(
            (spec) => !isFrom(spec, rule.packages ?? []),
          ),
        ].map((to) => `${file} -> ${to}`);
      });
    return againstKnown(rule.name, rule.why, found, rule.known);
  });
}

/** 強連結成分（2 つ以上の点が互いに辿れるまとまり）。Tarjan の方法 */
function cyclesOf(nodes: string[], next: (node: string) => string[]): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const found: string[][] = [];
  const visit = (node: string): void => {
    index.set(node, index.size);
    low.set(node, index.size - 1);
    stack.push(node);
    onStack.add(node);
    next(node).forEach((to) => {
      if (!index.has(to)) {
        visit(to);
        low.set(node, Math.min(low.get(node) ?? 0, low.get(to) ?? 0));
      } else if (onStack.has(to)) {
        low.set(node, Math.min(low.get(node) ?? 0, index.get(to) ?? 0));
      }
    });
    if (low.get(node) !== index.get(node)) return;
    const group = stack.splice(stack.lastIndexOf(node));
    group.forEach((one) => {
      onStack.delete(one);
    });
    if (group.length > 1) found.push(group.toSorted());
  };
  nodes.forEach((node) => {
    if (!index.has(node)) visit(node);
  });
  return found;
}

/** ファイルどうしが import で輪にならない（`import()` と型だけの import は数えない） */
export function cycleProblems(graph: Graph, known: readonly string[] = []): Problem[] {
  const skipped = new Set(known);
  const used = new Set<string>();
  const next = (file: string): string[] =>
    (graph.get(file)?.edges ?? [])
      .filter((edge) => {
        if (edge.dynamic || !graph.has(edge.to)) return false;
        const key = `${file} -> ${edge.to}`;
        if (!skipped.has(key)) return true;
        used.add(key);
        return false;
      })
      .map((edge) => edge.to);
  const cycles = cyclesOf([...graph.keys()], next).map((group) => group.join(' ⇄ '));
  return againstKnown(
    'cycles',
    'import が輪になっている。両方が使うものを 3 つ目のファイルに出す',
    [...cycles, ...used],
    known,
  );
}

/** `base` の下のファイルが入っている層。`base` に直に置いたファイルは層に入れない（どこからでも読める） */
function layerOf(file: string, layers: Layers): string | undefined {
  if (!file.startsWith(`${layers.base}/`)) return undefined;
  const [first = '', second, third] = file.slice(layers.base.length + 1).split('/');
  if (second === undefined) return undefined;
  return layers.nested?.includes(first) === true && third !== undefined
    ? `${first}/${second}`
    : first;
}

/** 層の向き。`order` で後ろのフォルダを、前のフォルダが import しない */
export function layerProblems(graph: Graph, layers: Layers): Problem[] {
  const rank = new Map(layers.order.map((name, at) => [name, at]));
  const used = new Set<string>();
  const upward = new Map<string, string[]>();
  const [shared, entries] = [layers.shared ?? [], layers.entries ?? []];
  const imported = new Set([...graph.values()].flatMap(({ edges }) => edges.map(({ to }) => to)));
  graph.forEach((module, file) => {
    const from = layerOf(file, layers);
    if (from === undefined) return;
    used.add(from);
    if (matches(file, entries)) return;
    module.edges.forEach((edge) => {
      const to = layerOf(edge.to, layers);
      if (to === undefined || to === from || edge.dynamic || !graph.has(edge.to)) return;
      if (matches(edge.to, shared)) return;
      const [low, high] = [rank.get(from), rank.get(to)];
      // 並びに無いフォルダは、下で「並びに無い」と出す
      if (low === undefined || high === undefined || low > high) return;
      upward.set(`${from} -> ${to}`, [
        ...(upward.get(`${from} -> ${to}`) ?? []),
        `${file} -> ${edge.to}`,
      ]);
    });
  });
  const known = layers.known ?? [];
  const allowed = new Set(known);
  const where = `${CONFIG}.layers`;
  return [
    ...[...used]
      .filter((name) => !rank.has(name))
      .map(
        (name) =>
          `${layers.base}/${name}/ が層の並びに無い\n    ${where}.order の、読む相手より後ろ・読まれる相手より前に足す`,
      ),
    ...layers.order
      .filter((name) => !used.has(name))
      .map((name) => `${layers.base}/${name}/ はもう無い\n    ${where}.order から消す`),
    ...[...upward]
      .filter(([pair]) => !allowed.has(pair))
      .map(
        ([pair, edges]) =>
          `${pair}（${edges.slice(0, 3).join('、')}${edges.length > 3 ? ` ほか ${String(edges.length - 3)} 件` : ''}）\n    下の層が上の層を読んでいる。読まれる部品を下の層へ移すか、上の層から渡す。層の並びは ${where}.order`,
      ),
    ...known
      .filter((pair) => !upward.has(pair))
      .map((pair) => `${pair}\n    もう破っていない。${where}.known から消す`),
    ...entries
      .filter((file) => !graph.has(file))
      .map((file) => `${file} はもう無い\n    ${where}.entries から消す`),
    ...entries
      .filter((file) => imported.has(file))
      .map(
        (file) =>
          `${file} は入口なのに import されている\n    入口は誰からも import しない。読まれる部品は別のファイルに分ける`,
      ),
  ].map((message) => ({ rule: 'layers', message }));
}

/** 置いてはいけない場所にあるファイル（`files` は glob、`why` は置き場所の決まり） */
export function placeProblems(files: readonly string[], places: readonly Place[]): Problem[] {
  return places.flatMap((place) =>
    files
      .filter((file) => matches(file, place.files))
      .map((file) => ({ rule: 'places', message: `${file}\n    ${place.why}` })),
  );
}

/** 1 つのフォルダに直に置くファイルの数の上限 */
export function budgetProblems(
  files: readonly string[],
  budgets: Pick<Folders, 'base' | 'max' | 'over'>,
  doc?: string,
): Problem[] {
  const over = budgets.over ?? {};
  const where = doc === undefined ? '' : `。置き場所は ${doc}`;
  const counts = new Map<string, number>();
  files.forEach((file) => {
    const dir = file.slice(0, Math.max(file.lastIndexOf('/'), 0));
    if (matches(dir, budgets.base)) counts.set(dir, (counts.get(dir) ?? 0) + 1);
  });
  const crowded = [...counts].flatMap(([dir, count]) => {
    const limit = over[dir] ?? budgets.max;
    return count > limit
      ? [
          `${dir}/ に ${String(count)} ファイル（上限 ${String(limit)}）\n    話題ごとのフォルダに入れる${where}`,
        ]
      : [];
  });
  const loose = Object.entries(over)
    .filter(([dir]) => (counts.get(dir) ?? 0) <= budgets.max)
    .map(
      ([dir, limit]) =>
        `${dir}/ はもう ${String(budgets.max)} ファイル以下（上限 ${String(limit)} は要らない）\n    ${CONFIG}.folders の over から消す`,
    );
  return [...crowded, ...loose].map((message) => ({ rule: 'budgets', message }));
}
