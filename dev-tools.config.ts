import type { DevToolsConfig } from './packages/dev-tools/src';

const TOOLS = 'packages/dev-tools/src';

export default {
  architecture: {
    code: [`${TOOLS}/**/*.ts`],
    cycles: true,
    only: [
      {
        name: 'commands',
        why: 'コマンドは Bun だけで動かす。使う側に、使わない道具（stylelint など）を入れさせない',
        from: [`${TOOLS}/**`],
        exceptFrom: [`${TOOLS}/{tokenRules,markdownLinks}.ts`],
        files: [`${TOOLS}/**`],
        packages: ['node:*'],
      },
      {
        name: 'plugins',
        why: 'Stylelint と markdownlint は Node でも動く。Bun でしか動かないコマンドのファイルを読まない',
        from: [`${TOOLS}/{tokenRules,markdownLinks}.ts`],
        files: [],
        packages: ['node:*', 'stylelint', 'postcss', 'markdownlint'],
      },
    ],
  },
  conventions: {
    ruleTests: [
      {
        files: [`${TOOLS}/{tokenRules,markdownLinks}.ts`],
        tests: ['packages/dev-tools/tests/*.test.ts'],
      },
    ],
  },
  coverage: {
    files: ['packages/dev-tools/src/**/*.ts'],
    // 別のプロセスで動くので数えられない。tests/tools.test.ts が、固めたものを動かして確かめる
    except: ['packages/dev-tools/src/cli.ts'],
  },
} satisfies DevToolsConfig;
