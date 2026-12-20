// One pixel person standing still. `p` is a sprite look; `face` is their Slack photo as pixels, if they chose to use it.
import { useEffect, useMemo, useState } from 'react';
import { sprite } from '@/engine/sprites.js';
import { wear } from '@/player/outfits.js';
import { faceLook, faceSprite, loadImage } from '@/player/avatar.js';

type Props = { p: any; face?: string; type?: string; /* a work type, to dress as it */ pose?: 'up' | 'down'; className?: string; style?: React.CSSProperties };
export function Person({ p, face, type, pose = 'down', className = '', style }: Props) {
  const o = useMemo(() => ({ arm: pose, mouth: 'smile', blink: 0, side: pose === 'up' ? 1 : 0, hold: 0, singed: 0, ex: 'happy' }), [pose]);
  const drawn = useMemo(() => wear(sprite(p, o), type).toDataURL(), [p, o, type]);
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  useEffect(() => { if (face) loadImage(face).then(setPhoto, () => setPhoto(null)); }, [face]);
  const src = useMemo(() => (face && photo ? wear(faceSprite({ ...faceLook(photo, p), wear: type }, o), type).toDataURL() : drawn), [face, photo, p, o, type, drawn]);
  return <img src={src} alt="" style={style} className={`w-auto max-w-none [aspect-ratio:2/3] [image-rendering:pixelated] ${className}`} />;
}
