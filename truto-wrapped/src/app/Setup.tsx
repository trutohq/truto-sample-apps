// Truto Wrapped setup page: start a Wrapped, connect tools through Truto's Connect UI, build, review, share, delete.
import { SLOW, TOOLS, toolFor } from '@/lib/tools';
import { useCallback, useEffect, useState } from 'react';
import { connect } from './signin';
import { Faces } from './Faces';
import { Maker } from './Maker';
import { Person } from './Person';
import Start from './Start';
import { api, btn, dark, Header, PRIVACY } from './ui';
import { CREW, DEFAULT_LOOK, lookSprite, type Look } from '@/lib/look';
import { playUrl, REPO } from '@/lib/links';
import { makeSaver } from '@/lib/saver';

type View = {
  id: string; share: string; kind: 'me' | 'team'; name: string; year: number; mock: boolean; photos: boolean; wants: string[];
  accounts: { id: string | null; slot: string; tool: string; slow?: boolean }[]; channels: { id: string; name: string }[];
  build: null | { state: 'running' | 'done' | 'error'; started?: string; counts: Record<string, number>; error?: string | null; note?: string; story?: boolean };
  cards: any; hidden: string[]; consent: boolean; reviewerName: string; look?: Look; usePhoto: boolean; noFaces: string[];
};
type Edit = Partial<View>;
type Chan = { id: string; name: string; members: number | null };

const SLOTS = ([
  { k: 'code', name: 'Code', bg: 'bg-cobalt text-white on-dark', reads: 'When pull requests opened and merged, and who reviewed them.', mine: 'When your pull requests opened and merged, and how many reviews you gave.' },
  { k: 'chat', name: 'Chat', bg: 'bg-pink', reads: 'How many messages and reactions are in the public channels you pick. Never the text. Truto’s app joins those channels to read them.', mine: 'How many messages you posted and reactions you got, in the channels you pick. Never the text. Truto’s app joins those channels to read them.' },
  { k: 'tickets', name: 'Tickets', bg: 'bg-lime', reads: 'When tickets were created and completed.', mine: 'When your tickets were created and completed.' },
  { k: 'calendar', name: 'Calendar', bg: 'bg-sun', reads: 'When meetings started and ended. Never the titles.' },
] as { k: string; name: string; bg: string; reads: string; mine?: string }[]).map(s => ({ ...s, tools: TOOLS.filter(t => t.slot === s.k) }));
// What people miss on a tool's own sign-in screen, shown while that tool is the one picked.
const HINT: Record<string, string> = { github: 'On GitHub’s screen, click Grant next to each organization, or its private repos are left out.', slack: 'In most companies Slack lets our app read too little to count, so connect your code or tickets too.', googlecalendar: 'On Google’s screen, tick “See events on all your calendars”.' };
const CARD: Record<string, string> = { closed: 'Closed together', friday: 'Friday nights', peak: 'Peak hour', longestPr: 'The PR that would not die', reviewer: 'Most generous reviewer',
  reactions: 'Reaction of the year', channels: 'Loudest channels', meetings: 'Time in meetings', genre: "The team's type" };
// Each card keeps the colour it has in the story.
const TINT: Record<string, string> = { closed: 'bg-lime', friday: 'bg-[#1b1f5e] text-white on-dark', peak: 'bg-tomato', longestPr: 'bg-cobalt text-white on-dark', reviewer: 'bg-sun', reactions: 'bg-teal', channels: 'bg-[#f4efe6]', meetings: 'bg-lilac', genre: 'bg-ink text-white on-dark' };
const MYCARD: Record<string, string> = { closed: 'Closed', reviewer: 'Reviews you gave', reactions: 'Reactions you got', channels: 'Where you talked most', genre: 'Your type' };
const VAL: Record<string, (x: any) => React.ReactNode> = { closed: x => x.total.toLocaleString() + (x.more ? '+' : ''), friday: x => x.pct + '%', peak: x => `${x.hour}:00`, longestPr: x => `#${x.number} · ${x.days} days`,
  reviewer: x => (x.self ? `${x.count.toLocaleString()} given` : `${x.login} · ${x.count.toLocaleString()}`), reactions: x => <>{x[0][2] ? <Pic src={x[0][2]} alt={x[0][0]} className="inline h-6" /> : x[0][0]} {x[0][1].toLocaleString()}</>, channels: x => x[0][0], meetings: x => `${x.hours.toLocaleString()} h`, genre: x => x };
