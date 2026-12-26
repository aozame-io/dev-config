# CLAUDE.md

- 作業はすべて `mise run <タスク>`（一覧は `mise tasks`）。クローン直後は `mise install`。コミットの前に `mise run check` を通す。git フックを飛ばさない。
- Node と `typescript` を依存に入れない。lint・整形・型の検査・型の宣言は Bun（`bun lint`・`bun fmt`・`bun check`・`bun build --dts`）でする。Bun に無い検査の道具は `bunx --bun` で動かす。例外は npm への公開だけ（理由は `scripts/release.ts`）。
- npm に出るのは `packages/dev-tools` だけ。使う側のリポジトリだけのことは入れない。
- 自作の検査（`packages/dev-tools/src`）に決まりを足したら、`packages/dev-tools/tests` に通る例と落ちる例の両方を書く。リポジトリの名前・場所・トークンの名前をコードに書かず、`dev-tools.config.ts` か引数で受け取る。
- 何も見つからないとき（合うファイルが無い、設定の名前の書き間違い）は、黙って通さずに落とす。
- 設定を足したら、`tests/settings.test.ts`（oxlint は `tests/oxlint.test.ts`）に「違反を 1 つ置いて、道具が見つける」試験を足す。読めない設定を黙って飛ばす道具があるため。
- 決まりを厳しくする変更は、使う側の検査を落とす。minor（0.x の間）以上で出す。
- lint のルールを足すときは、何を禁止し、何を防ぐのかを 1 行で書く。
- 版を上げて main に入れると、CI のあとに自動で npm に公開される（docs/RELEASE.md）。版上げは、人に頼まれない限りしない。
