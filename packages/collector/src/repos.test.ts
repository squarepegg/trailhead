import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browsableUrl } from './repos.ts';

test('turns common remote shapes into the same https URL', () => {
  for (const remote of [
    'git@github.com:squarepegg/trailhead.git',
    'https://github.com/squarepegg/trailhead.git',
    'https://github.com/squarepegg/trailhead/',
    'ssh://git@github.com/squarepegg/trailhead.git',
    'git://github.com/squarepegg/trailhead',
  ]) {
    assert.equal(browsableUrl(remote), 'https://github.com/squarepegg/trailhead', remote);
  }
});

test('never leaks credentials or ports into the URL', () => {
  assert.equal(browsableUrl('https://me:ghp_secret@github.com/o/r.git'), 'https://github.com/o/r');
  assert.equal(browsableUrl('ssh://git@host.example:2222/o/r.git'), 'https://host.example/o/r');
});

test('has no URL for local paths and junk', () => {
  for (const remote of ['', '/Users/me/other-clone', '../sibling', 'file:///tmp/repo.git']) {
    assert.equal(browsableUrl(remote), '', remote);
  }
});
