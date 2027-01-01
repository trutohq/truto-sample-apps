// Big teams: pull requests read with their reviews in one call, Slack channels in windows or as a sample, and what happens when a tool says no.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate } from '../src/lib/aggregate.ts';
import { collect } from '../src/lib/collect.ts';
import { githubPulls, readChannel } from '../src/lib/sources.ts';
import { publicCards } from '../src/lib/teams.ts';
import { trutoClient } from '../src/lib/truto.ts';

const start = new Date('2026-01-01T00:00:00Z'), end = new Date('2027-01-01T00:00:00Z');
const fail = (status, message = 'no') => Object.assign(new Error(message), { status });
const user = (login, __typename = 'User') => ({ login, __typename });
const rev = (a, submittedAt: string | null = '2026-05-02T10:00:00Z') => ({ submittedAt, author: a });
const pr = (number, reviews: any[] = [], o = {}) => ({ number, createdAt: '2026-05-01T10:00:00Z', mergedAt: '2026-05-03T10:00:00Z', updatedAt: '2026-05-03T10:00:00Z', author: user('ann'), reviews, ...o });

// GitHub's side: pages of n, newest change first, and 50 reviews at most with each pull request.
function github(prs: any[], on: (vars: any) => any = () => {}) {
  const calls: any[] = [];
  const cut = (rows, after, n) => { const a = +(after || 0); return { nodes: rows.slice(a, a + n), pageInfo: { hasNextPage: a + n < rows.length, endCursor: String(a + n) } }; };
  const graphql = async (_id, _q, v) => {
    calls.push(v);
    const said = on(v);
    if (said) return said;
    if (v.number) return { data: { repository: { pullRequest: { reviews: cut(prs.find(p => p.number === v.number).reviews, v.after, 100) } } } };
    const page = cut([...prs].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)), v.after, v.n);
    return { data: { repository: { pullRequests: { ...page, nodes: page.nodes.map(p => ({ ...p, reviews: cut(p.reviews, null, 50) })) } } } };
  };
  return { calls, graphql };
}
const pulls = (g, count = () => {}) => githubPulls(g, 'a', 'o', 'r', start, count);

test('pull requests come with every review, page by page, and reading stops at the start of the year', async () => {
  const many = Array.from({ length: 270 }, () => rev(user('bob')));
  const old = Array.from({ length: 300 }, (_, i) => pr(1000 + i, [], { updatedAt: '2025-06-01T00:00:00Z' }));
  const g = github([...Array.from({ length: 130 }, (_, i) => pr(i + 1, i === 4 ? many : [rev(user('bob'))])), ...old]);
  const got = await pulls(g);
  assert.equal(got.length, 130);
  assert.equal(got.find(p => p.number === 5)!.reviews.length, 270);
  assert.equal(g.calls.filter(c => c.number).length, 3, '50 with the pull request, then 100 at a time');
  assert.equal(g.calls.filter(c => !c.number).length, 3, 'two pages, and one look for late changes');
});

test('bots get their [bot] back, a deleted author stays nameless, and an unsent review is not one', async () => {
  const [p] = await pulls(github([pr(1, [rev(user('helper', 'Bot')), rev(null), rev(user('bob'), null)], { author: null })]));
  assert.deepEqual(p.reviews.map(r => r.author), [{ username: 'helper[bot]' }, null]);
  assert.equal(p.author, null);
});

test('a pull request that changes while the pages are read is not missed', async () => {
  const prs = Array.from({ length: 150 }, (_, i) => pr(i + 1));
  const g = github(prs, v => { if (v.after === '100' && g.calls.length === 2) prs.sort((a, b) => a.number - b.number)[149].updatedAt = new Date().toISOString(); });
  assert.equal((await pulls(g)).length, 150);
});

test('a page too slow for GitHub is asked for again at half the size, also when the error comes with a 200', async () => {
  const g = github(Array.from({ length: 60 }, (_, i) => pr(i + 1)), v => { if (v.n > 50) throw fail(502); if (v.n > 25) return { data: { repository: { pullRequests: null } }, errors: [{ message: 'Something went wrong' }] }; });
  assert.equal((await pulls(g)).length, 60);
  assert.deepEqual(g.calls.slice(0, 3).map(c => c.n), [100, 50, 25]);
  const down = github([pr(1)], () => { throw fail(502); });
  await assert.rejects(pulls(down));
  assert.ok(down.calls.length <= 5);
});

