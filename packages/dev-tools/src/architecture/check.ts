/** `dev-tools architecture`: 設定に書いた構成の決まりを、全部確かめる */
import { scan } from '../glob';
import { readGraph } from './graph';
import {
  browserProblems,
  budgetProblems,
  cycleProblems,
  forbiddenProblems,
  layerProblems,
  matches,
  onlyProblems,
  placeProblems,
  type Problem,
} from './rules';
import type { Architecture } from './types';

/** 決まりに合わない所と、見たファイルの数 */
export async function checkArchitecture(
  root: string,
  config: Architecture,
): Promise<{ problems: Problem[]; files: number }> {
  const graph = await readGraph(root, config.code);
  // 違うフォルダで動かすと、何も見ずに通ってしまう
  if (graph.size === 0) throw new Error(`architecture.code に合うファイルが無い（${root}）`);
  const { browser, cycles = false, folders = [], places = [] } = config;
  const counted = await Promise.all(
    folders.map(async (rule) => {
      const files = await scan(root, rule.files);
      if (files.length === 0)
        throw new Error(`architecture.folders に合うファイルが無い: ${rule.files.join(', ')}`);
      const kept = files.filter((file) => !matches(file, rule.except ?? []));
      return budgetProblems(kept, rule, config.doc);
    }),
  );
  const placed = await scan(
    root,
    places.flatMap(({ files }) => files),
  );
  const problems = [
    ...(browser === undefined ? [] : browserProblems(graph, browser)),
    ...(cycles === false ? [] : cycleProblems(graph, cycles === true ? [] : cycles.known)),
    ...forbiddenProblems(graph, config.forbidden ?? []),
    ...onlyProblems(graph, config.only ?? []),
    ...(config.layers ?? []).flatMap((layers) => layerProblems(graph, layers)),
    ...counted.flat(),
    ...placeProblems(placed, places),
  ];
  return { problems, files: graph.size };
}

/** 結果を書き出し、終了コードを返す */
export async function architecture(root: string, config: Architecture): Promise<number> {
  const { problems, files } = await checkArchitecture(root, config);
  problems.forEach(({ rule, message }) => {
    console.error(`✗ ${rule}: ${message}\n`);
  });
  if (problems.length > 0) {
    const doc = config.doc === undefined ? '' : `。決まりは ${config.doc}`;
    console.error(`構成の決まりに合わない所が ${String(problems.length)} 件${doc}`);
    return 1;
  }
  console.log(`構成の決まり: ${String(files)} ファイルを確かめた`);
  return 0;
}
