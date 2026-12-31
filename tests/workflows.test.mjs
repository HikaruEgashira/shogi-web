import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '..');
const directory = join(repo, '.github/workflows');

test('every workflow job runs on the self-hosted hikae-2vcpu-ubuntu-2404 ARM64 runner', async () => {
  const files = (await readdir(directory)).filter(name => name.endsWith('.yml'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const yaml = await readFile(join(directory, file), 'utf8');
    const runners = [...yaml.matchAll(/^\s*runs-on:\s*(.+)$/gm)].map(match => match[1].trim());
    assert.ok(runners.length > 0, `${file} has no runs-on`);
    for (const runner of runners) {
      assert.equal(runner, 'hikae-2vcpu-ubuntu-2404', `${file}: ${runner}`);
    }
  }
});

test('the browser action downloads Chromium only on a cache miss and never installs the full Playwright dependency set up front', async () => {
  const yaml = await readFile(join(repo, '.github/actions/browser/action.yml'), 'utf8');
  const download = yaml.match(/- name: Download Chromium\n((?: {6}.*\n)+)/)[1];
  assert.match(download, /if: steps\.chromium\.outputs\.cache-hit != 'true'/);
  assert.match(download, /install --no-shell chromium/);
  assert.doesNotMatch(yaml, /--with-deps/);
  assert.match(yaml, /echo "CHROME_BIN=\$chrome" >> "\$GITHUB_ENV"/);
});

test('require-treewitness.sh prints the check run details only when Treewitness did not succeed', async () => {
  const { mkdtemp, writeFile, chmod, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { spawnSync } = await import('node:child_process');
  const bin = await mkdtemp(join(tmpdir(), 'treewitness-'));
  try {
    await writeFile(join(bin, 'gh'), '#!/usr/bin/env bash\nprintf \'%s\' "$GH_RESPONSE"\n');
    await chmod(join(bin, 'gh'), 0o755);
    const sha = 'f1deb1b';
    const run = (id, conclusion) => ({
      id, head_sha: sha, app: { id: 6070083 }, name: 'Treewitness',
      status: 'completed', conclusion, html_url: `https://github.com/o/r/runs/${id}`,
      output: { title: `title ${id}`, summary: `summary ${id}\nsecond line` },
    });
    const script = (...runs) => spawnSync('bash', [join(repo, '.github/scripts/require-treewitness.sh')], {
      encoding: 'utf8',
      env: {
        ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: sha,
        GH_RESPONSE: JSON.stringify({ check_runs: runs }),
      },
    });

    const failed = script(run(1, 'success'), run(2, 'failure'),
      { ...run(3, 'success'), name: 'Treewitness / local-quality' },
      { ...run(4, 'success'), app: { id: 1 } },
      { ...run(5, 'success'), head_sha: 'other' });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Treewitness concluded failure on f1deb1b/);
    assert.match(failed.stderr, /html_url: https:\/\/github\.com\/o\/r\/runs\/2/);
    assert.match(failed.stderr, /output\.title: title 2/);
    assert.match(failed.stderr, /output\.summary:\nsummary 2\nsecond line/);

    const passed = script(run(2, 'failure'), run(3, 'success'));
    assert.equal(passed.status, 0);
    assert.equal(passed.stdout + passed.stderr, '');
  } finally {
    await rm(bin, { recursive: true });
  }
});

test('no run both restores Emscripten objects of another key and saves them under its own key', async () => {
  const yaml = await readFile(join(directory, 'release.yml'), 'utf8');
  const steps = yaml.split(/\n(?= {6}- )/).filter(step => /uses: actions\/cache/.test(step));
  // actions/cache saves at the end of the job, so a prefix restore there stores the older cache again.
  for (const step of steps) {
    if (/restore-keys:/.test(step)) assert.match(step, /uses: actions\/cache\/restore@/);
  }
  const restores = steps.filter(step => /uses: actions\/cache\/restore@/.test(step) && /path: \.cache\/ccache\n/.test(step));
  const saves = steps.filter(step => /uses: actions\/cache\/save@/.test(step) && /path: \.cache\/ccache\n/.test(step));
  assert.equal(restores.length, 2);
  assert.equal(saves.length, 2);
  const building = "if: steps.engine.outputs.cache-hit != 'true' && steps.fetch.outcome != 'success'";
  for (const step of restores) assert.ok(step.includes(`${building} && github.event_name != 'push'\n`), step);
  for (const step of saves) assert.ok(step.includes(`${building} && github.event_name == 'push'\n`), step);
});
