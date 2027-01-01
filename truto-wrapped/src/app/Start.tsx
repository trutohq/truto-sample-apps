// The start page. The story on it is the visitor's own: their name as they type it, and a character they can shuffle and keep.
import { useState, type CSSProperties, type ReactNode } from 'react';
import { DEFAULT_LOOK, lookSprite, shuffleLook, type Look } from '@/lib/look';
import { wrappedYear } from '@/lib/year';
import { TEAM } from '@/player/team.js';
import { Person } from './Person';
import { TRUTO } from '@/lib/links';
import { api, btn, dark, Header, Logo } from './ui';

const HOURS = [1, 0, 0, 0, 2, 9, 6, 4, 5, 6, 7, 6, 4, 5, 6, 5, 4, 3, 2, 2, 3, 3, 2, 1];
const up = (i: number) => ({ '--i': i }) as CSSProperties;
const YEAR = wrappedYear();

// The sample story. Each card sets the colours of the page around it.
const CARDS: { page: string; fg: string; cta: string; ctaFg: string; card: string; body: (who: string, me: any) => ReactNode }[] = [
  { page: '#2c46ff', fg: '#fff', cta: '#d4ff3a', ctaFg: '#121212', card: 'bg-ink !text-white', body: (who, me) => <>
    <div aria-hidden className="-mx-[1.4em] mb-[1.2em] grid h-[24%] shrink-0">{['bg-lime', 'bg-sun', 'bg-tomato', 'bg-pink'].map(c => <i key={c} className={c} />)}</div>
    <b className="up text-[5.4em]" style={up(0)}>{YEAR}</b>
    <b className="up mt-[.5em] line-clamp-2 text-[1.9em] leading-[1.1] [overflow-wrap:anywhere]" style={up(1)}>{who ? `${who}, this was your year.` : 'This was your year.'}</b>
    <Person p={me} pose="up" className="mx-auto mt-auto h-[34%]" /></> },
  { page: '#ff5b39', fg: '#121212', cta: '#121212', ctaFg: '#fff', card: 'bg-lime', body: (_, me) => <>
    <b className="up text-[1.5em]" style={up(0)}>This year you closed</b>
    <b className="up text-[7.4em]" style={up(1)}>312</b>
    <b className="up text-[1.9em]" style={up(2)}>pull requests.</b>
    <Person p={me} pose="up" className="mx-auto mt-auto h-[46%]" /></> },
  { page: '#1b1f5e', fg: '#fff', cta: '#d4ff3a', ctaFg: '#121212', card: 'bg-sun', body: () => <>
    <b className="up text-[1.5em]" style={up(0)}>Your busiest hour</b>
    <b className="up text-[6.6em]" style={up(1)}>5 am</b>
    <b className="up text-[1.9em] leading-[1.1]" style={up(2)}>Go to sleep.</b>
    <div aria-hidden className="mt-auto flex h-[40%] items-end gap-[.25em]">{HOURS.map((h, i) => <i key={i} className={`grow flex-1 rounded-t-[.2em] ${h === 9 ? 'bg-tomato' : 'bg-ink'}`} style={{ ...up(i), height: `${6 + h * 10}%` }} />)}</div></> },
  { page: '#d4ff3a', fg: '#121212', cta: '#121212', ctaFg: '#fff', card: 'bg-teal', body: () => <>
    <b className="up text-[1.5em]" style={up(0)}>Your top reaction</b>
    <span aria-hidden className="up my-auto self-center text-[11em] leading-none" style={up(1)}>🙏</span>
    <b className="up text-[5.6em]" style={up(2)}>1,204</b>
    <b className="up mt-[.4em] text-[1.9em] leading-[1.1]" style={up(3)}>Grateful, or desperate.</b></> },
  { page: '#ffd84a', fg: '#121212', cta: '#121212', ctaFg: '#fff', card: 'bg-pink', body: (_, me) => <>
    <b className="up text-[1.5em]" style={up(0)}>You are</b>
    <b className="up text-[5.6em]" style={up(1)}>The Night Owl</b>
    <Person p={me} type="The Night Owl" className="mx-auto mt-auto h-[50%]" /></> },
];

