# リリース（npm への公開）

マージしただけでは何も公開されない。公開するのは、人が Actions の **Release** を、**publish** にチェックを入れて起動したときだけ（`.github/workflows/release.yml`。中身は `scripts/release.ts`）。チェックを入れずに起動すると、公開できるかを見るだけの練習になる。

版は soroe などとそろえない。このパッケージだけの番号で上げる。

- patch: 使う側の検査の結果が変わらない直し
- minor（0.x の間）: ルールを足す・厳しくするなど、使う側の検査が落ちうる変更

## 毎回

1. `packages/dev-config/package.json` の `version` を上げる PR を入れる
2. main の CI が通ったら、Actions → Release → Run workflow で **publish** にチェックを入れて起動する

npm に出る前に落ちたら、直して起動し直す。npm には出たのにタグが無いときは、落ちたジョブだけを Actions の画面から動かし直す。

## 最初の 1 回だけ

Trusted Publishing（トークンを置かない公開）は、npm にもうある名前にしか設定できない。先に中身の無い版で名前を作る。`@aozame` は npm のアカウント aozame のスコープなので、org は要らない。

1. ターミナルで名前を作る。`login` が終わってから次を貼る

   ```sh
   npx npm@latest login
   ```

   ```sh
   d=$(mktemp -d)
   echo '{"name":"@aozame/dev-config","version":"0.0.0-placeholder.0","license":"MIT","repository":"github:aozame-io/dev-config"}' > "$d/package.json"
   npx npm@latest publish "$d" --access public --tag latest
   ```

2. GitHub Actions からの公開を登録する。**2 日以内に 1 回公開に成功しないと失効する**

   ```sh
   npx npm@latest trust github @aozame/dev-config --file release.yml --repo aozame-io/dev-config --env npm --allow-publish
   ```

3. GitHub の Settings → Environments で `npm` を作り、**Required reviewers** に自分を入れ、**Deployment branches and tags** を `main` だけにする
4. 最初の公開が済んだら、<https://www.npmjs.com/package/@aozame/dev-config/access> の Publishing access を **Require two-factor authentication and disallow tokens** にする
