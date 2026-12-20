// "Make it you": choose how your character looks. Optional, and every choice saves as you make it.
import { lookSprite, PARTS, shuffleLook, TWO, type Look, type Option } from '@/lib/look';
import { Person } from './Person';

const ROWS: { part: keyof Look; name: string }[] = [
  { part: 'skin', name: 'Skin' }, { part: 'hair', name: 'Hair' }, { part: 'hairColour', name: 'Hair colour' }, { part: 'glasses', name: 'Glasses' },
  { part: 'beard', name: 'Beard' }, { part: 'moustache', name: 'Moustache' }, { part: 'jewellery', name: 'Jewellery' }, { part: 'top', name: 'Clothes' }, { part: 'topColour', name: 'Clothes colour' }, { part: 'topColour2', name: 'Second colour' },
];

type Props = { look: Look; onChange: (l: Look) => void; face?: string; photo: null | { on: boolean; note: string; set: (on: boolean) => void }; hint?: React.ReactNode };
export function Maker({ look, onChange, face, photo, hint }: Props) {
  return (
    <section aria-labelledby="maker" className="mt-5 grid gap-x-10 gap-y-6 rounded-[28px] bg-lilac p-6 lg:grid-cols-[280px_1fr]">
      <div className="flex flex-col">
        <h2 id="maker" className="text-[34px] font-black leading-none tracking-[-.035em]">Make it you</h2>
        <p className="mt-3 max-w-[34ch] text-[15px] font-medium leading-snug">This is who walks through your Wrapped. Skip it if you like this one.</p>
        <div className="my-4 flex flex-1 items-center justify-center"><Person p={lookSprite(look)} face={face} className="h-[240px] lg:h-[420px]" /></div>
        <button onClick={() => onChange(shuffleLook())} className="inline-flex min-h-12 items-center justify-center rounded-full bg-ink px-5 py-3 font-extrabold text-white hover:bg-[#333]">Shuffle</button>
      </div>
      <div className="grid content-start gap-4">
        {ROWS.filter(r => r.part !== 'topColour2' || TWO.includes(look.top)).map(({ part, name }) => (
          <div key={part} role="group" aria-label={name}>
            <h3 aria-hidden className="mb-1.5 text-[15px] font-bold">{name}</h3>
            <div className="flex flex-wrap gap-2">{(PARTS[part] as Option[]).map(([id, label, colour]) => {
              const on = look[part] === id;
              return (
                <button key={id} aria-pressed={on} aria-label={label} title={label} onClick={() => onChange({ ...look, [part]: id })}
                  className={`relative overflow-hidden ${colour ? 'size-11 rounded-full' : 'size-16 rounded-2xl bg-white/55 hover:bg-white/80'} ${on ? 'shadow-[0_0_0_3px_var(--color-lilac),0_0_0_6px_var(--color-ink)]' : ''}`} style={colour ? { background: colour } : undefined}>
                  {/* The choice on this very person: head and shoulders, or the clothes. */}
                  {!colour && <Person p={lookSprite({ ...look, [part]: id })} className="absolute left-0 h-24" style={{ top: part === 'top' ? -32 : 0 }} />}
                </button>);
            })}</div>
          </div>))}
        {photo && <label className="flex min-h-11 items-center gap-3 rounded-2xl bg-white/55 p-3.5 text-[15px] font-medium leading-snug">
          <input type="checkbox" className="size-5 shrink-0 accent-ink" checked={photo.on} onChange={e => photo.set(e.target.checked)} />
          <span><b className="font-extrabold">Use my profile photo as the head.</b> {photo.note}</span>
        </label>}
        {hint && <p className="max-w-[68ch] text-[15px] font-medium leading-snug">{hint}</p>}
      </div>
    </section>
  );
}
