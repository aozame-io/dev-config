/**
 * npm への公開（.github/workflows/release.yml が呼ぶ。手順は docs/RELEASE.md）。
 *
 *   plan     … 出してよい状態かと、この版が npm にまだ無いかを見る
 *   publish  … npm に出す
 *   release  … タグと GitHub のリリースを作る（もうあれば何もしない）
 *
 * 依存のパッケージは使わない（release.yml の、公開できるジョブは bun install をしない）。
 */
import { appendFile } from 'node:fs/promises';

import manifest from '../packages/dev-tools/package.json';

const { GITHUB_OUTPUT, GITHUB_REPOSITORY, RELEASE_SHA, GH_TOKEN } = process.env;
const { name, version } = manifest;
const prerelease = /-([a-z]+)/u.exec(version)?.[1];

function github(path: string, body?: object): Promise<Response> {
  return fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY ?? ''}/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${GH_TOKEN ?? ''}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/**
 * npm のレジストリを読む。無ければ undefined。
 * パッケージ全体（/<名前>）は、名前を作った直後しばらく 404 を返すことがあるので読まない。
 * 無い名前の dist-tags は 401 になる
 */
async function npm(path: string): Promise<unknown> {
  const response = await fetch(`https://registry.npmjs.org/${path}`);
  if (response.status === 404 || response.status === 401) return undefined;
  if (!response.ok) throw new Error(`npm が ${String(response.status)} を返した`);
  return response.json();
}

async function plan(): Promise<void> {
  const response = await github(
    `actions/workflows/ci.yml/runs?head_sha=${RELEASE_SHA ?? ''}&event=push&status=success&per_page=1`,
  );
  if (!response.ok) throw new Error(`GitHub: ${await response.text()}`);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- GitHub の API が決めている形
  const { total_count: passed } = (await response.json()) as { total_count: number };
  if (passed === 0) throw new Error('この commit の CI がまだ通っていない');

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- npm のレジストリが決めている形
  const tags = (await npm(`-/package/${name}/dist-tags`)) as { latest: string } | undefined;
  if (tags === undefined)
    throw new Error(
      `${name} がまだ npm に無い。先に名前を作る（docs/RELEASE.md の「最初の 1 回だけ」）`,
    );
  const unpublished = (await npm(`${name}/${version}`)) === undefined;
  // 版を戻したまま出すと、latest が古い版を指してしまう
  if (unpublished && Bun.semver.order(tags.latest, version) > 0)
    throw new Error(`${version} は、もう出ている ${tags.latest} より古い。版を上げる`);

  console.log(`${name}@${version}: ${unpublished ? '公開する' : 'もう npm にあるので公開しない'}`);
  if (GITHUB_OUTPUT !== undefined)
    await appendFile(GITHUB_OUTPUT, `publish=${String(unpublished)}\nversion=${version}\n`);
}

async function publish(): Promise<void> {
  // dist/ が無くても npm は断らず、コマンドの抜けたものが出てしまう
  if (!(await Bun.file('packages/dev-tools/dist/cli.js').exists()))
    throw new Error('dist/ が無い。先に mise run build');
  // プレリリースは next などの名前で出す。何も付けないと npm が断る
  // bun publish は Trusted Publishing と来歴の証明（provenance）に対応していないので、ここだけ npm を使う。
  // Node はリポジトリの道具に入れず（mise.toml）、このときだけ版を決めて借りる
  await Bun.$`mise exec node@26.15.1 -- npm publish ./packages/dev-tools --access public --ignore-scripts --tag ${prerelease ?? 'latest'}`;
}

async function release(): Promise<void> {
  const tag = `v${version}`;
  const found = await github(`releases/tags/${tag}`);
  if (found.ok) {
    console.log(`${tag} のリリースはもうある`);
    return;
  }
  if (found.status !== 404) throw new Error(`GitHub: ${await found.text()}`);
  const created = await github('releases', {
    tag_name: tag,
    target_commitish: RELEASE_SHA,
    generate_release_notes: true,
    prerelease: prerelease !== undefined,
  });
  if (!created.ok) throw new Error(`GitHub: ${await created.text()}`);
}

const steps: Record<string, () => Promise<void>> = { plan, publish, release };
const step = steps[process.argv[2] ?? ''];
if (step === undefined)
  throw new Error(`使い方: bun scripts/release.ts ${Object.keys(steps).join(' | ')}`);
await step();
