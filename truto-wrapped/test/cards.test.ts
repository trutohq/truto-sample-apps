import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, localParts } from '../src/lib/aggregate.ts';
import { collect } from '../src/lib/collect.ts';
import { buildUrl, TRUTO } from '../src/lib/links.ts';
import { mockTruto } from '../src/lib/mock.ts';

function mem() {
  const m = new Map();
  return { m, store: { get: async k => structuredClone(m.get(k) ?? null), put: async (k, v) => void m.set(k, structuredClone(v)), delete: async k => void m.delete(k) } };
}

test('localParts uses the team time zone', () => {
  // 2026-03-06 is a Friday; 13:00 UTC is 18:30 in Kolkata.
  assert.deepEqual(localParts('2026-03-06T13:00:00Z', 'Asia/Kolkata'), { day: 4, hour: 18 });
  assert.deepEqual(localParts('2026-03-06T13:00:00Z', 'UTC'), { day: 4, hour: 13 });
});

test('closed, friday, longest PR and reviewer', () => {
  const r = aggregate({ year: 2026, tz: 'UTC',
    prs: [
      { number: 1, created_at: '2026-01-05T10:00:00Z', merged_at: '2026-03-06T19:00:00Z' }, // Friday 19:00, 60 days
      { number: 2, created_at: '2026-02-01T10:00:00Z', merged_at: '2026-02-02T10:00:00Z' },
      { number: 3, created_at: '2025-12-01T10:00:00Z', merged_at: null },
      { number: 4, created_at: '2025-06-01T10:00:00Z', merged_at: '2025-07-01T10:00:00Z' }, // last year: ignored
    ],
    tickets: [{ created_at: '2026-03-06T09:00:00Z', completed_at: '2026-03-06T10:00:00Z' }, { created_at: '2026-04-01T09:00:00Z', completed_at: null }],
    reviews: [
      { author: { username: 'nitan' }, submitted_at: '2026-02-01T11:00:00Z' }, { author: { username: 'nitan' }, submitted_at: '2026-02-02T11:00:00Z' },
      { author: { username: 'uday' }, submitted_at: '2026-02-03T11:00:00Z' }, { author: { username: 'dependabot[bot]' }, submitted_at: '2026-02-03T11:00:00Z' },
      { author: { username: 'dependabot[bot]' }, submitted_at: '2026-02-04T11:00:00Z' }, { author: { username: 'dependabot[bot]' }, submitted_at: '2026-02-05T11:00:00Z' },
    ] });
  assert.equal(r.closed.total, 3);
  assert.equal(r.closed.prs, 2);
  assert.equal(r.closed.tickets, 1);
  assert.deepEqual(r.friday, { pct: 50, late: 1 }); // two Friday closes, one after 18:00
  assert.equal(r.longestPr.number, 1);
  assert.equal(r.longestPr.days, 60);
  assert.deepEqual(r.reviewer, { login: 'nitan', count: 2 }); // bots don't win
  assert.equal(r.peak, undefined); // under 20 timestamps: no heatmap
});

test('slack channels and reactions, never text', () => {
  const r = aggregate({ year: 2026, tz: 'UTC', channelNames: { C1: '#alerts', C2: '#random' },
    messages: [
      { created_at: '2026-05-01T10:00:00Z', channel: { id: 'C1' }, remote_data: { reactions: [{ name: 'pray', count: 3 }, { name: 'fire', count: 1 }] } },
      { created_at: '2026-05-01T10:00:00Z', channel: { id: 'C1' }, remote_data: { reactions: [{ name: 'thumbsup::skin-tone-4', count: 2 }] } },
      { created_at: '2026-05-01T10:00:00Z', channel: { id: 'C2' } },
      { created_at: '2025-05-01T10:00:00Z', channel: { id: 'C2' } },
    ] });
  assert.deepEqual(r.channels, [['#alerts', 2], ['#random', 1]]);
  assert.deepEqual(r.reactions, [['🙏', 3], ['👍', 2], ['🔥', 1]]);
});

test('meetings: solo blocks, cancellations and duplicates are skipped', () => {
  const ev = (s, mins, extra = {}) => ({ id: s + mins, start_time: s, end_time: new Date(+new Date(s) + mins * 6e4).toISOString(), attendees: [1, 1], ...extra });
  const r = aggregate({ year: 2026, tz: 'UTC', personal: true, events: [
    ev('2026-01-05T10:00:00Z', 30), ev('2026-01-05T11:00:00Z', 90),
    ev('2026-01-05T13:00:00Z', 60, { attendees: [1] }), ev('2026-01-05T14:00:00Z', 60, { status: 'cancelled' }),
    ev('2026-01-06T10:00:00Z', 30, { identifiers: { ical_uid: 'x' } }), ev('2026-01-06T10:00:00Z', 30, { id: 'other', identifiers: { ical_uid: 'x' } }),
  ] });
  assert.deepEqual(r.meetings, { hours: 3, quick: 2, count: 3 });
});

test('meetings that add up to under half an hour make no card', () => {
  const r = aggregate({ year: 2026, tz: 'UTC', events: [{ id: 'a', start_time: '2026-01-05T10:00:00Z', end_time: '2026-01-05T10:15:00Z', attendees: [1, 1] }] });
  assert.equal(r.meetings, undefined);
});

test('peak hour and genre', () => {
  const stamps = Array.from({ length: 30 }, (_, i) => ({ created_at: `2026-03-${String(3 + (i % 2) * 7).padStart(2, '0')}T23:${String(i).padStart(2, '0')}:00Z`, channel: { id: 'C' } }));
  const r = aggregate({ year: 2026, tz: 'UTC', messages: stamps });
  assert.equal(r.peak.day, 1); // 2026-03-03 and 03-10 are Tuesdays
  assert.equal(r.peak.hour, 23);
  assert.equal(r.peak.grid[1][23], 1);
  assert.equal(r.genre, 'The Night Owl');
});

test('empty input gives no cards', () => {
  const r = aggregate({ year: 2026, tz: 'UTC' });
  assert.deepEqual(Object.keys(r).filter(k => r[k]), ['year']);
});

test('collect runs end to end against the mock and keeps no raw text', async () => {
  const team = { year: 2026, tz: 'Asia/Kolkata', channels: [{ id: 'C1', name: 'truto-alerts' }, { id: 'C2', name: 'random' }],
    accounts: [{ id: 'a', slot: 'code', integration: 'github' }, { id: 'b', slot: 'tickets', integration: 'jira' }, { id: 'c', slot: 'chat', integration: 'slack' }, { id: 'd', slot: 'calendar', integration: 'googlecalendar' }] };
  const seen = {};
  const r = await collect(mockTruto({ year: 2026 }), team, (k, n) => { seen[k] = n; });
  for (const k of ['closed', 'peak', 'longestPr', 'reviewer', 'reactions', 'channels', 'genre']) assert.ok(r[k], `missing ${k}`);
  assert.equal(r.meetings, undefined, "a team gets no calendar card: it would be one person's meetings");
  assert.equal(r.channels[0][0], '#truto-alerts');
  assert.ok(seen['Pull requests'] > 0 && seen['Slack messages'] > 0);
  assert.ok(!JSON.stringify(r).includes('body'));
});

