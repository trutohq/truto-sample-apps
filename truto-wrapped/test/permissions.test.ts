// Fewest permissions: each sign-in asks only for what Wrapped reads, and Slack joins only the channels picked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collect } from '../src/lib/collect.ts';
import { TOOLS } from '../src/lib/tools.ts';
import { trutoClient } from '../src/lib/truto.ts';

test('every sign-in asks for a short list, and nothing that writes except GitHub repo and Slack join', () => {
  const writes = /write|manage|admin|modify|ReadWrite|^api$|^default$/i;
  for (const t of TOOLS) {
    if (!t.scopes) { assert.ok(['clickup', 'mondaycom', 'shortcut'].includes(t.id), t.id); continue; }
    assert.ok(t.scopes.length <= 5, t.id);
    for (const s of t.scopes) assert.ok(!writes.test(s.split('/').pop()!), `${t.id} ${s}`);
  }
  assert.deepEqual(TOOLS.find(t => t.id === 'slack')!.scopes!.filter(s => /join|write/.test(s)), ['channels:join']);
});

test('the link token carries the list, and leaves the integration default when there is none', async () => {
  const sent: any[] = [];
  const t = trutoClient('tok', async (_u, o) => { sent.push(JSON.parse(o.body)); return new Response('{"link_token":"x"}'); });
  await t.linkToken('ten', ['read_api']);
  await t.linkToken('ten');
  assert.deepEqual(sent, [{ tenant_id: 'ten', scopes: ['read_api'] }, { tenant_id: 'ten' }]);
});

test('Slack joins a picked channel it is not in before reading it, and skips it if it cannot', async () => {
  const calls: string[] = [];
  const truto: any = {
    list: async r => (r === 'instant-messaging/channels'
      ? [{ id: 'IN', name: 'in', type: 'channel', remote_data: { is_member: true } }, { id: 'OUT', name: 'out', type: 'channel', remote_data: { is_member: false } }, { id: 'NO', name: 'no', type: 'channel', remote_data: { is_member: false } }]
      : []),
    join: async (_id, ch) => { calls.push('join ' + ch); if (ch === 'NO') throw new Error('Slack: missing_scope'); },
    history: async (_id, q) => { calls.push('read ' + q.channel); return { rows: [] }; },
  };
  await collect(truto, { year: 2026, tz: 'UTC', channels: [{ id: 'IN', name: 'in' }, { id: 'OUT', name: 'out' }, { id: 'NO', name: 'no' }], accounts: [{ id: 's', slot: 'chat', integration: 'slack' }] } as any);
  assert.ok(!calls.includes('join IN'));
  assert.ok(calls.indexOf('join OUT') < calls.indexOf('read OUT') && calls.includes('read OUT'));
  assert.ok(calls.includes('join NO') && !calls.includes('read NO'));
});

test('a connection Wrapped drops is deleted in Truto: a second sign-in in the same slot, or a tool it cannot read', async () => {
  const W = await import('../src/lib/teams.ts');
  const kv = new Map<string, any>(), store = { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, structuredClone(v)); }, delete: async k => { kv.delete(k); } };
  const t = await W.create(store, { kind: 'me', name: 'A' });
  const deleted: string[] = [];
  const truto: any = { account: async iaid => ({ tenant_id: W.tenant(t), integration: { name: iaid.split('.')[0] } }), deleteAccount: async iaid => { deleted.push(iaid); } };
  await W.addAccount(store, truto, t.id, 'github.1');
  await W.addAccount(store, truto, t.id, 'gitlab.2');
  assert.deepEqual(deleted, ['github.1']);
  assert.deepEqual((await W.load(store, t.id)).accounts.filter(a => a.id).map(a => a.id), ['gitlab.2']);
  await assert.rejects(W.addAccount(store, truto, t.id, 'hubspot.3'), /not supported/);
  assert.deepEqual(deleted, ['github.1', 'hubspot.3']);
  // A sign-in that couldn't finish is deleted at once.
  truto.account = async iaid => ({ tenant_id: W.tenant(t), integration: { name: 'googlecalendar' }, status: 'post_install_error', id: iaid });
  await assert.rejects(W.addAccount(store, truto, t.id, 'gcal.4'), /Google Calendar didn't finish/);
  assert.deepEqual(deleted, ['github.1', 'hubspot.3', 'gcal.4']);
  assert.ok(!(await W.load(store, t.id)).accounts.some(a => a.id === 'gcal.4'));
  // Google's calendar box left unticked: signed in, but no calendar access. Deleted at once, and the person is told which box.
  truto.account = async iaid => ({ tenant_id: W.tenant(t), integration: { name: 'googlecalendar' }, status: 'active', id: iaid, context: { oauth: { token: { scope: 'openid https://www.googleapis.com/auth/userinfo.email' } } } });
  await assert.rejects(W.addAccount(store, truto, t.id, 'gcal.5'), /See events on all your calendars/);
  assert.deepEqual(deleted, ['github.1', 'hubspot.3', 'gcal.4', 'gcal.5']);
});

