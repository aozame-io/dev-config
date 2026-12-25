/**
 * Markdown の決まり（markdownlint-cli2 の config に入れる）。書き間違いと壊れ（見出しの段飛ばし・言語の無いコードブロックなど）を見る。
 * 空行・字下げ・記号の選び方は oxfmt が揃えるので、ぶつかる規則は markdownlint/style/prettier でまとめて外す。
 */
export default {
  default: true,
  extends: 'markdownlint/style/prettier',
  // README の画像の並びや <details> など、GitHub で読むための HTML は使う
  'no-inline-html': false,
};
