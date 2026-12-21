import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { brief, routes } from './contracts.ts';
import { AtlasStore } from '../../../../ui-ux-walkthrough/viewer/store.js';

test('minimal brief resolves the advertised scene', () => {
  const cwd = new URL('../../../../ui-ux-walkthrough/', import.meta.url);
  const text = execFileSync('python3', ['scripts/ux.py', ...brief], { cwd, encoding: 'utf8' });
  assert.match(text, /gallery_home|Gallery Home/);
});
for (const [id, hash] of Object.entries(routes)) {
  test(`viewer resolves ${id}`, () => {
    const state = { mode: null, auditSubTab: null };
    AtlasStore.prototype.applyHash.call(state, hash);
    assert.equal(state.mode, ({ issues: 'journeys', diff: 'audit' })[id] ?? id);
    if (id === 'issues') assert.equal(state.journeysSubTab, 'issues');
    if (id === 'diff') assert.equal(state.auditSubTab, 'diff');
  });
}
