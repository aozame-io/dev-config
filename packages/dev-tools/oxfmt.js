/** 整形の決まり（oxfmt と bun fmt）。値は soroe の .editorconfig と合わせてある。JSON の設定には extends が無いので、JS で配る */
export default {
  useTabs: false,
  tabWidth: 2,
  printWidth: 100,
  singleQuote: true,
  // JSX の属性は HTML と同じ二重引用符。TS の文字列は単一引用符のまま
  jsxSingleQuote: false,
  quoteProps: 'as-needed',
  trailingComma: 'all',
  semi: true,
  arrowParens: 'always',
  // 複数行の JSX 要素は、閉じ `>` を次の行に置く（属性の追加・削除が 1 行の差分で済む）
  bracketSameLine: false,
  bracketSpacing: true,
  // .editorconfig の end_of_line を上書きするキーなので、食い違ったときの勝ち負けをここで確定させる
  endOfLine: 'lf',
  insertFinalNewline: true,
  // 先頭プロパティの前に改行があれば多行のまま（縦並びで読ませている設定オブジェクトを潰さない）
  objectWrap: 'preserve',
  sortImports: {},
  // .svelte も整形する（既定では飛ばされる）。.astro は bun fmt がまだ読めない
  svelte: true,
  // package.json のキーは並べ替えない（説明キーの位置に意味を持たせるため）
  sortPackageJson: false,
  overrides: [
    {
      files: ['**/*.css'],
      options: {
        singleQuote: false,
      },
    },
  ],
};