test('the hourly clean-up deletes connections a day old, but not a build still going, and never another tenant', async () => {
  const W = await import('../src/lib/teams.ts');
  const kv = new Map<string, any>(), store = { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, structuredClone(v)); }, delete: async k => { kv.delete(k); } };
  const idle = await W.create(store, { kind: 'me', name: 'A' }), busy = await W.create(store, { kind: 'me', name: 'B' });
  const now = Date.now(), old = new Date(now - 2 * W.DAY).toISOString(), fresh = new Date(now - 3600e3).toISOString();
  kv.set(`team:${idle.id}`, { ...kv.get(`team:${idle.id}`), accounts: [{ id: 'a1', integration: 'github', slot: 'code' }] });
  kv.set(`team:${busy.id}`, { ...kv.get(`team:${busy.id}`), accounts: [{ id: 'b1', integration: 'github', slot: 'code' }], resume: { reviewed: [] } });
  const deleted: string[] = [];
  const truto: any = {
    ours: async () => [{ id: 'a1', tenant_id: W.tenant(idle), created_at: old }, { id: 'b1', tenant_id: W.tenant(busy), created_at: old },
      { id: 'c1', tenant_id: W.tenant(idle), created_at: fresh }, { id: 'd1', tenant_id: 'wrapped-gone-long-ago-xxxxx', created_at: old }],
    deleteAccount: async iaid => { deleted.push(iaid); },
  };
  assert.deepEqual(await W.sweep(store, truto, now), ['a1', 'd1']);
  assert.deepEqual(deleted, ['a1', 'd1']);
  assert.equal(kv.get(`team:${idle.id}`).accounts[0].id, null);
  const listed: any[] = [];
  const { trutoClient } = await import('../src/lib/truto.ts');
  const t = trutoClient('tok', async u => { listed.push(u); return new Response(JSON.stringify(listed.length === 1 ? { result: [{ id: 'x', tenant_id: 'someone-else' }, { id: 'y', tenant_id: 'wrapped-abc', created_at: old }], next_cursor: 'n' } : { result: [] })); });
  assert.deepEqual((await t.ours()).map(a => a.id), ['y']);
});

test('a connect link stops working a day after the Wrapped was made', async () => {
  const W = await import('../src/lib/teams.ts');
  const now = Date.now();
  assert.equal(W.connectExpired({ connect: 'k', created: new Date(now - 3600e3).toISOString() } as any, now), false);
  assert.equal(W.connectExpired({ connect: 'k', created: new Date(now - 2 * W.DAY).toISOString() } as any, now), true);
  assert.equal(W.connectExpired({} as any, now), true); // made before connect links had their own key: no link at all
});

