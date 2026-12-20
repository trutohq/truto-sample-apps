import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trutoClient } from '../src/lib/truto.ts';

test('list pages through next_cursor, sends bracket params and the bearer token', async () => {
  const urls = [];
  const fake = async (url, opt) => {
    urls.push(url);
    assert.equal(opt.headers.authorization, 'Bearer tok');
    const page = new URL(url).searchParams.get('next_cursor');
    return new Response(JSON.stringify(page ? { result: [{ id: 2 }] } : { result: [{ id: 1 }], next_cursor: 'c2' }));
  };
  const rows = await trutoClient('tok', fake).list('instant-messaging/messages', 'acc', { channel: { id: 'C1', type: 'channel' } });
  assert.deepEqual(rows.map(r => r.id), [1, 2]);
  assert.match(urls[0], /channel%5Bid%5D=C1&channel%5Btype%5D=channel&integrated_account_id=acc&limit=100$/);
  assert.match(urls[1], /next_cursor=c2/);
});

test('errors carry the status and do not leak the token', async () => {
  const fake = async () => new Response('nope', { status: 401 });
  await assert.rejects(trutoClient('secret-tok', fake).account('x'), e => e.status === 401 && !e.message.includes('secret-tok'));
});

// A fetch that never answers until its timeout fires. The interval keeps Node alive: timeout signals alone don't.
const hang = signal => new Promise((_, no) => { const k = setInterval(() => {}, 5); signal.addEventListener('abort', () => { clearInterval(k); no(signal.reason); }); });

test('a read that never answers is sent again', async () => {
  let calls = 0;
  const fake = (_, opt) => (++calls === 1 ? hang(opt.signal) : Promise.resolve(new Response('{"id":"x"}')));
  assert.deepEqual(await trutoClient('tok', fake, 20).account('x'), { id: 'x' });
  assert.equal(calls, 2);
});

test('a read gives up after three tries, and a delete is never repeated', async () => {
  let calls = 0;
  const t = trutoClient('tok', (_, opt) => { calls++; return hang(opt.signal); }, 20);
  await assert.rejects(t.account('x')); assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(t.deleteAccount('x')); assert.equal(calls, 1);
});

test('no token, no client', () => assert.throws(() => trutoClient('')));