export default function Start() {
  const [name, setName] = useState('');
  const [look, setLook] = useState<Look | null>(null); // null until they shuffle: then it goes with them into setup
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const [typing, setTyping] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const me = lookSprite(look || DEFAULT_LOOK), who = name.trim(), c = CARDS[at];
  const next = () => setAt((at + 1) % CARDS.length);

  const go = async (kind: string) => {
    setBusy(true); setErr('');
    try {
      const t = await api('POST', '/api/teams', { kind, name: who, look, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
      location.href = `/?t=${t.id}`;
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  const start = () => { const i = document.getElementById('name')!; i.focus({ preventScroll: true }); scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };

  return (<>
    <div className="hero flex min-h-dvh flex-col overflow-hidden" style={{ '--page': c.page, '--fg': c.fg, '--cta': c.cta, '--cta-fg': c.ctaFg } as CSSProperties}>
      <Header />
      <main className="mx-auto grid w-full max-w-[1240px] flex-1 items-center gap-x-12 gap-y-12 px-[max(4vw,20px)] pb-10 pt-2 lg:grid-cols-[1fr_auto]">
        <div>
          <h1 className="text-[clamp(56px,8.4vw,124px)] font-black leading-[.86] tracking-tighter [word-spacing:.08em]">Your year at work, wrapped.</h1>
          <p className="mt-8 max-w-[42ch] text-xl font-medium leading-snug">Connect GitHub, add your tickets or Slack, and get a story made from your own numbers, ready to share.</p>
          <form className="mt-8 max-w-[560px]" onSubmit={e => { e.preventDefault(); go(((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value || 'me'); }}>
            <label htmlFor="name" className="mb-2 block font-bold">Your name, or your team&apos;s</label>
            <input id="name" required pattern=".*\S.*" title="Type a name" maxLength={40} autoComplete="off" value={name} onChange={e => setName(e.target.value)}
              onFocus={() => { setTyping(true); setAt(0); }} onBlur={() => setTyping(false)} className="min-h-16 w-full rounded-2xl bg-white px-5 text-xl font-bold text-ink" />
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <button disabled={busy} value="me" className={`${btn} min-h-16 bg-(--cta) text-lg text-(--cta-fg) transition-colors duration-500 disabled:opacity-60`}>Wrap my year</button>
              <button disabled={busy} value="team" className={`${btn} min-h-16 text-lg shadow-[inset_0_0_0_2px_var(--fg)] hover:bg-(--fg) hover:text-(--page) disabled:opacity-60`}>Wrap our team&apos;s year</button>
            </div>
            {err && <p role="alert" className="mt-3 rounded-2xl bg-white p-4 font-bold text-alert">{err}</p>}
          </form>
        </div>

        <div className={`mx-auto w-[min(100%,calc((100dvh-250px)*.5625),430px)] min-w-[290px] ${paused || typing ? 'paused' : ''}`}>
          <button type="button" onClick={next} aria-label={`Sample story, card ${at + 1} of ${CARDS.length}. Next card`} className="phone relative block w-full overflow-hidden rounded-3xl text-left [aspect-ratio:9/16]">
            <div key={at} className={`card absolute inset-0 flex flex-col text-ink px-[1.4em] pb-[1.2em] pt-[3em] font-black leading-[.92] tracking-tight ${at === 0 ? '!pt-0' : ''} ${c.card}`}>{c.body(who, me)}</div>
            <span aria-hidden className="absolute inset-x-[4%] top-[2.2%] flex gap-1">{CARDS.map((_, i) =>
              <i key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-black/25"><i key={`${i}${at}`} onAnimationEnd={next} className={`bar block h-full rounded-full ${i <= at ? 'bg-ink' : 'bg-transparent'} ${i === at ? 'now' : ''}`} /></i>)}</span>
          </button>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm font-bold">
            <button type="button" onClick={() => { setLook(shuffleLook()); if (at > 1) setAt(0); }} className="min-h-11 underline decoration-2 underline-offset-4">New character</button>
            <button type="button" onClick={() => setPaused(!paused)} className="min-h-11 underline decoration-2 underline-offset-4 motion-reduce:hidden">{paused ? 'Resume' : 'Pause'}</button>
            <a href="/w" className="inline-flex min-h-11 items-center underline decoration-2 underline-offset-4">Play the full sample</a>
          </div>
        </div>
      </main>
      <div aria-hidden className="flex h-[clamp(64px,7.5vw,104px)] justify-between gap-1 overflow-hidden border-b-[12px] border-ink px-[2vw]">{TEAM.map(p => <Waver key={p.n} p={p} />)}</div>
    </div>

    <Ask />

    <section className="overflow-hidden bg-cobalt text-white">
      <div className="mx-auto grid max-w-[1240px] items-end gap-x-10 px-[max(4vw,20px)] pt-[clamp(64px,9vw,120px)] md:grid-cols-[1fr_auto]">
        <div className="pb-[clamp(40px,9vw,120px)]">
          <h2 className="max-w-[11ch] text-[clamp(48px,8vw,116px)] font-black leading-[.88] tracking-tighter [overflow-wrap:anywhere]">{who ? `Ready, ${who}?` : 'Ready to see yours?'}</h2>
          <button type="button" onClick={start} className={`${btn} mt-10 min-h-16 bg-lime px-9 text-lg text-ink hover:bg-white`}>Start my Wrapped</button>
          <Logo className="mt-14 h-9" />
          <p className="mt-4 max-w-[48ch] font-medium leading-relaxed">Every tool here connects through one API. <a className="font-bold underline decoration-2 underline-offset-4" href={TRUTO} target="_blank" rel="noopener">See what you could build with it</a></p>
          <p className="mt-6 max-w-[48ch] text-sm font-medium leading-relaxed text-white/75">We only count. What you write is never saved, and your sign-ins are removed once your Wrapped is made.</p>
        </div>
        <Person p={me} pose="up" className="mx-auto h-[clamp(260px,34vw,460px)] translate-y-[3%]" />
      </div>
    </section>
  </>);
}

// The same Wrapped, from Claude or any other app that takes an MCP server lives at /mcp on this site.
function Ask() {
  const url = `${location.origin}/mcp`;
  return (
    <section className="bg-sun text-ink">
      <div className="mx-auto grid max-w-[1240px] gap-x-16 gap-y-10 px-[max(4vw,20px)] py-[clamp(64px,9vw,120px)] lg:grid-cols-[1fr_minmax(0,34rem)]">
        <div>
          <h2 className="text-[clamp(48px,8vw,116px)] font-black leading-[.88] tracking-tighter">Or ask your AI.</h2>
          <p className="mt-8 max-w-[40ch] text-[clamp(18px,1.7vw,23px)] font-semibold leading-snug">Add Wrapped to Claude, ChatGPT, Cursor or any app that takes an MCP server, and say &ldquo;wrap my year&rdquo;. It sends you the sign-in links and builds the story. It can also add up to five cards of your own about anything it can reach, like your year with AI, your runs or your books.</p>
        </div>
        <div className="grid min-w-0 content-center gap-6">
          <Row label="In Claude: Settings, Connectors, Add custom connector" text={url} />
          <Row label="In Claude Code" text={`claude mcp add --transport http wrapped ${url}`} />
          <Row label="In ChatGPT, Cursor, VS Code and others: add an MCP server at" text={url} />
        </div>
      </div>
    </section>);
}

function Row({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => {});
  return (
    <div className="min-w-0"><p className="mb-2 font-bold">{label}</p>
      <div className="flex min-h-14 items-center gap-2 rounded-2xl bg-white py-2 pl-4 pr-2 text-ink">
        <code className="min-w-0 flex-1 truncate font-mono text-sm" title={text}>{text}</code>
        <button type="button" onClick={copy} className={`${btn} ${dark} shrink-0`}>{copied ? 'Copied' : 'Copy'}</button>
      </div></div>);
}

// Someone from the team in the line-up. They wave when you point at them.
function Waver({ p }: { p: any }) {
  const [hi, setHi] = useState(false);
  return <span className="h-full shrink-0" onPointerEnter={() => setHi(true)} onPointerLeave={() => setHi(false)}><Person p={p} pose={hi ? 'up' : 'down'} className="h-full" /></span>;
}