test('personal mode keeps only the connected person, and names nobody else', async () => {
  const accounts = [{ id: 'a', slot: 'code', integration: 'github' }, { id: 'b', slot: 'tickets', integration: 'jira' }, { id: 'c', slot: 'chat', integration: 'slack' }];
  const base = { year: 2026, tz: 'Asia/Kolkata', channels: [{ id: 'C1', name: 'truto-alerts' }], accounts };
  const team = await collect(mockTruto({ year: 2026 }), base);
  const me = await collect(mockTruto({ year: 2026 }), { ...base, kind: 'me' });
  assert.ok(me.closed.total > 0 && me.closed.total < team.closed.total / 5, `${me.closed.total} of ${team.closed.total}`);
  assert.ok(me.closed.prs > 0 && me.closed.tickets > 0);
  assert.deepEqual(Object.keys(me.reviewer).sort(), ['count', 'self']);
  assert.ok(me.reviewer.count > 0 && me.reviewer.count < team.reviewer.count * 2);
  assert.ok(!JSON.stringify(me).includes('login'));
});

test('personal mode stops when Truto cannot say who you are', async () => {
  const t = mockTruto({ year: 2026 }), list = t.list;
  t.list = (r, ...a) => (r === 'user-directory/me' ? [] : list(r, ...a));
  await assert.rejects(collect(t, { year: 2026, tz: 'UTC', kind: 'me', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] }), /who you are/);
});

test('channel picker allows only ordinary public channels', async () => {
  const { isPublic } = await import('../src/lib/collect.ts');
  const ok = [{ type: 'channel' }, { type: 'channel', remote_data: { is_private: false } }];
  const no = [{ type: 'private_channel' }, { type: 'dm' }, { type: 'group_dm' }, { type: 'shared_channel' }, {},
    { type: 'channel', status: 'archived' }, { type: 'channel', remote_data: { is_private: true } }, { type: 'channel', remote_data: { is_ext_shared: true } }];
  assert.deepEqual(ok.map(isPublic), [true, true]);
  assert.deepEqual(no.map(isPublic), no.map(() => false));
});

test("a team's closed count leaves out bots' PRs, and a reviewer counts once per PR", async () => {
  const t = mockTruto({ year: 2026 }), list = t.list;
  const pr = (n, who) => ({ id: 'p' + n, number: n, created_at: '2026-03-02T10:00:00Z', merged_at: '2026-03-03T10:00:00Z', author: { username: who } });
  t.list = (r, ...a) => r === 'ci-cd/pull-requests' ? Promise.resolve([pr(1, 'alice'), pr(2, 'dependabot[bot]'), pr(3, 'renovate[bot]')])
    : r === 'ci-cd/reviews' ? Promise.resolve([1, 2, 3].map(h => ({ author: { username: 'bob' }, submitted_at: `2026-03-02T1${h}:00:00Z` }))) : list(r, ...a);
  const r = await collect(t, { year: 2026, tz: 'UTC', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] });
  // The mock has 3 repos, each answering the same 3 PRs: alice's counts in each, the bots' in none; bob reviewed each PR once, not three times.
  assert.equal(r.closed.prs, 3);
  assert.deepEqual(r.reviewer, { login: 'bob', count: 3 * 3 });
});

test('a GitHub rate limit on reviews does not fail the build', async () => {
  const t = mockTruto({ year: 2026 }), list = t.list;
  let calls = 0;
  t.list = (r, ...a) => {
    if (r !== 'ci-cd/reviews') return list(r, ...a);
    if (++calls > 5) return Promise.reject(Object.assign(new Error('rate limited'), { status: 403 }));
    return list(r, ...a);
  };
  const r = await collect(t, { year: 2026, tz: 'UTC', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] });
  assert.ok(r.closed.prs > 0);
  assert.ok(calls < 20, `kept calling after the 403: ${calls}`);
});

test("reviews an organization's SAML sign-in blocks are skipped, not retried an hour later", async () => {
  const t = mockTruto({ year: 2026 }), list = t.list, resume: any = {};
  let calls = 0;
  t.list = (r, ...a) => (r === 'ci-cd/reviews' ? (calls++, Promise.reject(Object.assign(new Error('saml'), { status: 403, saml: true }))) : list(r, ...a));
  await collect(t, { year: 2026, tz: 'UTC', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] }, undefined, resume);
  assert.ok(calls > 5, 'stopped at the first refusal');
  assert.ok(!resume.partial);
});

test('a refusal from a tool other than GitHub names that tool, and an old 0 h meetings card is gone', async () => {
  const W = await import('../src/lib/teams.ts'), m = new Map();
  const store = { get: async k => structuredClone(m.get(k) ?? null), put: async (k, v) => void m.set(k, structuredClone(v)), delete: async k => void m.delete(k) };
  const t = await W.create(store, { kind: 'team', name: 'A', tz: 'UTC' });
  t.accounts = [{ id: 'x', integration: 'slack', slot: 'chat' }]; t.channels = slackTeam.channels;
  await store.put(`team:${t.id}`, { ...t, cards: { meetings: { hours: 0, quick: 1, count: 1 } }, build: { state: 'running', started: new Date().toISOString(), counts: {} } });
  assert.equal((await W.load(store, t.id)).cards.meetings, undefined);
  const refuse = mockTruto(); refuse.list = async () => { throw Object.assign(new Error('no'), { status: 403 }); };
  await W.build(store, refuse, await W.load(store, t.id));
  assert.match((await W.load(store, t.id)).build!.error!, /^Slack refused access/);
});

test('one PR whose reviews keep failing with a 500 is skipped, and the build goes on', async () => {
  const team = { year: 2026, tz: 'UTC', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] };
  const t = mockTruto({ year: 2026 }), list = t.list;
  let calls = 0;
  t.list = (r, ...a) => r === 'ci-cd/reviews' && ++calls === 3 ? Promise.reject(Object.assign(new Error('Internal error'), { status: 500 })) : list(r, ...a);
  const resume = {}, c = await collect(t, team, undefined, resume);
  assert.ok(c && calls > 3 && resume.reviews.length > 0 && resume.partial === true);
});

test('a retry after a rate limit reads only the reviews it missed', async () => {
  const team = { year: 2026, tz: 'UTC', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] };
  const t = mockTruto({ year: 2026 }), list = t.list;
  let calls = 0, limited = true;
  t.list = (r, ...a) => {
    if (r !== 'ci-cd/reviews') return list(r, ...a);
    calls++;
    if (limited && calls > 50) return Promise.reject(Object.assign(new Error('rate limited'), { status: 403 }));
    return list(r, ...a);
  };
  const resume = {};
  await collect(t, team, undefined, resume);
  assert.equal(resume.partial, true);
  const firstDone = resume.reviewed.length;
  assert.ok(firstDone > 0 && firstDone <= 50);
  limited = false; calls = 0;
  const full = await collect(mockTruto({ year: 2026 }), team);
  const again = {}; Object.assign(again, { reviewed: resume.reviewed, reviews: resume.reviews });
  const r = await collect(t, team, undefined, again);
  assert.equal(again.partial, false);
  assert.equal(calls, again.reviewed.length - firstDone, 'only the missing PRs were read');
  assert.deepEqual(r.reviewer, full.reviewer, 'same reviewer card as one uninterrupted build');
});

