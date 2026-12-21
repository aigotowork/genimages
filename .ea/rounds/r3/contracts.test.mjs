import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { brief, initial, next } from './contracts.ts';

const secure = {secure:true, canWrite:true};
test('empty and unsupported contexts never promise clipboard writes', () => {
  assert.equal(initial('', secure), 'empty');
  for (const caps of [{secure:false, canWrite:true}, {secure:true, canWrite:false}]) {
    const action = initial('full trace', caps);
    assert.equal(action, 'select');
    assert.equal(next(action, 'selection-ok'), 'selected');
    assert.equal(next(action, 'selection-failed'), 'manual');
  }
});
test('only a pending write can confirm; rejection permits manual selection', () => {
  const writing = next(initial('command', secure), 'activate');
  assert.equal(next(writing, 'activate'), 'pending');
  assert.equal(next(writing, 'resolved'), 'confirmed');
  assert.equal(next('confirmed', 'reset'), 'copy');
  const fallback = next(writing, 'rejected');
  assert.equal(next(fallback, 'resolved'), 'select');
  assert.equal(next(fallback, 'selection-ok'), 'selected');
});
test('brief hands off to the project opened in Atlas', () => {
  const text = execFileSync('python3', ['scripts/ux.py', ...brief], {
    cwd: new URL('../../../../ui-ux-walkthrough/', import.meta.url), encoding:'utf8',
  });
  assert.match(text, /examples\/minimal\/\.pm\/experiments\//);
});
