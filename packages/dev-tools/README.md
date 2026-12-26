# @aozame/dev-tools

What the repositories of [aozame-io](https://github.com/aozame-io) share for development, in two parts:

- [Settings](#settings) for lint, format, types, CSS, Markdown, unused code, dependency versions, secrets, git hooks and
  Rust
- [Checks and tools](#checks-and-tools) that find what those tools do not. The rules are here; the values (token names,
  layers, folders, limits) stay in your repository

Install the tools that the settings are for yourself; they are optional peer dependencies, so a repository takes only
the ones it uses. The settings need nothing else. The `dev-tools` commands need [Bun](https://bun.com) 1.5 or later, and
their messages are in Japanese.

Neither Node nor the `typescript` package is needed. `bun lint`, `bun fmt` and `bun check` are built into Bun, and
`bun build --dts` writes declaration files. Run the tools that Bun has no equivalent for (Stylelint, markdownlint, knip,
syncpack, lefthook) with `bunx --bun`, or they look for Node first.

```sh
bun add --dev @aozame/dev-tools
```

## Settings

Each file below holds what is particular to your repository, and takes the rest from the package.

### oxlint (`bun lint`)

`.oxlintrc.json`. `ignorePatterns` and `reportUnusedDisableDirectives` are not inherited, so write them here. The
second one reports `oxlint-disable` comments that no longer disable anything; without it they stay, and nothing says so.

```json
{
  "extends": ["./node_modules/@aozame/dev-tools/oxlint.json"],
  "options": { "reportUnusedDisableDirectives": "error" },
  "ignorePatterns": ["dist"]
}
```

Loop statements (`for`, `for…of`, `for…in`, `while`, `do…while`) are errors; write `map`, `filter`, `find` and the
like. Where a loop is needed, for speed or to stop early, say why after `--`. A comment without a reason is an error
too.

```ts
// oxlint-disable-next-line no-restricted-syntax -- runs on every frame, and map would allocate an array each time
for (const point of points) draw(point);
```

An `await` in the loop is reported on its own line, so it needs its own comment:

```ts
// oxlint-disable-next-line no-restricted-syntax -- stops at the first that answers
for (const server of servers) {
  // oxlint-disable-next-line no-await-in-loop -- one at a time, see above
  if (await answers(server)) return server;
}
```

The two rules behind the ban on loops are
`no-restricted-syntax` and `bun/no-restricted-text`; setting either in your repository replaces the shared options
instead of adding to them.

Relative imports are written without an extension, because Bun resolves them. Code that Node runs as it is needs the
extension; turn that rule off for its folder only:

```json
{
  "overrides": [{ "files": ["packages/cli/**"], "rules": { "no-restricted-imports": "off" } }]
}
```

### oxfmt (`bun fmt`)

Formats TOML, YAML and Markdown too, not only code.

`oxfmt.config.ts`. A JSON config cannot do this: `extends` in `.oxfmtrc.json` is ignored without a word.

```ts
import shared from '@aozame/dev-tools/oxfmt';

export default { ...shared, ignorePatterns: ['dist'] };
```

### TypeScript (`bun check`)

`tsconfig.json`. Needs `@types/bun`.

```json
{
  "extends": "@aozame/dev-tools/tsconfig.json",
  "include": ["src", "tests", "*.ts"]
}
```

### Stylelint

`stylelint.config.ts`. Needs `stylelint-config-standard` and `stylelint-config-recess-order`. Spread it instead of
naming it in `extends`: Stylelint does not inherit the `report*` options and says nothing about it.

```ts
import shared from '@aozame/dev-tools/stylelint';

export default { ...shared, ignoreFiles: ['dist/**'] };
```

To add rules, write `rules: { ...shared.rules, … }`.

### markdownlint

`.markdownlint-cli2.mjs`.

```js
import config from '@aozame/dev-tools/markdownlint';

export default { globs: ['**/*.md'], gitignore: true, config };
```

### knip

`knip.ts`. All that is shared is that `bun lint` is not a missing command. Leave it out if your `package.json` has a
script named `lint`, or if nothing runs `bun lint`: knip then has nothing to ignore, and says so, which is an error
under `--treat-config-hints-as-errors`.

```ts
import shared from '@aozame/dev-tools/knip';

export default { ...shared, entry: ['src/index.ts'] };
```

### syncpack

`.syncpackrc.ts`.

```ts
export { default } from '@aozame/dev-tools/syncpack';
```

### gitleaks

`.gitleaks.toml`. The path starts at the folder where gitleaks runs, so install the dependencies first. Without the
file gitleaks stops with an error; it does not pass.

```toml
[extend]
path = "node_modules/@aozame/dev-tools/gitleaks.toml"
```

### lefthook

`lefthook.yml`. The hooks call `mise run secrets:staged`, `mise run lint:staged` and `mise run check:push`, so your
`mise.toml` needs these tasks.

```yaml
extends:
  - node_modules/@aozame/dev-tools/lefthook.yml
```

### rustfmt

`rustfmt.toml` cannot read another file, so there is none in your repository; name the shared one in the command.
Passing the files finds those that no `mod` leads to, which `cargo fmt` skips.

```sh
rustfmt --check --config-path node_modules/@aozame/dev-tools/rustfmt.toml $(git ls-files '*.rs')
```

### clippy

`clippy.toml` cannot turn lints on or off, so they are given as arguments. Run it once for each Cargo workspace.

```sh
xargs cargo clippy --workspace --all-targets --all-features --locked -- < node_modules/@aozame/dev-tools/clippy.args
```

| Denied                                    | What it is for                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------- |
| `warnings`                                | one warning fails the check, as with the other tools                    |
| `clippy::pedantic`                        | stricter than the defaults, such as numbers cut off by `as`             |
| `clippy::undocumented_unsafe_blocks`      | every `unsafe` block says why it is safe, in `// SAFETY:`               |
| `clippy::allow_attributes`                | `#[expect]` instead of `#[allow]`: it warns once it is no longer needed |
| `clippy::allow_attributes_without_reason` | an exception says why: `#[expect(clippy::…, reason = "…")]`             |

Keep to `xargs`. Two other ways can pass without checking anything: after `-- @clippy.args` cargo does not notice that
the file has changed, and lints in the `rustflags` of a cargo config are dropped when `RUSTFLAGS` is set.

## Checks and tools

|                                                       | What it finds                                                                     |
| ----------------------------------------------------- | --------------------------------------------------------------------------------- |
| [`dev-tools architecture`](#architecture)             | imports in the wrong direction, cycles, files in the wrong place, crowded folders |
| [`dev-tools conventions`](#conventions)               | what differs from the conventions of aozame-io: MIT, Bun, lefthook, no Node       |
| [`dev-tools coverage`](#coverage)                     | files below the minimum, and files that no test loads                             |
| [`dev-tools css-modules`](#css-modules)               | class names that do not exist, and classes that nothing reads                     |
| [`dev-tools rust`](#rust)                             | format, clippy and tests of all Rust code; does nothing without Rust              |
| [`@aozame/dev-tools/token-rules`](#token-rules)       | raw values where a design token belongs, unknown tokens, left and right           |
| [`@aozame/dev-tools/markdown-links`](#markdown-links) | relative links to files and headings that are not there                           |
| [`dev-tools move`](#move)                             | (a tool) moves files and rewrites what points at them                             |
| [`dev-tools retry`](#retry)                           | (a tool) runs a command with a time limit, and again when it fails                |

The commands read `dev-tools.config.ts` in the folder where they run. A name that is not known is an error, so a
misspelled rule does not switch itself off.

```ts
import type { DevToolsConfig } from '@aozame/dev-tools';

export default {
  architecture: { code: ['src/**/*.ts'], cycles: true },
  coverage: { files: ['src/**/*.ts'] },
} satisfies DevToolsConfig;
```

### architecture

Follows the imports between your files. All paths are globs from the root. Leave out what you do not need.

```ts
architecture: {
  // The code to look at. Leave out tests and examples, which may read anything
  code: ['src/**/*.{ts,tsx}', 'packages/*/src/**/*.ts'],
  // Shown when a rule is broken
  doc: 'docs/ARCHITECTURE.md',
  // Nothing that these files reach may use node:*, bun or Bun.*
  browser: { roots: ['src/client/**'] },
  cycles: true,
  // A direction that is not allowed. exceptFrom, exceptTo, fromServer and allowSpec make it narrower
  forbidden: [
    {
      name: 'core-addons',
      why: 'The core reads an addon only through its shared.ts',
      from: ['src/core/**'],
      to: ['src/addons/**'],
      exceptTo: ['src/addons/*/shared.ts'],
    },
  ],
  // The other way round: nothing but these files and packages. Type imports count too, unless types: false
  only: [
    {
      name: 'parser',
      why: 'It is used outside of this app, so it knows nothing of the rest',
      from: ['src/parser/**'],
      files: ['src/parser/**'],
      packages: ['node:*'],
    },
  ],
  // A folder of src/ imports only the folders before it
  layers: [{ base: 'src', order: ['base', 'parser', 'client', 'server'] }],
  // How many files a folder may hold, not counting the folders in it
  folders: [{ files: ['src/**/*'], base: ['src', 'src/**'], max: 40 }],
  places: [{ files: ['tests/*.test.ts'], why: 'Put it into the folder of its topic' }],
},
```

Every rule takes `known`, a list of what breaks it today (`over` for `folders`). Write the first run into it, and the
rule stops anything new from the first day. An entry that is no longer broken is an error, so the list only gets shorter.

### conventions

What every repository of aozame-io agrees on. It reads the files that git sees, needs no settings, and changes nothing.

| Rule           | What it checks                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `license`      | `LICENSE` is MIT, and so is `license` in every `package.json` and `Cargo.toml` that is published                    |
| `dependencies` | no Node, TypeScript, ESLint, oxlint, Biome, Prettier, oxfmt, husky and the like, also under another name            |
| `node`         | no Node in `mise.toml`, and no `actions/setup-node`                                                                 |
| `bun-version`  | the version of Bun is exact, and the same in `package.json`, `mise.toml` and the workflows                          |
| `lint`         | `bun lint` runs with the [shared settings](#oxlint-bun-lint), and no other linter does                              |
| `format`       | `bun fmt` runs, and no other formatter does                                                                         |
| `loops`        | the ban on loops is not switched off in `.oxlintrc.json`, nor broken without a reason in `oxlint-suppressions.json` |
| `hooks`        | lefthook is installed and has settings, and husky and pre-commit are not there                                      |
| `rule-tests`   | the tests mention every lint rule of your own. They are not run, and nothing says that they are good                |

`peerDependencies` are not looked at. Whether the version of Bun is the latest changes without any change of yours, so
only `dev-tools conventions --latest` looks at it (over the network). Run that on a schedule, not on every pull request.

```ts
conventions: {
  // Where the lint rules of your own are, one rule to a file with its name, and their tests
  ruleTests: [{ files: ['lint/rules/*.ts'], tests: ['tests/lint/**/*.test.ts'] }],
  except: [
    { rule: 'node', file: 'mise.toml', why: 'The package runs on Node for its users; test:install tries it' },
    // name narrows it to one dependency; file is a glob
    { rule: 'dependencies', file: 'site/package.json', name: 'typescript', why: 'Its props table reads the compiler API' },
  ],
},
```

An exception needs a reason, and is an error once nothing breaks the rule there.

### coverage

`bun test --coverage` counts only the files that a test loads. This lists all of yours, and fails when one is missing
from `coverage/lcov.info` or below the minimum. Set `coverageReporter = ["text", "lcov"]` in `bunfig.toml`.

```ts
coverage: {
  files: ['src/**/*.{ts,tsx}'],
  except: ['src/cli.ts'], // runs in another process
  min: 0.9, // lines and functions, for each file (default)
},
```

### css-modules

```ts
cssModules: { styles: ['src/**/*.module.css'], code: ['src/**/*.{ts,tsx}'] },
```

It sees `s['name']`, `s.name` and the start of ``s[`is-${tone}`]``. A class read in any other way counts as unused.

### rust

`dev-tools rust <fmt | fmt:check | lint | test>`. It uses the shared [`clippy.args`](#clippy),
and the shared [`rustfmt.toml`](#rustfmt) unless your root has its own. Works without settings.

```ts
rust: {
  lints: ['clippy::unwrap_used'], // on top of the ones that are always on
  // Crates that need something of the system. Without it they are left to CI, where they are never skipped
  needs: [
    {
      manifests: ['crates/tls/Cargo.toml'],
      platform: 'linux',
      command: ['pkg-config', '--exists', 'openssl'],
      why: 'libssl-dev が無い',
    },
  ],
},
```

### token-rules

Stylelint rules, in `stylelint.config.ts`; they can stand next to the [shared settings](#stylelint). The tokens come from the CSS that declares them, such as the one your design system ships.

```ts
import { fileURLToPath } from 'node:url';

import tokenRules from '@aozame/dev-tools/token-rules';

export default {
  plugins: tokenRules({
    namespace: 'acme',
    prefix: '--acme-',
    tokens: fileURLToPath(import.meta.resolve('@acme/ui/styles.css')),
    source: '--acme-base-', // raw values, not to be used directly
    // What may not be written as a value, and what to use instead. A kind you leave out is not checked
    use: { color: '--acme-*', space: '--acme-space-*', radius: '--acme-radius-*' },
  }),
  rules: {
    'acme/token-values': true,
    'acme/known-tokens': true,
    'acme/modules-only': true, // CSS Modules only, no :global
    'acme/both-directions': true, // no left and right, for languages written from right to left
  },
};
```

The kinds of `use`: `color`, `fontSize`, `font`, `fontWeight`, `fontFamily`, `space`, `radius`, `shadow`, `layer`, `motion`.

### markdown-links

In `.markdownlint-cli2.jsonc` (or `.mjs`). `folder_urls_in` is for pages that are served as a site, where `../page/` is
an address and not a folder.

```json
{
  "customRules": ["@aozame/dev-tools/markdown-links"],
  "config": { "relative-links": { "folder_urls_in": [".mdx"] } }
}
```

### move

`dev-tools move <from> <to>`, with `--dry` to only count and `--map <file.json>` for many. It moves with git and rewrites
imports, links and written paths. Globs and paths put together in code are not rewritten, so run your checks afterwards.

```ts
move: {
  aliases: { '#internal/': 'src/' }, // "#internal/*": "./src/*" in package.json
  except: ['vendor/**'],
},
```

### retry

`dev-tools retry <seconds> <tries> <command>`. At the time limit it stops everything the command has started, also what
runs under `sudo`. For steps of CI that fetch from elsewhere.

## Not shared

- `.editorconfig` has no way to read another file
- `rust-toolchain.toml` is read by rustup only from your own folders, and each repository moves to a new Rust by itself
- `mise.toml` installs Bun, and Bun installs this package, so its tool versions cannot come from here
- `osv-scanner.toml` lists only what one repository ignores