test('personal mode finds PRs and reviews through date-scoped GitHub search', async () => {
  const t = mockTruto({ year: 2026 }), list = t.list, qs = [], reviewCalls = [];
  t.list = (r, id, q, ...a) => {
    if (r === 'ci-cd/repos') throw new Error('should not walk repos when search works');
    if (r === 'ci-cd/reviews') reviewCalls.push(`${q.owner}/${q.repo}#${q.pull_request.number}:${q.pull_request.id}`);
    return list(r, id, q, ...a);
  };
  t.search = async (res, id, q) => {
    qs.push(q);
    if (q.includes('reviewed-by:')) return [{ number: 7, repository_url: 'https://api.github.com/repos/trutohq/truto' }];
    return [{ html_url: 'u1', number: 1, created_at: '2026-03-02T10:00:00Z', pull_request: { merged_at: '2026-03-03T10:00:00Z' } },
      { html_url: 'u2', number: 2, created_at: '2026-04-01T10:00:00Z', pull_request: { merged_at: null } }];
  };
  const r = await collect(t, { year: 2026, tz: 'UTC', kind: 'me', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] });
  assert.ok(qs.every(q => q.includes('author:nitan') || q.includes('reviewed-by:nitan')));
  assert.ok(qs.some(q => q.includes('created:2026-01-01..2026-12-31')) && qs.some(q => q.includes('merged:2026-01-01..2026-12-31')));
  assert.deepEqual(reviewCalls, ['trutohq/truto#7:7']);
  assert.equal(r.closed.prs, 1); // u1/u2 came back from both queries but count once
});

test('a year past GitHub search\'s 1,000 cap is searched month by month', async () => {
  const t = mockTruto({ year: 2026 }), qs = [];
  const pr = (n, m) => ({ html_url: `u${n}`, number: n, created_at: `2026-${String(m).padStart(2, '0')}-02T10:00:00Z`, pull_request: { merged_at: null } });
  t.search = async (res, id, q) => {
    qs.push(q);
    if (!q.includes('created:') || q.includes('is:public')) return [];
    if (q.includes('2026-01-01..2026-12-31')) return Array.from({ length: 1000 }, (_, i) => pr(i, 1)); // capped
    const m = Number(q.match(/created:2026-(\d\d)-01/)[1]);
    return Array.from({ length: 100 }, (_, i) => pr(m * 1000 + i, m));
  };
  let prs = 0;
  await collect(t, { year: 2026, tz: 'UTC', kind: 'me', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] }, (k, n) => { if (k === 'Pull requests') prs = n; });
  assert.ok(qs.includes('is:pr author:nitan created:2026-12-01..2026-12-31') && qs.includes('is:pr author:nitan created:2026-02-01..2026-02-28'));
  assert.equal(prs, 1200); // 100 a month, not the 1,000 the capped search gave
  assert.ok(qs.some(q => q.includes('reviewed-by:nitan') && q.includes('updated:>=2026-01-01')));
});

test('a month still at the 1,000 cap makes the closed count "at least"', async () => {
  const t = mockTruto({ year: 2026 });
  const pr = (n, m) => ({ html_url: `u${n}`, number: n, created_at: `2026-${String(m).padStart(2, '0')}-02T10:00:00Z`, pull_request: { merged_at: `2026-${String(m).padStart(2, '0')}-03T10:00:00Z` } });
  const run = cap => { t.search = async (res, id, q) => {
    if (q.includes('is:public') || q.includes('reviewed-by')) return [];
    if (q.includes('2026-01-01..2026-12-31')) return Array.from({ length: 1000 }, (_, i) => pr(i, 1));
    const m = Number(q.match(/:2026-(\d\d)-01/)[1]);
    return Array.from({ length: m === 3 && cap ? 1000 : 10 }, (_, i) => pr(m * 10000 + i, m));
  }; return collect(t, { year: 2026, tz: 'UTC', kind: 'me', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] }); };
  assert.equal((await run(true)).closed.more, true);
  assert.equal((await run(false)).closed.more, undefined);
});

test('recordings drop message text, titles and bodies', async () => {
  const { strip } = await import('../src/lib/replay.ts');
  assert.deepEqual(strip([{ id: 1, text: 'secret', title: 't', remote_data: { body: 'b', reactions: [{ name: 'fire', count: 2 }] } }]),
    [{ id: 1, remote_data: { reactions: [{ name: 'fire', count: 2 }] } }]);
});

test('a recorded build can be played back without Truto', async () => {
  const { recorder, replayer } = await import('../src/lib/replay.ts'), m = new Map();
  const store = { get: async k => m.get(k) ?? null, put: async (k, v) => void m.set(k, structuredClone(v)) };
  const mock = mockTruto({ year: 2026 }), q = { channel: { id: 'C1' } };
  const live = await recorder(mock, store).list('instant-messaging/messages', 'a', q);
  assert.deepEqual(await replayer(mock, store).list('instant-messaging/messages', 'b', q), live);
  await assert.rejects(replayer(mock, store).list('ci-cd/repos', 'b'), { status: 404 });
});

test('every standard Slack emoji is a character, and skin tones and aliases are one reaction', () => {
  const msg = (...reactions) => ({ created_at: '2026-05-01T10:00:00Z', channel: { id: 'C' }, remote_data: { reactions } });
  const r = aggregate({ year: 2026, tz: 'UTC', messages: [msg({ name: '+1', count: 1 }, { name: 'thumbsup::skin-tone-3', count: 2 }, { name: 'exploding_head', count: 2 }, { name: 'bethal', count: 1 })] });
  assert.deepEqual(r.reactions, [['👍', 3], ['🤯', 2], [':bethal:', 1]]);
});

const slackTeam = { year: 2026, tz: 'UTC', kind: 'me', usePhoto: true, channels: [{ id: 'C1', name: 'a' }], accounts: [{ id: 's', slot: 'chat', integration: 'slack' }] };
const slack = extra => ({ ...mockTruto({ year: 2026 }), list: async r => r === 'user-directory/me' ? [{ id: 'U1', remote_data: { profile: { is_custom_image: true, image_192: 'https://avatars.slack-edge.com/me.jpg' } } }]
  : r === 'instant-messaging/channels' ? [{ id: 'C1', name: 'a', type: 'channel' }]
  : [{ created_at: '2026-05-01T10:00:00Z', author: { id: 'U1' }, channel: { id: 'C1' }, remote_data: { reactions: [{ name: 'bethal', count: 3 }] } }], ...extra });

test('custom emoji become pictures, an unreadable photo is skipped; without permission the name stays', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('img', { headers: { 'content-type': 'image/png' } }));
  const r = await collect(slack({ emoji: async () => ({ bethal: 'alias:party', party: 'https://emoji.slack-edge.com/T/party/1.gif' }) }), slackTeam);
  assert.deepEqual(r.reactions, [[':bethal:', 3, 'data:image/png;base64,aW1n']]);
  assert.equal(r.avatar, undefined); // not a real picture: no portrait, and no failed build
  const no = await collect(slack({ emoji: async () => { throw new Error('missing_scope'); } }), slackTeam);
  assert.deepEqual(no.reactions, [[':bethal:', 3]]);
});