const code = { year: 2026, tz: 'UTC', channels: [], accounts: [{ id: 'a', slot: 'code', integration: 'github' }] };
// The slow way's side of the same data.
const unified = (prs: any[], asked: any[] = [], repos = ['r']) => async (r, _id, q: any = {}) => {
  if (r === 'ci-cd/repos') return repos.map(name => ({ name, owner: { login: 'o' } }));
  if (r === 'ci-cd/pull-requests') return prs.map(p => ({ id: String(p.number), number: p.number, created_at: p.createdAt, merged_at: p.mergedAt, author: p.author && { username: p.author.login } }));
  asked.push(q.pull_request.number);
  return prs.find(p => p.number === q.pull_request.number).reviews.map(x => ({ author: x.author && { username: x.author.login }, submitted_at: x.submittedAt }));
};
const sample = [pr(1, [rev(user('bob')), rev(user('ann'))]), pr(2, [rev(user('bob')), rev(user('cy'))]), pr(3, [rev(user('cy'))], { mergedAt: null })];

test('both ways of reading GitHub give the same cards, and answers on your own pull request never count', async () => {
  const asked: any[] = [], fast = await collect({ ...github(sample), list: unified(sample, asked) }, code);
  assert.deepEqual(asked, []);
  assert.deepEqual(fast.reviewer, { login: 'bob', count: 2 });
  assert.deepEqual(fast, await collect({ list: unified(sample, asked) }, code));
});

test('when GitHub refuses the fast way, for good or for this hour, the slow way takes over and it is not asked again', async () => {
  for (const no of [() => { throw fail(403); }, () => ({ errors: [{ type: 'RATE_LIMITED' }] })]) {
    const g = github(sample, no), asked: any[] = [];
    const r = await collect({ ...g, list: unified(sample, asked, Array.from({ length: 30 }, (_, i) => 'r' + i)) }, code);
    assert.equal(r.reviewer.count, 60);
    assert.ok(g.calls.length <= 6, 'only the repos already under way asked');
  }
  // One repo it may not see says nothing about the others.
  const g = github(sample, v => (v.repo === 'r1' ? { data: { repository: null }, errors: [{ type: 'FORBIDDEN' }] } : null)), asked: any[] = [];
  assert.equal((await collect({ ...g, list: unified(sample, asked, ['r1', ...'abcdefgh']) }, code)).reviewer.count, 18);
  assert.equal(asked.length, 2);
});

test('a build that was cut short earlier goes on the fast way without counting a review twice', async () => {
  const resume: any = { reviewed: ['o/r#1'], reviews: [{ author: { username: 'bob' }, submitted_at: '2026-05-02T10:00:00Z' }] };
  assert.deepEqual((await collect({ ...github(sample), list: unified(sample) }, code, undefined, resume)).reviewer, { login: 'bob', count: 2 });
  assert.equal(resume.partial, false);
});

// Slack's side: one message every `gap` seconds through the year, 999 a page.
function slack(gap: number, size = 999) {
  const rows: any[] = [], windows: any[] = [];
  for (let ts = +end / 1000 - 1; ts >= +start / 1000; ts -= gap) rows.push({ created_at: new Date(ts * 1000).toISOString(), author: { id: 'U1' }, remote_data: { ts: ts.toFixed(6), reactions: [{ name: 'fire', count: 1 }] } });
  const history = async (_id, { oldest, latest, cursor }) => {
    const r = rows.filter(m => +m.remote_data.ts >= oldest && +m.remote_data.ts < latest), a = +(cursor || 0);
    windows.push([oldest, latest]);
    return { rows: r.slice(a, a + size), next: a + size < r.length ? String(a + size) : undefined };
  };
  return { rows, windows, history };
}
const YEAR = 365 * 86400;

