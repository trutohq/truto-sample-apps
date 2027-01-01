// How each tool wants to be asked. Truto gives them all the same shape, but some need a workspace or a board named first,
// and some leave out closed work or the assignee unless told otherwise (remote_query goes to the tool as it is).
// shortcut: written from Truto's mappings and the tools' API docs; only GitHub and Slack have been run on real accounts.
type Truto = any;
const year = (n: number, m = 0, d = 1) => new Date(Date.UTC(n, m, d)).toISOString();

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<unknown>) {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()!); }));
}

// Who connected the account, for the tools Truto's unified "me" doesn't cover.
const ME: Record<string, (truto: Truto, id: string) => Promise<any>> = {
  bitbucket: async (truto, id) => { const u = await truto.raw(id, '2.0/user'); return u && { id: u.uuid }; },
  wrike: async (truto, id) => { const r = await truto.raw(id, 'api/v4/contacts', { me: true }); return (r?.data || r)?.[0]; },
};
export const whoAmI = async (truto: Truto, integration: string, id: string) => ME[integration]?.(truto, id) ?? (await truto.list('user-directory/me', id))[0];

// The ticket lists to read, each as a query. Together they hold everything closed in the year.
async function ticketQueries(truto: Truto, integration: string, id: string, y: number, me: any): Promise<any[]> {
  const since = { gte: year(y) }, spaces = () => truto.list('ticketing/workspaces', id), boards = (q = {}) => truto.list('ticketing/collections', id, q);
  switch (integration) {
    case 'asana': { // a person's tasks by workspace, a team's by project; completed_at is "completed since"
      const ws: any[] = await spaces();
      if (me) return ws.map(w => ({ workspace: { id: w.id }, assignee: { id: me.id }, completed_at: year(y) }));
      return (await Promise.all(ws.map(w => boards({ workspace: { id: w.id } })))).flat().map(p => ({ collections: { id: p.id }, completed_at: year(y) }));
    }
    case 'clickup': return (await spaces()).map((w: any) => ({ workspace: { id: w.id }, updated_at: since, remote_query: { include_closed: true } }));
    case 'mondaycom': return (await boards()).filter((b: any) => !b.updated_at || b.updated_at >= year(y)).map((b: any) => ({ collections: { id: b.id }, updated_at: since }));
    case 'shortcut': return Array.from({ length: 12 }, (_, m) => ({ completed_at: { gte: year(y, m), lte: year(y, m + 1, 0) } })); // its search stops at 1,000 results, so month by month
    case 'wrike': return [{ updated_at: since, remote_query: { fields: '["responsibleIds"]' } }];
    default: return [{ updated_at: since }]; // Jira, Linear
  }
}

// monday.com has no assignee field, only "people" columns.
const people = (t: any) => (t.remote_data?.column_values || []).filter((c: any) => c.type === 'people').flatMap((c: any) => { try { return (typeof c.value === 'string' ? JSON.parse(c.value) : c.value)?.personsAndTeams || []; } catch { return []; } });

export async function readTickets(truto: Truto, integration: string, id: string, y: number, me: any, mine: (x: any) => boolean, lean: (page: any[], remote?: boolean) => void, cap: number) {
  const seen = new Map<string, any>(); // a task can sit in two projects
  await pool(await ticketQueries(truto, integration, id, y, me), 4, async q => {
    if (seen.size >= cap) return;
    const rows = await truto.list('ticketing/tickets', id, q, (page: any[], all: any[]) => { lean(page, integration === 'mondaycom'); return all.length < cap; });
    for (const t of rows) if (!me || (integration === 'mondaycom' ? people(t) : t.assignees || []).some(mine)) seen.set(String(t.id), { created_at: t.created_at, completed_at: t.completed_at });
  });
  return [...seen.values()];
}

export type Code = { prs: { number: any; created_at: string; merged_at: string | null; repo?: string }[]; reviews: string[] };