test('the connect key only connects: not the admin key, sees no admin data, and expires', async () => {
  const W = await import('../src/lib/teams.ts');
  const m = new Map(), store = { get: async k => structuredClone(m.get(k) ?? null), put: async (k, v) => void m.set(k, structuredClone(v)), delete: async k => void m.delete(k) };
  const t = await W.create(store, { kind: 'team', name: 'Crew' });
  assert.ok(t.connect && t.connect !== t.id && t.connect !== t.share);
  assert.ok(!W.tenant(t).includes(t.id)); // Truto's sign-in can show the tenant, so it never holds the admin key
  const v = W.connectView(await W.connectTeam(store, t.connect));
  assert.deepEqual(Object.keys(v).sort(), ['accounts', 'connectExpired', 'kind', 'name', 'photos', 'wants']);
  await assert.rejects(W.connectTeam(store, t.id), /doesn't work/); // the admin id is no connect key
  await assert.rejects(W.connectTeam(store, t.share), /doesn't work/);
  m.set(`team:${t.id}`, { ...m.get(`team:${t.id}`), created: new Date(Date.now() - 2 * W.DAY).toISOString() });
  await assert.rejects(W.connectTeam(store, t.connect), e => e.status === 410);
});

test("a team Wrapped takes no calendar: the connection is deleted at once", async () => {
  const W = await import('../src/lib/teams.ts'), m = new Map(), deleted: string[] = [];
  const store = { get: async k => structuredClone(m.get(k) ?? null), put: async (k, v) => void m.set(k, structuredClone(v)), delete: async k => void m.delete(k) };
  const t = await W.create(store, { kind: 'team', name: 'Crew', wants: ['github', 'googlecalendar'] });
  assert.deepEqual(t.wants, ['github']);
  const truto = { account: async () => ({ tenant_id: W.tenant(t), integration: 'googlecalendar', status: 'active' }), deleteAccount: async (id: string) => void deleted.push(id) } as any;
  await assert.rejects(W.addAccount(store, truto, t.id, 'cal.1'), /only goes in a personal Wrapped/);
  assert.deepEqual(deleted, ['cal.1']);
  assert.equal((await W.load(store, t.id)).accounts.length, 0);
});

test('edits that land at once all count, and only one build starts', async () => {
  const W = await import('../src/lib/teams.ts');
  // A store like the Durable Object: a write fails if someone wrote since it was read. Each call yields, so the calls interleave.
  const m = new Map(), n = new Map(), tick = () => new Promise(r => setTimeout(r, Math.random() * 3));
  const store = {
    get: async k => { await tick(); return structuredClone(m.get(k) ?? null); }, put: async (k, v) => { await tick(); m.set(k, structuredClone(v)); n.set(k, (n.get(k) || 0) + 1); }, delete: async k => void m.delete(k),
    read: async k => { await tick(); return { value: structuredClone(m.get(k) ?? null), version: n.get(k) || 0 }; },
    putIf: async (k, v, ver) => { await tick(); if ((n.get(k) || 0) !== ver) return false; m.set(k, structuredClone(v)); n.set(k, ver + 1); return true; },
  };
  const t = await W.create(store, { kind: 'me', name: 'Crew' });
  await Promise.all(['a', 'b', 'c', 'd'].map(x => W.patch(store, t.id, { channels: [] }).then(() => W.patch(store, t.id, { hidden: [x] }))));
  await Promise.all(['github', 'slack', 'jira', 'googlecalendar'].map((integration, i) =>
    W.addAccount(store, { account: async () => ({ tenant_id: W.tenant(t), integration }), deleteAccount: async () => {} } as any, t.id, 'acc' + i)));
  assert.equal((await W.load(store, t.id)).accounts.length, 4);
  await W.patch(store, t.id, { channels: [{ id: 'C1', name: 'general' }] });
  const runs = await Promise.allSettled([1, 2, 3, 4, 5].map(() => W.startBuild(store, t.id)));
  assert.equal(runs.filter(r => r.status === 'fulfilled').length, 1);
  assert.ok(runs.filter(r => r.status === 'rejected').every(r => r.reason.status === 409));
});

test('names lose direction and control characters, and are never cut inside an emoji', async () => {
  const W = await import('../src/lib/teams.ts');
  const m = new Map(), store = { get: async k => m.get(k) ?? null, put: async (k, v) => void m.set(k, v), delete: async k => void m.delete(k) };
  assert.equal((await W.create(store, { kind: 'me', name: 'Eve\u202E6202\u0007' })).name, 'Eve6202');
  const name = (await W.create(store, { kind: 'me', name: 'x'.repeat(38) + '👩‍👩‍👧' })).name;
  assert.equal(name, 'x'.repeat(38)); // the family emoji would not fit whole, so it is left out
});

test('the clean-up treats a build that went silent as stopped, so its connections go after a day', async () => {
  const W = await import('../src/lib/teams.ts');
  const kv = new Map<string, any>(), store = { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, structuredClone(v)); }, delete: async k => { kv.delete(k); } };
  const t = await W.create(store, { kind: 'me', name: 'A' }), old = new Date(Date.now() - 2 * W.DAY).toISOString();
  kv.set(`team:${t.id}`, { ...kv.get(`team:${t.id}`), accounts: [{ id: 'a1', integration: 'github', slot: 'code' }], build: { state: 'running', started: old, counts: {} } });
  assert.deepEqual(await W.sweep(store, { ours: async () => [{ id: 'a1', tenant_id: W.tenant(t), created_at: old }], deleteAccount: async () => {} } as any), ['a1']);
});

test('an account connected under another Wrapped is refused, and nothing is deleted', async () => {
  const W = await import('../src/lib/teams.ts');
  const kv = new Map<string, any>(), store = { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, structuredClone(v)); }, delete: async k => { kv.delete(k); } };
  const mine = await W.create(store, { kind: 'me', name: 'A' }), theirs = await W.create(store, { kind: 'me', name: 'B' });
  const deleted: string[] = [];
  const truto: any = { account: async () => ({ tenant_id: W.tenant(theirs), integration: { name: 'github' } }), deleteAccount: async iaid => { deleted.push(iaid); } };
  await assert.rejects(W.addAccount(store, truto, mine.id, 'github.9'), (e: any) => e.status === 403);
  assert.deepEqual(deleted, []);
  assert.deepEqual((await W.load(store, mine.id)).accounts.filter(a => a.id), []);
});

test('a late or replayed build run does nothing, and its results never overwrite a newer run', async () => {
  const W = await import('../src/lib/teams.ts');
  const kv = new Map<string, any>(), store = { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, structuredClone(v)); }, delete: async k => { kv.delete(k); } };
  const t = await W.create(store, { kind: 'me', name: 'A' });
  await W.addAccount(store, { account: async () => ({ tenant_id: W.tenant(t), integration: { name: 'github' } }), deleteAccount: async () => {} } as any, t.id, 'github.1');
  const a = await W.startBuild(store, t.id), runA = a.build!.run!;
  await W.stopBuild(store, t.id);
  const b = await W.startBuild(store, t.id), runB = b.build!.run!;
  assert.notEqual(runA, runB);
  assert.equal(await W.startedBuild(store, t.id, runA), null);
  assert.equal((await W.startedBuild(store, t.id, runB))!.build!.run, runB);
  // Run A finishing late (with what it loaded back then) leaves run B's state alone.
  const failing: any = { list: async () => { throw Object.assign(new Error('x'), { status: 500 }); }, deleteAccount: async () => {} };
  const after = await W.build(store, failing, a);
  assert.equal(after.build!.run, runB);
  assert.equal(after.build!.state, 'running');
});
