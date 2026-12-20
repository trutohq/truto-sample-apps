// A shared story's link preview picture, drawn without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preview } from '../src/lib/og.ts';

test('a story with a work type gets a 1200 by 630 PNG; one without (or with it hidden) gets none', async () => {
  const png = new Uint8Array(await (await preview({ genre: 'The Weekend Warrior', personal: false, year: 2026, closed: { total: 3120 }, tools: ['GitHub'] }))!.arrayBuffer());
  const v = new DataView(png.buffer);
  assert.deepEqual([...png.subarray(1, 4)].map(c => String.fromCharCode(c)).join(''), 'PNG');
  assert.deepEqual([v.getUint32(16), v.getUint32(20)], [1200, 630]);
  assert.equal(await preview({ personal: true, year: 2026 }), null);
  assert.equal(await preview({ genre: 'Not a type', personal: true, year: 2026 }), null);
});
