// The JSON API and the MCP server. Everything else is a static file (see wrangler.jsonc).
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { routePath } from 'hono/route';
import { queueBuild } from './build.ts';
import { handleMcp } from './mcp.ts';
import { server, type Env } from './lib/env.ts';
import * as W from './lib/teams.ts';
import { toolFor } from './lib/tools.ts';

const app = new Hono<{ Bindings: Env; Variables: ReturnType<typeof server> }>();
const body = async (req: { text(): Promise<string> }) => {
  const s = await req.text();
  let v; try { v = s ? JSON.parse(s) : {}; } catch { throw new W.HttpError(400, 'Bad JSON'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new W.HttpError(400, 'Send a JSON object');
  return v;
};

app.use(bodyLimit({ maxSize: 1e5, onError: c => c.json({ error: 'Body too large' }, 413) }));
app.use(async (c, next) => {
  const key = c.req.header('cf-connecting-ip') || 'local';
  if (!(await (c.req.path === '/mcp' ? c.env.MCP_LIMIT : c.env.LIMIT).limit({ key })).success) return c.json({ error: 'Too many requests. Wait a minute and try again.' }, 429);
  const { truto, store, mock, photos } = server(c.env);
  c.set('truto', truto); c.set('store', store); c.set('mock', mock); c.set('photos', photos);
  c.header('cache-control', 'no-store');
  c.header('referrer-policy', 'no-referrer'); c.header('x-content-type-options', 'nosniff'); // public/_headers doesn't reach what the worker serves, like /?t=
  await next();
});
app.notFound(c => c.json({ error: 'Not found' }, 404));
app.onError((e, c) => {
  if (e instanceof W.HttpError) return c.json({ error: e.message }, e.status as any);
  console.error(c.req.method, routePath(c), (e as any).status ?? e); // the route, not the URL: a Wrapped's id is its admin key
  return c.json({ error: 'Server error' }, 500);
});

// The public cards
app.get('/api/wrapped/:share', async c => c.json(await W.wrappedFor(c.var.store, c.req.param('share'), c.var.photos)));

// Without photos, a Wrapped never turns them on, so a build never reads one.
const edits = async (c: any) => { const b = await body(c.req); if (!c.var.photos) { delete b.usePhoto; delete b.draw; } return b; };
// Creating one costs storage, so it has its own, lower limit per address.
const canCreate = async (c: any) => (await c.env.CREATE_LIMIT.limit({ key: c.req.header('cf-connecting-ip') || 'local' })).success;
app.post('/api/teams', async c => !(await canCreate(c)) ? c.json({ error: 'Too many new Wrapped stories from here. Wait a minute and try again.' }, 429) : c.json(W.view(await W.create(c.var.store, await edits(c)), c.var.mock, c.var.photos), 201));
app.get('/api/teams/:id', async c => c.json(W.view(await W.load(c.var.store, c.req.param('id')), c.var.mock, c.var.photos)));
app.patch('/api/teams/:id', async c => c.json(W.view(await W.patch(c.var.store, c.req.param('id'), await edits(c)), c.var.mock, c.var.photos)));
app.delete('/api/teams/:id', async c => { await W.remove(c.var.store, c.var.truto, c.req.param('id')); return c.json({ deleted: true }); });

app.post('/api/teams/:id/link-token', async c => {
  const t = await W.load(c.var.store, c.req.param('id'));
  // Only for a tool Wrapped reads, so every sign-in carries its short permission list (none: Truto's default list).
  return c.json(await linkToken(c.var.truto, t, await body(c.req)));
});
async function linkToken(truto: W.Truto, t: W.Team, b: any) {
  const tool = toolFor(b.integration);
  if (!tool) throw new W.HttpError(400, 'Pick one of the tools Wrapped reads');
  return { link_token: (await truto.linkToken(W.tenant(t), tool.scopes)).link_token };
}
app.post('/api/teams/:id/accounts', async c => c.json(W.view(await W.addAccount(c.var.store, c.var.truto, c.req.param('id'), (await body(c.req)).integrated_account_id), c.var.mock, c.var.photos)));
app.post('/api/teams/:id/disconnect', async c => c.json(W.view(await W.disconnect(c.var.store, c.var.truto, c.req.param('id'), (await body(c.req)).slot), c.var.mock, c.var.photos)));
app.get('/api/teams/:id/channels', async c => c.json(await W.channels(c.var.store, c.var.truto, c.req.param('id'))));

// The /connect page's own key: for a day it can only see the name, connect tools and skip one. Never manage or delete.
app.get('/api/connect/:key', async c => c.json(W.connectView(await W.connectTeam(c.var.store, c.req.param('key')), c.var.photos)));
app.patch('/api/connect/:key', async c => { const t = await W.connectTeam(c.var.store, c.req.param('key')), b = await body(c.req); return c.json(W.connectView(await W.patch(c.var.store, t.id, { wants: b.wants }), c.var.photos)); });
app.post('/api/connect/:key/link-token', async c => c.json(await linkToken(c.var.truto, await W.connectTeam(c.var.store, c.req.param('key')), await body(c.req))));
app.post('/api/connect/:key/accounts', async c => { const t = await W.connectTeam(c.var.store, c.req.param('key')); return c.json(W.connectView(await W.addAccount(c.var.store, c.var.truto, t.id, (await body(c.req)).integrated_account_id), c.var.photos)); });

// Starts the build and answers at once; the page asks for /teams/:id until it is done.
app.post('/api/teams/:id/build', async c => c.json(W.view(await queueBuild(c.env, c.var.store, c.req.param('id')), c.var.mock, c.var.photos), 202));

// The same Wrapped, for Claude and other AI apps (see mcp.ts).
app.post('/mcp', c => handleMcp(c.req.raw, { store: c.var.store, truto: c.var.truto, origin: new URL(c.req.url).origin, photos: c.var.photos, canCreate: () => canCreate(c), queue: id => queueBuild(c.env, c.var.store, id) }));
app.all('/mcp', c => c.json({ error: 'Add this address to an AI app as an MCP server' }, 405, { allow: 'POST' }));

// The pages themselves, with link-preview tags that point at this site. A generic card: no names, no private ids.
const page = async (c: any) => {
  const res = await c.env.ASSETS.fetch(new URL('/', c.req.url));
  const origin = new URL(c.req.url).origin, url = origin + c.req.path;
  return new HTMLRewriter()
    .on('meta[property="og:image"], meta[name="twitter:image"]', { element: e => { e.setAttribute('content', origin + '/og.png'); } })
    .on('meta[property="og:url"]', { element: e => { e.setAttribute('content', url); } })
    .transform(new Response(res.body, res));
};
app.get('/', page);
app.get('/w', page);

export { BuildWorkflow } from './build.ts';
export { TeamStore } from './lib/teamstore.ts';
export default {
  fetch: app.fetch,
  // The hourly clean-up of connections nobody built with (wrangler.jsonc triggers).
  scheduled: (_e: ScheduledController, env: Env, ctx: ExecutionContext) => { const { store, truto } = server(env); ctx.waitUntil(W.sweep(store, truto).then(g => console.log('clean-up deleted', g.length, 'connections'))); },
};
