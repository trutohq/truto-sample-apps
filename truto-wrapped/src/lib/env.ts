// Where the server gets Truto and storage: the Worker's bindings (in dev, .env and a local KV).
import { trutoClient } from './truto.ts';
import { mockTruto } from './mock.ts';
import { recorder, replayer } from './replay.ts';
import type { Store, Truto } from './teams.ts';
import type { TeamStore } from './teamstore.ts';

export type Env = { WRAPPED: KVNamespace; TEAMS: DurableObjectNamespace<TeamStore>; ASSETS: Fetcher; BUILD: Workflow<{ id: string; run: string }>; LIMIT: RateLimit; MCP_LIMIT: RateLimit; CREATE_LIMIT: RateLimit; TRUTO_API_TOKEN?: string; TRUTO_MOCK?: string; TRUTO_REPLAY?: string; TRUTO_RECORD?: string; PHOTOS?: string };

// KV takes one write a second per key and refuses the rest with a 429, so a refused write waits and goes again.
export async function putRetry(write: () => Promise<void>, wait = 1100) {
  for (let i = 0; ; i++) try { return await write(); } catch (e) { if (i === 3) throw e; await new Promise(r => setTimeout(r, wait)); }
}

export function server(env: Env) {
  const kv = env.WRAPPED;
  const kvGet = async (k: string) => { const s = await kv.get(k); return s ? JSON.parse(s) : null; };
  // team:<id> and connect:<key> live in Durable Objects, which every location sees at once: a connect link works the moment Claude
  // hands it out (KV can take a minute elsewhere). Everything else (share links, progress, recordings) is in KV.
  const team = (k: string) => (k.startsWith('team:') ? env.TEAMS.get(env.TEAMS.idFromName(k.slice(5))) : k.startsWith('connect:') ? env.TEAMS.get(env.TEAMS.idFromName(k)) : null);
  const read = async (k: string) => {
    const r = await team(k)!.read();
    return r.value ? r : { value: await kvGet(k), version: r.version }; // a Wrapped from before the move: the first write brings it over
  };
  const store: Store = {
    get: async k => (team(k) ? (await read(k)).value : kvGet(k)),
    put: async (k, val, ttl) => { const t = team(k); if (t) { if (!(await t.write(val, (await t.read()).version))) throw new Error('Someone else wrote first'); return; } await putRetry(() => kv.put(k, JSON.stringify(val), ttl ? { expirationTtl: ttl } : undefined)); },
    delete: async k => { const t = team(k); if (t) { await t.remove(); await kv.delete(k); return; } await kv.delete(k); },
    read, putIf: (k, val, version) => team(k)!.write(val, version),
  };
  const replay = env.TRUTO_REPLAY === '1', mock = env.TRUTO_MOCK === '1' || replay;
  let truto: Truto = mock ? mockTruto() : trutoClient(env.TRUTO_API_TOKEN);
  if (replay) truto = replayer(mockTruto(), store);
  else if (env.TRUTO_RECORD === '1') truto = recorder(truto, store);
  // Profile photos (as pixels, or for Claude to draw from) only where PHOTOS=1: off on Truto's own site, on in your own copy.
  return { truto, store, mock, photos: env.PHOTOS === '1' };
}
