// Truto Wrapped's server logic, free of HTTP: create a Wrapped, connect accounts, build, share, delete.
// Storage is a small key-value store (Cloudflare KV in production, a Map in tests):
//   team:<id>   the whole Wrapped (only card totals, never raw records)
//   share:<id>  -> team id, for the public player
//   progress:<id>  a running build's counts and when it was last heard from; apart from team:<id>, so it can't undo an edit
import { collect, listChannels, slotOf } from './collect.ts';
import { capped } from './sources.ts';
import type { Face } from './collect.ts';
import { SLOW, TOOLS, toolFor } from './tools.ts';
import { cleanLook, type Look } from './look.ts';
import { wrappedYear } from './year.ts';

// read/putIf, where the store has them (a Durable Object per Wrapped in production), make edits safe when two land at once.
export type Store = {
  get(k: string): Promise<any>; put(k: string, v: unknown, ttl?: number): Promise<void>; delete(k: string): Promise<void>;
  read?(k: string): Promise<{ value: any; version: number }>; putIf?(k: string, v: unknown, version: number): Promise<boolean>;
};
// The calls Wrapped makes to Truto (trutoClient in production, mockTruto and the replayer in dev and tests).
export type Truto = {
  linkToken(tenant_id: string, scopes?: string[]): Promise<{ link_token: string }>;
  account(id: string): Promise<any>;
  deleteAccount(id: string): Promise<unknown>;
  list(resource: string, accountId: string, query?: object, onPage?: (page: any[], all: any[]) => unknown): Promise<any[]>;
  graphql?(accountId: string, query: string, variables: object): Promise<any>;
  history?(accountId: string, q: { channel: string; oldest: number; latest: number; cursor?: string }): Promise<{ rows: any[]; next?: string }>;
  search?(resource: string, accountId: string, q: string): Promise<any[]>;
  emoji?(accountId: string): Promise<Record<string, string>>;
  join?(accountId: string, channel: string): Promise<void>;
  ours?(): Promise<{ id: string; tenant_id: string; created_at: string }[]>;
};
export type Account = { id: string | null; integration: string; slot: string; slow?: boolean }; // slow: Slack gives this workspace 15 messages a minute, too few to count
export type Team = {
  id: string; share: string; connect?: string; kind: 'me' | 'team'; name: string; tz: string; year: number; created?: string;
  accounts: Account[]; channels: { id: string; name: string }[];
  build: null | { state: 'running' | 'done' | 'error'; started?: string; finished?: string; counts: Record<string, number>; error?: string | null; note?: string; story?: boolean; run?: string }; // story: the cards are playable, though reviews are still being read
  cards: any; hidden: string[]; consent: boolean; reviewerName: string; reviewerFor?: string; // whose login that name and yes are for
  look?: Look; usePhoto?: boolean; // the person's own character, and whether Slack photos are used: theirs as its head, or the team's faces
  draw?: boolean; // an assistant draws the teammates from their photos, instead of the photos playing as pixels
  noFaces?: string[]; // Slack ids of people taken out of the team's story
  wants?: string[]; // tools they told Claude they use, so it knows what to wait for
  resume?: { reviewed: string[]; reviews: any[] };
  ai?: boolean; // their answer to "add cards from my AI coding?" (Just me only); asked up front so the assistant adds them while the story builds
  extra?: Extra[]; // cards an assistant added from numbers Truto can't see (set_extra_cards), played before the work type
};
// A card of the person's own: a big number, a top 3, or one statement. Plain text only, in the story's colours.
export const EXTRA_COLOURS = ['lime', 'cobalt', 'tomato', 'pink', 'sun', 'teal', 'lilac', 'ink'] as const;
export const EXTRA_MAX = { cards: 5, label: 40, value: 12, line: 70, rows: 3, name: 24, rowValue: 10 };
export type Extra = { layout: 'number' | 'list' | 'line'; colour: typeof EXTRA_COLOURS[number]; label: string; value?: string; line?: string; rows?: { name: string; value: string }[]; emoji?: string };
const PICTURE = /^(\p{Extended_Pictographic}|\p{Regional_Indicator}{2})/u;
// Refuses what doesn't make a card (so the assistant hears why) and trims what's too long.
export function cleanExtra(list: unknown): Extra[] {
  if (!Array.isArray(list)) throw new HttpError(400, 'cards must be a list');
  if (list.length > EXTRA_MAX.cards) throw new HttpError(400, `At most ${EXTRA_MAX.cards} cards`);
  return list.map((c: any, i) => {
    const layout = c?.layout, colour = EXTRA_COLOURS.includes(c?.colour) ? c.colour : EXTRA_COLOURS[i], label = str(c?.label, EXTRA_MAX.label), M = EXTRA_MAX;
    if (!['number', 'list', 'line'].includes(layout)) throw new HttpError(400, `Card ${i + 1}: layout is number, list or line`);
    if (!label) throw new HttpError(400, `Card ${i + 1}: a label is needed`);
    const first = [...graphemes.segment(str(c.emoji, 20))][0]?.segment, pic = first && PICTURE.test(first) && { emoji: first }; // anything else: the card's own spark
    if (layout === 'number') { const value = str(c.value, M.value); if (!value) throw new HttpError(400, `Card ${i + 1}: a number card needs a value`); return { layout, colour, label, value, ...pic, ...(str(c.line, M.line) && { line: str(c.line, M.line) }) }; }
    if (layout === 'line') { const line = str(c.line, M.line); if (!line) throw new HttpError(400, `Card ${i + 1}: a line card needs a line`); return { layout, colour, label, line, ...pic }; }
    const rows = (Array.isArray(c.rows) ? c.rows : []).slice(0, M.rows).map((r: any) => ({ name: str(r?.name, M.name), value: str(r?.value, M.rowValue) })).filter((r: any) => r.name);
    if (!rows.length) throw new HttpError(400, `Card ${i + 1}: a list card needs at least one row`);
    return { layout, colour, label, rows, ...pic };
  });
}
export class HttpError extends Error { status: number; constructor(status: number, msg: string) { super(msg); this.status = status; } }

