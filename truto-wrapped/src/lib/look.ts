// The character people make for themselves. Saved as option names only, so the server can check every value against these lists.
export type Option = [id: string, label: string, colour?: string];
export const PARTS = {
  skin: [['1', 'Skin tone 1', '#f6d3b8'], ['2', 'Skin tone 2', '#eab98f'], ['3', 'Skin tone 3', '#d39a6c'], ['4', 'Skin tone 4', '#b0744b'], ['5', 'Skin tone 5', '#845034'], ['6', 'Skin tone 6', '#593826']],
  hair: [['short', 'Short'], ['quiff', 'Quiff'], ['swept', 'Swept'], ['messy', 'Messy'], ['curly', 'Curly'], ['pomp', 'Pompadour'], ['bob', 'Bob'], ['long', 'Long'], ['longWavy', 'Long and wavy'], ['longCurly', 'Long and curly'], ['hat', 'Hat'], ['bald', 'No hair']],
  hairColour: [['black', 'Black', '#1b1920'], ['darkbrown', 'Dark brown', '#3b2a25'], ['brown', 'Brown', '#6b452c'], ['auburn', 'Auburn', '#96432a'], ['blonde', 'Blonde', '#d8ac5c'], ['grey', 'Grey', '#a9a7ae'], ['pink', 'Pink', '#e8609f'], ['blue', 'Blue', '#3f62e0']],
  glasses: [['none', 'No glasses'], ['round', 'Round glasses'], ['rect', 'Square glasses'], ['clear', 'Clear glasses']],
  beard: [['none', 'No beard'], ['stubble', 'Stubble'], ['short', 'Short beard'], ['full', 'Full beard']],
  moustache: [['none', 'No moustache'], ['thin', 'Thin moustache'], ['handle', 'Big moustache']],
  jewellery: [['none', 'No jewellery'], ['stud', 'Stud earrings'], ['drop', 'Drop earrings'], ['hoop', 'Hoop earrings'], ['necklace', 'Necklace'], ['chain', 'Chain'], ['bindi', 'Bindi']],
  top: [['tee', 'T-shirt'], ['stripesH', 'Striped T-shirt'], ['polo', 'Polo'], ['shirt', 'Shirt'], ['stripesV', 'Striped shirt'], ['flannel', 'Checked shirt'], ['floral', 'Floral top'], ['yoke', 'Embroidered top'], ['crop', 'Crop top'], ['sweat', 'Sweatshirt'], ['blazer', 'Blazer'], ['vest', 'Waistcoat'], ['kurta', 'Kurta']],
  topColour: [['sky', 'Light blue', '#7fa6dc'], ['lime', 'Lime', '#b7e02c'], ['blue', 'Blue', '#2f5fe0'], ['red', 'Red', '#d9432f'], ['pink', 'Pink', '#f08fc0'], ['yellow', 'Yellow', '#f2c230'], ['green', 'Green', '#1f9a7a'], ['navy', 'Navy', '#27335a'], ['cream', 'Cream', '#e9dcc4'], ['black', 'Black', '#24252d'], ['white', 'White', '#f3f1ec']],
  topColour2: [['white', 'White', '#f4f1e8'], ['cream', 'Cream', '#f7d9b0'], ['yellow', 'Yellow', '#e3b341'], ['red', 'Red', '#d9432f'], ['blue', 'Blue', '#2f5fe0'], ['navy', 'Navy', '#2b3558'], ['black', 'Black', '#24252d']],
} satisfies Record<string, Option[]>;
type Part = keyof typeof PARTS;
export type Look = Record<Part, string>;
const KEYS = Object.keys(PARTS) as Part[];
export const DEFAULT_LOOK: Look = { skin: '3', hair: 'short', hairColour: 'darkbrown', glasses: 'none', beard: 'none', moustache: 'none', jewellery: 'none', top: 'tee', topColour: 'lime', topColour2: 'white' };
// Clothes with a second colour: the stripes or checks, the shirt under a jacket, the print.
export const TWO = ['stripesH', 'stripesV', 'flannel', 'yoke', 'sweat', 'blazer', 'vest', 'kurta'];

// Only known options get in; anything else is refused as a whole. A part left out gets the plain choice.
export function cleanLook(b: any): Look | null {
  if (!b || typeof b !== 'object') return null;
  const l = { ...DEFAULT_LOOK, ...b };
  return KEYS.every(k => PARTS[k].some(o => o[0] === l[k])) ? Object.fromEntries(KEYS.map(k => [k, l[k]])) as Look : null;
}

export function shuffleLook(): Look {
  const any = (k: Part) => ['glasses', 'beard', 'moustache', 'jewellery'].includes(k) && Math.random() < .6 ? 'none' : PARTS[k][Math.floor(Math.random() * PARTS[k].length)][0];
  return Object.fromEntries(KEYS.map(k => [k, any(k)])) as Look;
}

// The same look in the words of the sprite engine (src/engine/sprites.js).
export function lookSprite(l: Look) {
  l = { ...DEFAULT_LOOK, ...l }; // one saved before there were more parts
  const hex = (k: Part) => (PARTS[k] as Option[]).find(o => o[0] === l[k])![2]!;
  const skin = hex('skin');
  return {
    key: 'look' + KEYS.map(k => l[k]).join(), skin, skd: '#' + [1, 3, 5].map(i => Math.round(parseInt(skin.slice(i, i + 2), 16) * .82).toString(16).padStart(2, '0')).join(''),
    hair: [l.hair, hex('hairColour')], glasses: l.glasses === 'none' ? 0 : l.glasses,
    beard: l.beard === 'none' ? 0 : l.beard, mo: l.moustache === 'none' ? 0 : l.moustache,
    ear: l.jewellery, neck: l.jewellery === 'necklace', chain: l.jewellery === 'chain', bindi: l.jewellery === 'bindi', // the engine ignores an ear it doesn't know
    top: [l.top, hex('topColour'), l.topColour === 'white' && l.topColour2 === 'white' ? '#2b3558' : hex('topColour2')], ...((l.top === 'kurta' || l.top === 'vest') && { legs: '#ece8dc' }),
  };
}

// The people in a team's Wrapped: nobody in particular, so no real teammate is drawn without asking.
export const CREW = Array.from({ length: 18 }, (_, i) => {
  const at = (k: Part, n: number) => PARTS[k][n % PARTS[k].length][0];
  return lookSprite({ skin: at('skin', i * 5 + (i >> 2)), hair: at('hair', i * 5), hairColour: at('hairColour', [0, 1, 0, 2, 1, 3, 0, 4, 5][i % 9]), glasses: i % 3 === 1 ? at('glasses', 1 + i % 2) : 'none',
    beard: i % 4 === 0 ? at('beard', 1 + (i >> 2)) : 'none', moustache: i % 8 === 4 ? 'thin' : i === 12 ? 'handle' : 'none', jewellery: 'none', top: at('top', i * 3), topColour: at('topColour', i * 5 + 1), topColour2: 'white' });
});
