// A team's own faces in its story: one switch, then anyone can be taken out again. Off until someone turns it on.
import { lookSprite, type Look } from '@/lib/look';
import { Person } from './Person';

type Props = { on: boolean; faces: { id: string; img?: string; look?: Look }[]; set: (on: boolean) => void; remove: (id: string) => void };
export function Faces({ on, faces, set, remove }: Props) {
  return (
    <section aria-labelledby="faces" className="mt-5 rounded-[28px] bg-lilac p-6">
      <h2 id="faces" className="text-[34px] font-black leading-none tracking-[-.035em]">Put your team in it</h2>
      <label className="mt-4 flex min-h-11 max-w-[68ch] items-center gap-3 rounded-2xl bg-white/55 p-3.5 text-[15px] font-medium leading-snug">
        <input type="checkbox" className="size-5 shrink-0 accent-ink" checked={on} onChange={e => set(e.target.checked)} />
        <span><b className="font-extrabold">Use our Slack photos.</b> Up to 18 people from your channels walk through the story as pixel art, without names. Anyone with the link will see them, so check your team is happy with that.</span>
      </label>
      {on && <p className="mt-3 max-w-[68ch] text-[15px] font-medium leading-snug">{faces.length ? 'Only these pixels are saved. Turn it off to delete them all.' : 'They join when you build with Slack connected.'}</p>}
      {on && faces.length > 0 && <ul className="mt-4 flex flex-wrap gap-3">{faces.map((f, i) => (
        <li key={f.id} className="grid justify-items-center rounded-2xl bg-white/55 p-3 pb-0">
          {f.look ? <Person p={lookSprite(f.look)} className="h-24" /> : <img src={f.img} alt={`Person ${i + 1}`} className="size-20 [image-rendering:pixelated]" />}
          <button aria-label={`Remove person ${i + 1}`} className="min-h-11 text-sm font-bold underline underline-offset-4" onClick={() => remove(f.id)}>Remove</button>
        </li>))}</ul>}
    </section>
  );
}
