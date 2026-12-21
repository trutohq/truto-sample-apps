// What a blind test of the live MCP found: the link isn't repeated, a refused build changes nothing, and with photos off Claude never hears of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleMcp } from '../src/mcp.ts';
import * as W from '../src/lib/teams.ts';
import { collect } from '../src/lib/collect.ts';
import { mockTruto } from '../src/lib/mock.ts';

const mem = () => { const kv = new Map<string, any>(); return { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, structuredClone(v)); }, delete: async k => { kv.delete(k); } } as any; };
const rpc = (store, method: string, params: any = {}, photos = false) => handleMcp(new Request('https://w.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), { store, truto: {} as any, origin: 'https://w.test', photos, queue: id => W.startBuild(store, id) }).then(r => r.json()).then((j: any) => j.result);
const call = async (store, name: string, args: any) => { const r = await rpc(store, 'tools/call', { name, arguments: args }); return r.isError ? r.content[0].text : JSON.parse(r.content[0].text); };

test('the connect link is given once: later answers say they already have it', async () => {
  const store = mem();
  const first = await call(store, 'start_wrapped', { kind: 'me', tools: ['github', 'slack', 'googlecalendar'], timezone: 'Asia/Kolkata' });
  assert.match(first.next_step, /Give connect_link as one link called "Connect GitHub, Slack and Google Calendar"/);
  const later = await call(store, 'get_wrapped', { wrapped_id: first.wrapped_id });
  assert.ok(!/Give connect_link/.test(later.next_step) && /already have connect_link/.test(later.next_step), later.next_step);
  assert.ok(later.connect_link && later.waited === undefined);
});

test('a build that is refused saves nothing, not even the name', async () => {
  const store = mem();
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'team', tools: ['gitlab', 'linear'], timezone: 'UTC' });
  assert.match(await call(store, 'build_wrapped', { wrapped_id, name: 'Team Falcon' }), /Connect a tool first/);
  assert.notEqual((await W.load(store, wrapped_id)).name, 'Team Falcon');
});

test('with photos off, no tool or parameter mentions photos', async () => {
  const off = (await rpc(mem(), 'tools/list')).tools, on = (await rpc(mem(), 'tools/list', {}, true)).tools;
  const names = (ts: any[]) => ts.map(t => t.name);
  assert.ok(!names(off).includes('draw_teammates') && !names(off).includes('remove_photos'));
  assert.ok(names(on).includes('draw_teammates') && names(on).includes('remove_photos'));
  assert.ok(!/photo/i.test(JSON.stringify(off)), 'a photo is mentioned with photos off');
});

test('the setup page knows which tools were picked in Claude', async () => {
  const store = mem();
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'me', tools: ['gitlab', 'linear', 'outlookcalendar'], timezone: 'UTC' });
  assert.deepEqual(W.view(await W.load(store, wrapped_id)).wants, ['gitlab', 'linear', 'outlookcalendar']);
  // A team's calendar would be one person's meetings shown as the team's.
  assert.match(await call(store, 'start_wrapped', { kind: 'team', tools: ['gitlab', 'outlookcalendar'], timezone: 'UTC' }), /Leave the calendar out/);
});

