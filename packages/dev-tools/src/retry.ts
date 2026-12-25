/**
 * `dev-tools retry <秒> <回数> <コマンド> [引数...]`: 時間の上限をつけてコマンドを動かし、落ちるか止まるかしたらやり直す。
 * 外から取ってくる CI のステップ（ブラウザーの OS ライブラリーなど）のため。1 つが止まったまま、試験を始める前に
 * ジョブの上限の 15 分を使い切ったことがある。
 */
import { spawn } from 'node:child_process';

/** 止まるよう頼んでから、また、止めてから、終わるのを待つ長さ */
const GRACE_MS = 5000;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** The processes that `root` has started, and theirs (not on Windows, where there is no `ps`). */
async function descendants(root: number): Promise<number[]> {
  const ps = Bun.spawn(['ps', '-eo', 'pid=,ppid='], { stdout: 'pipe', stderr: 'ignore' });
  const stdout = await new Response(ps.stdout).text();
  if ((await ps.exited) !== 0) return [];
  const children = new Map<number, number[]>();
  stdout.split('\n').forEach((line) => {
    const [pid, parent] = line.trim().split(/\s+/u).map(Number);
    if (pid === undefined || parent === undefined || Number.isNaN(pid)) return;
    children.set(parent, [...(children.get(parent) ?? []), pid]);
  });
  const below = (parent: number): number[] => {
    const own = children.get(parent) ?? [];
    return [...own, ...own.flatMap(below)];
  };
  return below(root);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Another user's (root's, under sudo): it is there, only not ours to signal
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/** Sends the signal, through sudo for what belongs to root (apt-get under `sudo`). */
async function signal(pids: readonly number[], name: 'SIGTERM' | 'SIGKILL'): Promise<void> {
  const denied = pids.filter((pid) => {
    try {
      process.kill(pid, name);
      return false;
    } catch (error) {
      return error instanceof Error && 'code' in error && error.code === 'EPERM';
    }
  });
  if (denied.length === 0) return;
  const kill = ['sudo', '-n', 'kill', `-${name.slice(3)}`, ...denied.map(String)];
  await Bun.spawn(kill, { stdout: 'ignore', stderr: 'ignore' }).exited;
}

/**
 * Ends everything the command has started and waits until it is gone. A process group is not enough:
 * `sudo` puts apt-get out of our reach, and one left behind holds the lock of dpkg, so that every
 * later attempt failed at once. Asked to stop first, then made to.
 */
async function end(root: number): Promise<void> {
  const started = [root, ...(await descendants(root))];
  const left = (): number[] => started.filter(isAlive);
  // oxlint-disable-next-line no-restricted-syntax -- 順に: 頼んで、待って、それでも残れば止める
  for (const name of ['SIGTERM', 'SIGKILL'] as const) {
    // oxlint-disable-next-line no-await-in-loop -- 順に: 頼んで、待って、それでも残れば止める
    await signal(left(), name);
    // oxlint-disable-next-line no-await-in-loop, no-restricted-syntax -- 居なくなるまで、間を置いて見る
    for (let waited = 0; left().length > 0 && waited < GRACE_MS; waited += 100) await sleep(100);
  }
}

function attempt(command: readonly string[], limit: number): Promise<number | 'timeout'> {
  const [file = '', ...args] = command;
  const child = spawn(file, args, { stdio: ['ignore', 'inherit', 'inherit'], detached: true });
  let late = false;
  let ended: Promise<void> = Promise.resolve();
  const timer = setTimeout(() => {
    late = true;
    if (child.pid !== undefined) ended = end(child.pid);
  }, limit);
  return new Promise((resolve) => {
    child.on('error', () => {
      clearTimeout(timer);
      resolve(127);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      const finish = async (): Promise<void> => {
        await ended;
        resolve(late ? 'timeout' : (code ?? 1));
      };
      void finish();
    });
  });
}

/** 終了コードを返す（どれかの回で通れば 0、全部だめなら 1、使い方が違えば 2） */
export async function retry([seconds = '', tries = '', ...command]: string[]): Promise<number> {
  const limit = Number(seconds) * 1000;
  const count = Number(tries);
  if (!(limit > 0) || !(count > 0) || command.length === 0) {
    console.error('usage: dev-tools retry <seconds> <tries> <command> [args...]');
    return 2;
  }
  // oxlint-disable-next-line no-restricted-syntax -- 1 回ずつ試し、通ったら抜ける
  for (let i = 1; i <= count; i += 1) {
    // oxlint-disable-next-line no-await-in-loop -- 1 回ずつ順に試す
    const last = await attempt(command, limit);
    if (last === 0) return 0;
    const why = last === 'timeout' ? `no end after ${seconds} s` : `exit code ${String(last)}`;
    console.error(`retry: attempt ${String(i)} of ${tries} failed (${why})`);
  }
  return 1;
}
