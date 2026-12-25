# shellcheck shell=sh
# lefthook がフックの各ジョブの前に読む（lefthook.yml の rc）。sh で source されるのでシバンは要らない。
# GUI のクライアントからコミットしても mise が見つかるよう PATH を足す。
PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"
export PATH

if ! command -v mise >/dev/null 2>&1; then
  echo "git hook: mise が PATH に無く、検査ができません。" >&2
  echo "  （インストール: https://mise.jdx.dev/）" >&2
  echo "  検査を承知で飛ばすときだけ: LEFTHOOK=0 git commit …" >&2
  exit 1
fi