test('cards of their own: checked, shown in the story, replaced, removed', async () => {
  const store = mem();
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'me', tools: ['github'], timezone: 'UTC' });
  const card = { layout: 'number', colour: 'cobalt', label: 'Tokens with Claude Code', value: '2.4M', line: 'Mostly at 5 am.' };
  // refused: an unknown layout, a number card with no number, six cards, a long value; each changes nothing
  assert.match(await call(store, 'set_extra_cards', { wrapped_id, cards: [{ ...card, layout: 'chart' }] }), /layout/i);
  assert.match(await call(store, 'set_extra_cards', { wrapped_id, cards: [{ ...card, value: '' }] }), /value/);
  assert.ok(typeof await call(store, 'set_extra_cards', { wrapped_id, cards: Array(6).fill(card) }) === 'string');
  assert.ok(typeof await call(store, 'set_extra_cards', { wrapped_id, cards: [{ ...card, value: '1234567890123' }] }) === 'string');
  assert.equal((await W.load(store, wrapped_id)).extra, undefined);
  // a direct save (the setup page's patch) is checked the same way
  await assert.rejects(W.patch(store, wrapped_id, { extra: [{ layout: 'list', label: 'Models', rows: [] }] }), /at least one row/);

  const list = { layout: 'list', label: 'Models you used', rows: [{ name: 'Opus', value: '61%' }, { name: 'Sonnet', value: '39%' }] };
  const ok = await call(store, 'set_extra_cards', { wrapped_id, cards: [card, list, { layout: 'line', label: 'Longest session', line: 'Nine hours on one bug.' }] });
  assert.match(ok.next_step, /Added 3 cards/);
  const t = await W.load(store, wrapped_id);
  assert.deepEqual(W.publicCards({ ...t, cards: { genre: 'x' } }).extra.map(c => c.layout), ['number', 'list', 'line']);
  assert.equal(t.extra[1].colour, 'lime'); // no colour given: the first of the story's colours
  await call(store, 'set_extra_cards', { wrapped_id, cards: [] });
  assert.equal(W.publicCards({ ...(await W.load(store, wrapped_id)), cards: { genre: 'x' } }).extra, undefined);
});

test('"show me what I could add" up front: cards are offered as choices while the story builds, once', async () => {
  const store = mem();
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'me', tools: ['github'], timezone: 'UTC', ai_cards: true });
  const t = await W.load(store, wrapped_id);
  await store.put(`team:${wrapped_id}`, { ...t, accounts: [{ id: 'x', slot: 'code', integration: 'github' }] });
  // the pick goes on the last card, and a wait with nothing left to wait for says so
  const last = await call(store, 'get_wrapped', { wrapped_id, wait: true });
  assert.ok(last.last_questions.ask.some(q => /Which AI cards go in/.test(q)) && /set_extra_cards/.test(last.last_questions.how), JSON.stringify(last.last_questions));
  assert.equal(last.waited, 'no wait: nothing was left to wait for');
  assert.match((await call(store, 'set_extra_cards', { wrapped_id, cards: [{ layout: 'line', label: 'x', line: 'y' }] })).next_step, /call build_wrapped with those answers now/);
  await call(store, 'set_extra_cards', { wrapped_id, cards: [] }); await store.put(`team:${wrapped_id}`, { ...(await W.load(store, wrapped_id)), extra: undefined });
  await store.put(`team:${wrapped_id}`, { ...(await W.load(store, wrapped_id)), build: { state: 'running', counts: {} } });
  assert.match((await call(store, 'get_wrapped', { wrapped_id })).next_step, /^Building.*offer up to three cards as choices.*Add only the ones they pick/);
  const done = await call(store, 'set_extra_cards', { wrapped_id, cards: [] }); // nothing to count: done all the same
  assert.ok(!/First add their AI/.test(done.next_step) && !/First add their AI/.test((await call(store, 'get_wrapped', { wrapped_id })).next_step));
  // a team's story is not one person's AI year
  const team = await call(store, 'start_wrapped', { kind: 'team', tools: ['github'], timezone: 'UTC', ai_cards: true });
  assert.equal((await W.load(store, team.wrapped_id)).ai, undefined);
});

test('a ready story says cards of their own are possible, about anything, until they add some', async () => {
  const store = mem();
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'me', tools: ['github'], timezone: 'UTC' });
  const t = await W.load(store, wrapped_id);
  await store.put(`team:${wrapped_id}`, { ...t, accounts: [{ id: 'x', slot: 'code', integration: 'github' }], build: { state: 'done', counts: {} }, cards: await collect(mockTruto({ year: 2026 }), { year: 2026, tz: 'UTC', kind: 'me', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] }) });
  assert.match((await call(store, 'get_wrapped', { wrapped_id })).next_step, /up to 5 cards of their own about anything.*Do nothing about it unless they ask/);
  const after = await call(store, 'set_extra_cards', { wrapped_id, cards: [{ layout: 'line', label: 'Most played', line: 'Lo-fi beats, 400 hours.' }] });
  assert.ok(!/cards of their own about anything/.test(after.next_step) && /extra_cards/.test(after.next_step));
  assert.deepEqual(after.extra_cards, ['Most played']);
});