test('a small Slack channel is one call, and a busy one is read whole in windows, each message once', async () => {
  const small = slack(YEAR / 500);
  assert.equal((await readChannel(small, 'a', 'C', start, end, 20000))[0].rows.length, small.rows.length);
  assert.equal(small.windows.length, 1);
  const busy = slack(YEAR / 12000), parts = await readChannel(busy, 'a', 'C', start, end, 20000);
  assert.deepEqual(parts.map(p => p.weight), [1]);
  assert.equal(parts[0].rows.length, busy.rows.length);
  assert.equal(new Set(parts[0].rows.map(m => m.remote_data.ts)).size, busy.rows.length);
});

test('a huge Slack channel is counted from weeks across the whole year, and its numbers say about', async () => {
  const huge = slack(YEAR / 60000), [head, some] = await readChannel(huge, 'a', 'C', start, end, 20000);
  assert.equal(head.weight, 1);
  assert.ok(some.weight > 3 && head.rows.length + some.rows.length < 25000);
  assert.equal(new Set(some.rows.map(m => m.created_at.slice(0, 7))).size >= 11, true, 'not only the newest months');
  const list = async () => [{ id: 'C', name: 'big', type: 'channel' }];
  const c = await collect({ list, history: huge.history }, { year: 2026, tz: 'UTC', channels: [{ id: 'C', name: 'big' }], accounts: [{ id: 's', slot: 'chat', integration: 'slack' }] });
  assert.deepEqual([c.channels, c.reactions, c.about], [[['#big', 60000]], [['🔥', 60000]], ['#big']]);
});

test('an estimate is rounded, and exact channels next to it stay exact', () => {
  const m = (id, n, weight) => ({ created_at: '2026-05-01T10:00:00Z', channel: { id }, n, weight, remote_data: {} });
  const r = aggregate({ year: 2026, tz: 'UTC', channelNames: { A: '#a', B: '#b' }, messages: [m('A', 1234, 4.1), m('B', 1234, 1)] });
  assert.deepEqual([r.channels, r.about], [[['#a', 5100], ['#b', 1234]], ['#a']]);
});

test('where Slack allows 15 messages a minute, its cards are left out with the reason, and alone it is an error', async () => {
  const s = slack(YEAR / 500, 15), chat: any = { id: 's', slot: 'chat', integration: 'slack' }, resume: any = {};
  const truto = { ...github(sample), history: s.history, list: async (r, id, q) => (r === 'instant-messaging/channels' ? [{ id: 'C', name: 'c', type: 'channel' }] : unified(sample)(r, id, q)) };
  const team = { ...code, channels: [{ id: 'C', name: 'c' }] };
  const c = await collect(truto, { ...team, accounts: [...code.accounts, chat] }, undefined, resume);
  assert.ok(c.closed && !c.channels && !c.reactions);
  assert.match(resume.note, /15 messages a minute/);
  assert.equal(s.windows.length, 1);
  assert.equal(chat.slow, true); // kept, so the next build doesn't ask Slack again
  await collect(truto, { ...team, accounts: [...code.accounts, chat] });
  assert.equal(s.windows.length, 1);
  await assert.rejects(collect(truto, { ...team, accounts: [{ ...chat, slow: undefined }] }), (e: any) => /Connect your code or tickets as well/.test(e.say));
});

test('where Slack refuses the bigger pages, the unified list is read', async () => {
  const list = async r => (r === 'instant-messaging/channels' ? [{ id: 'C', name: 'c', type: 'channel' }] : [{ created_at: '2026-05-01T10:00:00Z', author: { id: 'U' }, remote_data: {} }]);
  const c = await collect({ list, history: async () => { throw fail(400); } }, { year: 2026, tz: 'UTC', channels: [{ id: 'C', name: 'c' }], accounts: [{ id: 's', slot: 'chat', integration: 'slack' }] });
  assert.deepEqual(c.channels, [['#c', 1]]);
});

