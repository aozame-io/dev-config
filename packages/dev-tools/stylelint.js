/**
 * CSS の決まり（Stylelint）。
 *
 * - standard: 書き間違い・使われなくなった書き方・表記の揺れ
 * - recess-order: プロパティの並び（位置 → 箱 → 文字 → 見た目）を揃え、差分を読みやすくする
 */
export default {
  extends: ['stylelint-config-standard', 'stylelint-config-recess-order'],
  // 決まりを外すコメントには訳を書く。要らなくなったコメントは消す
  reportNeedlessDisables: true,
  reportInvalidScopeDisables: true,
  reportDescriptionlessDisables: true,
  rules: {
    // クラス名はケバブケース（BEM 風の `--` / `__` も許す）
    'selector-class-pattern': [
      '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:(?:__|--)[a-z0-9]+(?:-[a-z0-9]+)*)*$',
      {
        /** @param {string} selector */
        message: (selector) => `クラス名はケバブケースにする: ${selector}`,
      },
    ],
  },
};
