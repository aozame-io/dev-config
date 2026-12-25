import shared from '@aozame/dev-tools/knip';
import type { KnipConfig } from 'knip';

export default {
  ...shared,
  workspaces: {
    // oxfmt.config.ts は bun fmt が読む
    '.': {
      entry: ['oxfmt.config.ts', 'dev-tools.config.ts', 'scripts/*.ts', 'tests/*.test.ts'],
      project: ['*.ts', 'scripts/**', 'tests/**'],
    },
    // dist/ は git に無いので、元のファイルを入口にする
    'packages/dev-tools': {
      entry: ['src/{cli,index,tokenRules,markdownLinks}.ts', 'tests/*.test.ts'],
      project: ['src/**', 'tests/**'],
    },
  },
} satisfies KnipConfig;
