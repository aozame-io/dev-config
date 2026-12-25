#!/bin/bash
# Claude Code のクラウドセッション開始時に、mise 本体・mise のツール・依存関係を揃える。
# 手元（CLAUDE_CODE_REMOTE が無い）では何もしない。手元は各自 `mise install` する。
#
# mise 本体は npm（@jdxcode/mise）から入れる。クラウド環境では mise.run が許可されていないが、
# npm レジストリは通る。版は mise.toml の min_version と同じにする（CI の mise-action と揃う）。
#
# クラウド環境の許可ホストに次の 2 つが要る（無いと mise install が 403 で落ちる）。
# - mise-versions.jdx.dev     … ツールの版とリリース情報（api.github.com は使えない）
# - tuf-repo-cdn.sigstore.dev … ツールの署名（GitHub アーティファクト証明）の検証
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}"

want="$(sed -n 's/^min_version = "\(.*\)"$/\1/p' mise.toml)"
if [ -z "$want" ]; then
  echo "session-start: mise.toml から min_version を読めませんでした" >&2
  exit 1
fi
if ! command -v mise >/dev/null 2>&1 || [ "$(mise --version | cut -d' ' -f1)" != "$want" ]; then
  npm install --global --no-fund --no-audit "@jdxcode/mise@$want"
fi

mise trust --quiet mise.toml

# mise.toml・bun.lock・package.json が前回から変わったときだけ入れ直す。
# 記録は node_modules の中に置く（node_modules ごと消えれば入れ直す。git も見ない）
hashes=node_modules/.session-start.sha256
if ! sha256sum --check --status "$hashes" 2>/dev/null; then
  rm -f "$hashes"
  # ツールに加えて、mise.toml の postinstall で bun install まで走る
  mise install
  sha256sum .claude/hooks/session-start.sh mise.toml package.json bun.lock >"$hashes"
fi

# 以降のコマンドで mise のツール（bun 1.5.0 など）が先に見つかるよう、shims を PATH の先頭に置く
if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  echo "export PATH=\"$HOME/.local/share/mise/shims:\$PATH\"" >>"$CLAUDE_ENV_FILE"
fi
