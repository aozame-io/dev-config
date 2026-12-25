/**
 * npm への公開（.github/workflows/release.yml が呼ぶ。手順は docs/RELEASE.md）。
 *
 *   check    … 出してよい状態かを見る。練習（PUBLISH が true でない）なら、止まる理由を並べるだけにする
 *   publish  … npm に出す
 *   release  … タグと GitHub のリリースを作る
 */
import { appendFile } from 'node:fs/promises';

import manifest from '../packages/dev-tools/package.json';

const { GITHUB_OUTPUT, GITHUB_REPOSITORY, GITHUB_SHA, GH_TOKEN, PUBLISH } = process.env;
const { name, version } = manifest;
const prerelease = /-([a-z]+)/u.exec(version)?.[1];

async function github(path: string, body?: object): Promise<unknown> {
  const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY ?? ''}/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${GH_TOKEN ?? ''}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`GitHub: ${path} ${await response.text()}`);
  return response.json();
}

async function check(): Promise<void> {
  const reasons: string[] = [];
  const { status } = await fetch(`https://registry.npmjs.org/${name}/${version}`);
  if (status === 200) reasons.push(`${name}@${version} はもう npm にある。版を上げる`);
  else if (status !== 404) throw new Error(`npm が ${String(status)} を返した`);
  const runs = await github(
    `actions/workflows/ci.yml/runs?head_sha=${GITHUB_SHA ?? ''}&event=push&status=success&per_page=1`,
  );
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- GitHub の API が決めている形
  const { total_count: passed } = runs as { total_count: number };
  if (passed === 0) reasons.push('この commit の CI がまだ通っていない');

  if (GITHUB_OUTPUT !== undefined) await appendFile(GITHUB_OUTPUT, `version=${version}\n`);
  for (const reason of reasons) console.warn(`::warning::公開できない理由: ${reason}`);
  if (reasons.length > 0 && PUBLISH === 'true') process.exitCode = 1;
}

async function publish(): Promise<void> {
  // dist/ が無くても npm は断らず、コマンドの抜けたものが出てしまう
  if (!(await Bun.file('packages/dev-tools/dist/cli.js').exists()))
    throw new Error('dist/ が無い。先に mise run build');
  // プレリリースは next などの名前で出す。何も付けないと npm が断る
  await Bun.$`npm publish ./packages/dev-tools --access public --tag ${prerelease ?? 'latest'}`;
}

async function release(): Promise<void> {
  await github('releases', {
    tag_name: `v${version}`,
    target_commitish: GITHUB_SHA,
    generate_release_notes: true,
    prerelease: prerelease !== undefined,
  });
}

const steps: Record<string, () => Promise<void>> = { check, publish, release };
const step = steps[process.argv[2] ?? ''];
if (step === undefined)
  throw new Error(`使い方: bun scripts/release.ts ${Object.keys(steps).join(' | ')}`);
await step();