test('a wait the tool asks for is kept to, a plain 403 is final, and reads sent as a POST go again', async () => {
  const says = (...answers) => { let n = 0; return trutoClient('tok', async (_u, o) => { const a = answers[n++]; if (a instanceof Error) throw a; assert.equal(o.method, 'POST'); return a; }); };
  const ok = () => new Response('{"result":{"data":1}}');
  const t0 = Date.now();
  assert.deepEqual(await says(new Response('', { status: 403, headers: { 'retry-after': '0.05' } }), new Error('dropped'), ok()).graphql('a', 'q', {}), { data: 1 });
  assert.ok(Date.now() - t0 >= 45);
  await assert.rejects(says(new Response('', { status: 403 }), ok()).graphql('a', 'q', {}), { status: 403 });
  await assert.rejects(says(new Response('', { status: 429, headers: { 'retry-after': '3000' } }), ok()).graphql('a', 'q', {}), { status: 429 });
});

test('a 5xx on a read goes again, twice at most', async () => {
  let n = 0;
  const t = trutoClient('tok', async () => (++n < 3 ? new Response('Internal error', { status: 500 }) : new Response('{"result":[]}')));
  assert.deepEqual(await t.list('ci-cd/reviews', 'a', {}), []);
  n = -10;
  await assert.rejects(t.list('ci-cd/reviews', 'a', {}), { status: 500 });
  // waits for a rate limit don't use up the retries a 5xx gets
  const seq = [429, 429, 500, 200];
  const u = trutoClient('tok', async () => { const s = seq.shift(); return s === 200 ? new Response('{"result":[]}') : new Response('', { status: s, headers: { 'retry-after': '0.01' } }); });
  assert.deepEqual(await u.list('ci-cd/reviews', 'a', {}), []);
});

test('a page of Slack history asks for 999 up to an edge, and comes back without text', async () => {
  let body: any;
  const t = trutoClient('tok', async (_u, o) => { body = JSON.parse(o.body); return new Response(JSON.stringify({ ok: true, messages: [{ ts: '1777629600.000200', user: 'U1', text: 'secret', reactions: [{ name: 'fire', count: 2, users: ['U2'] }] }], response_metadata: { next_cursor: 'n' } })); });
  const r = await t.history('a', { channel: 'C', oldest: 100, latest: 200 });
  assert.deepEqual([body.limit, body.oldest, body.latest], [999, '99.999999', '200.000000']);
  assert.equal(r.next, 'n');
  assert.ok(!JSON.stringify(r).includes('secret') && !JSON.stringify(r).includes('U2'));
});

test('Slack saying "ratelimited" in a normal answer is waited out, not the end of the build', async () => {
  let n = 0;
  const t = trutoClient('tok', async () => new Response(JSON.stringify(++n < 3 ? { ok: false, error: 'ratelimited' } : { ok: true, messages: [] })), 30_000, 5);
  assert.deepEqual((await t.history('a', { channel: 'C', oldest: 1, latest: 2 })).rows, []);
  assert.equal(n, 3);
  const never = trutoClient('tok', async () => new Response(JSON.stringify({ ok: false, error: 'ratelimited' })), 30_000, 1);
  await assert.rejects(never.history('a', { channel: 'C', oldest: 1, latest: 2 }), { status: 429 });
});

test('a refusal for a permission not given names the tool, not a rate limit', async () => {
  const body = '{"statusCode":403,"truto_error_insight":{"forbidden_error":{"value":{"refusal_basis":"scopes_missing"}}}}';
  const t = trutoClient('tok', async () => new Response(body, { status: 403 }));
  await assert.rejects(t.list('calendar/events', 'g', {}), { status: 403, missing: true });
  await assert.rejects(collect(t, { year: 2026, tz: 'UTC', accounts: [{ id: 'g', slot: 'calendar', integration: 'googlecalendar' }] }), { say: /^Google Calendar wasn't given every permission/ });
  await assert.rejects(trutoClient('tok', async () => new Response('', { status: 403 })).list('x', 'g', {}), { status: 403, missing: false });
});

test('the public story names an estimated channel only if its card shows it', () => {
  const team = (hidden: string[]) => ({ name: 'T', kind: 'team', accounts: [], hidden, cards: { channels: [['#big', 60000]], reactions: [['🔥', 60000]], about: ['#big', '#sixth'] } }) as any;
  assert.deepEqual(publicCards(team([]))!.about, ['#big']);
  const hidden = publicCards(team(['channels']))!;
  assert.ok(hidden.about, 'the reactions card still says about');
  assert.ok(!/#big|#sixth/.test(JSON.stringify(hidden)));
});
