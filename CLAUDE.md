# CLAUDE.md

- 作業はすべて `mise run <タスク>`（一覧は `mise tasks`）。クローン直後は `mise install`。コミットの前に `mise run check` を通す。git フックを飛ばさない。
- npm に出るのは `packages/dev-config` だけ。使う側のリポジトリだけのことは入れない。
- 設定を足したら、`tests/settings.test.ts` に「違反を 1 つ置いて、道具が見つける」試験を足す。読めない設定を黙って飛ばす道具があるため。
- 決まりを厳しくする変更は、使う側の検査を落とす。minor（0.x の間）以上で出す。
- lint のルールを足すときは、何を禁止し、何を防ぐのかを 1 行で書く。
- 版を上げて main に入れると、CI のあとに自動で npm に公開される（docs/RELEASE.md）。版上げは、人に頼まれない限りしない。
