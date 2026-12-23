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

  // the picture is one emoji; words, digits or a second emoji are left out
  await W.patch(store, wrapped_id, { extra: ['🏃‍♀️', '🇮🇳🚀', '<b>', '7', undefined].map(emoji => ({ ...card, emoji })) });
  assert.deepEqual((await W.load(store, wrapped_id)).extra.map(c => c.emoji), ['🏃‍♀️', '🇮🇳', undefined, undefined, undefined]);

  const list = { layout: 'list', label: 'Models you used', rows: [{ name: 'Opus', value: '61%' }, { name: 'Sonnet', value: '39%' }] };
  const ok = await call(store, 'set_extra_cards', { wrapped_id, cards: [card, list, { layout: 'line', label: 'Longest session', line: 'Nine hours on one bug.' }] });
  assert.match(ok.next_step, /Added 3 cards/);
  const t = await W.load(store, wrapped_id);
  assert.deepEqual(W.publicCards({ ...t, cards: { genre: 'x' } }).extra.map(c => c.layout), ['number', 'list', 'line']);
  assert.equal(t.extra[1].colour, 'cobalt'); // no colour given: the story's colours in turn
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

// A Slack whose workspace gives the app 15 messages a minute. joined: the app is already in a channel, so connecting can tell.
const slowSlack = (joined: boolean) => ({ ...mockTruto({ year: 2026 }), account: async id => ({ id, integration: id, tenant_id: slowSlack.tenant }),
  list: async (r, id, q) => (r === 'instant-messaging/channels' ? [{ id: 'C1', name: 'general', type: 'channel', remote_data: { is_member: joined } }] : mockTruto({ year: 2026 }).list(r, id, q)),
  join: async () => {}, history: async (_id, { oldest }) => { if (oldest - 1e-6 < 0) throw Object.assign(new Error('Slack: invalid_ts_oldest'), { status: 400 }); return { rows: Array(15).fill({ created_at: '2026-05-01T10:00:00Z', remote_data: {} }), next: 'more' }; } }) as any;
slowSlack.tenant = '';

test('a Slack that is too slow to count is said right after connecting, with a way on', async () => {
  const store = mem(), truto = slowSlack(true);
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'team', tools: ['slack'], timezone: 'UTC' });
  slowSlack.tenant = W.tenant(await W.load(store, wrapped_id));
  assert.equal((await W.addAccount(store, truto, wrapped_id, 'slack')).accounts[0].slow, true);
  const now = await call(store, 'get_wrapped', { wrapped_id });
  assert.match(now.next_step, /^Slack lets Truto's app read only 15 messages a minute.*connect_link/);
  assert.ok(now.connect_link && !now.last_questions);
  await assert.rejects(W.startBuild(store, wrapped_id), /Connect your code or tickets as well/);
  // with GitHub in, no Slack channel is asked for and the build may start
  await W.addAccount(store, truto, wrapped_id, 'github');
  const then = await call(store, 'get_wrapped', { wrapped_id });
  assert.ok(/so the Slack cards are left out/.test(then.next_step) && !then.last_questions.ask.some(q => /channels/.test(q)));
  assert.equal((await W.startBuild(store, wrapped_id)).build.state, 'running');
});

test('a Slack found too slow only by the build: remembered, and another tool clears the error', async () => {
  const store = mem(), truto = slowSlack(false);
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'team', tools: ['slack'], timezone: 'UTC' });
  slowSlack.tenant = W.tenant(await W.load(store, wrapped_id));
  assert.equal((await W.addAccount(store, truto, wrapped_id, 'slack')).accounts[0].slow, undefined); // nothing joined, so nothing asked
  await W.patch(store, wrapped_id, { channels: [{ id: 'C1', name: 'general' }] });
  const t = await W.build(store, truto, await W.startBuild(store, wrapped_id));
  assert.deepEqual([t.build.state, t.accounts[0].slow, t.accounts[0].id], ['error', true, 'slack']);
  assert.match((await call(store, 'get_wrapped', { wrapped_id })).next_step, /^Slack lets.*connect_link/);
  assert.equal((await W.addAccount(store, truto, wrapped_id, 'github')).build, null);
});

