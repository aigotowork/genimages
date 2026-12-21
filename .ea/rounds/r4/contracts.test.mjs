import test from 'node:test';
import assert from 'node:assert/strict';
import {destination, evidence, replay, revealed} from './contracts.ts';

for (const tab of ['example','cli','skill']) test(`navigation from ${tab}`, () => {
  const source = new URL(`https://example.org/zh/?atlas=diff&qs=${tab}#atlas`);
  const target = destination(source, tab, 'launch-atlas');
  assert.equal(target.url.href, 'https://example.org/zh/?atlas=diff&qs=example#quickstart');
  assert.equal(target.tab, 'example');
  assert.equal(destination(source, tab, 'section').url.searchParams.get('qs'), tab);
  assert.equal(source.hash, '#atlas');
});

const issue = {id:'F-03', scene:'item_detail.meta_panel', image:'screens/f03-meta-panel.png', viewport:'1440x900', problem:true};
test('evidence must be shared, served and decoded at the recorded size', () => {
  const previews = new Map([[issue.scene, issue.image]]);
  const image = {status:200, decoded:true, width:1440, height:900};
  assert.ok(evidence(issue, previews, image));
  assert.ok(!evidence(issue, new Map(), image));
  for (const bad of [undefined,{...image,status:404},{...image,decoded:false},{...image,width:390}])
    assert.ok(!evidence(issue, previews, bad));
});
test('filter retains only visible selections and handles empty lists', () => {
  const first = {...issue, id:'F-01', problem:false};
  assert.equal(replay([first,issue],true,first.id).selected,issue);
  assert.equal(replay([first,issue],false,issue.id).selected,issue);
  assert.equal(replay([first],true,first.id).selected,null);
});
test('only reveal on reaching the collision', () => {
  assert.deepEqual([0,1,49,50,100].map(n => revealed(n,50)),[false,false,false,true,true]);
});