const Pic = (p: { src: string; alt: string; className: string }) => <img {...p} alt={p.alt} />;

export default function Setup() {
  const tid = new URLSearchParams(location.search).get('t');
  const [T, setT] = useState<View | null>(null);
  const [err, setErr] = useState('');
  const [missing, setMissing] = useState('');
  const [pick, setPick] = useState<Record<string, string>>({});
  const [chans, setChans] = useState<Chan[] | 'loading' | 'error' | null>(null);
  const [starting, setStarting] = useState(false);
  const [saver] = useState(() => makeSaver<Edit>());
  const me = T?.kind === 'me';

  const act = (fn: (...a: any[]) => Promise<void>) => async (...a: any[]) => { setErr(''); try { await fn(...a); } catch (e: any) { setErr(e.message); } };

  useEffect(() => { if (tid) api<View>('GET', `/api/teams/${encodeURIComponent(tid)}`).then(setT, e => setMissing(e.message)); }, [tid]);

  const loadChannels = useCallback(async (id: string) => {
    await api<Chan[]>('GET', `/api/teams/${id}/channels`).then(setChans, e => { setChans('error'); setErr(e.message); });
  }, []);
  const chatLive = !!T?.accounts.some(a => a.slot === 'chat' && a.id);
  useEffect(() => { if (T && chatLive && chans === null) loadChannels(T.id); }, [T, chatLive, chans, loadChannels]);

  // The build runs on the server; this only watches it, so closing the tab is fine.
  const running = T?.build?.state === 'running';
  useEffect(() => {
    if (!running || !tid) return;
    const i = setInterval(() => api<View>('GET', `/api/teams/${encodeURIComponent(tid)}`).then(v => setT(t => ({ ...t!, build: v.build, cards: v.cards, accounts: v.accounts })), () => {}), 2000);
    return () => clearInterval(i);
  }, [running, tid]);

  if (!tid) return <Start />;
  if (missing) return <main className="mx-auto max-w-5xl p-8"><h1 className="text-4xl font-black">Wrapped not found</h1><p className="my-3 text-mute">{missing}</p><a href="/" className={`${btn} ${dark}`}>Start a new one</a></main>;
  if (!T) return <main className="p-8 text-sm text-mute">Loading…</main>;

  // An edit shows at once; if saving fails, the page goes back to what is really saved.
  const patch = async (b: Edit) => {
    setT(t => ({ ...t!, ...b }));
    try { await saver.push(b, e => api<View>('PATCH', `/api/teams/${T.id}`, e), setT); }
    catch (e) { await api<View>('GET', `/api/teams/${T.id}`).then(setT, () => {}); throw e; }
  };
  const mine = T.look || DEFAULT_LOOK;

  async function link(slot: string, integration: string) {
    setT(await connect<View>(`/api/teams/${T!.id}`, integration));
    if (slot === 'chat') setChans(null);
  }

  async function build() {
    setStarting(true);
    try { await saver.idle(); setT(await api<View>('POST', `/api/teams/${T!.id}/build`)); } finally { setStarting(false); }
  }

  const b = T.build;
  const liveAccounts = T.accounts.filter(a => a.id);
  const slow = liveAccounts.some(a => a.slow), stuck = slow && liveAccounts.length === 1;
  const needsChannels = chatLive && !slow && !T.channels.length;
  const can = liveAccounts.length > 0 && !needsChannels && !stuck && !running && !starting;
  const counts = b?.counts || {};

  const done = !!T.cards && (b?.state === 'done' || !!b?.story);
  const status = running && done ? 'Play it now. We are still reading reviews for one more card; you can close this tab.' : running ? 'Reading your year. You can close this tab and come back.' : stuck ? 'Slack is not enough on its own here. Connect your code or tickets too.' : needsChannels ? 'Pick at least one Slack channel.' : done ? (liveAccounts.length ? 'Play it, or build again with what is connected now.' : 'Your connections were removed. To build again, connect again.')
    : liveAccounts.length ? 'Ready. Add more tools for more cards, or build now.' : 'Connect one tool to start. Each one adds cards.';

  return (
    <Shell mock={T.mock}>
      <h1 className="text-[clamp(40px,6.4vw,84px)] font-black leading-[.95] tracking-tighter [word-spacing:.1em]">{T.name}&apos;s {T.year}</h1>
      <p className="mb-8 mt-4 max-w-[58ch] text-lg leading-normal text-mute">{me ? 'Connect what you work in. Only your own activity is counted.' : 'Connect what your team works in.'} You sign in on Truto&apos;s screen, never here. Save this page&apos;s link to come back.</p>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
        {/* Two columns that grow on their own: opening the Slack channel list must not stretch the tile next to it. */}
        <div className="grid items-start gap-5 sm:grid-cols-2">{[[SLOTS[0], SLOTS[2]], [SLOTS[1], ...(me ? [SLOTS[3]] : [])]].map((col, i) => <div key={i} className="grid gap-5">
          {col.map(s => {
            const acc = T.accounts.find(a => a.slot === s.k);
            const sel = pick[s.k] || T.wants.find(w => s.tools.some(t => t.id === w)) || s.tools[0].id; // what they told Claude they use
            return (
              <section key={s.k} className={`flex min-h-[260px] flex-col gap-3 rounded-3xl p-6 ${s.bg}`}>
                <h2 className="text-4xl font-black leading-none tracking-tight">{s.name}</h2>
                <p className="max-w-[34ch] text-sm font-medium leading-snug">{me ? s.mine || s.reads : s.reads}{!acc?.id && HINT[sel] && ' ' + HINT[sel]}</p>
                {acc?.id ? (<>
                  <div className="mt-auto flex min-h-12 items-center justify-between gap-3 pt-2">
                    <span className="flex items-center gap-2 text-lg font-extrabold"><i aria-hidden className="grid size-7 place-items-center rounded-full bg-ink text-sm not-italic text-white">✓</i>{acc.tool} connected</span>
                    <button className="min-h-11 px-1 text-sm font-bold underline underline-offset-4" onClick={act(async () => {
                      if (!confirm(`Disconnect ${acc.tool}? Truto deletes the connection; you can connect again any time.`)) return;
                      setT(await api<View>('POST', `/api/teams/${T.id}/disconnect`, { slot: s.k }));
                      if (s.k === 'chat') setChans(null);
                    })}>Disconnect</button>
                  </div>
                  {s.k === 'chat' && (slow ? <p role="status" className="text-sm font-bold leading-snug">{SLOW}. Its cards are left out{stuck ? ': connect your code or tickets too.' : '.'}</p> : <ChannelPicker me={me} chans={chans} chosen={T.channels} retry={() => { setChans('loading'); loadChannels(T.id); }} onChange={act(next => patch({ channels: next.slice(0, 20) }))} />)}
                </>) : (
                  <div className="mt-auto grid gap-3 pt-2">
                    {s.tools.length > 1 && <div role="group" aria-label={`${s.name} tool`} className="flex flex-wrap gap-1">{s.tools.map(({ id, name: n }) =>
                      <button key={id} aria-pressed={id === sel} className={`min-h-11 rounded-full px-4 text-sm font-bold ${id === sel ? 'bg-ink/12' : 'hover:bg-ink/5'}`} onClick={() => setPick({ ...pick, [s.k]: id })}>{n}</button>)}</div>}
                    <button className={`${btn} ${s.k === 'code' ? 'bg-white text-ink hover:bg-[#e6e9ff]' : dark}`} onClick={act(() => link(s.k, sel))}>Connect {toolFor(sel)!.name}</button>
                  </div>
                )}
              </section>
            );
          })}
        </div>)}</div>

        {/* The Wrapped itself, taking shape: one bar per tool, like the story's progress bars. */}
        <aside aria-label="Your Wrapped" className="on-dark relative flex min-h-[540px] flex-col overflow-hidden rounded-3xl bg-ink p-6 text-white lg:sticky lg:top-5">
          <div className="flex gap-2" role="img" aria-label={`${liveAccounts.length} of ${me ? 4 : 3} tools connected`}>{SLOTS.filter(s => me || s.k !== 'calendar').map(s => <i key={s.k} className={`h-1.5 flex-1 rounded-full ${done || T.accounts.some(a => a.slot === s.k && a.id) ? 'bg-lime' : 'bg-white/25'}`} />)}</div>
          <h2 className="mt-6 text-4xl font-black leading-none tracking-tight">{done ? 'Your Wrapped is ready' : running ? 'Building…' : `${T.year} Wrapped`}</h2>
          <p role="status" className="mt-3 text-sm font-medium leading-snug text-white/80">{status}</p>
          {Object.keys(counts).length > 0 && <dl className="mt-5 grid gap-1">{Object.entries(counts).map(([k, n]) =>
            <div key={k} className="flex items-baseline justify-between gap-3"><dt className="text-sm font-bold">{k}</dt><dd className="text-2xl font-black tabular-nums tracking-tight text-lime">{n.toLocaleString()}</dd></div>)}</dl>}
          {done && b!.note && <p className="mt-3 text-sm text-white/80">{b!.note}</p>}
          {b?.state === 'error' && <p role="alert" className="mt-4 rounded-2xl bg-tomato p-4 font-bold text-ink">{b.error}</p>}
          <div className="mt-auto flex h-[150px] items-end justify-center pt-4">{(me ? [lookSprite(mine)] : CREW.slice(0, 3).map((p, i) => (T.cards?.faces?.[i]?.look ? lookSprite(T.cards.faces[i].look) : p))).map((p, i) => <Person key={me ? 'me' : p.key} p={p} face={!T.photos ? undefined : me ? T.cards?.avatar : T.cards?.faces?.[i]?.img} type={T.cards?.genre} pose={done ? 'up' : 'down'} className="h-full" />)}</div>
          {done && <a href={playUrl(T)} target="_blank" rel="noopener" className={`${btn} mt-4 min-h-14 bg-lime text-lg text-ink hover:bg-white`}>{me ? 'Play my Wrapped' : 'Play our Wrapped'}</a>}
          {(!done || can) && <button disabled={!can} onClick={act(build)} className={`${btn} mt-4 min-h-14 text-lg ${done ? 'text-white shadow-[inset_0_0_0_2px_#fff]' : 'bg-lime text-ink hover:bg-white'} disabled:cursor-not-allowed disabled:bg-white/15 disabled:text-white/70`}>
            {(running || starting) && <i aria-hidden className="mr-2.5 inline-block size-5 shrink-0 rounded-full border-[3px] border-current border-t-transparent align-[-3px] motion-safe:animate-spin" />}
            {running || starting ? 'Building…' : b?.state === 'error' ? 'Try again' : done ? 'Build again' : me ? 'Build my Wrapped' : 'Build our Wrapped'}</button>}
        </aside>
      </div>
      {err && <p role="alert" className="mt-5 font-bold text-alert">{err}</p>}
      {me && <Maker look={mine} onChange={act(look => patch({ look }))} face={T.photos ? T.cards?.avatar : undefined} hint={!T.photos && <PhotoHint />} photo={T.photos && (chatLive || T.usePhoto || T.accounts.some(a => a.slot === 'code' && a.id) ? { on: T.usePhoto, set: act(on => patch({ usePhoto: on })),
        note: T.cards?.avatar ? 'Only its pixels are saved. Turn this off to delete them.' : 'It is turned into pixels when you build, and only those are saved. Anyone with your link will see it.' } : null) || null} />}
      {!me && !T.photos && <p className="mt-5 max-w-[68ch] text-sm font-medium leading-snug"><PhotoHint team /></p>}
      {!me && T.photos && (chatLive || T.usePhoto) && <Faces on={T.usePhoto} faces={(T.cards?.faces || []).filter((f: any) => (f.img || f.look) && !T.noFaces.includes(f.id))} set={act(on => patch({ usePhoto: on }))} remove={act(id => patch({ noFaces: [...T.noFaces, id] }))} />}
      {T.cards ? <Cards T={T} me={me} patch={act(patch)} setErr={setErr} /> : null}
      <p className="mt-8 max-w-[68ch] text-sm leading-normal text-mute">{PRIVACY}{' '}
        <button className="font-bold underline" onClick={act(async () => {
          if (!confirm('Delete this Wrapped? The share link stops working, the totals are deleted and your tools are disconnected. This cannot be undone.')) return;
          await api('DELETE', `/api/teams/${T.id}`); location.assign('/');
        })}>Delete my Wrapped</button></p>
    </Shell>
  );
}

