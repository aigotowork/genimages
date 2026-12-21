import assert from 'node:assert/strict';
import test from 'node:test';
import { comparisonScope } from './visual-contract.ts';

const scope = { scene: 'home', region: 'hero', viewport: '1440x900', variant: 'zh-light' };
const observed = { frameId: 'F-01', type: 'keyframe', screenshot: 'capture.png', scope };
const baseline = { role: 'baseline', scope, source: { runId: 'R1', artifactId: 'A3' }, decision: 'D1', criteria: ['crop'] };
test('asset selection cannot authorize a fidelity comparison', () => {
  for (const ref of [undefined, { ...baseline, role: 'asset' }, { ...baseline, role: 'inspiration' }, { ...baseline, decision: '' }]) {
    assert.equal(comparisonScope(ref, observed), 'unassessed');
  }
});
test('the same illustration can appear in incomparable contexts', () => {
  for (const field of Object.keys(scope)) {
    assert.equal(comparisonScope(baseline, { ...observed, scope: { ...scope, [field]: 'other' } }), 'out-of-scope');
  }
  assert.equal(comparisonScope(baseline, observed), 'comparable');
});
