// /connect?c=<key>: the link Claude gives. Its key only connects tools, for a day. It goes through the sign-ins one after another, each opening by itself.
import { useCallback, useEffect, useRef, useState } from 'react';
import { connect } from './signin';
import { api, btn, dark, Header } from './ui';
import { SLOW, TOOLS, toolFor } from '@/lib/tools';

type View = { photos?: boolean; kind: 'me' | 'team'; name: string; connectExpired: boolean; accounts: { id: string | null; slot: string; tool: string; slow?: boolean }[]; wants: string[] };
type Tool = (typeof TOOLS)[number];

const live = (v: View) => v.accounts.filter(a => a.id);
const has = (v: View, t: Tool) => live(v).some(a => a.slot === t.slot);
// What they told Claude they use. A Wrapped that never asked gets GitHub and Slack.
const wanted = (v: View) => (v.wants.length || live(v).length ? v.wants : ['github', 'slack']).map(toolFor).filter(t => !!t);

export default function Connect() {
  const path = `/api/connect/${encodeURIComponent(new URLSearchParams(location.search).get('c') || '')}`;
  const [T, setT] = useState<View | null>(null);
  const [tool, setTool] = useState<Tool>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [missing, setMissing] = useState('');
  const started = useRef(false);

  // One tool, then on to the next one they asked for, until all are in or one is closed.
  const run = useCallback(async (from: Tool) => {
    setErr(''); setBusy(true);
    try {
      for (let t: Tool | undefined = from; t;) { setTool(t); const v: View = await connect<View>(path, t.id); setT(v); t = wanted(v).find(x => !has(v, x)); }
      setTool(undefined);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }, [path]);

  useEffect(() => {
    if (started.current) return; // React runs effects twice in development; a sign-in must open once
    started.current = true;
    api<View>('GET', path).then(v => { if (v.connectExpired) return setMissing('This connect link has expired'); setT(v); const t = wanted(v).find(x => !has(v, x)); if (t) run(t); }, e => setMissing(e.message));
  }, [path, run]);

  const skip = async () => {
    setErr('');
    try { const v = await api<View>('PATCH', path, { wants: T!.wants.filter(w => w !== tool!.id) }); setT(v); const t = wanted(v).find(x => !has(v, x)); if (t) run(t); else setTool(undefined); }
    catch (e: any) { setErr(e.message); }
  };

  if (missing) return <Page><h1 className={H1}>This link doesn&apos;t work</h1><p className={SUB}>{missing}. Ask Claude to start a new Wrapped.</p></Page>;
  if (!T) return <Page><p className="text-mute">Loading…</p></Page>;
  const all = wanted(T), count = all.filter(t => has(T, t)).length, done = !tool && live(T).length > 0;
  const slow = live(T).some(a => a.slow), stuck = slow && live(T).length === 1;
  const more = TOOLS.filter(t => !has(T, t) && !all.some(w => w.slot === t.slot) && (T.kind === 'me' || t.slot !== 'calendar'));
  return (
    <Page>
      {all.length > 1 && <div role="img" aria-label={`${count} of ${all.length} connected`} className="flex gap-2">{all.map(t => <i key={t.id} className={`h-2 flex-1 rounded-full ${has(T, t) ? 'bg-ink' : 'bg-line'}`} />)}</div>}
      <div role="status">
        {!done && <p className="text-sm font-bold">You&apos;re connecting to the Wrapped “{T.name}”. Whoever gave you this link sees its totals and can build it, so only connect if they&apos;re you or someone you trust.</p>}
        <h1 className={H1}>{done ? (stuck ? 'One more tool' : 'All set') : tool ? `Connect ${tool.name}` : 'Connect a tool'}</h1>
        <p className={SUB}>{done && stuck ? `${SLOW}. Connect your code or tickets below, and your story is made from those.` : done ? `${live(T).map(a => a.tool).join(', ')} connected. ${slow ? `${SLOW}, so its cards are left out. ` : ''}Go back to your chat, it carries on from there.` : busy ? "Sign in on Truto's screen. We never see your password." : live(T).length ? `${live(T).map(a => a.tool).join(', ')} connected.` : 'It takes a few seconds.'}</p>
      </div>
      {err && <p role="alert" className="font-bold text-alert">{err}</p>}
      {tool && !busy && <div className="grid gap-2">
        <button className={`${btn} ${dark} min-h-14 text-lg`} onClick={() => run(tool)}>{err ? 'Try again' : `Connect ${tool.name}`}</button>
        {(live(T).length > 0 || all.length > 1) && <button className="min-h-11 font-bold underline underline-offset-4" onClick={skip}>Skip {tool.name}</button>}
      </div>}
      {!busy && !tool && more.length > 0 && <div><h2 className="mb-2 text-sm font-bold">Connect more for more cards</h2>
        <div className="flex flex-wrap gap-2">{more.map(t => <button key={t.id} className="min-h-11 rounded-full bg-white px-4 font-bold hover:bg-lilac" onClick={() => run(t)}>{t.name}</button>)}</div></div>}
      <p className="text-sm leading-normal text-mute">We only count things, and never use what you write. {T.photos && T.kind === 'me' && 'Your character can be drawn from your profile photo; Claude asks you first. '}Your connection is removed once your Wrapped is made.</p>
    </Page>
  );
}

const H1 = 'text-[clamp(40px,9vw,72px)] font-black leading-[.95] tracking-tighter [word-spacing:.1em]', SUB = 'mt-4 text-xl leading-normal text-mute';
const Page = ({ children }: { children: React.ReactNode }) => <><Header dark={false} /><main className="mx-auto grid max-w-[640px] gap-6 px-[max(4vw,20px)] pb-20 pt-[8vh]">{children}</main></>;
