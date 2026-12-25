/** src/retry.ts: 時間切れのとき、コマンドが起こしたものを全部止めてから次に進む */
import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { retry } from '../src/retry';
import { project } from './project';

const said = { err: '' };
beforeEach(() => {
  said.err = '';
  spyOn(console, 'error').mockImplementation((line: string) => {
    said.err += `${line}\n`;
  });
});
afterEach(() => {
  mock.restore();
});

const run = async (...args: string[]): Promise<{ code: number; err: string }> => {
  const code = await retry(args);
  return { code, err: said.err };
};

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('通れば何も言わず、落ちた回は終わり方を言う', async () => {
  expect(await run('5', '2', 'bun', '-e', '')).toEqual({ code: 0, err: '' });
  const failed = await run('5', '2', 'bun', '-e', 'process.exit(3)');
  expect(failed.code).toBe(1);
  expect(failed.err).toContain('attempt 1 of 2 failed (exit code 3)');
  expect(failed.err).toContain('attempt 2 of 2 failed (exit code 3)');
});

// Windows には、止める相手を探す ps が無い
test.skipIf(process.platform === 'win32')(
  'コマンドが別のグループで起こしたものも、次の回の前に止める',
  async () => {
    const dir = await project({});
    const pids = join(dir, 'pids');
    // As apt-get under sudo: started by the command, and out of the reach of its process group
    const command = join(dir, 'command.ts');
    await Bun.write(
      command,
      `import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
const child = spawn('sleep', ['300'], { detached: true, stdio: 'ignore' });
appendFileSync(${JSON.stringify(pids)}, String(child.pid) + '\\n');
setTimeout(() => {}, 300_000);
`,
    );
    const { code, err } = await run('1', '2', 'bun', command);
    expect(code).toBe(1);
    expect(err).toContain('attempt 2 of 2 failed (no end after 1 s)');
    const written = await readFile(pids, 'utf8');
    const started = written.trim().split('\n').map(Number);
    expect(started).toHaveLength(2);
    expect(started.filter(isAlive)).toEqual([]);
  },
  // 2 回の時間切れと、止まるのを待つぶん
  30_000,
);

test('2 回目で通れば 0。無いコマンドは落ちたうち、足りない指定は 2', async () => {
  const root = await project({});
  const once = `if (!(await Bun.file('${root}/x').exists())) { await Bun.write('${root}/x', ''); process.exit(1); }`;
  const second = await run('5', '3', 'bun', '-e', once);
  expect(second.code).toBe(0);
  expect(second.err).toBe('retry: attempt 1 of 3 failed (exit code 1)\n');
  const missing = await run('5', '1', 'no-such-command');
  expect(missing.err).toContain('exit code 127');
  const wrong = [[], ['5', '1'], ['x', '1', 'bun'], ['5', '0', 'bun']];
  expect(await Promise.all(wrong.map((args) => retry(args)))).toEqual([2, 2, 2, 2]);
});
