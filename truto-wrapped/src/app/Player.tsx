// The share page: loads the public cards for ?s=<share> (or the sample with no link) and hands them to the player.
import { useEffect, useRef, useState } from 'react';
import { TRUTO } from '@/lib/links';
import { Logo } from './ui';
import '@/player/player.css';

export default function Player() {
  const share = new URLSearchParams(location.search).get('s');
  const [missing, setMissing] = useState(false);
  const started = useRef(false); // React runs effects twice in dev; the player must start once

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const { play, SAMPLE } = await import('@/player/play.js');
      const D: any = share ? await fetch('/api/wrapped/' + encodeURIComponent(share)).then(r => (r.ok ? r.json() : null)).catch(() => null) : SAMPLE;
      if (!D) return setMissing(true);
      if (D.avatar) { const { loadImage } = await import('@/player/avatar.js'); D.face = await loadImage(D.avatar).catch(() => null); }
      if (D.faces) { const { loadImage } = await import('@/player/avatar.js'); D.faces = (await Promise.all(D.faces.map((f: any) => (typeof f === 'string' ? loadImage(f).catch(() => null) : f)))).filter(Boolean); }
      play(D, share);
    })();
  }, [share]);

  if (missing) return <main className="on-dark grid min-h-dvh place-content-center gap-6 bg-ink px-6 text-center text-white"><p className="text-lg font-semibold">This Wrapped isn&apos;t ready yet, or the link is wrong.</p><a href="/?utm_source=truto_wrapped&utm_medium=piece&utm_campaign=truto_wrapped&utm_content=missing_story" className="mx-auto rounded-full bg-lime px-6 py-3 font-bold text-ink">Make your own Wrapped</a></main>;
  return (
    <div id="stage" role="application" aria-label="Truto Wrapped story. Left and right arrows move between cards, P pauses, M toggles sound.">
      <div id="bars" />
      <div id="tb"><button id="bBack" /><button id="bPause" /><button id="bFwd" /><button id="bSound" /><button id="bRestart" /><button id="bFull" /></div>
      <div id="ft"><span id="ftl" /><a href={TRUTO} target="_blank" rel="noopener" aria-label="Built with Truto">Built with <Logo /></a></div>
      <div id="cover"><h1 id="ch" /><p id="cp" /><button id="start">Play</button><p>Tap to go on, hold to pause</p></div>
    </div>
  );
}
