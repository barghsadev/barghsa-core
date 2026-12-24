import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const workflow = readFileSync(
  new URL('../.github/workflows/browser-nightly.yml', import.meta.url),
  'utf8'
);

test('nightly browser shards run directly on the GitHub-hosted runner', () => {
  assert.doesNotMatch(workflow, /^\s*['"]?container['"]?\s*:/m, 'Keep nightly jobs on the runner');
  assert.doesNotMatch(
    workflow,
    /(?:docker|podman)\.sock|\b(?:docker|podman)\s+(?:container\s+)?(?:run|create)\b|--net(?:work)?(?:\s+|=)["']?host\b|--privileged\b|\bDOCKER_HOST\b/i,
    'Keep Docker socket mounts and host networking out of the nightly workflow'
  );
  const nativeCommand =
    '        run: node scripts/run-production-browser.mjs --project "${{ matrix.project }}" --shard "${{ matrix.shard }}/8"';
  assert.ok(workflow.split('\n').includes(nativeCommand), 'Run browser shards directly');
});

test('nightly jobs use hosted runners, read-only tokens and ephemeral checkout credentials', () => {
  assert.match(workflow, /^permissions:\n {2}contents: read$/m);
  assert.doesNotMatch(workflow, /:\s*['"]?write(?:-all)?\b/i);
  const jobs = workflow
    .split('\njobs:\n')[1]
    .split(/^ {2}[\w-]+:\s*$/gm)
    .slice(1);
  assert.equal(jobs.length, 5);
  for (const job of jobs) {
    assert.match(job, /^ {4}runs-on: ubuntu-latest$/m);
    const checkouts = job.split(/^ {6}- uses: actions\/checkout@.*$/gm).slice(1);
    assert.equal(checkouts.length, 1);
    const options = checkouts[0].split(/^ {6}- /m, 1)[0];
    assert.match(options, /^ {8}with:\n {10}persist-credentials: false$/m);
  }
});
