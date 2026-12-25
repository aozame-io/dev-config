/**
 * 依存の版の書き方の決まり（syncpack）。
 *
 *   1. **版は直指定**（`19.3.1`）。`^` を書かない——package.json を読んだだけで何が入るか分かる状態を保つ
 *   2. ただし peerDependencies は「使う側に求める範囲」なので範囲で書く（`>=18`）
 *   3. dependencies（使う側の node_modules に入るもの）は `^` で書く。直指定だと、使う側が
 *      同じパッケージの近い版を持っているだけで 2 つ目のコピーが入り、インストールが重くなる。
 *      自分のリポジトリで動く版は bun.lock が固定する
 */
export default {
  semverGroups: [
    {
      label: 'peerDependencies は使う側に求める範囲なので触らない',
      dependencyTypes: ['peer'],
      isIgnored: true,
    },
    {
      label: 'dependencies は使う側の手元の版と重ねられるよう ^ で書く',
      dependencyTypes: ['prod'],
      range: '^',
    },
    { label: '版は直指定。^ を書かない', dependencies: ['**'], range: '' },
  ],
  versionGroups: [
    {
      label: 'peerDependencies は devDependencies の直指定と突き合わせない',
      dependencyTypes: ['peer'],
      isIgnored: true,
    },
  ],
};
