/** 構成の決まりの書き方（dev-tools.config.ts の `architecture`）。パスは全部、リポジトリの根からの glob */

/**
 * ブラウザーで動く入口。ここから辿れるファイルは、`node:*`・`bun`・`Bun.*` を使わない。
 * サーバー側の処理が 1 つ混ざると、束（バンドル）に Node の代役が入るか、開いたときに落ちる。
 */
export type Browser = {
  roots: string[];
  /** いま破っている所。増やさず、直したら消す（どの決まりの `known` も同じ） */
  known?: string[];
};

/** import を禁じる向き。`from` のファイルは `to` のファイルを import しない */
export type Forbidden = {
  /** 知らせるときに出す、決まりの名前 */
  name: string;
  /** 破ったときに出す、理由と直し方 */
  why: string;
  from: string[];
  /** `from` から外すファイル */
  exceptFrom?: string[];
  to: string[];
  /** `to` から外すファイル（ここからなら読んでよい、という入口） */
  exceptTo?: string[];
  /** `from` のうち、Node や Bun の API を使うファイルだけを見る */
  fromServer?: boolean;
  /** この形の指定子なら通す（公開の入口や別名から読むのはよい、というとき） */
  allowSpec?: RegExp;
  /** いま破っている所（`a.ts -> b.ts`） */
  known?: string[];
};

/** import してよい相手を並べる決まり。書いていないファイルとパッケージは、どれも import しない */
export type Only = {
  name: string;
  why: string;
  from: string[];
  exceptFrom?: string[];
  /** import してよい、リポジトリの中のファイル */
  files: string[];
  /**
   * import してよいパッケージ（`node:*`・`react`・`@acme/*` など）。中のファイル（`node:fs/promises`・`react/jsx-runtime`）も
   * 通す。無ければ、どれも import しない
   */
  packages?: string[];
  /** 型だけの import も見る（既定）。配る型の宣言に出て、使う側にそのパッケージが要るようになるため */
  types?: boolean;
  /** いま破っている所（`a.ts -> b.ts`・`a.ts -> react`） */
  known?: string[];
};

/** フォルダの層。フォルダは、自分より前に書いたフォルダだけを import する（`import type` と `import()` は数えない） */
export type Layers = {
  /** 層のフォルダが並ぶ所。ここに直に置いたファイルは層に入らず、どこからでも読める */
  base: string;
  /** 中のフォルダも 1 つの層として数えるフォルダ（`client` なら `client/manager` も層になる） */
  nested?: string[];
  /** 下の層から順に */
  order: string[];
  /** いま上の層を読んでいる所（`下の層 -> 上の層`） */
  known?: string[];
  /** どの層からも読める、層どうしの約束のファイル */
  shared?: string[];
  /** 別のプロセスやプラグインとして起こす入口のファイル。上の層を読める（誰からも import されないこと） */
  entries?: string[];
};

/** 1 つのフォルダに直に置くファイルの数の上限 */
export type Folders = {
  /** 数えるファイル */
  files: string[];
  /** 数えないファイル */
  except?: string[];
  /** 上限を当てるフォルダ */
  base: string[];
  max: number;
  /** いま上限を超えているフォルダの天井。下げるだけで、上げない */
  over?: Record<string, number>;
};

/** 置いてはいけない場所。`why` に、どこへ置くかを書く */
export type Place = { files: string[]; why: string };

export type Architecture = {
  /** 見るコード。試験や例のように、どこからでも読んでよいものは入れない */
  code: string[];
  /** 決まりを説明した文書。破ったときに出す */
  doc?: string;
  browser?: Browser;
  /** ファイルどうしの import の輪を断る。`known` には、輪を作っている import（`a.ts -> b.ts`）を書く */
  cycles?: boolean | { known: string[] };
  forbidden?: Forbidden[];
  only?: Only[];
  layers?: Layers[];
  folders?: Folders[];
  places?: Place[];
};