test("a team's top reviewer: the assistant says a card is waiting for a name and a yes, never whose it is", async () => {
  const store = mem();
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'team', tools: ['github'], timezone: 'UTC' });
  const t = await W.load(store, wrapped_id), ready = { ...t, build: { state: 'done', counts: {} }, cards: { genre: 'The Night Owl', reviewer: { login: 'octocat', count: 40 } } };
  const step = async (over = {}) => { await store.put(`team:${wrapped_id}`, { ...ready, ...over }); const a = await call(store, 'get_wrapped', { wrapped_id }); assert.ok(!/octocat/.test(JSON.stringify(a))); return a.next_step; };
  assert.match(await step(), /one more card is waiting.*setup_url/);
  assert.ok(!/card is waiting/.test(await step({ consent: true, reviewerName: 'Ann' })));
  assert.ok(!/card is waiting/.test(await step({ hidden: ['reviewer'] })));
  const reading = await step({ resume: { reviewed: [], reviews: [] }, cards: { genre: 'The Night Owl' } });
  assert.ok(/that teammate's yes on setup_url/.test(reading) && !/joins by itself/.test(reading));
});

test('a slow Slack that connects first leaves the other sign-ins alone', async () => {
  const store = mem(), truto = slowSlack(true);
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'team', tools: ['github', 'slack'], timezone: 'UTC' });
  slowSlack.tenant = W.tenant(await W.load(store, wrapped_id));
  await W.addAccount(store, truto, wrapped_id, 'slack');
  const now = await call(store, 'get_wrapped', { wrapped_id });
  assert.ok(/^Slack connected, still waiting for GitHub/.test(now.next_step) && !/go on without/.test(now.next_step), now.next_step);
});

test('a build that starts while Slack is being asked: the new sign-in is refused and removed, not left behind', async () => {
  const store = mem(), gone: string[] = [];
  const { wrapped_id } = await call(store, 'start_wrapped', { kind: 'team', tools: ['github', 'slack'], timezone: 'UTC' });
  slowSlack.tenant = W.tenant(await W.load(store, wrapped_id));
  const truto = { ...slowSlack(true), deleteAccount: async id => { gone.push(id); }, history: async () => { await W.startBuild(store, wrapped_id); return { rows: [] }; } };
  await W.addAccount(store, truto, wrapped_id, 'github');
  await assert.rejects(W.addAccount(store, truto, wrapped_id, 'slack'), { status: 409 });
  assert.deepEqual([gone, (await W.load(store, wrapped_id)).accounts.map(a => a.id)], [['slack'], ['github']]);
});

test("Slack's export is offered on a ready story with a limited Slack, with rules for me or the team and the cards to keep", async () => {
  const store = mem();
  const answer = async (kind: string, slow: boolean, over = {}) => {
    const { wrapped_id } = await call(store, 'start_wrapped', { kind, tools: ['github', 'slack'], timezone: 'UTC' });
    await store.put(`team:${wrapped_id}`, { ...(await W.load(store, wrapped_id)), name: 'Mira', accounts: [{ id: null, slot: 'code', integration: 'github' }, { id: null, slot: 'chat', integration: 'slack', ...(slow && { slow }) }], build: { state: 'done', counts: {} }, cards: { genre: 'The Night Owl' }, ...over });
    return call(store, 'get_wrapped', { wrapped_id });
  };
  const me = await answer('me', true);
  assert.match(me.next_step, /if you can open files and run code.*slack_export\.offer.*if you can't, say in half a line that the Slack cards are left out/);
  assert.ok(/owner or admin/.test(me.slack_export.offer) && /users\.json by the name on the story \(Mira\)/.test(me.slack_export.how) && !/bot_id/.test(me.slack_export.how));
  assert.match(me.slack_export.how, /Open only the folders of channels in channels\.json/); // a full export holds private channels too
  assert.deepEqual(me.slack_export.cards_now, []);
  // a team's rules, and its cards in full: set_extra_cards replaces them all, so a new chat needs more than their labels
  const card = { layout: 'number', colour: 'teal', label: 'Deploys', value: '412', line: 'Most on a Tuesday.' };
  const team = await answer('team', true, { extra: [card] });
  assert.ok(/Leave out those with a bot_id/.test(team.slack_export.how) && !/users\.json by the name/.test(team.slack_export.how));
  assert.deepEqual(team.slack_export.cards_now, [card]);
  // never where Slack could be counted, nor before there is a story
  const fine = await answer('me', false);
  assert.ok(fine.slack_export === undefined && !/slack_export/.test(fine.next_step));
  assert.equal((await answer('me', true, { cards: null, build: null })).slack_export, undefined);
});