// GitLab: merge requests across all projects in one list, which Truto's per-project list can't do.
async function gitlab(truto: Truto, id: string, y: number, me: any): Promise<Code> {
  const pages = async (path: string, q: any) => {
    const all: any[] = [];
    for (let page = 1; page <= 200; page++) { const r = await truto.raw(id, path, { ...q, per_page: 100, page }); all.push(...(r || [])); if (!(r?.length === 100)) break; }
    return all;
  };
  const q = { updated_after: year(y), state: 'all' }, key = (x: any) => `${x.project_id ?? x.target_project_id}!${x.iid ?? x.target_iid}`, found = new Map<string, any>();
  const lists = me ? [['api/v4/merge_requests', { ...q, scope: 'created_by_me' }]]
    : (await pages('api/v4/groups', { top_level_only: true, min_access_level: 20 })).map(g => [`api/v4/groups/${g.id}/merge_requests`, q]);
  await pool(lists as [string, any][], 4, async ([path, query]) => { for (const x of await pages(path, query)) found.set(key(x), { number: x.iid, created_at: x.created_at, merged_at: x.merged_at ?? null }); });
  // Approvals are GitLab's reviews, and only a person's own can be listed. So a team gets no top reviewer.
  const ok = me ? await pages('api/v4/events', { action: 'approved', after: `${y - 1}-12-31` }) : [];
  return { prs: [...found.values()], reviews: ok.filter(e => !found.has(key(e))).map(e => e.created_at) };
}

// Bitbucket keeps no merge date, so the last change to a merged pull request stands in for it. It has no list of reviews either.
async function bitbucket(truto: Truto, id: string, y: number, me: any, mine: (x: any) => boolean, lean: (page: any[]) => void): Promise<Code> {
  const prs: Code['prs'] = [], repos: any[] = [];
  for (const w of await truto.list('ci-cd/workspaces', id)) for (const r of await truto.list('ci-cd/repos', id, { workspace: { id: w.id } })) if (!r.updated_at || r.updated_at >= year(y)) repos.push([w.id, r.id]);
  await pool(repos, 4, async ([workspace, repo]) => {
    const rows = await truto.list('ci-cd/pull-requests', id, { workspace: { id: workspace }, repo: { id: repo } }, (page: any[]) => lean(page));
    for (const p of rows) if ((!me || mine(p.author)) && p.updated_at >= year(y)) prs.push({ number: p.number ?? p.id, created_at: p.created_at, merged_at: p.status === 'merged' ? p.updated_at : null });
  });
  return { prs, reviews: [] };
}
export const CODE: Record<string, typeof bitbucket> = { gitlab, bitbucket };

// GitHub's pull requests together with their reviews, up to 100 in one call, instead of one more call for each of them.
const WHO = 'author{login __typename}', REVIEWS = `nodes{submittedAt ${WHO}} pageInfo{hasNextPage endCursor}`, REPO = '$owner:String!,$repo:String!,$after:String', IN = 'repository(owner:$owner,name:$repo)';
const PRS = `query(${REPO},$n:Int!){${IN}{pullRequests(first:$n,after:$after,orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{number createdAt updatedAt mergedAt ${WHO} reviews(first:50){${REVIEWS}}}}}}`;
const MORE = `query(${REPO},$number:Int!){${IN}{pullRequest(number:$number){reviews(first:100,after:$after){${REVIEWS}}}}}`;
// Bots are named here without the "[bot]" the rest of GitHub's API gives them. A deleted account has no author at all.
const author = (a: any) => (a ? { username: a.__typename === 'Bot' && !a.login.endsWith('[bot]') ? a.login + '[bot]' : a.login } : null);

// refused: GitHub (or Truto) won't answer this kind of call, so asking for another repo is no use either.
async function askGitHub(truto: Truto, id: string, query: string, vars: any) {
  const r = await truto.graphql(id, query, vars).catch((e: any) => { throw Object.assign(e, { refused: e.status >= 400 && e.status < 500 }); });
  // Errors come with a 200, sometimes next to half an answer.
  if (r?.errors?.length || !r?.data?.repository) { const type = r?.errors?.[0]?.type; throw Object.assign(new Error(`GitHub GraphQL: ${type || r?.errors?.[0]?.message || 'no answer'}`), { refused: type === 'RATE_LIMITED', gone: ['NOT_FOUND', 'FORBIDDEN'].includes(type) }); }
  return r.data.repository;
}

