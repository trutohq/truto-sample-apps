// Small pieces shared by the start page and the setup page.
import { TRUTO } from '@/lib/links';
import { WORDMARK } from '@/lib/logo';

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}

export const PRIVACY = 'We only count things. What your messages, code and tickets say is never used or saved. Your connection is removed as soon as your Wrapped is made (or after a day if you never make it), and only the totals on your cards and the characters in your story are saved, so you can share them. Delete your Wrapped any time.';

export const btn = 'inline-flex items-center justify-center rounded-full px-5 py-3 font-extrabold min-h-12';
export const dark = 'bg-ink text-white hover:bg-[#333]';

export const Logo = ({ className = '' }: { className?: string }) => <svg viewBox="0 0 76 24" role="img" aria-label="Truto" fill="currentColor" className={className}><path d={WORDMARK} /></svg>;

export function Header({ dark = true }: { dark?: boolean }) {
  return (
    <header className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-5 px-[max(4vw,20px)] py-5">
      <a href="/" className="flex items-baseline gap-[.28em] text-[26px] font-black leading-none tracking-[-.04em]"><Logo className="h-[.74em]" />Wrapped</a>
      <a href={TRUTO} target="_blank" rel="noopener" className={`text-sm font-bold ${dark ? '' : 'text-mute'}`}>truto.one</a>
    </header>
  );
}
