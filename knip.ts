import shared from '@aozame/dev-config/knip';
import type { KnipConfig } from 'knip';

export default {
  ...shared,
  workspaces: {
    // oxfmt.config.ts は bun fmt が読む
    '.': {
      entry: ['oxfmt.config.ts', 'scripts/*.ts', 'tests/*.test.ts'],
      project: ['*.ts', 'scripts/**', 'tests/**'],
    },
    'packages/dev-config': {},
  },
} satisfies KnipConfig;
