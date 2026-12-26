# リリース（npm への公開）

版を上げて main に入れると、main の CI が通ったあとに GitHub Actions の **Release** が自動で動く（`.github/workflows/release.yml`。中身は `scripts/release.ts`）。CI が通ったその commit を npm に公開し、タグ `v<版>` と GitHub のリリースを作る。途中に人の承認は無いので、**版を上げる PR のマージが公開の合図になる**。

版が変わっていない push では何も公開しない。CI が落ちた commit では動かない。

公開のときだけ npm のコマンドを使う（`bun publish` は Trusted Publishing と来歴の証明に対応していない）。そのための Node は `scripts/release.ts` が一時的に借りるもので、手元には要らない。

版は soroe などとそろえない。このパッケージだけの番号で上げる。

- patch: 使う側の検査の結果が変わらない直し
- minor（0.x の間）: ルールを足す・厳しくするなど、使う側の検査が落ちうる変更

## 毎回

1. `mise run release:version patch`（または `minor`）で版を上げる。`packages/dev-tools/package.json` と `bun.lock` が変わる
2. PR を出して main に入れる

途中で落ちたら、原因を直して、Actions → Release → Run workflow で起動し直す。もう済んだところは飛ばし、足りないもの（npm への公開、タグ、リリース）だけを行う。

## 最初の 1 回だけ

Trusted Publishing（トークンを置かない公開）は、npm にもうある名前にしか設定できない。先に中身の無い版で名前を作る。`@aozame` は npm のアカウント aozame のスコープなので、org は要らない。

1. ターミナルで名前を作る。`login` が終わってから次を貼る

   ```sh
   npx npm@latest login
   ```

   ```sh
   d=$(mktemp -d)
   echo '{"name":"@aozame/dev-tools","version":"0.0.0-placeholder.0","license":"MIT","repository":"github:aozame-io/dev-tools"}' > "$d/package.json"
   npx npm@latest publish "$d" --access public --tag latest
   ```

2. GitHub の Settings → Environments で `npm` を作り、**Deployment branches and tags** を `main` だけにする。Required reviewers は付けない（付けると毎回承認待ちで止まる）
3. GitHub Actions からの公開を登録する。**2 日以内に 1 回公開に成功しないと失効する**

   ```sh
   npx npm@latest trust github @aozame/dev-tools --file release.yml --repo aozame-io/dev-tools --env npm --allow-publish
   ```

4. 最初の公開が済んだら、<https://www.npmjs.com/package/@aozame/dev-tools/access> の Publishing access を **Require two-factor authentication and disallow tokens** にする
