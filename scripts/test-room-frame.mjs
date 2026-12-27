import assert from 'node:assert/strict';
import {test} from 'node:test';
import {frameTone} from '../public/room/frame-tone.js';
const sample=(r,g,b)=>new Uint8ClampedArray(Array(40).fill([r,g,b,255]).flat());
test('投屏只根据本地可见像素反馈，不编造画面',()=>{
  assert.equal(frameTone(null),null);
  assert.equal(frameTone(sample(0,0,0)),null);
  assert.equal(frameTone(sample(245,241,233)).key,'bright');
  assert.equal(frameTone(sample(205,146,71)).key,'warm');
  assert.equal(frameTone(sample(71,133,201)).key,'cool');
  assert.equal(frameTone(sample(75,75,75)).key,'soft');
  assert.deepEqual(frameTone(sample(75,75,75)),frameTone(sample(75,75,75)));
});