export type Pull = { number: number; created_at: string; merged_at: string | null; author: any; reviews: { author: any; submitted_at: string }[] };
// Everything that changed since `start`: whatever was opened, merged or reviewed in the year changed in it.
export async function githubPulls(truto: Truto, id: string, owner: string, repo: string, start: Date, count: (n: number) => void): Promise<Pull[]> {
  const found = new Map<number, Pull>();
  let n = 100;
  for (let since = +start; ;) {
    const began = Date.now();
    let after: string | null = null, pages = 0;
    do {
      let page: any;
      // Big pull requests can make a full page too slow for GitHub, so a failed page is asked for again at half the size.
      for (;;) try { page = (await askGitHub(truto, id, PRS, { owner, repo, n, after })).pullRequests; break; } catch (e: any) { if (e.refused || e.gone || n < 20) throw e; n = n >> 1; }
      pages++;
      for (const p of page.nodes) {
        if (+new Date(p.updatedAt) < since) continue;
        const rows = [...p.reviews.nodes];
        for (let at = p.reviews.pageInfo; at.hasNextPage;) { const more = (await askGitHub(truto, id, MORE, { owner, repo, number: p.number, after: at.endCursor })).pullRequest.reviews; rows.push(...more.nodes); at = more.pageInfo; }
        // A review without a date was started and never sent.
        found.set(p.number, { number: p.number, created_at: p.createdAt, merged_at: p.mergedAt, author: author(p.author), reviews: rows.filter(r => r.submittedAt).map(r => ({ author: author(r.author), submitted_at: r.submittedAt })) });
      }
      count(found.size);
      after = page.pageInfo.hasNextPage && +new Date(page.nodes.at(-1)?.updatedAt) >= since ? page.pageInfo.endCursor : null;
    } while (after);
    // One that changed while the pages were read jumped to the front, maybe past us. So look at the front again.
    if (pages === 1) return [...found.values()];
    since = began - 6e4; // clocks differ a little
  }
}

export const capped = (r: { rows: unknown[]; next?: string }) => r.rows.length === 15 && !!r.next;

const WEEK = 7 * 86400, EVERY = 4;
// A Slack channel's year, as rows and how many messages each stands for. Up to 5,000 messages are read straight through. With more,
// every fourth week comes first: if those say the channel fits under `cap` the weeks between are read too, side by side, and
// otherwise they stand for the whole stretch. Whole weeks spread over the year, so no season or weekday is missed.
export async function readChannel(truto: Truto, id: string, channel: string, start: Date, end: Date, cap: number): Promise<{ rows: any[]; weight: number }[]> {
  const from = +start / 1000;
  const read = async (oldest: number, latest: number, pages = Infinity) => {
    const rows: any[] = [];
    let cursor: string | undefined;
    do {
      const r = await truto.history(id, { channel, oldest, latest, cursor });
      // Asked for 999 and got 15 with more to come: Slack's limit for apps outside its Marketplace, one such call a minute.
      if (capped(r)) throw Object.assign(new Error('Slack gives this app 15 messages a minute'), { status: 429, slow: true });
      rows.push(...r.rows); cursor = r.next;
    } while (cursor && --pages > 0);
    return { rows, more: !!cursor };
  };
  const all = async (spans: number[][]) => { const out: any[] = []; await pool(spans, 4, async ([a, b]) => { for (const r of (await read(a, b)).rows) out.push(r); }); return out; };
  const { rows, more } = await read(from, +end / 1000, 5);
  if (!more) return [{ rows, weight: 1 }];
  const last = Number(rows.at(-1).remote_data.ts), sample: number[][] = [], between: number[][] = [];
  let at = from;
  for (let a = from + WEEK * EVERY / 2; a < last; a += WEEK * EVERY) { const b = Math.min(a + WEEK, last); sample.push([a, b]); between.push([at, a]); at = b; }
  if (at < last) between.push([at, last]);
  const some = await all(sample), weight = (last - from) / sample.reduce((n, [a, b]) => n + b - a, 0);
  if (sample.length && rows.length + some.length * weight > cap) return [{ rows, weight: 1 }, { rows: some, weight }];
  return [{ rows: [...rows, ...some, ...await all(between)], weight: 1 }];
}