const TOOL: Record<string, string> = { ...Object.fromEntries(TOOLS.map(t => [t.id, t.name])), google: 'Google Calendar', microsoft: 'Outlook' };
// A Wrapped's id is its admin key (anyone holding it can manage it); share is the read-only player link.
const ID = /^[A-Za-z0-9_-]{22}$/;
const newId = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// The Truto tenant goes by the share id, which the story link shows anyway. Never the admin id: Truto's sign-in can show the tenant.
export const tenant = (t: { share: string }) => `wrapped-${t.share}`;
// No control or direction-changing characters (a U+202E turns "2026" into "6202"), and never half an emoji at the cut.
const BAD = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, graphemes = new Intl.Segmenter();
const str = (v: unknown, max: number) => {
  if (typeof v !== 'string') return '';
  let out = '';
  for (const { segment } of graphemes.segment(v.replace(BAD, '').trim())) { if (out.length + segment.length > max) break; out += segment; }
  return out.trim();
};

export const DAY = 864e5;
const building = (t: Team) => t.build?.state === 'running';
// A running build reports every 30 seconds at least. Silent for 3 minutes, it was cut off, and must not lock the Wrapped.
// KV can take a minute to show a write elsewhere, so this can't be much shorter.
const SILENT = 3 * 6e4;

export async function load(store: Store, id: string): Promise<Team> {
  return hydrate(store, id, ID.test(id) ? await store.get(`team:${id}`) : null);
}
async function hydrate(store: Store, id: string, t: any): Promise<Team> {
  if (!t) throw new HttpError(404, 'No such Wrapped. It may have been deleted: start a new one.');
  if (t.cards?.meetings && (!t.cards.meetings.hours || t.kind !== 'me')) delete t.cards.meetings; // stories built before 0 h totals and team calendars stopped making a card
  if (building(t)) {
    const p = await store.get(`progress:${id}`), started = +new Date(t.build.started), heard = p?.at >= started;
    if (heard) t.build.counts = p.counts;
    if (Date.now() - (heard ? p.at : started) > SILENT) Object.assign(t.build, { state: 'error', error: 'The build stopped before it finished. Try again.' });
  }
  return t;
}
// Read, change, write only if nobody wrote in between, else again: two connects or builds at once both count, once.
// fn may run more than once, so it must only change t.
async function update(store: Store, id: string, fn: (t: Team) => void | false | Promise<void | false>) {
  if (!ID.test(id)) throw new HttpError(404, 'No such Wrapped. It may have been deleted: start a new one.');
  for (let i = 0; ; i++) {
    const { value, version } = store.read ? await store.read(`team:${id}`) : { value: await store.get(`team:${id}`), version: 0 };
    const t = await hydrate(store, id, value);
    if ((await fn(t)) === false) return t;
    if (!store.putIf) { await store.put(`team:${id}`, t); return t; }
    if (await store.putIf(`team:${id}`, t, version)) return t;
    if (i === 9) throw new HttpError(503, 'Too many changes at once. Try again.');
  }
}

