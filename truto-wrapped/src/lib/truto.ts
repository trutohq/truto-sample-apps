// The only place that talks to Truto. Server-side only: the API token never reaches a browser.

const BASE = process.env.TRUTO_API_URL || 'https://api.truto.one';

// Truto takes nested query params in bracket form: channel[id]=C123.
function qs(obj: Record<string, any>, pre = ''): string {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = pre ? `${pre}[${k}]` : k;
    if (v === undefined || v === null) return [];
    return typeof v === 'object' ? [qs(v, key)] : [`${encodeURIComponent(key)}=${encodeURIComponent(v)}`];
  }).filter(Boolean).join('&');
}

export function trutoClient(token, fetchImpl = fetch, timeout = 30_000, slackWait = 20_000) {
  let lastSearch = 0, nextHistory = 0;
  if (!token) throw new Error('TRUTO_API_TOKEN is not set');
  async function call(method: string, path: string, { query, body, read = method === 'GET' }: { query?: Record<string, any>; body?: unknown; read?: boolean } = {}) {
    for (let attempt = 0, faults = 0; ; attempt++) {
      let res: Response, text: string;
      try {
        res = await fetchImpl(`${BASE}${path}${query ? '?' + qs(query) : ''}`, {
          method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
          body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout),
        });
        text = await res.text();
      } catch (e) {
        // No answer in time, or the connection dropped. Only reads are safe to send again.
        if (read && attempt < 2) continue;
        throw e;
      }
      // As long as the tool asks for, unless that is most of an hour: then the caller decides.
      const asked = Number(res.headers.get('retry-after')), after = asked || 2 ** attempt;
      // GitHub's "too many at once" is a 403 that says how long to wait; a 403 that doesn't is a real no.
      if ((res.status === 429 || (res.status === 403 && asked)) && attempt < 5 && after <= 90) { await new Promise(r => setTimeout(r, 1000 * after)); continue; }
      // A 5xx is often a passing fault, so a read goes again, twice at most.
      if (read && res.status >= 500 && faults++ < 2) { await new Promise(r => setTimeout(r, 1000 * faults)); continue; }
      // missing: the tool refused because a permission wasn't given at sign-in (Truto says so in its error).
      // saml: a GitHub organization wants its own sign-in for this connection first. Neither passes on retry.
      if (!res.ok) throw Object.assign(new Error(`Truto ${method} ${path} → ${res.status}: ${text.slice(0, 300)}`), { status: res.status, missing: res.status === 403 && text.includes('"scopes_missing"'), saml: res.status === 403 && text.includes('SAML enforcement') });
      return text ? JSON.parse(text) : null;
    }
  }
  return {
    linkToken: (tenant_id, scopes) => call('POST', '/link-token', { body: { tenant_id, ...(scopes && { scopes }) } }),
    account: id => call('GET', `/integrated-account/${encodeURIComponent(id)}`),
    // Every connection Wrapped made in this Truto environment (their tenants start with "wrapped-"), for the hourly clean-up.
    async ours() {
      const out: { id: string; tenant_id: string; created_at: string }[] = [];
      let cursor: string | undefined;
      do {
        const r = await call('GET', '/integrated-account', { query: { limit: 100, next_cursor: cursor } });
        for (const a of r?.result || []) if (String(a.tenant_id).startsWith('wrapped-')) out.push({ id: a.id, tenant_id: a.tenant_id, created_at: a.created_at });
        cursor = r?.next_cursor || undefined;
      } while (cursor);
      return out;
    },
    deleteAccount: id => call('DELETE', `/integrated-account/${encodeURIComponent(id)}`),
    // GitHub search through Truto's proxy (search-issues → GET /search/issues). Search allows ~30 calls a minute,
    // so calls are spaced 2.1 s apart. GitHub returns at most 1,000 results per query: the caller splits a bigger one.
    async search(resource, integrated_account_id, q) {
      const all: any[] = [];
      for (let page = 1; page <= 10; page++) {
        const wait = lastSearch + 2100 - Date.now();
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        lastSearch = Date.now();
        const r = await call('GET', `/proxy/${resource}`, { query: { integrated_account_id, q, per_page: 100, page } });
        const items = Array.isArray(r?.result) ? r.result : r?.result?.items || r?.items || [];
        all.push(...items);
        if (items.length < 100) break;
      }
      return all;
    },
    // Anything of the tool's own API that Truto has no resource for. Read only, also with a body: some reads are POSTs.
    async raw(integrated_account_id, path, query = {}, body?: unknown) {
      const r = await call(body ? 'POST' : 'GET', `/custom/${path}`, { query: { ...query, integrated_account_id }, body, read: true });
      return r?.result ?? r;
    },
    graphql(integrated_account_id, query, variables) { return this.raw(integrated_account_id, 'graphql', {}, { query, variables }); },
    // One page of a Slack channel, newest first, from oldest up to but not including latest (in Slack's seconds). Slack gives
    // 999 messages a call this way; Truto's unified list gives 200. Slack allows about 50 calls a minute, so they start 1.2 s apart.
    async history(integrated_account_id, { channel, oldest, latest, cursor }: { channel: string; oldest: number; latest: number; cursor?: string }) {
      const at = Math.max(Date.now(), nextHistory);
      nextHistory = at + 1200;
      await new Promise(r => setTimeout(r, at - Date.now()));
      let b: any;
      // Slack's "slow down" can come back as a normal answer with ok: false: wait and ask again, up to three times.
      for (let tries = 0; ; tries++) {
        b = await this.raw(integrated_account_id, 'api/conversations.history', {}, { channel, oldest: (oldest - 1e-6).toFixed(6), latest: latest.toFixed(6), limit: 999, cursor });
        if (b?.ok || b?.error !== 'ratelimited' || tries === 3) break;
        await new Promise(r => setTimeout(r, slackWait * (tries + 1)));
      }
      if (!b?.ok) throw Object.assign(new Error(`Slack: ${b?.error || 'no answer'}`), { status: b?.error === 'ratelimited' ? 429 : 400 });
      // Same shape as Truto's unified messages, without the text.
      const rows = b.messages.map(m => ({ created_at: new Date(m.ts * 1000).toISOString(), author: { id: m.user }, remote_data: { ts: m.ts, subtype: m.subtype, bot_id: m.bot_id, reply_count: m.reply_count, reply_users: m.reply_users, reply_users_count: m.reply_users_count, reactions: m.reactions?.map(r => ({ name: r.name, count: r.count })) } }));
      return { rows, next: b.response_metadata?.next_cursor || undefined };
    },
    // Puts the bot in one public channel the person picked, so it can read it. The only write Wrapped makes; Slack posts "joined" there.
    async join(integrated_account_id, channel) {
      const b = await call('POST', '/custom/api/conversations.join', { query: { integrated_account_id }, body: { channel } });
      const r = b?.result ?? b;
      if (!r?.ok) throw new Error(`Slack: ${r?.error || 'no answer'}`);
    },
    // The workspace's custom emoji, { name: url }. Not a Truto resource yet, so it goes through Truto's passthrough to Slack.
    async emoji(integrated_account_id) {
      const b = await this.raw(integrated_account_id, 'api/emoji.list');
      if (!b?.emoji) throw new Error(b?.error || 'no emoji list');
      return b.emoji;
    },
    // Walks every page of a unified list. onPage can return false to stop early.
    async list(resource, integrated_account_id, query = {}, onPage) {
      const all: any[] = [];
      let next_cursor;
      do {
        const r = await call('GET', `/unified/${resource}`, { query: { ...query, integrated_account_id, limit: 100, next_cursor } });
        all.push(...(r.result || []));
        next_cursor = r.next_cursor;
        if (onPage && onPage(r.result || [], all) === false) break;
      } while (next_cursor);
      return all;
    },
  };
}