function ChannelPicker({ me, chans, chosen, retry, onChange }: { me: boolean; chans: Chan[] | 'loading' | 'error' | null; chosen: { id: string; name: string }[]; retry: () => void; onChange: (next: { id: string; name: string }[]) => void }) {
  if (chans === null || chans === 'loading') return <p className="text-sm font-medium">Loading channels…</p>;
  if (chans === 'error') return <p className="text-sm font-medium">Couldn&apos;t load channels. <button className="min-h-11 font-bold underline" onClick={retry}>Try again</button></p>;
  const on = new Set(chosen.map(c => c.id));
  return (<div>
    <p className="mb-3 text-sm font-medium leading-snug">Pick up to 20 public channels{me ? ' you post in' : ''} ({on.size} picked). DMs and private channels are never read.</p>
    <div className="grid max-h-[264px] overflow-auto rounded-2xl bg-white/55 p-2">{chans.map(c =>
      <label key={c.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-semibold hover:bg-white/70">
        <input type="checkbox" className="size-5 accent-ink" checked={on.has(c.id)} onChange={e => onChange(e.target.checked ? [...chosen, { id: c.id, name: c.name }] : chosen.filter(x => x.id !== c.id))} />
        <span className="flex-1">#{c.name}</span>{c.members != null && <small className="font-medium">{c.members} people</small>}
      </label>)}</div>
  </div>);
}

function Cards({ T, me, patch, setErr }: { T: View; me: boolean; patch: (b: Partial<View>) => void; setErr: (s: string) => void }) {
  const c = T.cards, keys = Object.keys(CARD).filter(k => c[k]), hidden = new Set(T.hidden);
  const [copied, setCopied] = useState(false);
  return (
    <section className="mt-16">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[clamp(32px,4.4vw,56px)] font-black leading-none tracking-tight">Your cards</h2>
          <p className="mt-3 max-w-[58ch] text-lg text-mute">{keys.length ? (me ? "Hide anything you don't want to share." : "Hide anything you don't want to share. The named card stays off until that person says yes.") : 'Not enough data for any card yet. Connect another tool or pick busier channels.'}</p>
        </div>
        {keys.length > 0 && <button className={`${btn} ${dark}`} onClick={async () => { try { await navigator.clipboard.writeText(location.origin + playUrl(T)); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setErr('Could not copy. Open your Wrapped and copy the address instead.'); } }}>{copied ? 'Link copied' : 'Copy share link'}</button>}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:[grid-template-columns:repeat(auto-fill,minmax(230px,1fr))]">{keys.map(k => {
        const off = hidden.has(k) || (k === 'reviewer' && !c[k].self && !(T.consent && T.reviewerName));
        return (
          <div key={k} className={`flex min-h-[190px] flex-col rounded-3xl p-5 ${off ? 'bg-transparent shadow-[inset_0_0_0_2px_var(--color-line)] text-mute' : TINT[k]}`}>
            <h3 className="text-sm font-bold leading-tight">{me ? MYCARD[k] || CARD[k] : CARD[k]}</h3>
            <div className="my-3 break-words text-[clamp(22px,6vw,30px)] font-black leading-none tracking-tight [word-spacing:.1em]">{VAL[k](c[k])}</div>
            {k === 'reviewer' && !c[k].self && <div className="mb-2 grid gap-2">
              <input aria-label="Name to show for this reviewer" placeholder="Name to show" maxLength={40} className="min-h-11 w-full rounded-xl bg-white px-3 font-semibold text-ink" defaultValue={T.reviewerName} onBlur={e => { if (e.target.value.trim() !== T.reviewerName) patch({ reviewerName: e.target.value }); }} />
              <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" className="size-5 accent-ink" checked={T.consent} onChange={e => patch({ consent: e.target.checked })} />They said yes</label>
            </div>}
            <button aria-pressed={hidden.has(k)} aria-label={`${hidden.has(k) ? 'Show' : 'Hide'} ${CARD[k]}`} className="mt-auto min-h-11 self-start text-sm font-bold underline underline-offset-4" onClick={() => patch({ hidden: hidden.has(k) ? T.hidden.filter(x => x !== k) : [...T.hidden, k] })}>{hidden.has(k) ? 'Show' : 'Hide'}</button>
          </div>);
      })}</div>
    </section>
  );
}

function Shell({ mock, children }: { mock?: boolean; children: React.ReactNode }) {
  return (<>
    {mock && <div className="bg-sun p-2 text-center text-sm font-bold">Mock mode: no real Truto calls. Connect buttons create fake accounts with made-up data.</div>}
    <Header dark={false} />
    <main className="mx-auto max-w-[1240px] px-[max(4vw,20px)] pb-20 pt-6">{children}</main>
  </>);
}

// Truto's own site reads no photos. Someone who wants a character drawn from theirs runs the code with their own Claude.
function PhotoHint({ team = false }: { team?: boolean }) {
  return <>Want {team ? 'your teammates drawn from their photos' : 'a pixel character drawn from your own photo'}? Run Wrapped yourself from{' '}
    <a href={REPO} target="_blank" rel="noopener" className="font-bold underline underline-offset-4">our GitHub repo</a> and let your Claude draw {team ? 'them' : 'it'}.</>;
}