// The /connect link works for a day and only connects tools: it has its own key, so whoever it is sent to can't manage the Wrapped.
export const connectExpired = (t: Team, now = Date.now()) => !t.connect || !t.created || now - +new Date(t.created) > DAY;
export async function connectTeam(store: Store, key: string) {
  const id = ID.test(key) ? await store.get(`connect:${key}`) : null;
  const t = id ? await load(store, id).catch(() => null) : null;
  if (!t || t.connect !== key) throw new HttpError(404, "This connect link doesn't work");
  if (connectExpired(t)) throw new HttpError(410, 'This connect link has expired. Ask Claude to start a new Wrapped.');
  return t;
}
// What the connect page sees: the name it shows and which tools are in, nothing to manage.
export const connectView = (t: Team, photos = false) => ({ photos, kind: t.kind, name: t.name, connectExpired: false, wants: t.wants || [],
  accounts: t.accounts.map(a => ({ id: a.id ? 'connected' : null, slot: a.slot, tool: TOOL[a.integration] || a.integration, slow: a.slow })) });
// What the admin page sees. Raw records are never stored, so there is nothing else to hide.
export const view = (t: Team, mock = false, photos = false) => ({ photos, id: t.id, share: t.share, connect: t.connect, kind: t.kind, name: t.name, connectExpired: connectExpired(t), year: t.year, tz: t.tz, mock,
  accounts: t.accounts.map(a => ({ id: a.id, slot: a.slot, tool: TOOL[a.integration] || a.integration, slow: a.slow })),
  channels: t.channels, build: t.build, cards: t.cards, hidden: t.hidden, consent: t.consent, reviewerName: t.reviewerName, look: t.look, usePhoto: !!t.usePhoto, noFaces: t.noFaces || [], wants: t.wants || [] });

// What the public player sees: only cards that were kept, and the named card only with that person's OK.
export function publicCards(t: Team, photos = true) {
  if (!t.cards) return null;
  const c = { ...t.cards, team: t.name, personal: t.kind === 'me', tools: [...new Set(t.accounts.map(a => TOOL[a.integration]))], look: t.look };
  if (!t.usePhoto || !photos) { delete c.avatar; delete c.faces; } // photos off on this server: pixels saved earlier don't play either
  c.faces = c.faces?.map((f: Face) => f.look || f.img).filter(Boolean); // no ids or photo addresses on the public page
  for (const k of t.hidden || []) delete c[k];
  // Estimated channels: name only those on the card. An empty list still makes the reactions card say "about".
  if (c.about) c.about = c.about.filter((name: string) => c.channels?.some(([shown]: [string, number]) => shown === name));
  if (t.extra?.length) c.extra = t.extra;
  if (c.reviewer?.self) c.reviewer = { self: true, name: t.name, count: c.reviewer.count }; // their own reviews: nobody else is named
  else if (c.reviewer && !(t.consent && t.reviewerName)) delete c.reviewer;
  else if (c.reviewer) c.reviewer = { name: t.reviewerName, count: c.reviewer.count };
  return c;
}

