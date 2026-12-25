# @aozame/dev-config

The settings shared by the repositories of [aozame-io](https://github.com/aozame-io): lint, format, types, CSS,
Markdown, unused code, dependency versions, secrets, git hooks and Rust.

The package holds settings only. Install the tools yourself; they are optional peer dependencies, so a repository
takes only the ones it uses.

```sh
bun add --dev @aozame/dev-config
```

## Settings

Each file below holds what is particular to your repository, and takes the rest from the package.

### oxlint (`bun lint`)

`.oxlintrc.json`. `ignorePatterns` are not inherited, so write them here.

```json
{
  "extends": ["./node_modules/@aozame/dev-config/oxlint.json"],
  "ignorePatterns": ["dist"]
}
```

### oxfmt (`bun fmt`)

`oxfmt.config.ts`. A JSON config cannot do this: `extends` in `.oxfmtrc.json` is ignored without a word.

```ts
import shared from '@aozame/dev-config/oxfmt';

export default { ...shared, ignorePatterns: ['dist'] };
```

### TypeScript (`bun check`)

`tsconfig.json`. Needs `@types/bun`.

```json
{
  "extends": "@aozame/dev-config/tsconfig.json",
  "include": ["src", "tests", "*.ts"]
}
```

### Stylelint

`stylelint.config.ts`. Needs `stylelint-config-standard` and `stylelint-config-recess-order`. Spread it instead of
naming it in `extends`: Stylelint does not inherit the `report*` options and says nothing about it.

```ts
import shared from '@aozame/dev-config/stylelint';

export default { ...shared, ignoreFiles: ['dist/**'] };
```

To add rules, write `rules: { ...shared.rules, … }`.

### markdownlint

`.markdownlint-cli2.mjs`.

```js
import config from '@aozame/dev-config/markdownlint';

export default { globs: ['**/*.md'], gitignore: true, config };
```

### knip

`knip.ts`. Entries differ in every repository, so little is shared.

```ts
import shared from '@aozame/dev-config/knip';

export default { ...shared, entry: ['src/index.ts'] };
```

### syncpack

`.syncpackrc.ts`.

```ts
export { default } from '@aozame/dev-config/syncpack';
```

### gitleaks

`.gitleaks.toml`. The path starts at the folder where gitleaks runs, so install the dependencies first. Without the
file gitleaks stops with an error; it does not pass.

```toml
[extend]
path = "node_modules/@aozame/dev-config/gitleaks.toml"
```

### lefthook

`lefthook.yml`. The hooks call `mise run secrets:staged`, `mise run lint:staged` and `mise run check:push`, so your
`mise.toml` needs these tasks.

```yaml
extends:
  - node_modules/@aozame/dev-config/lefthook.yml
```

### rustfmt

`rustfmt.toml` cannot read another file, so there is none in your repository; name the shared one in the command.
Passing the files finds those that no `mod` leads to, which `cargo fmt` skips.

```sh
rustfmt --check --config-path node_modules/@aozame/dev-config/rustfmt.toml $(git ls-files '*.rs')
```

### clippy

`clippy.toml` cannot turn lints on or off, so they are given as arguments. Run it once for each Cargo workspace.

```sh
xargs cargo clippy --workspace --all-targets --all-features --locked -- < node_modules/@aozame/dev-config/clippy.args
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

## Not shared

- `.editorconfig` has no way to read another file
- `rust-toolchain.toml` is read by rustup only from your own folders, and each repository moves to a new Rust by itself
- `mise.toml` installs Bun, and Bun installs this package, so its tool versions cannot come from here
- `osv-scanner.toml` lists only what one repository ignores