test("the person's own photo comes from Slack, or from GitHub without it, and only when wanted", async t => {
  const png = await portrait('png'), asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async u => { asked.push(String(u)); return new Response(png, { headers: { 'content-type': 'image/png' } }); });
  const hub = { ...mockTruto({ year: 2026 }), search: async () => [], list: async (r, id) => r === 'user-directory/me' && id === 'g' ? [{ id: 1, username: 'ann', remote_data: { avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' } }] : slack({}).list(r) };
  const git = { id: 'g', slot: 'code', integration: 'github' }, team = { ...slackTeam, channels: [], accounts: [git] };
  assert.match((await collect(hub, team)).avatar, /^data:image\/png/);
  assert.deepEqual(asked, ['https://avatars.githubusercontent.com/u/1?v=4&s=200']);
  assert.equal((await collect(hub, { ...team, usePhoto: false })).avatar, undefined);
  t.mock.method(globalThis, 'fetch', async u => new Response(png, String(u).includes('github') ? { headers: { 'content-type': 'image/png' } } : { status: 404 }));
  assert.match((await collect(hub, { ...team, accounts: [git, slackTeam.accounts[0]] })).avatar, /^data:image\/png/); // Slack's can't be read: GitHub's is used
});

// What each tool is asked, and what is kept, with answers in the shape its API docs give.
const tool = (integration: string, slot: string, kind = 'me') => ({ year: 2026, tz: 'UTC', kind, channels: [], accounts: [{ id: 'x', slot, integration }] });
test('tickets: each tool is asked its own way, for this year, and only the person\'s own are counted', async () => {
  const day = '2026-03-02T10:00:00Z', asked: any = {};
  const run = async (integration: string, kind: string, rows: any[]) => {
    const calls: any[] = asked[integration + kind] = [];
    const r = await collect({ raw: async () => [{ id: 7 }], list: async (res, _id, q, page) => {
      if (res === 'user-directory/me') return [{ id: 7 }];
      if (res === 'ticketing/workspaces') return [{ id: 'w1' }, { id: 'w2' }];
      if (res === 'ticketing/collections') return [{ id: 'b1', updated_at: day }, { id: 'old', updated_at: '2024-01-01T00:00:00Z' }];
      calls.push(q); const got = structuredClone(rows); page(got, got); return got;
    } }, tool(integration, 'tickets', kind));
    return r.closed?.total;
  };
  const rows = [{ id: 1, created_at: day, completed_at: day, assignees: [{ id: '7' }] }, { id: 2, created_at: day, completed_at: day, assignees: [{ id: '8' }] }];
  for (const t of ['jira', 'linear', 'asana', 'clickup', 'shortcut', 'wrike']) { assert.equal(await run(t, 'me', rows), 1, t); assert.equal(await run(t, 'team', rows), 2, t); } // the same task twice counts once
  const col = (id: number) => ({ column_values: [{ type: 'people', value: JSON.stringify({ personsAndTeams: [{ id, kind: 'person' }] }) }, { type: 'people', value: '{bad' }] });
  assert.equal(await run('mondaycom', 'me', [{ id: 1, created_at: day, completed_at: day, remote_data: col(7) }, { id: 2, created_at: day, completed_at: day, remote_data: col(8) }]), 1);
  assert.deepEqual(asked.mondaycomme.map(q => q.collections.id), ['b1']); // a board untouched this year is skipped
  assert.deepEqual(asked.asaname[0], { workspace: { id: 'w1' }, assignee: { id: 7 }, completed_at: '2026-01-01T00:00:00.000Z' });
  assert.ok(asked.asanateam.every(q => q.collections.id) && asked.clickupme.every(q => q.remote_query.include_closed) && asked.shortcutme.length === 12);
  assert.deepEqual(asked.jirame, [{ updated_at: { gte: '2026-01-01T00:00:00.000Z' } }]);
});

test('GitLab and Bitbucket: pull requests, and for GitLab a person\'s approvals of other people\'s work', async () => {
  const day = '2026-03-02T10:00:00Z', late = '2026-03-20T10:00:00Z', mr = { iid: 5, project_id: 1, created_at: day, merged_at: late }, paths: string[] = [];
  const lab = { list: async () => [{ id: '7' }], raw: async (_id, path, q) => { paths.push(path); return q.page > 1 ? [] : path.endsWith('/groups') ? [{ id: 3 }] : path.endsWith('/events') ? [{ project_id: 1, target_iid: 5, created_at: day }, { project_id: 1, target_iid: 6, created_at: day }] : [mr]; } };
  const me = await collect(lab, tool('gitlab', 'code'));
  assert.ok(me.closed.prs === 1 && me.longestPr.days === 18 && me.reviewer.count === 1);
  const team = await collect(lab, tool('gitlab', 'code', 'team'));
  assert.ok(team.closed.prs === 1 && !team.reviewer && paths.includes('api/v4/groups/3/merge_requests'));
  const pr = (id, who, status) => ({ id, author: { id: who }, status, created_at: day, updated_at: late });
  const bucket = { raw: async () => ({ uuid: '{a}' }), list: async (res, _id, _q, page) => { const rows = res === 'ci-cd/workspaces' ? [{ id: 'w' }] : res === 'ci-cd/repos' ? [{ id: 'r' }, { id: 'old', updated_at: '2020-01-01T00:00:00Z' }] : [pr('1', '{a}', 'merged'), pr('2', '{a}', 'open'), pr('3', '{b}', 'merged')]; page?.(rows); return rows; } };
  assert.equal((await collect(bucket, tool('bitbucket', 'code'))).closed.prs, 1);
  assert.equal((await collect(bucket, tool('bitbucket', 'code', 'team'))).closed.prs, 2);
});

test('pictures come only from Slack hosts, and only as images', async () => {
  const { picture } = await import('../src/lib/images.ts');
  const ok = async () => new Response('x', { headers: { 'content-type': 'image/png' } });
  for (const u of ['http://emoji.slack-edge.com/a', 'https://evil.test/a', 'https://169.254.169.254/', 'nope', null]) assert.equal(await picture(u, ok), null);
  assert.equal(await picture('https://emoji.slack-edge.com/a', async () => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })), null);
  assert.match(await picture('https://emoji.slack-edge.com/a', ok), /^data:image\/png/);
});

// A dark head, lit from one side, on a plain light wall, as both formats Slack serves. flat: no light, like a drawn default avatar.
async function portrait(type, flat = false) {
  const n = 192, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data.set(Math.hypot(x - 96, y - 85) < 55 ? [120, 70, 50].map(c => c + (flat ? 0 : Math.round((x - 96) / 2 + (y - 85) / 3))).concat(255) : [230, 235, 240, 255], (y * n + x) * 4);
  const jpeg = (await import('jpeg-js')).default, { encode } = await import('fast-png');
  return Buffer.from(type === 'png' ? encode({ width: n, height: n, data, channels: 4 }) : jpeg.encode({ width: n, height: n, data }, 90).data);
}

test('a photo becomes a 36-pixel portrait with the wall cut out, and nothing huge or odd gets through', async () => {
  const { pixelFace } = await import('../src/lib/face.ts'), { decode } = await import('fast-png');
  for (const type of ['png', 'jpeg']) {
    const p = decode(Buffer.from(pixelFace(`data:image/${type};base64,${(await portrait(type)).toString('base64')}`)!.img.split(',')[1], 'base64'));
    assert.deepEqual([p.width, p.height, p.channels], [36, 36, 4]);
    const at = (x, y) => [...p.data.slice((y * 36 + x) * 4, (y * 36 + x) * 4 + 4)];
    assert.equal(at(0, 0)[3], 0); assert.equal(at(18, 18)[3], 255); assert.ok(at(18, 18)[0] > at(18, 18)[2]);
  }
  assert.equal(pixelFace('data:image/gif;base64,AAAA'), null);
  for (const type of ['png', 'jpeg']) assert.equal(pixelFace(`data:image/${type};base64,${(await portrait(type, true)).toString('base64')}`), null); // GitHub's pattern, or initials
  const big = await portrait('png'); big.writeUInt32BE(50000, 16); big.writeUInt32BE(50000, 20);
  assert.equal(pixelFace('data:image/png;base64,' + big.toString('base64')), null);
});

test('the photo is read only when asked for, and only its pixels are stored', async t => {
  const png = await portrait('png');
  t.mock.method(globalThis, 'fetch', async () => new Response(png, { headers: { 'content-type': 'image/png' } }));
  const W = await import('../src/lib/teams.ts'), { store, m } = mem();
  const made = await W.create(store, { kind: 'me', name: 'Nitan', tz: 'UTC' });
  const ready = { ...made, channels: slackTeam.channels, accounts: slackTeam.accounts };
  await store.put(`team:${made.id}`, ready);
  assert.equal((await W.build(store, slack({}), ready)).cards.avatar, undefined);
  ready.usePhoto = true; await store.put(`team:${made.id}`, ready);
  const avatar = W.publicCards(await W.build(store, slack({}), ready)).avatar;
  assert.match(avatar, /^data:image\/png/);
  assert.ok(!JSON.stringify([...m]).includes(png.toString('base64').slice(100, 200)));
  assert.equal((await W.patch(store, made.id, { avatar: 'data:image/png;base64,AAAA' })).cards.avatar, avatar); // nobody can send in a picture of their own
  const off = await W.patch(store, made.id, { usePhoto: false });
  assert.equal(W.publicCards(off).avatar, undefined);
  assert.equal(off.cards.avatar, undefined);
});

test('mcp: Claude draws the person from their photo, which never reaches the story', async t => {
  const png = await portrait('png'), { handleMcp } = await import('../src/mcp.ts'), W = await import('../src/lib/teams.ts'), { store, m } = mem();
  t.mock.method(globalThis, 'fetch', async () => new Response(png, { headers: { 'content-type': 'image/png' } }));
  const call = async (name, args) => (await (await handleMcp(new Request('https://w.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), { store, truto: slack({}), origin: 'https://w.test', photos: true, queue: id => W.startBuild(store, id) })).json()).result;
  const made = await W.create(store, { kind: 'me', tz: 'UTC', usePhoto: true }), id = made.id;
  await store.put(`team:${id}`, { ...made, channels: slackTeam.channels, accounts: slackTeam.accounts });
  const first = await call('build_wrapped', { wrapped_id: id, character: 'like_me' });
  const photo = first.content[1], step = JSON.parse(first.content[0].text).next_step;
  assert.ok(photo.data === png.toString('base64') && photo.mimeType === 'image/png' && /draw_character/.test(step));
  const look = { skin: '3', hair: 'swept', hairColour: 'black', glasses: 'clear', beard: 'stubble', moustache: 'thin', jewellery: 'none', top: 'tee', topColour: 'white', topColour2: 'white' };
  assert.ok((await call('draw_character', { wrapped_id: id, ...look, hair: 'mohawk' })).isError);
  await call('draw_character', { wrapped_id: id, ...look }); // while the build is still running
  const after = await W.build(store, slack({}), await W.load(store, id));
  assert.deepEqual([after.look, after.cards.avatar], [look, undefined]);
  assert.ok(!JSON.stringify([...m]).includes(png.toString('base64').slice(100, 200)));
  assert.ok(JSON.parse((await call('get_wrapped', { wrapped_id: id })).content[0].text).story_url);
});

test('a character is saved only when every choice is a known one', async () => {
  const W = await import('../src/lib/teams.ts'), { CREW, DEFAULT_LOOK, PARTS, cleanLook, lookSprite, shuffleLook } = await import('../src/lib/look.ts');
  for (let i = 0; i < 50; i++) { const l = shuffleLook(); assert.deepEqual(cleanLook({ ...l, extra: 'x' }), l); }
  assert.deepEqual(cleanLook({ hair: 'curly' }), { ...DEFAULT_LOOK, hair: 'curly' }); // saved before there were more parts
  for (const bad of [null, 'x', { ...DEFAULT_LOOK, hair: '<img>' }, { ...DEFAULT_LOOK, skin: ['1'] }]) assert.equal(cleanLook(bad), null);
  for (const p of [...CREW, ...PARTS.skin.map(([skin]) => lookSprite({ ...DEFAULT_LOOK, skin }))]) for (const c of [p.skin, p.skd, p.hair[1], p.top[1]]) assert.match(c, /^#[0-9a-f]{6}$/);
  assert.equal(new Set(CREW.map(p => p.key)).size, 18);
  const m = new Map(), store = { get: async k => m.get(k) ?? null, put: async (k, v) => void m.set(k, v), delete: async k => void m.delete(k) };
  const { id } = await W.create(store, { kind: 'me', name: 'A', tz: 'UTC' });
  const look = { ...DEFAULT_LOOK, hair: 'bald' };
  assert.deepEqual((await W.create(store, { kind: 'me', name: 'A', tz: 'UTC', look })).look, look);
  assert.equal((await W.create(store, { kind: 'me', name: 'A', tz: 'UTC', look: { hair: 'nope' } })).look, undefined);
  assert.deepEqual((await W.patch(store, id, { look })).look, look);
  assert.deepEqual((await W.patch(store, id, { look: { hair: 'nope' } })).look, look);
});

test('team mode: bots and join notices are not messages, and answering on your own PR is not a review', async () => {
  const at = new Date().toISOString(), y = new Date().getUTCFullYear();
  const post = (remote_data = {}, author = { id: 'U1' }) => ({ created_at: at, author, remote_data });
  const rows = {
    'instant-messaging/channels': [{ id: 'C1', name: 'general', type: 'channel' }],
    'instant-messaging/messages': [post(), post({ subtype: 'file_share' }), post({ subtype: 'channel_join' }), post({ bot_id: 'B1', reactions: [{ name: 'fire', count: 3 }] })],
    'ci-cd/repos': [{ name: 'app', owner: { login: 'o' } }],
    'ci-cd/pull-requests': [{ id: 1, number: 1, created_at: at, merged_at: at, author: { id: 7, username: 'ana' } }],
    'ci-cd/reviews': [...Array(3).fill({ author: { id: 7, username: 'ana' }, submitted_at: at }), { author: { id: 8, username: 'bo' }, submitted_at: at }],
    'user-directory/me': [{ id: 'U1' }],
  };
  const truto = { list: async r => rows[r] };
  const chat = { id: 'a', slot: 'chat', integration: 'slack' }, channels = [{ id: 'C1', name: 'general' }];
  const c = await collect(truto, { kind: 'team', year: y, tz: 'UTC', channels, accounts: [chat, { id: 'b', slot: 'code', integration: 'github' }] });
  assert.deepEqual(c.channels, [['#general', 2]]);
  assert.deepEqual(c.reactions, [['🔥', 3]]);
  assert.deepEqual(c.reviewer, { login: 'bo', count: 1 });
  // Someone's own post through an app is still theirs in a personal Wrapped.
  const p = await collect(truto, { kind: 'me', year: y, tz: 'UTC', channels, accounts: [chat] });
  assert.deepEqual(p.channels, [['#general', 3]]);
});

test('thread replies count: totals for a team, only their own for a person, and a Slack limit does not fail the build', async () => {
  const at = new Date().toISOString(), y = new Date().getUTCFullYear(), asked = [];
  const post = (id, remote_data = {}) => ({ created_at: at, author: { id }, remote_data });
  const history = [
    post('U2', { ts: '1', reply_count: 4, reply_users_count: 2, reply_users: ['U1', 'U3'] }),
    post('U1', { ts: '2', subtype: 'thread_broadcast' }), // one of those 4
    post('U2', { ts: '3', reply_count: 5, reply_users_count: 1, reply_users: ['U3'] }), // not theirs: never read
    post('B', { ts: '4', bot_id: 'B1', reply_count: 2, reply_users_count: 1, reply_users: ['U3'] }),
  ];
  let status = 0;
  const truto = { list: async (r, _, q: any = {}) => {
    if (r === 'user-directory/me') return [{ id: 'U1' }];
    if (r === 'instant-messaging/channels') return [{ id: 'C1', name: 'general', type: 'channel' }];
    if (!q.parent) return history;
    asked.push(q.parent.id);
    if (status) throw Object.assign(new Error('x'), { status });
    return [post('U1', { reactions: [{ name: 'fire', count: 2 }] }), post('U1', { subtype: 'thread_broadcast' }), post('U3'), post('U3')];
  } };
  const t = { year: y, tz: 'UTC', channels: [{ id: 'C1', name: 'general' }], accounts: [{ id: 'a', slot: 'chat', integration: 'slack' }] };
  assert.deepEqual((await collect(truto, { ...t, kind: 'team' })).channels, [['#general', 13]]); // 2 posts by people + 11 replies
  assert.deepEqual(asked, []);
  const me = await collect(truto, { ...t, kind: 'me' });
  assert.deepEqual([me.channels, me.reactions, asked], [[['#general', 2]], [['🔥', 2]], ['1']]);
  for (status of [429, 404]) assert.deepEqual((await collect(truto, { ...t, kind: 'me' })).channels, [['#general', 1]]);
});

test('a build that was cut off does not lock the Wrapped, and a rebuild claims only the tools it read', async () => {
  const W = await import('../src/lib/teams.ts'), m = new Map();
  const store = { get: async k => structuredClone(m.get(k) ?? null), put: async (k, v) => void m.set(k, structuredClone(v)), delete: async k => void m.delete(k) };
  const t = await W.create(store, { kind: 'team', name: 'A', tz: 'UTC' });
  t.accounts = [{ id: null, integration: 'github', slot: 'code' }, { id: 'x', integration: 'slack', slot: 'chat' }]; t.channels = slackTeam.channels;
  await store.put(`team:${t.id}`, { ...t, build: { state: 'running', started: new Date().toISOString(), counts: {} } });
  await assert.rejects(W.remove(store, mockTruto(), t.id), { status: 409 });
  await W.build(store, slack({}), t);
  assert.deepEqual(W.publicCards(await W.load(store, t.id)).tools, ['Slack']);
  await store.put(`team:${t.id}`, { ...t, build: { state: 'running', started: new Date(Date.now() - 16 * 6e4).toISOString(), counts: {} } });
  await W.disconnect(store, mockTruto(), t.id, 'chat');
  await W.remove(store, mockTruto(), t.id);
  assert.equal(m.size, 0);
});

test('a refused storage write is tried again, and January still wraps last year', async () => {
  const { putRetry } = await import('../src/lib/env.ts'), { wrappedYear } = await import('../src/lib/year.ts');
  let n = 0;
  await putRetry(async () => { if (++n < 3) throw new Error('429'); }, 1);
  assert.equal(n, 3);
  await assert.rejects(putRetry(async () => { throw new Error('429'); }, 1));
  assert.deepEqual(['2026-12-19', '2027-01-20', '2027-03-01'].map(d => wrappedYear(+new Date(d))), [2026, 2026, 2027]);
});

test('quick edits go out one at a time, merge, and an old answer never undoes a newer one', async () => {
  const { makeSaver } = await import('../src/lib/saver.ts'), s = makeSaver<any>(), sent = [], shown = [];
  const send = async e => { sent.push(e); await new Promise(r => setTimeout(r, 5)); if (e.bad) throw new Error('no'); return e; };
  const push = e => s.push(e, send, r => shown.push(r));
  const first = push({ channels: [1] });
  await new Promise(r => setTimeout(r, 1));
  push({ channels: [1, 2] }); push({ look: 'x' }); push({ channels: [1, 2, 3] });
  await first; await s.idle();
  assert.deepEqual(sent, [{ channels: [1] }, { channels: [1, 2, 3], look: 'x' }]);
  assert.deepEqual(shown, [sent[1]]);
  await assert.rejects(push({ bad: 1 }));
  await push({ look: 'y' }); // a failed save doesn't block the next
  assert.deepEqual(shown.at(-1), { look: 'y' });
});

test('a recording of people keeps no names or contact details', async () => {
  const { recorder } = await import('../src/lib/replay.ts'), saved: any[] = [];
  const r = recorder({ list: async () => [{ id: 'U1', name: 'Ann', remote_data: { is_bot: false, profile: { email: 'ann@x.test', image_192: 'u' } } }] }, { put: async (_, v) => void saved.push(v) });
  await r.list('user-directory/users', 'a');
  assert.ok(saved.length === 1 && !/Ann|ann@/.test(JSON.stringify(saved)));
});

test('a recording that cannot be saved does not fail the build', async () => {
  const { recorder } = await import('../src/lib/replay.ts');
  const r = recorder({ list: async () => [{ id: 1 }] }, { put: async () => { throw new Error('413'); } });
  assert.deepEqual(await r.list('ci-cd/repos', 'a'), [{ id: 1 }]);
});

test('work types: the strongest habit wins, a quiet year falls back to its hour, and every type has a line', async () => {
  const { workType, TYPES } = await import('../src/lib/types.ts');
  const base = { personal: true, reviews: 0, messages: 0, reactions: 0, hour: 11 };
  const closed = (o = {}) => ({ total: 200, prs: 200, tickets: 0, perDay: 1, weekend: 10, ...o });
  const cases: [string | null, object][] = [
    ['The Nine to Fiver', {}], ['The Early Bird', { hour: 8 }], ['The 5 am Shipper', { hour: 5 }], ['The Night Owl', { hour: 23 }], ['The Last One Out', { hour: 18 }], [null, { hour: undefined }],
    ['The Shipping Machine', { closed: closed({ perDay: 6 }) }], ['The Weekend Warrior', { closed: closed({ weekend: 90 }) }], ['The Friday Closer', { closed: closed(), fridayPct: 55 }],
    ['The Ticket Slayer', { closed: closed({ prs: 10, tickets: 190 }) }], ['The Eagle Eye', { reviews: 400, closed: closed() }], ['The Long Hauler', { longest: 150 }],
    ['The Town Crier', { messages: 4000 }], ['The Emoji Diplomat', { messages: 100, reactions: 90 }], ['The Meeting Marathoner', { meetingHours: 800 }],
  ];
  for (const [want, o] of cases) assert.equal(workType({ ...base, ...o }), want);
  assert.deepEqual(new Set(cases.map(c => c[0]).filter(Boolean)), new Set(Object.keys(TYPES)));
  assert.equal(workType({ ...base, personal: false, hour: 15, closed: { total: 7888, prs: 7888, tickets: 0, perDay: 23, weekend: 1009 }, longest: 139, messages: 34676, reactions: 2823 }), 'The Shipping Machine');
});

test('a running build shows its progress from anywhere, and counts as stopped once it goes quiet', async () => {
  const W = await import('../src/lib/teams.ts'), { store } = mem();
  const t = await W.create(store, { kind: 'team', name: 'A', tz: 'UTC' }), ago = min => Date.now() - min * 6e4;
  const run = (min, heard) => Promise.all([store.put(`team:${t.id}`, { ...t, accounts: slackTeam.accounts, build: { state: 'running', started: new Date(ago(min)).toISOString(), counts: {} } }), store.put(`progress:${t.id}`, { at: ago(heard), counts: { Messages: 7 } })]);
  await run(20, 1);
  assert.deepEqual([(await W.load(store, t.id)).build!.state, (await W.load(store, t.id)).build!.counts], ['running', { Messages: 7 }]);
  await run(20, 4); assert.equal((await W.load(store, t.id)).build!.state, 'error');
  await run(1, 9); assert.deepEqual((await W.load(store, t.id)).build!.counts, {}); // left over from an earlier build
  await store.put(`team:${t.id}`, { ...t, accounts: slackTeam.accounts, channels: [] });
  await assert.rejects(W.startBuild(store, t.id), { status: 400 }); // Slack, but no channel picked
});

test('mcp: from start to story, with no sign-in, secret or unnamed reviewer in the answers', async () => {
  const { handleMcp } = await import('../src/mcp.ts'), W = await import('../src/lib/teams.ts'), { store, m } = mem(), truto = mockTruto();
  const queue = async id => W.startBuild(store, id);
  const rpc = async (method, params = {}) => (await (await handleMcp(new Request('https://w.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), { store, truto, origin: 'https://w.test', photos: true, queue })).json()).result;
  const call = async (name, args) => { const r = await rpc('tools/call', { name, arguments: args }); return r.isError ? r.content[0].text : JSON.parse(r.content[0].text); };
  assert.deepEqual((await rpc('tools/list')).tools.map(t => t.name), ['start_wrapped', 'get_wrapped', 'list_slack_channels', 'build_wrapped', 'draw_character', 'set_extra_cards', 'draw_teammates', 'remove_photos']);

  assert.match(await call('start_wrapped', { kind: 'team', tools: ['github'], timezone: 'Mars/Base' }), /not a time zone/);
  assert.match(await call('start_wrapped', { kind: 'me', tools: ['jira', 'linear'], timezone: 'UTC' }), /one ticket tool/);
  const solo = await call('start_wrapped', { kind: 'me', tools: ['jira'], timezone: 'UTC' });
  assert.ok((await W.load(store, solo.wrapped_id)).usePhoto && /"Connect Jira"/.test(solo.next_step) && !solo.last_questions);
  await call('remove_photos', { wrapped_id: solo.wrapped_id });
  assert.equal((await W.load(store, solo.wrapped_id)).usePhoto, false);
  const { wrapped_id: id, setup_url, connect_link } = await call('start_wrapped', { kind: 'team', tools: ['github', 'slack'], timezone: 'Asia/Kolkata' });
  assert.equal(setup_url, `https://w.test/?t=${id}`);
  assert.equal(connect_link, `https://w.test/connect?c=${(await W.load(store, id)).connect}`);
  assert.ok(!connect_link.includes(id)); // the connect link is not the admin key
  assert.ok(!(await W.load(store, id)).usePhoto); // teammates' photos wait for a yes
  assert.equal((await W.load(store, id)).tz, 'Asia/Kolkata');
  assert.match(await call('build_wrapped', { wrapped_id: id }), /Connect a tool/);
  const waiting = call('get_wrapped', { wrapped_id: id, wait: true });
  await W.addAccount(store, truto, id, `mock.github.wrapped-${(await W.load(store, id)).share}`);
  const one = await call('get_wrapped', { wrapped_id: id });
  assert.ok(one.connected.join() === 'GitHub' && /waiting for Slack/.test(one.next_step) && one.last_questions);
  await W.addAccount(store, truto, id, `mock.slack.wrapped-${(await W.load(store, id)).share}`);
  const both = await waiting; // answers by itself once both are connected
  assert.ok(both.connected.length === 2 && both.last_questions.ask.length === 3 && /#truto, #general, #random/.test(both.last_questions.ask[1]));
  assert.ok((await call('list_slack_channels', { wrapped_id: id })).length > 3);
  assert.match(await call('build_wrapped', { wrapped_id: id }), /channel/);
  assert.match(await call('build_wrapped', { wrapped_id: id, name: 'B', channels: ['general', 'secret'] }), /secret\. Nothing/);
  assert.equal((await W.load(store, id)).name, 'Our team');
  const going = await call('build_wrapped', { wrapped_id: id, name: 'Acme', channels: ['#general', 'C2'], use_photos: false });
  assert.ok(going.build.state === 'running' && going.name === 'Acme' && going.slack_channels.join() === 'general,random' && !going.last_questions);
  await W.build(store, truto, await W.load(store, id));
  const done = await call('get_wrapped', { wrapped_id: id });
  assert.ok(m.get(`team:${id}`).cards.reviewer && done.highlights.length > 4 && !/reviewer|undefined|NaN/.test(done.highlights.join()));
  assert.ok(done.next_step.includes('https://truto.one/docs/') && !one.next_step.includes('truto.one'));
  assert.ok(done.story_url.startsWith('https://w.test/w?s=') && !done.story_url.includes(id));
  assert.match(await call('get_wrapped', { wrapped_id: 'x' }), /^No such Wrapped/);
  store.get = async () => { throw new Error('KV at 10.0.0.1 is down'); };
  assert.match(await call('get_wrapped', { wrapped_id: id }), /^Server error/);
});

test('a team story is ready before its reviews, names no reviewer until all are read, and goes on by itself', async () => {
  const W = await import('../src/lib/teams.ts'), { store } = mem(), y = new Date().getUTCFullYear(), day = `${y}-02-03T10:00:00Z`;
  const t = await W.create(store, { kind: 'team', name: 'A', tz: 'UTC' });
  t.accounts = [{ id: 'g', integration: 'github', slot: 'code' }]; await store.put(`team:${t.id}`, t);
  const asked: string[] = [];
  let limit = true, seen: any = null, who = 'ann';
  const truto: any = { deleteAccount: async () => null, list: async (r, _id, q) => {
    if (r === 'ci-cd/repos') return [{ name: 'live', owner: 'o', remote_data: { pushed_at: day } }, { name: 'dead', owner: 'o', remote_data: { pushed_at: `${y - 1}-02-03T10:00:00Z` } }];
    if (r === 'ci-cd/pull-requests') { asked.push(q.repo); return [1, 2].map(n => ({ id: String(n), number: n, created_at: day, merged_at: day, author: { username: 'bob' } })); }
    seen ??= await W.load(store, t.id);
    if (limit && q.pull_request.number === 2) throw Object.assign(new Error('limit'), { status: 403 });
    return [{ author: { username: who }, submitted_at: day }];
  } };
  let x = await W.build(store, truto, await W.startBuild(store, t.id));
  assert.deepEqual(asked, ['live']);
  assert.ok(seen.build.story && seen.cards.closed.total === 2 && !seen.cards.reviewer);
  assert.ok(x.resume && !x.cards.reviewer && x.accounts[0].id === 'g');
  const run = x.build!.run!;
  assert.equal(await W.resumeBuild(store, t.id, 'another build'), null);
  await store.put('team:' + 'x'.repeat(22), { ...x, id: 'x'.repeat(22) }); await W.disconnect(store, truto, 'x'.repeat(22), 'code');
  assert.equal(await W.resumeBuild(store, 'x'.repeat(22), run), null); // a tool was disconnected meanwhile
  limit = false;
  x = await W.build(store, truto, (await W.resumeBuild(store, t.id, run))!);
  assert.deepEqual([x.cards.reviewer, x.resume, x.accounts[0].id], [{ login: 'ann', count: 2 }, undefined, null]);
  assert.equal(await W.resumeBuild(store, t.id, run), null); // nothing left to read
  // A yes is for one person: when someone else comes out on top, their name has to be asked for again.
  await W.patch(store, t.id, { consent: true, reviewerName: 'Ann' });
  await store.put(`team:${t.id}`, { ...(await W.load(store, t.id)), accounts: t.accounts }); who = 'cat';
  x = await W.build(store, truto, await W.startBuild(store, t.id));
  assert.deepEqual([x.cards.reviewer.login, x.consent, x.reviewerName, W.publicCards(x).reviewer], ['cat', false, '', undefined]);
});

test('team photos: only when switched on, only teammates who wrote, and whoever is taken out stays out', async t => {
  const png = await portrait('png'), W = await import('../src/lib/teams.ts'), { store } = mem(), y = new Date().getUTCFullYear();
  t.mock.method(globalThis, 'fetch', async () => new Response(png, { headers: { 'content-type': 'image/png' } }));
  const user = (id, o = {}) => ({ id, remote_data: { profile: { is_custom_image: true, image_192: 'https://avatars.slack-edge.com/a.png' }, ...o } });
  let directory = 0, maker = '';
  const truto: any = { deleteAccount: async () => null, list: async r => {
    if (r === 'instant-messaging/channels') return [{ id: 'C1', name: 'general', type: 'channel' }];
    if (r === 'user-directory/me') return maker ? [{ id: maker }] : [];
    if (r === 'user-directory/users') { directory++; return [user('A'), user('B'), user('QUIET'), user('GUEST', { is_restricted: true }), user('GONE', { deleted: true }), user('BOT', { is_bot: true })]; }
    return ['A', 'B', 'B', 'GUEST', 'GONE', 'BOT'].map(id => ({ created_at: `${y}-02-03T10:00:00Z`, author: { id }, remote_data: {} }));
  } };
  const made = await W.create(store, { kind: 'team', name: 'A', tz: 'UTC' });
  const ready = () => store.put(`team:${made.id}`, { ...made, channels: [{ id: 'C1', name: 'general' }], accounts: slackTeam.accounts, usePhoto: on, noFaces: no });
  let on = false, no: string[] = [];
  await ready(); assert.equal((await W.build(store, truto, await W.load(store, made.id))).cards.faces, undefined); assert.equal(directory, 0);
  on = true; await ready();
  const x = await W.build(store, truto, await W.load(store, made.id));
  assert.deepEqual(x.cards.faces.map(f => f.id), ['B', 'A']); // most messages first
  assert.ok(W.publicCards(x).faces.every(f => typeof f === 'string' && f.startsWith('data:image/png')));
  maker = 'QUIET'; await ready(); // whoever made it is in it, and first, even without a message in the channels
  assert.deepEqual((await W.build(store, truto, await W.load(store, made.id))).cards.faces.map(f => f.id), ['QUIET', 'B', 'A']);
  maker = ''; await ready(); await W.build(store, truto, await W.load(store, made.id));
  const less = await W.patch(store, made.id, { noFaces: ['B'] });
  assert.deepEqual([less.cards.faces.map(f => f.id), less.noFaces], [['A'], ['B']]);
  no = less.noFaces!; await ready();
  assert.deepEqual((await W.build(store, truto, await W.load(store, made.id))).cards.faces.map(f => f.id), ['A']);
  assert.equal((await W.patch(store, made.id, { usePhoto: false })).cards.faces, undefined);
  // Drawn by an assistant: only photo addresses wait for it, and nothing but the looks is left afterwards.
  no = []; on = true; await ready(); await W.patch(store, made.id, { usePhoto: true, draw: true });
  const { DEFAULT_LOOK } = await import('../src/lib/look.ts'), wait = await W.build(store, truto, await W.load(store, made.id));
  assert.deepEqual(wait.cards.faces.map(f => [f.id, f.n, !!f.url, !!f.img]), [['B', 1, true, false], ['A', 2, true, false]]);
  assert.deepEqual(W.publicCards(wait).faces, []);
  await assert.rejects(W.drawFaces(store, made.id, [{ n: 9, look: DEFAULT_LOOK }]), { status: 400 });
  const drawn = await W.drawFaces(store, made.id, [{ n: 2, look: { ...DEFAULT_LOOK, hair: 'bob' } }]);
  assert.deepEqual(W.publicCards(drawn).faces, [{ ...DEFAULT_LOOK, hair: 'bob' }]);
  assert.ok(!JSON.stringify(drawn).includes('slack-edge'));
  await store.put(`team:${made.id}`, { ...drawn, accounts: slackTeam.accounts });
  assert.deepEqual((await W.build(store, truto, await W.load(store, made.id))).cards.faces, drawn.cards.faces); // the same build going on keeps them
});

test('every link to truto.one says it came from Wrapped', () => {
  for (const l of [TRUTO, buildUrl('story'), buildUrl('mcp')]) {
    const q = new URL(l).searchParams;
    assert.equal(q.get('utm_source'), 'truto_wrapped');
    assert.equal(q.get('utm_campaign'), 'truto_wrapped');
    assert.ok(q.get('utm_medium'));
  }
});

test('top repos count only public repos with a PR this year', () => {
  const pr = (repo, created_at, merged_at = null) => ({ repo, created_at, merged_at });
  const r = aggregate({ year: 2026, tz: 'UTC', prs: [
    pr('api', '2026-03-01T10:00:00Z', '2026-03-02T10:00:00Z'), pr('api', '2026-04-01T10:00:00Z'), pr('web', '2026-05-01T10:00:00Z'),
    pr(undefined, '2026-05-01T10:00:00Z'), // private: no name
    pr('old', '2025-01-01T10:00:00Z', '2025-02-01T10:00:00Z'),
  ] });
  assert.deepEqual(r.repos, [['api', 2], ['web', 1]]);
  assert.equal(aggregate({ year: 2026, tz: 'UTC', prs: [pr(undefined, '2026-05-01T10:00:00Z')] }).repos, undefined);
});

test('mcp without photos (Truto\'s own site): no photo question, none read, and the repo offered for a drawn character', async () => {
  const W = await import('../src/lib/teams.ts');
  const { handleMcp } = await import('../src/mcp.ts');
  const { mockTruto } = await import('../src/lib/mock.ts');
  const m = new Map(), store = { get: async k => structuredClone(m.get(k) ?? null), put: async (k, v) => void m.set(k, structuredClone(v)), delete: async k => void m.delete(k) };
  const truto = mockTruto();
  const call = async (name, args) => { const r = (await (await handleMcp(new Request('https://w.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), { store, truto, origin: 'https://w.test', queue: id => W.startBuild(store, id) })).json()).result; return JSON.parse(r.content[0].text); };
  const { wrapped_id: id } = await call('start_wrapped', { kind: 'me', tools: ['github'], timezone: 'UTC' });
  assert.equal((await W.load(store, id)).usePhoto, undefined);
  await W.addAccount(store, truto, id, `mock.github.wrapped-${(await W.load(store, id)).share}`);
  const s = await call('get_wrapped', { wrapped_id: id });
  assert.ok(s.last_questions.ask.every(q => !/photo/i.test(q)));
  await call('build_wrapped', { wrapped_id: id, character: 'photo' });
  assert.ok(!(await W.load(store, id)).usePhoto);
});

test('a calendar that turns down its sign-in loses only the meetings card; alone, it still fails the build', async () => {
  const truto = mockTruto({ year: 2026 }), list = truto.list;
  truto.list = async (r, ...a) => r === 'calendar/events' ? Promise.reject(Object.assign(new Error('Invalid Credentials'), { status: 401 })) : list.call(truto, r, ...a);
  const resume: any = {};
  const r = await collect(truto, { year: 2026, tz: 'UTC', kind: 'me', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }, { id: 'd', slot: 'calendar', integration: 'googlecalendar' }] }, () => {}, resume);
  assert.ok(r.closed && !r.meetings);
  assert.match(resume.note, /Google Calendar turned down the sign-in, so the meetings card is left out/);
  await assert.rejects(collect(truto, { year: 2026, tz: 'UTC', kind: 'me', channels: [], accounts: [{ id: 'd', slot: 'calendar', integration: 'googlecalendar' }] }), /Invalid Credentials/);
});
