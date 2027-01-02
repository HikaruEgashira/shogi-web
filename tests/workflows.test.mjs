import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '..');
const directory = join(repo, '.github/workflows');

test('every workflow job runs on the GitHub-hosted ubuntu-24.04 runner', async () => {
  const files = (await readdir(directory)).filter(name => name.endsWith('.yml'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const yaml = await readFile(join(directory, file), 'utf8');
    const runners = [...yaml.matchAll(/^\s*runs-on:\s*(.+)$/gm)].map(match => match[1].trim());
    assert.ok(runners.length > 0, `${file} has no runs-on`);
    for (const runner of runners) {
      assert.equal(runner, 'ubuntu-24.04', `${file}: ${runner}`);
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

test('no run both restores Emscripten objects of another key and saves them under its own key', async () => {
  const yaml = await readFile(join(directory, 'release.yml'), 'utf8');
  const steps = yaml.split(/\n(?= {6}- )/).filter(step => /uses: actions\/cache/.test(step));
  // actions/cache saves at the end of the job, so a prefix restore there stores the older cache again.
  for (const step of steps) {
    if (/restore-keys:/.test(step)) assert.match(step, /uses: actions\/cache\/restore@/);
  }
  const restores = steps.filter(step => /uses: actions\/cache\/restore@/.test(step) && /path: \.cache\/ccache\n/.test(step));
  const saves = steps.filter(step => /uses: actions\/cache\/save@/.test(step) && /path: \.cache\/ccache\n/.test(step));
  assert.equal(restores.length, 1);
  assert.equal(saves.length, 1);
  const building = "if: steps.engine.outputs.cache-hit != 'true'";
  for (const step of restores) assert.ok(step.includes(`${building} && github.event_name != 'push'\n`), step);
  for (const step of saves) assert.ok(step.includes(`${building} && github.event_name == 'push'\n`), step);
});
