# @aozame/dev-config

The settings shared by the repositories of [aozame-io](https://github.com/aozame-io): lint, format, types, CSS,
Markdown, unused code, dependency versions, secrets and git hooks.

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

## Not shared

- `.editorconfig` and `rustfmt.toml` have no way to read another file
- `mise.toml` installs Bun, and Bun installs this package, so its tool versions cannot come from here
- `osv-scanner.toml` lists only what one repository ignores