// Asked of the formatter, not of Intl.supportedValuesOf: that list has only one name per zone (Asia/Calcutta, not Asia/Kolkata).
export const isZone = (tz: unknown): tz is string => { try { return typeof tz === 'string' && !!new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { return false; } };

// A calendar is one person's: in a team Wrapped it would show their meetings as the whole team's, so teams don't get one.
const offered = (kind: string) => (id: string) => !!toolFor(id) && (kind === 'me' || toolFor(id)!.slot !== 'calendar');
export async function create(store: Store, b: any) {
  const tz = isZone(b.tz) ? b.tz : 'UTC';
  const kind = b.kind === 'me' ? 'me' : 'team';
  const t: Team = { id: newId(), share: newId(), connect: newId(), created: new Date().toISOString(), kind, name: str(b.name, 40) || (kind === 'me' ? 'Me' : 'Our team'), tz, year: wrappedYear(),
    accounts: [], channels: [], build: null, cards: null, hidden: [], consent: false, reviewerName: '', look: cleanLook(b.look) || undefined,
    ...(b.usePhoto === true && { usePhoto: true }), ...(kind === 'me' && typeof b.ai === 'boolean' && { ai: b.ai }), ...(Array.isArray(b.wants) && { wants: b.wants.filter(offered(kind)).slice(0, 4) }) };
  await store.put(`team:${t.id}`, t);
  await store.put(`share:${t.share}`, t.id);
  await store.put(`connect:${t.connect}`, t.id, DAY / 1000 + 3600);
  return t;
}

export const patch = (store: Store, id: string, b: any) => update(store, id, t => {
  if (Array.isArray(b.hidden)) t.hidden = b.hidden.filter((k: unknown) => typeof k === 'string').slice(0, 20);
  if ('consent' in b) t.consent = !!b.consent;
  if ('reviewerName' in b) t.reviewerName = str(b.reviewerName, 40);
  if ('name' in b) t.name = str(b.name, 40) || t.name;
  if (Array.isArray(b.wants)) t.wants = b.wants.filter(offered(t.kind)).slice(0, 4);
  if ('look' in b) t.look = cleanLook(b.look) || t.look;
  // Off unless they ask for it, and turning it off deletes the pixels.
  if ('usePhoto' in b) { t.usePhoto = b.usePhoto === true; t.draw = t.usePhoto && b.draw === true; if ((!t.usePhoto || t.draw) && t.cards) { delete t.cards.avatar; delete t.cards.faces; } }
  if (Array.isArray(b.noFaces)) { t.noFaces = b.noFaces.map((x: unknown) => str(x, 40)).filter(Boolean).slice(-500); if (t.cards?.faces) t.cards.faces = t.cards.faces.filter((f: any) => !t.noFaces!.includes(f.id)); }
  if ('extra' in b) t.extra = cleanExtra(b.extra);
  if (Array.isArray(b.channels)) t.channels = b.channels.slice(0, 20).map((c: any) => ({ id: str(c?.id, 40), name: str(c?.name, 80) })).filter((c: any) => c.id && c.name);
});

// The assistant's drawings. The first time, anyone it left out (no person in the photo) stays out of the story; the addresses go.
export const drawFaces = (store: Store, id: string, looks: { n: number; look: unknown }[]) => update(store, id, t => {
  const faces: Face[] = t.cards?.faces || [], of = new Map(looks.map(l => [l.n, cleanLook(l.look)]));
  if (!t.draw || !faces.length) throw new HttpError(400, 'There is nobody to draw in this Wrapped.');
  for (const n of of.keys()) if (!faces.some(f => f.n === n)) throw new HttpError(400, `There is no person ${n}. Nothing was changed.`);
  t.cards.faces = faces.map(f => ({ id: f.id, n: f.n, look: of.get(f.n!) || f.look })).filter(f => f.look);
});

export async function addAccount(store: Store, truto: Truto, id: string, iaidIn: unknown) {
  const iaid = str(iaidIn, 100);
  if (!/^[\w.-]+$/.test(iaid)) throw new HttpError(400, 'Bad account id');
  const was = await load(store, id), acc: any = await truto.account(iaid).catch(() => null);
  // Trust boundary: only accept accounts that were connected under this Wrapped's own tenant.
  if (!acc || acc.tenant_id !== tenant(was)) throw new HttpError(403, 'That account does not belong to this Wrapped');
  // Real Truto returns integration as an object ({ name, ... }); the mock returns a plain name.
  const integration = typeof acc.integration === 'string' ? acc.integration : str(acc.integration?.name, 60);
  const slot = slotOf(integration);
  // Ours but unusable, or replacing an earlier sign-in in the same slot: delete the connection we drop, so no token is left behind in Truto.
  const drop = (gone: string) => truto.deleteAccount(gone).catch((e: any) => { if (e.status !== 404) console.error('could not delete a dropped connection:', e.status); });
  if (!slot) { await drop(iaid); throw new HttpError(400, `${integration || 'This tool'} is not supported yet`); }
  if (slot === 'calendar' && was.kind !== 'me') { await drop(iaid); throw new HttpError(400, "A calendar only goes in a personal Wrapped: in a team one it would show one person's meetings as the team's."); }
  if (building(was)) throw new HttpError(409, 'Wait for the build to finish first');
  // A sign-in that couldn't finish is no use: remove it now, so no unused connection is left behind.
  if (['post_install_error', 'validation_error', 'needs_reauth'].includes(acc.status)) { await drop(iaid); throw new HttpError(400, `Signing in to ${TOOL[integration] || integration} didn't finish. Try connecting again.`); }
  // Google's consent screen lets a person untick calendar access; the sign-in still works but can't read a single event.
  const granted = acc.context?.oauth?.token?.scope;
  if (['googlecalendar', 'google'].includes(integration) && typeof granted === 'string' && !granted.includes('/auth/calendar')) { await drop(iaid); throw new HttpError(400, "Google Calendar didn't get permission to see your events. Connect again and tick \"See events on all your calendars\"."); }
  const slow = slot === 'chat' && await isSlow(truto, iaid);
  let old: string[] = [], late = false;
  const t = await update(store, id, t => {
    late = building(t); // started while Slack was being asked: it doesn't read this one, so nothing would remove it later
    if (late) return false;
    old = t.accounts.filter(a => a.slot === slot && a.id && a.id !== iaid).map(a => a.id!);
    t.accounts = t.accounts.filter(a => a.slot !== slot && a.id !== iaid).concat({ id: iaid, integration, slot, ...(slow && { slow }) });
    if (t.build?.state === 'error' && !t.cards) t.build = null; // what failed is out of date with another tool in
  });
  if (late) { if (!t.accounts.some(a => a.id === iaid)) await drop(iaid); throw new HttpError(409, 'Wait for the build to finish first, then connect it again'); }
  for (const o of old) await drop(o);
  return t;
}

// Is this a workspace where Slack gives us too little to count? Only a channel the app is already in can tell without posting
// "joined" anywhere, so for a company's first Wrapped the build finds out instead (collect.ts). Anything unclear counts as no.
async function isSlow(truto: Truto, id: string) {
  const ask = async () => {
    const c = truto.history && (await listChannels(truto, id)).find((c: any) => c.member);
    return !!c && capped(await truto.history!(id, { channel: c.id, oldest: 1, latest: Date.now() / 1000 }));
  };
  let timer: any;
  return Promise.race([ask().catch(() => false), new Promise<boolean>(r => { timer = setTimeout(() => r(false), 10_000); })]).finally(() => clearTimeout(timer));
}
// Slack is all there is, and it can't be counted: nothing to build until another tool is in.
export const stuck = (t: Team) => { const live = t.accounts.filter(a => a.id); return live.length === 1 && !!live[0].slow; };

export async function disconnect(store: Store, truto: Truto, id: string, slotIn: unknown) {
  const slot = str(slotIn, 20), t = await load(store, id);
  const acc = t.accounts.find(a => a.slot === slot && a.id);
  if (!acc) throw new HttpError(404, 'Nothing connected there');
  if (building(t)) throw new HttpError(409, 'Wait for the build to finish first');
  // A 404 from Truto means it is already gone.
  await truto.deleteAccount(acc.id!).catch((e: any) => { if (e.status !== 404) throw new HttpError(502, 'Truto could not disconnect it. Try again.'); });
  return update(store, id, t => { t.accounts = t.accounts.filter(a => a.id !== acc.id); if (slot === 'chat') t.channels = []; if (t.build) { delete t.build.run; delete t.build.note; } }); // no run: a build waiting for GitHub must not remake the story without this tool
}

// Hourly: a connection nobody built with is deleted a day after it was made, so no token stays behind in Truto. A build that is
// still running, or waiting to read more GitHub reviews, keeps its connections for up to a week.
export async function sweep(store: Store, truto: Truto, now = Date.now()) {
  if (!truto.ours) return [];
  const gone: string[] = [];
  for (const a of await truto.ours()) {
    const age = now - +new Date(a.created_at), share = a.tenant_id.slice('wrapped-'.length);
    if (!(age > DAY)) continue;
    // Through load, so a build that went silent counts as stopped and doesn't keep its connections for a week.
    const id: string | null = ID.test(share) ? await store.get(`share:${share}`) : null, t = id ? await load(store, id).catch(() => null) : null;
    if (t && (building(t) || t.resume) && age < 7 * DAY) continue;
    try { await truto.deleteAccount(a.id); } catch (e: any) { if (e.status !== 404) { console.error('clean-up could not delete a connection:', e.status); continue; } }
    gone.push(a.id);
    if (t?.accounts.some(x => x.id === a.id)) await update(store, id!, x => { x.accounts = x.accounts.map(y => (y.id === a.id ? { ...y, id: null } : y)); });
  }
  return gone;
}

export async function remove(store: Store, truto: Truto, id: string) {
  const t = await load(store, id);
  if (building(t)) throw new HttpError(409, 'Wait for the build to finish first');
  for (const a of t.accounts.filter(a => a.id))
    await truto.deleteAccount(a.id!).catch((e: any) => { if (e.status !== 404) throw new HttpError(502, 'Truto could not remove a connection. Try again.'); });
  await store.delete(`team:${t.id}`);
  await store.delete(`share:${t.share}`);
  if (t.connect) await store.delete(`connect:${t.connect}`);
}

export async function channels(store: Store, truto: Truto, id: string) {
  const chat = (await load(store, id)).accounts.find(a => a.slot === 'chat' && a.id);
  if (!chat) throw new HttpError(400, 'Connect Slack first');
  return listChannels(truto, chat.id);
}

export async function wrappedFor(store: Store, share: string, photos = true) {
  const id = ID.test(share) ? await store.get(`share:${share}`) : null;
  const c = id && publicCards(await load(store, id).catch(() => null as any) || ({} as Team), photos);
  if (!c) throw new HttpError(404, 'Not ready');
  return c;
}

// Marks the build running, so a second click gets 409. The build itself runs in build() below.
// Why a build can't start yet, or null. Checked before a build saves anything, so a refused one changes nothing.
export const cantBuild = (t: Team, channelsComing = false) => building(t) ? new HttpError(409, 'Already building')
  : !t.accounts.some(a => a.id) ? new HttpError(400, 'Connect a tool first')
  : stuck(t) ? new HttpError(400, `${SLOW}. Connect your code or tickets as well.`)
  : !channelsComing && !t.channels.length && t.accounts.some(a => a.id && a.slot === 'chat' && !a.slow) ? new HttpError(400, 'Pick at least one Slack channel first') : null;

export async function startBuild(store: Store, id: string) {
  let why: HttpError | null = null;
  const t = await update(store, id, t => {
    why = cantBuild(t);
    if (why) return false;
    t.build = { state: 'running', started: new Date().toISOString(), counts: {}, run: crypto.randomUUID() };
  });
  if (why) throw why;
  return t;
}

// An hour after GitHub said "enough", the same build goes on, unless the person built again, disconnected or deleted it meanwhile.
// The first step of a build only goes ahead for the run that was started: a late or replayed one does nothing.
export async function startedBuild(store: Store, id: string, run: string) {
  const t = await load(store, id).catch(e => { if (e.status === 404) return null; throw e; });
  return t && building(t) && t.build?.run === run ? t : null;
}

export async function resumeBuild(store: Store, id: string, run: string) {
  let go = false;
  const t = await update(store, id, t => {
    go = false;
    if (building(t) || !t.resume || t.build?.run !== run || !t.accounts.some(a => a.id)) return false;
    go = true; t.build = { ...t.build!, state: 'running', started: new Date().toISOString(), counts: {}, error: null, note: undefined };
  }).catch(e => { if (e.status === 404) return null; throw e; });
  return go ? t : null;
}

// New cards, minus whatever was switched off while they were being made. They come only from the tools this build read.
function take(x: Team, cards: any, used: (string | null)[]) {
  // The name and the yes were for one person. Someone else on top has to be asked again.
  if (cards.reviewer?.login && x.reviewerFor !== cards.reviewer.login) { if (x.reviewerFor) { x.consent = false; x.reviewerName = ''; } x.reviewerFor = cards.reviewer.login; }
  if (!x.usePhoto) { delete cards.avatar; delete cards.faces; }
  if (cards.faces) cards.faces = cards.faces.filter((f: any) => !x.noFaces?.includes(f.id));
  // Reviews can come in an hour after the story: whoever was drawn by then stays drawn, and whoever was left out stays out.
  const before: Face[] | undefined = x.draw ? x.cards?.faces : undefined;
  if (before && cards.faces && before.every(f => f.look)) cards.faces = before;
  x.cards = cards;
  x.accounts = x.accounts.filter(a => used.includes(a.id));
}

export const stopBuild = (store: Store, id: string) => update(store, id, t => { t.build = { ...t.build!, state: 'error', error: 'The build could not start. Try again.' }; });

// Runs in the background (see build.ts), reporting counts as it goes.
export async function build(store: Store, truto: Truto, t: Team) {
  const counts: Record<string, number> = {};
  const resume: any = { ...t.resume };
  let cards: any = null, error: string | null = null;
  const gone: string[] = [], used = t.accounts.filter(a => a.id).map(a => a.id);
  let last = 0;
  let over = false; // a tool that is still being read after another one failed has nothing more to report
  const report = async () => { if (over) return; last = Date.now(); await store.put(`progress:${t.id}`, { at: last, counts }).catch(() => {}); };
  const timer = setInterval(report, 30_000);
  try {
    cards = await collect(truto, t, (label: string, n: number) => { counts[label] = n; if (Date.now() - last > 2000) report(); }, resume,
      story => update(store, t.id, x => { if (x.build?.run !== t.build?.run) return false; take(x, story, used); x.build = { ...x.build!, story: true }; }));
    // Privacy promise: connections are removed as soon as the Wrapped is made; only the totals stay.
    // Not while GitHub cut the reviews short: build.ts carries on an hour later from where this one stopped.
    if (!resume.partial) for (const a of t.accounts.filter(a => a.id))
      await truto.deleteAccount(a.id!).then(() => gone.push(a.id!), (e: any) => (e.status === 404 ? gone.push(a.id!) : console.error('disconnect failed', e.status)));
  } catch (e: any) {
    console.error('build failed', e.status ?? e); // a Truto error by its status only: its body can hold tokens or emails
    error = e.say || (e.status === 429 || (e.status === 403 && (!e.tool || e.tool === 'GitHub')) ? 'A tool hit its rate limit or refused access (GitHub allows about 5,000 calls an hour). Wait a while, then try again.'
      : e.status === 403 ? `${e.tool} refused access. Disconnect it, connect again and allow everything it asks for.`
      : e.status ? `Truto answered ${e.status}. Try again, or reconnect the tool.` : 'Something went wrong while reading your tools.');
  } finally { clearInterval(timer); over = true; }
  await store.delete(`progress:${t.id}`).catch(() => {});
  return update(store, t.id, x => {
    if (x.build?.run !== t.build?.run) return false; // a newer build started meanwhile: its results win
    x.build = { ...x.build!, counts, state: error ? 'error' : 'done', error, finished: new Date().toISOString() };
    if (resume.partial) { x.resume = { reviewed: resume.reviewed, reviews: resume.reviews }; x.build.note = "GitHub only lets us read so many reviews an hour. The rest are read by themselves, and the reviewer card joins when they are done. Your tools stay connected until then."; }
    else if (cards) delete x.resume;
    if (resume.note) x.build.note = [x.build.note, resume.note].filter(Boolean).join(' ');
    if (cards) take(x, cards, used);
    const slow = t.accounts.find(a => a.slow)?.id; // found out during this build
    x.accounts = x.accounts.map(a => ({ ...a, ...(slow && a.id === slow && { slow: true }), ...(gone.includes(a.id!) && { id: null }) }));
  });
}
